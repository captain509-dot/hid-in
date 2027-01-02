import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db, E164_PHONE_REGEX, RFC_EMAIL_REGEX } from './db.js';
import {
  ALL_VERSES,
  ALL_JOURNEYS,
  SOULWINNING_JOURNEY,
  ALL_CORE_VERSES,
  RESPONSE_QUESTIONS
} from './seedData.js';
import {
  ACCESS_COOKIE_NAME,
  DELETE_CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_MS,
  assertSecretsReady,
  clearAuthCookies,
  generateDeleteCsrfToken,
  generateNumericOtp,
  generateRefreshToken,
  generateTokenFamilyId,
  generateTransferCode,
  setAuthCookies,
  signAccessToken,
  timingSafeUtf8Equal,
  verifyAccessToken,
  verifyDeleteCsrfToken
} from './utils/authTokens.js';
import { dispatchModerationAlert, dispatchPasswordResetCode } from './utils/mailer.js';
import { validateVerseSubmission } from './utils/moderation.js';
import {
  renderDeleteAccountPage,
  renderDeleteAccountResultPage,
  renderPrivacyPage,
  renderTermsPage
} from './utils/legalPages.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_PROD = process.env.NODE_ENV === 'production';
const BCRYPT_ROUNDS = 12;

// Precomputed dummy bcrypt hash for timing-balanced login on unknown users
const DUMMY_PASSWORD_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEeO9q9k4K0qC6lS8hJ2w7g3bW6cG8tO5lK';

// Password validation helper (8–72 UTF-8 bytes per CVE-2025-25298 / bcrypt limit)
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .refine((val) => Buffer.byteLength(val, 'utf8') <= 72, {
    message: 'Password must be 72 bytes or fewer.'
  });

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters long.')
  .max(30, 'Username must be 30 characters or fewer.')
  .regex(/^[A-Za-z0-9_.-]+$/, 'Username may contain only letters, numbers, dots, underscores, and hyphens.');

function isTwilioConfigured() {
  return Boolean(
    (process.env.TWILIO_ACCOUNT_SID || '').trim() &&
    (process.env.TWILIO_AUTH_TOKEN || '').trim() &&
    (process.env.TWILIO_FROM_NUMBER || '').trim()
  );
}

// R3-07: Strict RFC email always; strict E.164 phone ONLY when Twilio SMS credentials are configured
const contactSchema = z
  .string()
  .trim()
  .min(5, 'Please enter a valid email address.')
  .max(120, 'Contact value is too long.')
  .superRefine((val, ctx) => {
    if (RFC_EMAIL_REGEX.test(val)) return;
    if (isTwilioConfigured() && E164_PHONE_REGEX.test(val)) return;
    if (E164_PHONE_REGEX.test(val) || /^[+\d\s\-().]{7,20}$/.test(val)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please enter a valid email address (SMS phone registration is currently unavailable).'
      });
      return;
    }
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Please enter a valid email address.'
    });
  });

const registerSchema = z.object({
  username: usernameSchema,
  contact: contactSchema,
  password: passwordSchema
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(200),
  localDate: z.string().optional()
});

const forgotSchema = z.object({
  contact: contactSchema
});

const resetSchema = z.object({
  contact: contactSchema,
  resetCode: z.string().trim().min(6).max(16),
  newPassword: passwordSchema
});

const transferClaimSchema = z.object({
  username: z.string().trim().min(3).max(40),
  code: z.string().trim().min(6).max(20),
  localDate: z.string().optional()
});

const deleteAccountSchema = z.object({
  password: z.string().min(1).max(200),
  confirmation: z.literal('DELETE')
});

const challengeCreateSchema = z.object({
  opponentUsername: z.string().trim().min(3).max(40),
  category: z.string().trim().max(80).optional()
});

const challengeRespondSchema = z.object({
  action: z.enum(['accept', 'decline'])
});

const challengeCompleteSchema = z.object({
  score: z.number().min(0).max(100),
  timeSeconds: z.number().min(1).max(3600).optional(),
  localDate: z.string().optional()
});

const lessonCompleteSchema = z.object({
  lessonId: z.string().trim().min(1).max(120),
  score: z.number().min(0).max(100),
  verseResults: z
    .array(
      z.object({
        verseId: z.string().trim().min(1).max(80),
        isCorrect: z.boolean()
      })
    )
    .max(100)
    .optional(),
  localDate: z.string().optional(),
  elapsedSeconds: z.number().min(0).max(3600).optional(),
  isUnitCompletion: z.boolean().optional(),
  isSectionFinal: z.boolean().optional(),
  isPassed: z.boolean().optional(),
  passedByAttempts: z.boolean().optional(),
  isReviewLesson: z.boolean().optional(),
  clientEventId: z.string().trim().uuid('A valid UUID clientEventId is required.')
});

const reportSchema = z.object({
  targetType: z.enum(['response', 'user', 'challenge']),
  targetId: z.union([z.string().min(1).max(80), z.number().int().positive()]),
  reason: z.string().trim().min(2).max(100),
  details: z.string().trim().max(500).optional()
});

// R2-17: Split Web cookie origins (credentials: true) vs Capacitor Bearer origins (credentials: false)
function buildOriginSets() {
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const webCookieOrigins = new Set([
    ...configured,
    'https://hidin.app',
    'https://www.hidin.app',
    'https://hid-in.onrender.com',
    'https://hid-in-kjv.onrender.com'
  ]);
  if (!IS_PROD) {
    webCookieOrigins.add('http://localhost:5173');
    webCookieOrigins.add('http://localhost:4000');
    webCookieOrigins.add('http://127.0.0.1:5173');
    webCookieOrigins.add('http://127.0.0.1:4000');
  }
  const capacitorBearerOrigins = new Set([
    'capacitor://localhost',
    'https://localhost'
  ]);
  const publicApiOrigin = (process.env.PUBLIC_API_ORIGIN || 'https://api.hidin.app').replace(/\/+$/, '');
  const deleteFormOrigins = new Set([...webCookieOrigins, publicApiOrigin]);
  if (!IS_PROD) {
    deleteFormOrigins.add('http://localhost:4000');
    deleteFormOrigins.add('http://127.0.0.1:4000');
  }
  const allowedHosts = new Set([
    'hidin.app',
    'www.hidin.app',
    'api.hidin.app',
    'hid-in.onrender.com',
    'hid-in-kjv.onrender.com'
  ]);
  for (const o of deleteFormOrigins) {
    try {
      allowedHosts.add(new URL(o).host);
    } catch {}
  }
  return { webCookieOrigins, capacitorBearerOrigins, deleteFormOrigins, allowedHosts };
}

function cryptoShuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function createApp({ disableRateLimits = false } = {}) {
  assertSecretsReady();

  const app = express();
  const { webCookieOrigins, capacitorBearerOrigins, deleteFormOrigins, allowedHosts } = buildOriginSets();
  const publicWebOrigin = (process.env.PUBLIC_WEB_ORIGIN || 'https://hidin.app').replace(/\/+$/, '');

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // R2-17: Safe HTTPS redirect validating Host header and stripping protocol-relative // paths
  app.use((req, res, next) => {
    if (IS_PROD && req.headers['x-forwarded-proto'] === 'http') {
      const host = String(req.headers.host || '').trim().toLowerCase();
      const safePath = '/' + String(req.originalUrl || '/').replace(/^\/+/, '');
      const targetBase = allowedHosts.has(host) ? `https://${host}` : publicWebOrigin;
      return res.redirect(301, `${targetBase}${safePath}`);
    }
    return next();
  });

  // SEC-15: Helmet with strict CSP, HSTS, X-Frame-Options: DENY, Referrer-Policy
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: [
            "'self'",
            process.env.PUBLIC_API_ORIGIN || 'https://api.hidin.app',
            'https://hid-in.onrender.com',
            'https://hid-in-kjv.onrender.com'
          ].filter(Boolean),
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          ...(IS_PROD ? { upgradeInsecureRequests: [] } : {})
        }
      },
      hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
    })
  );

  // R2-17: Split CORS delegate — credentials:true ONLY for Web cookie origins, credentials:false for Capacitor Bearer
  app.use(
    cors((req, cb) => {
      const origin = req.headers.origin;
      const common = {
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: [
          'Content-Type',
          'Authorization',
          'X-Requested-With',
          'X-Client-Platform',
          'X-Refresh-Token'
        ]
      };
      if (!origin) {
        return cb(null, { ...common, origin: false, credentials: false });
      }
      if (webCookieOrigins.has(origin)) {
        return cb(null, { ...common, origin: true, credentials: true });
      }
      if (capacitorBearerOrigins.has(origin)) {
        return cb(null, { ...common, origin: true, credentials: false });
      }
      return cb(null, { ...common, origin: false, credentials: false });
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: false, limit: '20kb' }));

  // R2-10: express-rate-limit v8 IPv6-safe ipKeyGenerator + stacked IP/account/refresh/delete limiters
  const noopLimiter = (_req, _res, next) => next();
  const clientSubnet = (req) => ipKeyGenerator(req.ip || '127.0.0.1');
  const makeLimiter = (opts) =>
    disableRateLimits
      ? noopLimiter
      : rateLimit({
          standardHeaders: true,
          legacyHeaders: false,
          ...opts
        });

  const globalApiLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 300,
    keyGenerator: clientSubnet,
    message: { error: 'Too many requests. Please try again shortly.' }
  });

  const loginIpLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    keyGenerator: clientSubnet,
    message: { error: 'Too many sign-in attempts from this network. Please wait 15 minutes.' }
  });

  const loginAccountLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyGenerator: (req) =>
      `${clientSubnet(req)}:${String(req.body?.username || '').trim().toLowerCase()}`,
    message: { error: 'Too many sign-in attempts. Please wait 15 minutes and try again.' }
  });

  const registerLimiter = makeLimiter({
    windowMs: 60 * 60 * 1000,
    max: 5,
    keyGenerator: clientSubnet,
    message: { error: 'Too many registration attempts from this network. Please try again later.' }
  });

  const otpIpLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    keyGenerator: clientSubnet,
    message: { error: 'Too many verification requests from this network. Please wait 15 minutes.' }
  });

  const otpLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) =>
      `${clientSubnet(req)}:${String(req.body?.contact || req.body?.username || '').trim().toLowerCase()}`,
    message: { error: 'Too many verification attempts. Please wait 15 minutes.' }
  });

  const refreshLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    keyGenerator: clientSubnet,
    message: { error: 'Too many token refresh requests. Please slow down.' }
  });

  const accountDeleteLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: clientSubnet,
    message: { error: 'Too many account deletion attempts. Please try again later.' }
  });

  const writeSocialLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 25,
    keyGenerator: clientSubnet,
    message: { error: 'Too many submissions. Please slow down and try again shortly.' }
  });

  const adminLimiter = makeLimiter({
    windowMs: 15 * 60 * 1000,
    max: 60,
    keyGenerator: clientSubnet,
    message: { error: 'Too many admin requests. Please wait before retrying.' }
  });

  app.use('/api', globalApiLimiter);

  // R2-03: Origin + Sec-Fetch-Site + X-Requested-With CSRF guard on all /api state-changing calls
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

    const origin = req.headers.origin;
    if (origin && !webCookieOrigins.has(origin) && !capacitorBearerOrigins.has(origin)) {
      return res.status(403).json({ error: 'Cross-origin request blocked.' });
    }
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchSite === 'cross-site' && (!origin || !capacitorBearerOrigins.has(origin))) {
      return res.status(403).json({ error: 'Cross-site request blocked.' });
    }

    const hasAuthHeader = Boolean(req.headers.authorization);
    const hasAuthCookie = Boolean(req.cookies?.[ACCESS_COOKIE_NAME] || req.cookies?.[REFRESH_COOKIE_NAME]);
    if (hasAuthCookie && !hasAuthHeader) {
      const xrw = String(req.headers['x-requested-with'] || '');
      if (xrw !== 'HidInApp') {
        return res.status(403).json({ error: 'Missing required CSRF protection header.' });
      }
    }
    return next();
  });

  const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // R2-02: Only allow JSON Bearer tokens for genuine Capacitor native clients (never spoofed Web origins)
  function isGenuineCapacitorRequest(req) {
    const isCapHeader = String(req.headers['x-client-platform'] || '').toLowerCase() === 'capacitor';
    if (!isCapHeader) return false;
    const origin = req.headers.origin;
    if (!origin) return true;
    return capacitorBearerOrigins.has(origin);
  }

  async function issueSession(res, req, user) {
    const accessToken = signAccessToken(user);
    const refreshToken = generateRefreshToken();
    const familyId = generateTokenFamilyId();
    const expiresAtIso = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();
    await db.storeRefreshToken({
      userId: user.id,
      familyId,
      rawToken: refreshToken,
      expiresAtIso
    });

    const isCapacitorClient = isGenuineCapacitorRequest(req);
    if (!isCapacitorClient) {
      setAuthCookies(res, accessToken, refreshToken);
    }

    return { accessToken, refreshToken, isCapacitorClient };
  }

  function extractBearerOrCookieToken(req) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.slice(7).trim();
    }
    if (req.cookies && req.cookies[ACCESS_COOKIE_NAME]) {
      return String(req.cookies[ACCESS_COOKIE_NAME]).trim();
    }
    return null;
  }

  // Strict JWT Auth Middleware (NO rehydrateUserFromJwt — SEC-01)
  async function authenticateToken(req, res, next) {
    const token = extractBearerOrCookieToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired access token.' });
    }
    try {
      const user = await db.findUserById(Number(decoded.sub));
      if (!user) {
        return res.status(401).json({ error: 'Session is no longer valid. Please sign in again.' });
      }
      if (Number(user.token_version || 1) !== Number(decoded.ver || 0)) {
        return res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
      }
      req.user = { id: user.id, username: user.username };
      return next();
    } catch (err) {
      return next(err);
    }
  }

  async function optionalAuth(req, _res, next) {
    const token = extractBearerOrCookieToken(req);
    if (!token) return next();
    try {
      const decoded = verifyAccessToken(token);
      const user = await db.findUserById(Number(decoded.sub));
      if (user && Number(user.token_version || 1) === Number(decoded.ver || 0)) {
        req.user = { id: user.id, username: user.username };
      }
    } catch {}
    return next();
  }

  // ------------------- LEGAL & PUBLIC ACCOUNT DELETION PAGES (SEC-05, SEC-06) -------------------

  app.get('/privacy', (_req, res) => {
    res.type('html').send(renderPrivacyPage());
  });

  app.get('/terms', (_req, res) => {
    res.type('html').send(renderTermsPage());
  });

  app.get('/delete-account', (_req, res) => {
    const csrfToken = generateDeleteCsrfToken();
    res.cookie(DELETE_CSRF_COOKIE_NAME, csrfToken, {
      httpOnly: true,
      secure: IS_PROD,
      sameSite: 'strict',
      path: '/delete-account',
      maxAge: 15 * 60 * 1000
    });
    res.type('html').send(renderDeleteAccountPage(csrfToken));
  });

  app.post('/delete-account', loginIpLimiter, accountDeleteLimiter, async (req, res) => {
    try {
      const origin = req.headers.origin;
      if (origin && !deleteFormOrigins.has(origin)) {
        return res.status(403).type('html').send(
          renderDeleteAccountResultPage({ ok: false, message: 'Invalid request origin.' })
        );
      }
      const cookieCsrf = req.cookies?.[DELETE_CSRF_COOKIE_NAME];
      const bodyCsrf = req.body?._csrf;
      if (!verifyDeleteCsrfToken(bodyCsrf, cookieCsrf)) {
        return res.status(403).type('html').send(
          renderDeleteAccountResultPage({
            ok: false,
            message: 'Security verification failed or expired. Please reload the page and try again.'
          })
        );
      }

      const identifier = String(req.body?.username || '').trim();
      const password = String(req.body?.password || '');
      const confirmation = String(req.body?.confirmation || '').trim();

      if (confirmation !== 'DELETE') {
        return res.status(400).type('html').send(
          renderDeleteAccountResultPage({
            ok: false,
            message: 'You must type DELETE in all caps to confirm account deletion.'
          })
        );
      }

      const user = (await db.findUserByUsername(identifier)) || (await db.findUserByContact(identifier));
      const hashToCheck = user?.password_hash || DUMMY_PASSWORD_HASH;
      const valid = await bcrypt.compare(password, hashToCheck);
      if (!user || !valid) {
        return res.status(401).type('html').send(
          renderDeleteAccountResultPage({
            ok: false,
            message: 'Invalid username or password.'
          })
        );
      }

      await db.deleteUserAccount(user.id);
      await db.flush();
      clearAuthCookies(res);
      res.clearCookie(DELETE_CSRF_COOKIE_NAME, { path: '/delete-account' });
      return res.status(200).type('html').send(
        renderDeleteAccountResultPage({
          ok: true,
          message: `The account "${user.username}" and all associated data have been permanently deleted.`
        })
      );
    } catch (err) {
      console.error('[WEB DELETE ACCOUNT] Error:', err);
      return res.status(500).type('html').send(
        renderDeleteAccountResultPage({
          ok: false,
          message: 'An unexpected error occurred. Please try again.'
        })
      );
    }
  });

  // Serve static frontend build if present
  const frontendDist = path.join(__dirname, '../frontend/dist');
  app.use(express.static(frontendDist));

  // ------------------- HEALTH (SEC-17: minimal response only) -------------------

  app.get('/api/health', (_req, res) => {
    const info = db.getStorageInfo();
    if (!info.ready) {
      return res.status(503).json({ ok: false });
    }
    return res.json({ ok: true });
  });

  // ------------------- AUTH ROUTES -------------------

  app.post('/api/auth/register', registerLimiter, async (req, res) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration input.' });
      }
      const { username, contact, password } = parsed.data;

      if (await db.findUserByUsername(username)) {
        return res.status(409).json({ error: 'That username is already taken. Please choose another.' });
      }
      // R2-08: Prevent contact shadowing / duplicate email or phone hijacking
      if (await db.findUserByContact(contact)) {
        return res.status(409).json({ error: 'An account with that email or phone number already exists.' });
      }

      const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      const newUser = await db.createUser({ username, contact, password_hash });
      const { accessToken, refreshToken, isCapacitorClient } = await issueSession(res, req, newUser);
      await db.flush();

      const stats = await db.computeUserStats(newUser);
      return res.status(201).json({
        message: 'Account created successfully',
        ...(isCapacitorClient ? { token: accessToken, refreshToken } : {}),
        user: {
          ...stats,
          contact: newUser.contact
        },
        completedLessons: [],
        verseProgress: [],
        friends: [],
        customCourses: []
      });
    } catch (err) {
      // R3-07: Map PostgreSQL unique constraint violation (race condition on username/contact) to 409 Conflict
      if (err?.code === '23505') {
        const constraint = String(err?.constraint || err?.detail || '').toLowerCase();
        if (constraint.includes('username')) {
          return res.status(409).json({ error: 'That username is already taken. Please choose another.' });
        }
        return res.status(409).json({ error: 'An account with that email or phone number already exists.' });
      }
      console.error('Registration error:', err);
      return res.status(500).json({ error: 'Unable to complete registration right now.' });
    }
  });

  app.post('/api/auth/login', loginIpLimiter, loginAccountLimiter, async (req, res) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Username and password are required.' });
      }
      const { username: identifier, password, localDate } = parsed.data;

      const user = (await db.findUserByUsername(identifier)) || (await db.findUserByContact(identifier));
      const hashToCheck = user?.password_hash || DUMMY_PASSWORD_HASH;
      const validPassword = await bcrypt.compare(password, hashToCheck);

      if (!user || !user.password_hash || !validPassword) {
        return res.status(401).json({ error: 'Invalid username or password.' });
      }

      const syncedUser = (await db.syncUserStreak(user.id, localDate)) || user;
      const { accessToken, refreshToken, isCapacitorClient } = await issueSession(res, req, syncedUser);
      await db.flush();

      const [stats, completedLessons, verseProgress, friends, customCourses] = await Promise.all([
        db.computeUserStats(syncedUser),
        db.getUserCompletedLessons(syncedUser.id),
        db.getUserProgress(syncedUser.id),
        db.getFriends(syncedUser.id),
        db.getUserCustomCourses(syncedUser.id)
      ]);
      return res.json({
        message: 'Login successful',
        ...(isCapacitorClient ? { token: accessToken, refreshToken } : {}),
        user: {
          ...stats,
          contact: syncedUser.contact
        },
        dailyStudyTime: syncedUser.daily_study_time || {},
        completedLessons,
        verseProgress,
        friends,
        customCourses
      });
    } catch (err) {
      console.error('Login error:', err);
      return res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  // Rotating Refresh Token Endpoint (SEC-01 & R2-02: strictly bind transport to credential source!)
  app.post('/api/auth/refresh', refreshLimiter, async (req, res) => {
    try {
      const headerRefresh =
        (req.headers['x-refresh-token'] && String(req.headers['x-refresh-token']).trim()) ||
        (req.body?.refreshToken && String(req.body.refreshToken).trim()) ||
        '';
      const cookieRefresh =
        (req.cookies?.[REFRESH_COOKIE_NAME] && String(req.cookies[REFRESH_COOKIE_NAME]).trim()) || '';

      const arrivedViaCookie = !headerRefresh && Boolean(cookieRefresh);
      const rawRefresh = headerRefresh || cookieRefresh;
      if (!rawRefresh) {
        return res.status(401).json({ error: 'Refresh token required.' });
      }

      const nextRefreshToken = generateRefreshToken();
      const nextExpiresAtIso = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();
      const result = await db.consumeAndRotateRefreshToken({
        rawToken: rawRefresh,
        nextRawToken: nextRefreshToken,
        nextExpiresAtIso
      });
      if (result.error) {
        clearAuthCookies(res);
        return res.status(401).json({ error: 'Session expired. Please sign in again.' });
      }

      const nextAccessToken = signAccessToken(result.user);
      // R2-02: NEVER return raw JSON tokens if refresh credential came from an HttpOnly cookie!
      const returnJsonTokens = !arrivedViaCookie && isGenuineCapacitorRequest(req);
      if (!returnJsonTokens) {
        setAuthCookies(res, nextAccessToken, nextRefreshToken);
      }
      await db.flush();

      return res.json({
        ok: true,
        ...(returnJsonTokens ? { token: nextAccessToken, refreshToken: nextRefreshToken } : {})
      });
    } catch (err) {
      console.error('Refresh error:', err);
      return res.status(500).json({ error: 'Unable to refresh session.' });
    }
  });

  // R2-11: Logout revokes session even when 15m access token has expired (via refresh token cookie/header)
  app.post('/api/auth/logout', optionalAuth, async (req, res) => {
    try {
      let revoked = false;
      if (req.user?.id) {
        await db.bumpTokenVersion(req.user.id);
        await db.revokeAllRefreshTokensForUser(req.user.id);
        revoked = true;
      }
      const rawRefresh =
        (req.headers['x-refresh-token'] && String(req.headers['x-refresh-token']).trim()) ||
        (req.cookies?.[REFRESH_COOKIE_NAME] && String(req.cookies[REFRESH_COOKIE_NAME]).trim()) ||
        '';
      if (rawRefresh && !revoked) {
        await db.revokeRefreshTokenByRaw(rawRefresh);
      }
      await db.flush();
      clearAuthCookies(res);
      return res.json({ ok: true, message: 'Signed out successfully.' });
    } catch (err) {
      console.error('Logout error:', err);
      clearAuthCookies(res);
      return res.status(500).json({ error: 'Error signing out.' });
    }
  });

  // SEC-02 & R2-18: Uniform Forgot Password with async mail dispatch & constant 180ms timing floor
  app.post('/api/auth/forgot-password', otpIpLimiter, otpLimiter, async (req, res) => {
    const startMs = Date.now();
    try {
      const parsed = forgotSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Email or phone number is required.' });
      }
      const contact = parsed.data.contact;
      const user = await db.findUserByContact(contact);
      if (user) {
        const resetCode = generateNumericOtp();
        await db.createResetToken(user.id, contact, resetCode);
        await db.flush();
        // Fire-and-forget out-of-band dispatch so upstream latency never leaks account existence
        dispatchPasswordResetCode({ contact, resetCode }).catch(() => {});
      }

      const elapsed = Date.now() - startMs;
      const floorMs = 180 + crypto.randomInt(0, 60);
      if (elapsed < floorMs) {
        await new Promise((r) => setTimeout(r, floorMs - elapsed));
      }

      return res.json({
        message: 'If an account matches that email or phone number, a 6-digit reset code has been sent.'
      });
    } catch (err) {
      console.error('Forgot password error:', err);
      return res.status(500).json({ error: 'Unable to process password reset request.' });
    }
  });

  // SEC-02: Reset Password with lockout + session revocation
  app.post('/api/auth/reset-password', otpIpLimiter, otpLimiter, async (req, res) => {
    try {
      const parsed = resetSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password reset input.' });
      }
      const { contact, resetCode, newPassword } = parsed.data;

      const check = await db.verifyAndConsumeResetToken(contact, resetCode);
      if (!check.ok) {
        await db.flush();
        return res.status(400).json({
          error: check.locked
            ? 'Too many incorrect attempts. Please request a new reset code.'
            : 'Invalid or expired reset code.'
        });
      }

      const user = await db.findUserById(check.userId);
      if (!user) {
        return res.status(400).json({ error: 'Invalid or expired reset code.' });
      }

      const password_hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
      await db.updateUser(user.id, {
        password_hash,
        token_version: (Number(user.token_version) || 1) + 1
      });
      await db.revokeAllRefreshTokensForUser(user.id);
      await db.flush();

      return res.json({ message: 'Password updated successfully. Please sign in with your new password.' });
    } catch (err) {
      console.error('Reset password error:', err);
      return res.status(500).json({ error: 'Unable to reset password right now.' });
    }
  });

  // SEC-05 & R2-10: In-App Account Deletion with dedicated rate limiting
  app.delete('/api/auth/account', authenticateToken, accountDeleteLimiter, async (req, res) => {
    try {
      const parsed = deleteAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Current password and typing DELETE are required to permanently delete your account.'
        });
      }

      const user = await db.findUserById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'Account not found.' });
      }

      const validPassword = await bcrypt.compare(parsed.data.password, user.password_hash || DUMMY_PASSWORD_HASH);
      if (!validPassword) {
        return res.status(401).json({ error: 'Incorrect password.' });
      }

      await db.deleteUserAccount(user.id);
      await db.flush();
      clearAuthCookies(res);

      return res.json({
        ok: true,
        message: 'Your account and all associated data have been permanently deleted.'
      });
    } catch (err) {
      console.error('Delete account error:', err);
      return res.status(500).json({ error: 'Unable to delete account right now.' });
    }
  });

  // Current User Me
  app.get('/api/auth/me', authenticateToken, asyncRoute(async (req, res) => {
    const user = await db.syncUserStreak(req.user.id, req.query.localDate);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    await db.flush();

    const [stats, completedLessons, verseProgress, friends, customCourses] = await Promise.all([
      db.computeUserStats(user),
      db.getUserCompletedLessons(user.id),
      db.getUserProgress(user.id),
      db.getFriends(user.id),
      db.getUserCustomCourses(user.id)
    ]);
    return res.json({
      ...stats,
      contact: user.contact,
      serverSyncedAt: new Date().toISOString(),
      dailyStudyTime: user.daily_study_time || {},
      completedLessons,
      verseProgress,
      friends,
      customCourses
    });
  }));

  // SEC-03 & R2-17: Strictly Authenticated Device Transfer Code Creation (requires currentPassword re-verification)
  app.post('/api/auth/device-transfer/create', authenticateToken, otpIpLimiter, otpLimiter, async (req, res) => {
    try {
      const user = await db.findUserById(req.user.id);
      if (!user) {
        return res.status(404).json({ error: 'User not found.' });
      }

      const currentPassword = String(req.body?.currentPassword || '');
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to generate a device transfer code.' });
      }
      const validPw = await bcrypt.compare(currentPassword, user.password_hash || DUMMY_PASSWORD_HASH);
      if (!validPw) {
        return res.status(401).json({ error: 'Incorrect password.' });
      }

      // Sync any bounded pending completions/progress/courses before creating transfer code
      await db.syncClientStats(user.id, req.body || {});

      const refreshedRaw = (await db.findUserById(user.id)) || user;
      const code = generateTransferCode(8);
      const ttlMinutes = 10;
      await db.createDeviceTransferCode(refreshedRaw.id, refreshedRaw.username, code, ttlMinutes);
      await db.flush();

      const [computed, completedLessons, verseProgress, friends, customCourses] = await Promise.all([
        db.computeUserStats(refreshedRaw),
        db.getUserCompletedLessons(refreshedRaw.id),
        db.getUserProgress(refreshedRaw.id),
        db.getFriends(refreshedRaw.id),
        db.getUserCustomCourses(refreshedRaw.id)
      ]);
      return res.json({
        message: 'Account synced! Use this single-use code on your other device within 10 minutes.',
        code,
        expiresInMinutes: ttlMinutes,
        user: {
          ...computed,
          contact: refreshedRaw.contact
        },
        dailyStudyTime: refreshedRaw.daily_study_time || {},
        completedLessons,
        verseProgress,
        friends,
        customCourses
      });
    } catch (err) {
      console.error('Device transfer create error:', err);
      return res.status(500).json({ error: 'Could not create transfer code.' });
    }
  });

  // SEC-03: Device Transfer Claim — NO password overwrite capability!
  app.post('/api/auth/device-transfer/claim', otpIpLimiter, otpLimiter, async (req, res) => {
    try {
      const parsed = transferClaimSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Username and transfer code are required.' });
      }
      const { username, code, localDate } = parsed.data;

      const { user, locked } = await db.consumeDeviceTransferCode(username, code);
      if (!user) {
        await db.flush();
        return res.status(401).json({
          error: locked
            ? 'Too many incorrect code attempts. Generate a fresh code on your signed-in device.'
            : 'Invalid or expired transfer code.'
        });
      }

      const syncedUser = (await db.syncUserStreak(user.id, localDate)) || user;
      const { accessToken, refreshToken, isCapacitorClient } = await issueSession(res, req, syncedUser);
      await db.flush();

      const [stats, completedLessons, verseProgress, friends, customCourses] = await Promise.all([
        db.computeUserStats(syncedUser),
        db.getUserCompletedLessons(syncedUser.id),
        db.getUserProgress(syncedUser.id),
        db.getFriends(syncedUser.id),
        db.getUserCustomCourses(syncedUser.id)
      ]);
      return res.json({
        message: `Signed in as ${syncedUser.username}! All your progress has been synced.`,
        ...(isCapacitorClient ? { token: accessToken, refreshToken } : {}),
        user: {
          ...stats,
          contact: syncedUser.contact
        },
        dailyStudyTime: syncedUser.daily_study_time || {},
        completedLessons,
        verseProgress,
        friends,
        customCourses
      });
    } catch (err) {
      console.error('Device transfer claim error:', err);
      return res.status(500).json({ error: 'Could not complete device sign-in.' });
    }
  });

  // SEC-10: Server-Authoritative Cloud Sync
  app.post('/api/auth/sync-stats', authenticateToken, async (req, res) => {
    try {
      const synced = await db.syncClientStats(req.user.id, req.body || {});
      if (!synced) {
        return res.status(404).json({ error: 'User not found.' });
      }
      await db.flush();
      const [rawUser, completedLessons, verseProgress, friends, customCourses] = await Promise.all([
        db.findUserById(req.user.id),
        db.getUserCompletedLessons(req.user.id),
        db.getUserProgress(req.user.id),
        db.getFriends(req.user.id),
        db.getUserCustomCourses(req.user.id)
      ]);
      return res.json({
        message: 'Progress synced to cloud',
        serverSyncedAt: new Date().toISOString(),
        user: {
          ...synced,
          contact: rawUser ? rawUser.contact : ''
        },
        dailyStudyTime: rawUser?.daily_study_time || {},
        completedLessons,
        verseProgress,
        friends,
        customCourses
      });
    } catch (err) {
      console.error('Sync stats error:', err);
      return res.status(500).json({ error: 'Error syncing progress.' });
    }
  });

  // ------------------- STREAK PROTECTION (100 COINS) -------------------

  app.post('/api/streak/repair', authenticateToken, asyncRoute(async (req, res) => {
    const { localDate } = req.body || {};
    const result = await db.repairUserStreak(req.user.id, localDate);
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }
    await db.flush();
    const u = await db.computeUserStats(result.user);
    return res.json({
      message: `Your ${u.streak}-day streak has been restored!`,
      user: u
    });
  }));

  app.post('/api/streak/buy-freeze', authenticateToken, asyncRoute(async (req, res) => {
    const result = await db.buyStreakFreeze(req.user.id);
    if (result.error) {
      return res.status(400).json({ error: result.error });
    }
    await db.flush();
    const u = await db.computeUserStats(result.user);
    return res.json({
      message: 'Streak Freeze equipped! Your streak is protected if you miss a day.',
      user: u
    });
  }));

  app.post('/api/streak/dismiss-lost', authenticateToken, asyncRoute(async (req, res) => {
    const raw = await db.dismissLostStreak(req.user.id);
    if (!raw) return res.status(404).json({ error: 'User not found.' });
    await db.flush();
    const u = await db.computeUserStats(raw);
    return res.json({
      user: {
        ...u,
        lost_streak: 0,
        lost_streak_date: null
      }
    });
  }));

  // ------------------- USER PROFILE, SEARCH, BLOCKING & REPORTS -------------------

  // SEC-17: Authenticated search only, min 2 chars, max 15 results
  app.get('/api/users/search', authenticateToken, asyncRoute(async (req, res) => {
    const query = String(req.query.q || '').trim();
    if (query.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters.' });
    }
    const results = await db.searchUsers(query, req.user.id);
    return res.json(results);
  }));

  // SEC-17: Authenticated profile lookup, excludes blocked users & private fields for non-owners
  app.get('/api/users/profile/:username', authenticateToken, asyncRoute(async (req, res) => {
    const { username } = req.params;
    const foundUser = await db.findUserByUsername(username);
    if (!foundUser) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const isSelf = req.user.id === foundUser.id;
    if (!isSelf && (await db.isBlockedBetween(req.user.id, foundUser.id))) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const user =
      isSelf && req.query.localDate
        ? (await db.syncUserStreak(foundUser.id, req.query.localDate)) || foundUser
        : foundUser;
    if (isSelf && req.query.localDate) {
      await db.flush();
    }

    const [progress, completedLessons, friends, stats] = await Promise.all([
      db.getUserProgress(user.id),
      db.getUserCompletedLessons(user.id),
      db.getFriends(req.user.id),
      isSelf ? db.computeUserStats(user) : db.computePublicUserStats(user)
    ]);
    const totalVersesPracticed = progress.length;
    const masteredVerses = progress.filter((p) => p.times_correct >= 3 && p.needs_review === 0).length;
    const weakVersesCount = progress.filter((p) => p.needs_review === 1).length;
    const isFriend = friends.some((f) => f.username.toLowerCase() === user.username.toLowerCase());

    const badges = [
      { id: 'first-verse', name: 'Scripture Seed', icon: 'Seedling', earned: totalVersesPracticed >= 1, desc: 'Memorized first Bible verse' },
      { id: 'streak-3', name: 'Faithful Witness', icon: 'Flame', earned: user.streak >= 3, desc: '3-Day Daily Memory Streak' },
      { id: 'streak-7', name: 'Unwavering Heart', icon: 'Zap', earned: user.streak >= 7, desc: '7-Day Daily Memory Streak' },
      { id: 'romans-road', name: 'Soulwinner', icon: 'Cross', earned: completedLessons.some((c) => c.lesson_id.startsWith('lesson-1')), desc: 'Completed the Romans Road' },
      { id: 'deity-master', name: 'Defender of the Deity', icon: 'Shield', earned: completedLessons.some((c) => c.lesson_id.startsWith('lesson-5') || c.lesson_id.startsWith('lesson-6') || c.lesson_id.startsWith('lesson-3')), desc: 'Completed Deity of Christ' },
      { id: 'verse-10', name: 'Sword Drill Novice', icon: 'Sword', earned: totalVersesPracticed >= 10, desc: 'Learned 10 or more KJV verses' }
    ];

    return res.json({
      ...stats,
      memberSince: user.created_at,
      totalVersesPracticed,
      masteredVerses,
      weakVersesCount,
      badges,
      isFriend
    });
  }));

  // SEC-09: Block / Unblock Users (Apple Guideline 1.2 & Google Play UGC policy)
  app.get('/api/users/blocked', authenticateToken, asyncRoute(async (req, res) => {
    return res.json(await db.getBlockedUsers(req.user.id));
  }));

  app.post('/api/users/block', authenticateToken, writeSocialLimiter, asyncRoute(async (req, res) => {
    const targetUsername = String(req.body?.username || '').trim();
    if (!targetUsername) {
      return res.status(400).json({ error: 'Username is required.' });
    }
    const target = await db.findUserByUsername(targetUsername);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot block yourself.' });
    }
    await db.blockUser(req.user.id, target.id);
    await db.flush();
    return res.json({ ok: true, message: `${target.username} has been blocked.` });
  }));

  app.delete('/api/users/block/:username', authenticateToken, asyncRoute(async (req, res) => {
    const target = await db.findUserByUsername(req.params.username);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    await db.unblockUser(req.user.id, target.id);
    await db.flush();
    return res.json({ ok: true, message: `${target.username} has been unblocked.` });
  }));

  // SEC-09 & R2-16: Report Content / User with existence validation & 24h moderation email alert
  app.post('/api/reports', authenticateToken, writeSocialLimiter, asyncRoute(async (req, res) => {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid report.' });
    }
    const { targetType, targetId, reason, details } = parsed.data;
    const outcome = await db.reportContent(req.user.id, targetType, targetId, reason, details || '');
    if (outcome.notFound) {
      return res.status(404).json({ error: outcome.error });
    }
    await db.flush();
    dispatchModerationAlert({
      targetType,
      targetId,
      reason,
      details: details || '',
      reporterUsername: req.user.username
    }).catch(() => {});
    return res.status(201).json({
      ok: true,
      message: 'Thank you. Your report has been received for review within 24 hours.',
      autoHidden: outcome.autoHidden
    });
  }));

  // R2-16: Admin Moderation & User Management Endpoints (gated by constant-time X-Admin-Token + adminLimiter)
  const adminEmailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function authenticateAdmin(req, res, next) {
    const expected = (process.env.ADMIN_MODERATION_TOKEN || '').trim();
    const provided = String(req.headers['x-admin-token'] || '').trim();
    if (!expected || !timingSafeUtf8Equal(provided, expected)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    return next();
  }

  app.get('/api/admin/health', adminLimiter, authenticateAdmin, asyncRoute(async (_req, res) => {
    const users = await db.adminListUsers('');
    return res.json({
      ok: true,
      usersCount: users.length,
      emailConfigured: Boolean((process.env.RESEND_API_KEY || '').trim()),
      storage: db.getStorageInfo(),
      serverTime: new Date().toISOString()
    });
  }));

  app.get('/api/admin/users', adminLimiter, authenticateAdmin, asyncRoute(async (req, res) => {
    const query = String(req.query.q || '').trim().slice(0, 100);
    const users = await db.adminListUsers(query);
    return res.json({
      users,
      total: users.length,
      emailConfigured: Boolean((process.env.RESEND_API_KEY || '').trim())
    });
  }));

  app.patch('/api/admin/users/:id/email', adminLimiter, authenticateAdmin, asyncRoute(async (req, res) => {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Valid numeric user ID is required.' });
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || email.length > 120 || !adminEmailRegex.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    const result = await db.adminUpdateUserEmail(userId, email);
    if (result.notFound) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (result.conflict) {
      return res.status(409).json({ error: result.error || 'That email address is already linked to another account.' });
    }
    await db.flush();
    console.log(`[ADMIN AUDIT] Updated email for user #${userId} (${result.user.username})`);
    return res.json({ ok: true, user: result.user });
  }));

  app.post('/api/admin/users/:id/reset-password', adminLimiter, authenticateAdmin, asyncRoute(async (req, res) => {
    const userId = Number(req.params.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Valid numeric user ID is required.' });
    }
    const delivery = String(req.body?.delivery || 'auto').trim().toLowerCase();
    if (!['auto', 'email', 'code'].includes(delivery)) {
      return res.status(400).json({ error: 'Delivery must be auto, email, or code.' });
    }

    let user = await db.findUserById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const optionalEmail = String(req.body?.email || '').trim().toLowerCase();
    if (optionalEmail) {
      if (optionalEmail.length > 120 || !adminEmailRegex.test(optionalEmail)) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }
      const updated = await db.adminUpdateUserEmail(userId, optionalEmail);
      if (updated.conflict) {
        return res.status(409).json({ error: updated.error || 'That email address is already linked to another account.' });
      }
      user = await db.findUserById(userId);
    }

    const targetContact = String(user?.contact || '').trim();
    if (!targetContact || !adminEmailRegex.test(targetContact)) {
      return res.status(400).json({
        error: 'This account does not have a valid email address yet. Add an email address first.'
      });
    }

    const resetCode = generateNumericOtp();
    await db.createResetToken(user.id, targetContact, resetCode);
    await db.bumpTokenVersion(user.id);
    await db.revokeAllRefreshTokensForUser(user.id);
    await db.flush();

    let emailed = false;
    const emailConfigured = Boolean((process.env.RESEND_API_KEY || '').trim());
    if (delivery !== 'code' && emailConfigured) {
      const dispatch = await dispatchPasswordResetCode({ contact: targetContact, resetCode });
      emailed = Boolean(dispatch?.delivered);
    }

    console.log(`[ADMIN AUDIT] Password reset initiated for user #${user.id} (${user.username}) delivery=${delivery} emailed=${emailed}`);

    if (delivery === 'email' && !emailed) {
      return res.status(503).json({
        error: emailConfigured
          ? 'Resend email delivery failed. Try "One-Time Code" instead.'
          : 'RESEND_API_KEY is not configured on Render yet. Use "One-Time Code" instead.'
      });
    }

    return res.json({
      ok: true,
      userId: user.id,
      username: user.username,
      contact: targetContact,
      emailed,
      sessionsRevoked: true,
      expiresInMinutes: 15,
      ...(delivery === 'code' || !emailed ? { resetCode } : {}),
      message: emailed
        ? `Reset email sent to ${targetContact} (valid 15 min) and old sessions signed out.`
        : 'Generated a 15-minute one-time reset code and signed out old sessions.'
    });
  }));

  app.get('/api/admin/moderation/queue', adminLimiter, authenticateAdmin, asyncRoute(async (_req, res) => {
    return res.json(await db.adminGetModerationQueue());
  }));

  app.patch('/api/admin/moderation/responses/:id', adminLimiter, authenticateAdmin, asyncRoute(async (req, res) => {
    const status = String(req.body?.status || '').trim();
    if (!['approved', 'rejected', 'hidden'].includes(status)) {
      return res.status(400).json({ error: 'Status must be approved, rejected, or hidden.' });
    }
    const updated = await db.adminSetResponseStatus(req.params.id, status);
    if (!updated) return res.status(404).json({ error: 'Submission not found.' });
    await db.flush();
    return res.json({ ok: true, submission: updated });
  }));

  // ------------------- FRIENDS & HEAD-TO-HEAD (SEC-04) -------------------

  app.post('/api/friends/add', authenticateToken, writeSocialLimiter, asyncRoute(async (req, res) => {
    const friendUsername = String(req.body?.friendUsername || '').trim();
    if (!friendUsername) {
      return res.status(400).json({ error: 'Username is required.' });
    }

    const targetUser = await db.findUserByUsername(friendUsername);
    if (!targetUser) {
      return res.status(404).json({ error: 'User does not exist.' });
    }
    if (targetUser.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot add yourself as a friend.' });
    }

    const result = await db.addFriend(req.user.id, targetUser.id);
    if (result.blocked) {
      return res.status(403).json({ error: 'Cannot add this user as a friend.' });
    }
    if (result.alreadyFriends) {
      return res.status(400).json({ error: 'Friend already added.' });
    }
    await db.flush();

    return res.json({
      message: `Successfully added ${targetUser.username} as a friend!`,
      friend: await db.computePublicUserStats(targetUser)
    });
  }));

  app.get('/api/friends', authenticateToken, asyncRoute(async (req, res) => {
    return res.json(await db.getFriends(req.user.id));
  }));

  app.get('/api/friends/leaderboard', authenticateToken, asyncRoute(async (req, res) => {
    return res.json(await db.getFriendsLeaderboard(req.user.id));
  }));

  // Strictly authenticated 1v1 Challenge endpoints (SEC-04)
  app.post('/api/challenges/create', authenticateToken, writeSocialLimiter, asyncRoute(async (req, res) => {
    const parsed = challengeCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Opponent username is required.' });
    }

    const oppName = parsed.data.opponentUsername;
    const opponent = await db.findUserByUsername(oppName);
    if (!opponent) {
      return res.status(404).json({ error: 'Opponent user not found.' });
    }
    if (opponent.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot challenge yourself.' });
    }

    const categoryId = (parsed.data.category || 'soulwinning').trim();
    const selectedJourney = ALL_JOURNEYS.find((j) => j.id === categoryId) || SOULWINNING_JOURNEY;

    const candidateVerses =
      selectedJourney.id === 'soulwinning'
        ? ALL_CORE_VERSES
        : selectedJourney.units.flatMap((u) => (u.lessons || []).flatMap((l) => l.verses || []));

    const uniquePool = [];
    const seenIds = new Set();
    for (const v of candidateVerses) {
      if (v && v.id && !seenIds.has(v.id)) {
        seenIds.add(v.id);
        uniquePool.push(v);
      }
    }

    const shuffled = cryptoShuffle(uniquePool.length >= 2 ? uniquePool : ALL_VERSES);
    const selectedVerses = shuffled.slice(0, 2);

    const created = await db.createChallenge(
      req.user.id,
      opponent.id,
      req.user.username,
      opponent.username,
      JSON.stringify(selectedVerses),
      selectedJourney.shortName || selectedJourney.title
    );
    if (created.error) {
      return res.status(403).json({ error: created.error });
    }
    await db.flush();

    return res.status(201).json({
      message: `Challenge sent to ${opponent.username} in ${selectedJourney.shortName || selectedJourney.title}!`,
      challenge: {
        ...created.challenge,
        challenger_username: req.user.username,
        opponent_username: opponent.username,
        category_title: selectedJourney.shortName || selectedJourney.title,
        verses: selectedVerses
      }
    });
  }));

  app.get('/api/challenges', authenticateToken, asyncRoute(async (req, res) => {
    return res.json(await db.getUserChallenges(req.user.id));
  }));

  app.post('/api/challenges/:id/respond', authenticateToken, asyncRoute(async (req, res) => {
    const challengeId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(challengeId)) {
      return res.status(400).json({ error: 'Invalid challenge ID.' });
    }
    const parsed = challengeRespondSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Action must be accept or decline.' });
    }

    const result = await db.respondToChallenge(challengeId, req.user.id, parsed.data.action);
    if (result.error) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    await db.flush();

    return res.json({ message: `Challenge ${parsed.data.action}ed!`, challenge: result.challenge });
  }));

  app.post('/api/challenges/:id/complete', authenticateToken, asyncRoute(async (req, res) => {
    const challengeId = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(challengeId)) {
      return res.status(400).json({ error: 'Invalid challenge ID.' });
    }
    const parsed = challengeCompleteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Valid numeric score (0–100) is required.' });
    }

    const { score, timeSeconds, localDate } = parsed.data;
    const updated = await db.updateChallengeScore(challengeId, req.user.id, score, timeSeconds, localDate);
    if (updated.error) {
      return res.status(updated.status || 400).json({ error: updated.error });
    }
    await db.flush();

    return res.json({ message: 'Score recorded!', challenge: updated.challenge, user: updated.user });
  }));

  // ------------------- CURRICULUM, LESSONS, & PROGRESS -------------------

  app.get('/api/journeys', optionalAuth, (_req, res) => {
    const journeysList = ALL_JOURNEYS.map((j) => ({
      id: j.id,
      title: j.title,
      shortName: j.shortName,
      category: j.category,
      description: j.description,
      icon: j.icon,
      totalUnits: j.totalUnits || (j.units ? j.units.length : 0)
    }));
    return res.json(journeysList);
  });

  app.get('/api/curriculum', optionalAuth, asyncRoute(async (req, res) => {
    const journeyId = String(req.query.journeyId || 'soulwinning').trim();
    const journey = ALL_JOURNEYS.find((j) => j.id === journeyId) || SOULWINNING_JOURNEY;
    const targetUnits = journey.units || [];

    const completedMap = new Map();
    let userProgress = [];

    if (req.user) {
      const [completed, prog] = await Promise.all([
        db.getUserCompletedLessons(req.user.id),
        db.getUserProgress(req.user.id)
      ]);
      for (const c of completed) {
        const prev = completedMap.get(c.lesson_id);
        const isRowPassed = c.passed !== false;
        const isRowMercy = !!c.passed_by_attempts;
        if (!prev) {
          completedMap.set(c.lesson_id, {
            isCompleted: isRowPassed,
            passedByAttempts: isRowMercy,
            score: typeof c.score === 'number' ? c.score : null
          });
        } else {
          completedMap.set(c.lesson_id, {
            isCompleted: prev.isCompleted || isRowPassed,
            passedByAttempts: prev.passedByAttempts || isRowMercy,
            score: Math.max(prev.score ?? 0, typeof c.score === 'number' ? c.score : 0)
          });
        }
      }
      userProgress = prog;
    }

    const curriculumWithStatus = targetUnits.map((unit) => ({
      ...unit,
      lessons: (unit.lessons || []).map((lesson) => {
        const rec = completedMap.get(lesson.id);
        const isCompleted = !!(rec && (rec.isCompleted || rec.passedByAttempts));
        return {
          ...lesson,
          isCompleted,
          passedByAttempts: !!(rec && rec.passedByAttempts),
          score: rec ? rec.score : null,
          verses: (lesson.verses || []).map((verse) => {
            const p = userProgress.find((item) => item.verse_id === verse.id);
            return {
              ...verse,
              daysLearned: p ? p.days_learned : 0,
              timesCorrect: p ? p.times_correct : 0,
              timesIncorrect: p ? p.times_incorrect : 0,
              needsReview: p ? p.needs_review === 1 : false
            };
          })
        };
      })
    }));

    return res.json({
      journey: {
        id: journey.id,
        title: journey.title,
        shortName: journey.shortName,
        category: journey.category,
        description: journey.description,
        icon: journey.icon
      },
      units: curriculumWithStatus
    });
  }));

  app.post('/api/lessons/complete', authenticateToken, asyncRoute(async (req, res) => {
    const parsed = lessonCompleteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Lesson ID and score are required.' });
    }
    const {
      lessonId,
      score,
      verseResults,
      localDate,
      elapsedSeconds,
      isPassed,
      clientEventId
    } = parsed.data;

    // R3-05: Ignore client-asserted isSectionFinal / isUnitCompletion / passedByAttempts;
    // server derives section final & review status strictly from curriculum/custom_courses.
    const result = await db.recordCompletedLesson(req.user.id, lessonId, score, localDate, {
      elapsedSeconds,
      isPassed: isPassed !== false,
      clientEventId
    });

    if (result?.invalidLesson) {
      return res.status(400).json({ error: result.error || 'Invalid or unauthorized lesson ID.' });
    }

    if (!result.duplicate && Array.isArray(verseResults)) {
      for (const vr of verseResults) {
        await db.recordVerseResult(req.user.id, vr.verseId, vr.isCorrect, localDate);
      }
    }
    await db.flush();

    return res.json({
      message: result.duplicate
        ? 'Lesson already recorded.'
        : 'Lesson completed successfully! XP and Coins awarded.',
      duplicate: !!result.duplicate,
      reward: result.reward,
      xpBefore: result.xpBefore,
      xpAfter: result.xpAfter,
      coinsBefore: result.coinsBefore,
      coinsAfter: result.coinsAfter,
      user: result.user
    });
  }));

  app.post('/api/lessons/pass-by-attempts', authenticateToken, asyncRoute(async (req, res) => {
    const lessonId = String(req.body?.lessonId || '').trim();
    const score = Number(req.body?.score || 0);
    const localDate = req.body?.localDate;
    if (!lessonId) {
      return res.status(400).json({ error: 'Lesson ID is required.' });
    }
    const result = await db.passUnitExamByAttempts(req.user.id, lessonId, score, localDate);
    if (result?.forbidden) {
      return res.status(403).json({ error: result.error || 'Unit exam cannot be passed by attempts yet.' });
    }
    await db.flush();
    return res.json({ message: 'Unit exam marked as passed so you can advance.', user: result?.user || null });
  }));

  app.post('/api/progress/verse-result', authenticateToken, asyncRoute(async (req, res) => {
    const verseId = String(req.body?.verseId || '').trim();
    if (!verseId) {
      return res.status(400).json({ error: 'Verse ID is required.' });
    }
    const record = await db.recordVerseResult(req.user.id, verseId, !!req.body?.isCorrect, req.body?.localDate);
    if (record?.invalidVerse || record?.limitReached) {
      return res.status(400).json({ error: record.error || 'Invalid verse progress update.' });
    }
    await db.flush();
    return res.json({ message: 'Verse progress updated', record });
  }));

  app.get('/api/progress/review-deck', authenticateToken, asyncRoute(async (req, res) => {
    const [progress, allCustomCourses] = await Promise.all([
      db.getUserProgress(req.user.id),
      db.getUserCustomCourses(req.user.id)
    ]);
    const weakProgress = progress.filter((p) => p.needs_review === 1);
    const weakVerseIds = new Set(weakProgress.map((p) => p.verse_id));

    const customCourseVerses = allCustomCourses
      .filter((c) => !c.deletedAt)
      .flatMap((c) => [...(c.selectedVerses || []), ...(c.hardVerses || []), ...(c.learnedVerses || [])]);

    const verseLookup = new Map();
    for (const v of ALL_VERSES) {
      if (v?.id && !verseLookup.has(v.id)) verseLookup.set(v.id, v);
    }
    for (const v of customCourseVerses) {
      if (v?.id && !verseLookup.has(v.id)) verseLookup.set(v.id, v);
    }

    const weakVerses = [];
    for (const vid of weakVerseIds) {
      const v = verseLookup.get(vid);
      if (!v) continue;
      const p = weakProgress.find((item) => item.verse_id === vid);
      weakVerses.push({
        ...v,
        timesCorrect: p ? p.times_correct : 0,
        timesIncorrect: p ? p.times_incorrect : 0,
        daysLearned: p ? p.days_learned : 1
      });
    }

    return res.json({
      weakVerses,
      totalCount: weakVerses.length
    });
  }));

  // ------------------- "WHAT'S YOUR RESPONSE?" & MODERATED COMMUNITY VERSES (SEC-09) -------------------

  app.get('/api/responses/questions', optionalAuth, asyncRoute(async (req, res) => {
    const viewerId = req.user ? req.user.id : null;
    const questions = await Promise.all(
      RESPONSE_QUESTIONS.map(async (q) => ({
        ...q,
        communitySubmissions: await db.getSubmittedResponses(q.id, viewerId)
      }))
    );
    return res.json(questions);
  }));

  app.post('/api/responses/submit', authenticateToken, writeSocialLimiter, asyncRoute(async (req, res) => {
    const { questionId, verseReference, verseText, explanation } = req.body || {};
    if (!questionId || !RESPONSE_QUESTIONS.some((q) => q.id === questionId)) {
      return res.status(400).json({ error: 'A valid question ID is required.' });
    }

    const validation = validateVerseSubmission({ verseReference, verseText, explanation });
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }

    const outcome = await db.submitResponse(
      req.user.id,
      questionId,
      validation.verseReference,
      validation.verseText,
      validation.explanation
    );
    if (outcome.error) {
      return res.status(429).json({ error: outcome.error });
    }
    const { submission, rewarded } = outcome;
    await db.flush();

    return res.status(201).json({
      message:
        'Scripture submitted for community review! You will receive +30 XP & +10 Coins once approved by a moderator.',
      submission,
      rewarded: false
    });
  }));

  // ------------------- POCKET WITNESS -------------------

  app.get('/api/pocket-witness', (_req, res) => {
    const categories = {};
    for (const v of ALL_VERSES) {
      if (!categories[v.topic]) categories[v.topic] = [];
      categories[v.topic].push(v);
    }
    return res.json(Object.entries(categories).map(([topic, verses]) => ({ topic, verses })));
  });

  // Sanitized JSON error handler (prevents stack trace leakage & surfaces DB outages as 503)
  app.use((err, _req, res, next) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload is too large.' });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    const pgConnErrors = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', '57P01', '57P02', '57P03', '08000', '08003', '08006']);
    if (err.code && pgConnErrors.has(String(err.code))) {
      console.error('[DB OUTAGE]', err.code, err.message);
      return res.status(503).json({ error: 'Database temporarily unavailable. Please try again.' });
    }
    console.error('[API ERROR]', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  });

  // SPA fallback
  app.get('*', (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });

  return app;
}

// Start server when executed directly
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  const PORT = process.env.PORT || 4000;
  assertSecretsReady();
  db.init()
    .then(async () => {
      await db.ensureReviewerDemoAccounts();
      const app = createApp();
      const storage = db.getStorageInfo();
      app.listen(PORT, () => {
        console.log(`=======================================================`);
        console.log(`  Hid In — KJV Scripture Memory API Running on port ${PORT}`);
        console.log(`  Storage Mode: ${storage.mode}`);
        console.log(`=======================================================`);
      });
    })
    .catch((err) => {
      console.error('Fatal startup error:', err.message);
      process.exit(1);
    });
}
