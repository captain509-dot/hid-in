import crypto from 'crypto';
import jwt from 'jsonwebtoken';

const IS_PROD = process.env.NODE_ENV === 'production';

// Fail-fast secret validation in production; random ephemeral secret in local dev.
// ZERO hardcoded fallback secrets anywhere in the codebase (SEC-01, R2-15).
let cachedJwtSecret = null;
let cachedOtpSecret = null;

export function getJwtSecret() {
  if (cachedJwtSecret) return cachedJwtSecret;
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (IS_PROD) {
    if (!envSecret || Buffer.byteLength(envSecret, 'utf8') < 32) {
      throw new Error(
        'FATAL: JWT_SECRET environment variable must be set and at least 32 bytes in production.'
      );
    }
    cachedJwtSecret = envSecret;
    return cachedJwtSecret;
  }
  cachedJwtSecret =
    envSecret && Buffer.byteLength(envSecret, 'utf8') >= 16
      ? envSecret
      : crypto.randomBytes(48).toString('base64url');
  return cachedJwtSecret;
}

export function getOtpHmacSecret() {
  if (cachedOtpSecret) return cachedOtpSecret;
  const envSecret = (process.env.OTP_HMAC_SECRET || '').trim();
  if (IS_PROD) {
    if (!envSecret || Buffer.byteLength(envSecret, 'utf8') < 32) {
      throw new Error(
        'FATAL: OTP_HMAC_SECRET environment variable must be set and at least 32 bytes in production.'
      );
    }
    cachedOtpSecret = envSecret;
    return cachedOtpSecret;
  }
  if (envSecret && Buffer.byteLength(envSecret, 'utf8') >= 16) {
    cachedOtpSecret = envSecret;
    return cachedOtpSecret;
  }
  // Dev-only HKDF derivation so dev tests run without extra env boilerplate
  cachedOtpSecret = Buffer.from(
    crypto.hkdfSync('sha256', Buffer.from(getJwtSecret(), 'utf8'), Buffer.from('hid-in-dev-salt'), Buffer.from('otp-hmac-v2'), 32)
  ).toString('hex');
  return cachedOtpSecret;
}

export function assertSecretsReady() {
  getJwtSecret();
  getOtpHmacSecret();
}

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const ACCESS_COOKIE_NAME = 'hidin_access';
export const REFRESH_COOKIE_NAME = 'hidin_refresh';
export const DELETE_CSRF_COOKIE_NAME = 'hidin_del_csrf';

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      usr: user.username,
      ver: Number(user.token_version || 1),
      typ: 'access'
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      issuer: 'hid-in-api',
      audience: 'hid-in-client'
    }
  );
}

export function verifyAccessToken(token) {
  const decoded = jwt.verify(token, getJwtSecret(), {
    algorithms: ['HS256'],
    issuer: 'hid-in-api',
    audience: 'hid-in-client'
  });
  if (!decoded || decoded.typ !== 'access' || !decoded.sub || !decoded.usr) {
    throw new Error('Invalid access token claims');
  }
  return decoded;
}

export function generateRefreshToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateTokenFamilyId() {
  return crypto.randomUUID();
}

export function hashOpaqueToken(rawToken) {
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(String(rawToken || ''))
    .digest('hex');
}

export function generateNumericOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

const TRANSFER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateTransferCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += TRANSFER_ALPHABET[bytes[i] % TRANSFER_ALPHABET.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

export function hmacScopedCode(scope, identifier, code) {
  const normalizedId = String(identifier || '').trim().toLowerCase();
  const normalizedCode = String(code || '').replace(/[\s-]+/g, '').trim().toUpperCase();
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${scope}:${normalizedId}:${normalizedCode}`)
    .digest('hex');
}

// R2-03: HMAC-signed double-submit CSRF token for GET/POST /delete-account
export function generateDeleteCsrfToken() {
  const nonce = crypto.randomBytes(24).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`delete-csrf:${nonce}`)
    .digest('hex');
  return `${nonce}.${sig}`;
}

export function verifyDeleteCsrfToken(bodyToken, cookieToken) {
  if (!bodyToken || !cookieToken || typeof bodyToken !== 'string' || typeof cookieToken !== 'string') {
    return false;
  }
  const partsA = bodyToken.split('.');
  const partsB = cookieToken.split('.');
  if (partsA.length !== 2 || partsB.length !== 2) return false;
  const [nonce, sig] = partsA;
  const expectedSig = crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`delete-csrf:${nonce}`)
    .digest('hex');
  return (
    timingSafeHexEqual(sig, expectedSig) &&
    timingSafeHexEqual(partsB[1], expectedSig) &&
    nonce === partsB[0]
  );
}

export function timingSafeHexEqual(hexA, hexB) {
  if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
  if (hexA.length !== hexB.length || hexA.length === 0) return false;
  try {
    const a = Buffer.from(hexA, 'hex');
    const b = Buffer.from(hexB, 'hex');
    if (a.length !== b.length || a.length === 0) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function timingSafeUtf8Equal(strA, strB) {
  if (typeof strA !== 'string' || typeof strB !== 'string' || !strA || !strB) return false;
  const a = Buffer.from(strA, 'utf8');
  const b = Buffer.from(strB, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function setAuthCookies(res, accessToken, refreshToken) {
  const baseOpts = {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: 'lax',
    path: '/api'
  };
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...baseOpts,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000
  });
  if (refreshToken) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...baseOpts,
      maxAge: REFRESH_TOKEN_TTL_MS
    });
  }
}

export function clearAuthCookies(res) {
  const baseOpts = {
    httpOnly: true,
    secure: IS_PROD,
    sameSite: 'lax',
    path: '/api'
  };
  res.clearCookie(ACCESS_COOKIE_NAME, baseOpts);
  res.clearCookie(REFRESH_COOKIE_NAME, baseOpts);
}
