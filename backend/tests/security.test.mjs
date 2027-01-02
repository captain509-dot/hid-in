import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { db, normalizeContact, resolveAuthorizedLessonFromCourses, isAuthorizedVerseFromCourses, isValidUuid } from '../db.js';
import { createApp } from '../server.js';
import { applyMigrationsAndCutover, createPgStore } from '../pgStore.js';
import { containsProfanityOrSpam, validateVerseSubmission } from '../utils/moderation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

let server;
let baseUrl;

async function req(endpoint, { method = 'GET', body, headers = {}, cookie = '' } = {}) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      'X-Requested-With': 'HidInApp',
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  return { status: res.status, headers: res.headers, json, text, setCookies };
}

function cookieHeaderFrom(setCookies) {
  return setCookies.map((c) => c.split(';')[0]).join('; ');
}

test.before(async () => {
  await db.init({ memoryOnly: true });
  const app = createApp({ disableRateLimits: true });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('QA-SEC-08 & QA-SEC-10: Security headers present, X-Powered-By absent, minimal /api/health', async () => {
  const res = await req('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { ok: true });
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.ok(res.headers.get('content-security-policy'));
  assert.ok(res.headers.get('strict-transport-security'));

  // Evil CORS origin must not be reflected
  const evilCors = await req('/api/health', { headers: { Origin: 'https://evil-attacker.example' } });
  assert.equal(evilCors.headers.get('access-control-allow-origin'), null);

  // Oversized JSON payload rejected with 413
  const big = 'A'.repeat(130 * 1024);
  const bigRes = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'x', password: big })
  });
  assert.equal(bigRes.status, 413);
});

test('QA-SEC-01 & QA-SEC-02 & QA-SEC-03: Register, minimal HS256 JWT, cookie auth, refresh rotation, logout revocation', async () => {
  // Rejects <8 char or >72 byte password
  const shortPw = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'shortuser', contact: 'short@example.com', password: '1234567' }
  });
  assert.equal(shortPw.status, 400);

  const longPw = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'longuser', contact: 'long@example.com', password: 'A'.repeat(80) }
  });
  assert.equal(longPw.status, 400);

  // Register via Capacitor native header -> gets minimal access + refresh token
  const reg = await req('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'alice_kjv', contact: 'alice@example.com', password: 'StrongPassword!2026' }
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.json.token);
  assert.ok(reg.json.refreshToken);

  const decoded = jwt.decode(reg.json.token);
  assert.equal(decoded.usr, 'alice_kjv');
  assert.equal(decoded.typ, 'access');
  assert.equal(decoded.ph, undefined, 'JWT must NEVER contain password hash');
  assert.equal(decoded.contact, undefined, 'JWT must NEVER contain contact PII');
  assert.ok(decoded.exp - decoded.iat <= 900, 'Access token TTL must be <= 15 minutes');

  // Forged token using legacy hardcoded secret must be rejected
  const forged = jwt.sign(
    { sub: '1', usr: 'alice_kjv', ver: 1, typ: 'access' },
    'sword-of-the-spirit-kjv-2026-secret-key',
    { algorithm: 'HS256', issuer: 'hid-in-api', audience: 'hid-in-client' }
  );
  const forgedRes = await req('/api/auth/me', { headers: { Authorization: `Bearer ${forged}` } });
  assert.equal(forgedRes.status, 401);

  // Rotating refresh token works once; replaying old refresh token revokes family
  const firstRefresh = reg.json.refreshToken;
  const rot1 = await req('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor', 'X-Refresh-Token': firstRefresh }
  });
  assert.equal(rot1.status, 200);
  assert.ok(rot1.json.token);
  assert.notEqual(rot1.json.refreshToken, firstRefresh);

  // Replay of already-used refresh token must fail AND revoke session
  const replay = await req('/api/auth/refresh', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor', 'X-Refresh-Token': firstRefresh }
  });
  assert.equal(replay.status, 401);

  // Previously issued rotated access token must now be revoked (token_version bumped!)
  const afterReplay = await req('/api/auth/me', {
    headers: { Authorization: `Bearer ${rot1.json.token}` }
  });
  assert.equal(afterReplay.status, 401);

  // Web login issues HttpOnly cookies and NO token in JSON body
  const webLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'alice_kjv', password: 'StrongPassword!2026' }
  });
  assert.equal(webLogin.status, 200);
  assert.equal(webLogin.json.token, undefined, 'Web login should rely on HttpOnly cookies');
  assert.ok(webLogin.setCookies.some((c) => c.includes('hidin_access=') && c.includes('HttpOnly')));
  const cookie = cookieHeaderFrom(webLogin.setCookies);

  // Cookie-authenticated mutation without X-Requested-With CSRF header must return 403
  const noCsrf = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: '{}'
  });
  assert.equal(noCsrf.status, 403);

  // Valid logout revokes session
  const logoutRes = await req('/api/auth/logout', { method: 'POST', cookie, body: {} });
  assert.equal(logoutRes.status, 200);
  const afterLogout = await req('/api/auth/me', { cookie });
  assert.equal(afterLogout.status, 401);
});

test('QA-SEC-04 & QA-SEC-05: Forgot password never leaks resetCode & locks out; device transfer requires auth & forbids password overwrite', async () => {
  // Uniform 200 for existing and non-existing contacts, never returning resetCode
  const f1 = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { contact: 'alice@example.com' }
  });
  const f2 = await req('/api/auth/forgot-password', {
    method: 'POST',
    body: { contact: 'does-not-exist@example.com' }
  });
  assert.equal(f1.status, 200);
  assert.equal(f2.status, 200);
  assert.equal(f1.json.resetCode, undefined);
  assert.equal(f2.json.resetCode, undefined);
  assert.equal(f1.json.message, f2.json.message);

  // 5 wrong reset attempts trigger lockout
  let lockedMsg = '';
  for (let i = 0; i < 5; i++) {
    const attempt = await req('/api/auth/reset-password', {
      method: 'POST',
      body: { contact: 'alice@example.com', resetCode: '000000', newPassword: 'NewStrongPassword!2026' }
    });
    assert.equal(attempt.status, 400);
    lockedMsg = attempt.json.error;
  }
  assert.match(lockedMsg, /Too many incorrect attempts/i);

  // Unauthenticated device-transfer/create MUST return 401
  const unauthCreate = await req('/api/auth/device-transfer/create', {
    method: 'POST',
    body: { username: 'alice_kjv' }
  });
  assert.equal(unauthCreate.status, 401);

  // Authenticated transfer creation + claim works and ignores any newPassword attempt
  const login = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'alice_kjv', password: 'StrongPassword!2026' }
  });
  const token = login.json.token;

  const created = await req('/api/auth/device-transfer/create', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: { currentPassword: 'StrongPassword!2026' }
  });
  assert.equal(created.status, 200);
  assert.ok(created.json.code && created.json.code.length >= 8);

  // R2-17: Device transfer create rejects missing/wrong currentPassword
  const badPwTransfer = await req('/api/auth/device-transfer/create', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: { currentPassword: 'WrongPassword!1' }
  });
  assert.equal(badPwTransfer.status, 401);

  const claimed = await req('/api/auth/device-transfer/claim', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'alice_kjv', code: created.json.code, newPassword: 'HackedPassword!999' }
  });
  assert.equal(claimed.status, 200);

  // Original password must still work; attacker's newPassword must fail
  const hackedLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'alice_kjv', password: 'HackedPassword!999' }
  });
  assert.equal(hackedLogin.status, 401);
});

test('QA-SEC-06, QA-SEC-07, QA-SEC-10, QA-SEC-13: Challenges authZ/BOLA, server-authoritative sync, UGC moderation, Report/Block, Account Deletion', async () => {
  // Register Bob and Mallory
  const bobReg = await req('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'bob_kjv', contact: 'bob@example.com', password: 'BobPassword!2026' }
  });
  const malloryReg = await req('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'mallory_kjv', contact: 'mallory@example.com', password: 'MalloryPassword!2026' }
  });
  const aliceLogin = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'alice_kjv', password: 'StrongPassword!2026' }
  });

  const aliceTok = aliceLogin.json.token;
  const bobTok = bobReg.json.token;
  const malloryTok = malloryReg.json.token;

  // Unauthenticated challenge & user search must return 401
  assert.equal((await req('/api/challenges')).status, 401);
  assert.equal((await req('/api/users/search?q=bob')).status, 401);
  assert.equal((await req('/api/users/profile/bob_kjv')).status, 401);

  // Short search query (<2 chars) rejected
  assert.equal(
    (await req('/api/users/search?q=a', { headers: { Authorization: `Bearer ${aliceTok}` } })).status,
    400
  );

  // Public profile for non-owner strips coins & contact
  const bobProf = await req('/api/users/profile/bob_kjv', {
    headers: { Authorization: `Bearer ${aliceTok}` }
  });
  assert.equal(bobProf.status, 200);
  assert.equal(bobProf.json.coins, undefined);
  assert.equal(bobProf.json.contact, undefined);
  assert.equal(bobProf.json.id, undefined);

  // Alice challenges Bob
  const chRes = await req('/api/challenges/create', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: { opponentUsername: 'bob_kjv', category: 'soulwinning' }
  });
  assert.equal(chRes.status, 201);
  const chId = chRes.json.challenge.id;

  // Mallory cannot accept or submit score for Alice vs Bob (403)
  assert.equal(
    (await req(`/api/challenges/${chId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${malloryTok}` },
      body: { action: 'accept' }
    })).status,
    403
  );
  assert.equal(
    (await req(`/api/challenges/${chId}/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${malloryTok}` },
      body: { score: 100, timeSeconds: 10 }
    })).status,
    403
  );

  // Bob accepts, submitting < 3s returns 400 (R3-05), after >= 3s succeeds once, duplicate returns 409
  assert.equal(
    (await req(`/api/challenges/${chId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobTok}` },
      body: { action: 'accept' }
    })).status,
    200
  );
  const tooFastDuel = await req(`/api/challenges/${chId}/complete`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobTok}` },
    body: { score: 95, timeSeconds: 20 }
  });
  assert.equal(tooFastDuel.status, 400, 'Duel score submitted < 3s after acceptance must return 400');

  await new Promise((r) => setTimeout(r, 3100));

  assert.equal(
    (await req(`/api/challenges/${chId}/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobTok}` },
      body: { score: 95, timeSeconds: 20 }
    })).status,
    200
  );
  assert.equal(
    (await req(`/api/challenges/${chId}/complete`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobTok}` },
      body: { score: 100, timeSeconds: 5 }
    })).status,
    409
  );

  // Server-authoritative sync ignores forged xp/coins/duel_wins & clamps future localDate
  const forgedSync = await req('/api/auth/sync-stats', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: {
      localDate: '2035-01-01',
      stats: { xp: 999999, coins: 999999, duel_wins: 999 }
    }
  });
  assert.equal(forgedSync.status, 200);
  assert.ok(forgedSync.json.user.xp < 500, 'Forged XP must be ignored');
  assert.ok(forgedSync.json.user.coins < 500, 'Forged Coins must be ignored');

  // Duplicate lesson completion with same UUID clientEventId does not double-award XP
  const evtUuid1 = crypto.randomUUID();
  const c1 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 60, clientEventId: evtUuid1 }
  });
  assert.equal(c1.status, 200);
  const xpAfterFirst = c1.json.xpAfter;
  const c2 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 60, clientEventId: evtUuid1 }
  });
  assert.equal(c2.status, 200);
  assert.equal(c2.json.duplicate, true);
  assert.equal(c2.json.xpAfter, xpAfterFirst);

  // UGC moderation: blocks links/profanity; valid KJV enters pending_review
  const spamSub = await req('/api/responses/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: {
      questionId: 'q-1',
      verseReference: 'John 3:16',
      verseText: 'Visit https://spam.example for free stuff right now!'
    }
  });
  assert.equal(spamSub.status, 400);

  // Legal pages return 200
  assert.equal((await req('/privacy')).status, 200);
  assert.equal((await req('/terms')).status, 200);
  assert.equal((await req('/delete-account')).status, 200);

  // Block user prevents challenges & hides profile
  assert.equal(
    (await req('/api/users/block', {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobTok}` },
      body: { username: 'mallory_kjv' }
    })).status,
    200
  );
  assert.equal(
    (await req('/api/challenges/create', {
      method: 'POST',
      headers: { Authorization: `Bearer ${malloryTok}` },
      body: { opponentUsername: 'bob_kjv' }
    })).status,
    403
  );

  // In-App Account Deletion permanently deletes Mallory and invalidates login
  const delFail = await req('/api/auth/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${malloryTok}` },
    body: { password: 'WrongPassword!1', confirmation: 'DELETE' }
  });
  assert.equal(delFail.status, 401);

  const delOk = await req('/api/auth/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${malloryTok}` },
    body: { password: 'MalloryPassword!2026', confirmation: 'DELETE' }
  });
  assert.equal(delOk.status, 200);

  const relogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'mallory_kjv', password: 'MalloryPassword!2026' }
  });
  assert.equal(relogin.status, 401);
});

test('R2-02, R2-03, R2-08, R2-10, R2-11, R2-16: Round 2 deep hardening & live rate-limiter verification', async () => {
  // R2-08: Duplicate canonical contact registration must return 409
  const dupContact = await req('/api/auth/register', {
    method: 'POST',
    body: { username: 'shadow_alice', contact: 'ALICE@EXAMPLE.COM', password: 'AnotherPassword!2026' }
  });
  assert.equal(dupContact.status, 409);

  // R2-02: Refresh via HttpOnly cookie with spoofed X-Client-Platform: capacitor MUST NOT return raw JSON tokens
  const webLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'alice_kjv', password: 'StrongPassword!2026' }
  });
  assert.equal(webLogin.status, 200);
  const webCookie = cookieHeaderFrom(webLogin.setCookies);
  const spoofedRefresh = await req('/api/auth/refresh', {
    method: 'POST',
    cookie: webCookie,
    headers: { 'X-Client-Platform': 'capacitor' },
    body: {}
  });
  assert.equal(spoofedRefresh.status, 200);
  assert.equal(spoofedRefresh.json.token, undefined, 'Cookie refresh must NEVER leak raw access token in JSON');
  assert.equal(spoofedRefresh.json.refreshToken, undefined, 'Cookie refresh must NEVER leak raw refresh token in JSON');

  // R2-11: Logout using ONLY refresh cookie (simulating expired 15m access token) still revokes refresh token
  const rotatedCookie = cookieHeaderFrom(spoofedRefresh.setCookies);
  const refreshOnlyCookie = rotatedCookie
    .split('; ')
    .filter((c) => c.startsWith('hidin_refresh='))
    .join('; ');
  const logoutExpiredAccess = await req('/api/auth/logout', {
    method: 'POST',
    cookie: refreshOnlyCookie,
    body: {}
  });
  assert.equal(logoutExpiredAccess.status, 200);
  const postLogoutRefresh = await req('/api/auth/refresh', {
    method: 'POST',
    cookie: refreshOnlyCookie,
    body: {}
  });
  assert.equal(postLogoutRefresh.status, 401);

  // R2-03: POST /delete-account without CSRF token returns 403
  const noCsrfDel = await fetch(`${baseUrl}/delete-account`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'username=bob_kjv&password=BobPassword!2026&confirmation=DELETE'
  });
  assert.equal(noCsrfDel.status, 403);

  // R2-16: Leetspeak profanity blocked, missing report target returns 404, admin queue gated
  const bobLogin = await req('/api/auth/login', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'bob_kjv', password: 'BobPassword!2026' }
  });
  const bobTok = bobLogin.json.token;

  const leetSub = await req('/api/responses/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobTok}` },
    body: {
      questionId: 'q-1',
      verseReference: 'John 3:16',
      verseText: 'This is a f\u200B4ck test message with zero width chars.'
    }
  });
  assert.equal(leetSub.status, 400);

  const missingReport = await req('/api/reports', {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobTok}` },
    body: { targetType: 'response', targetId: '999999', reason: 'Spam' }
  });
  assert.equal(missingReport.status, 404);

  const unauthAdmin = await req('/api/admin/moderation/queue');
  assert.equal(unauthAdmin.status, 403);

  // R2-10: Live express-rate-limit v8 instance (disableRateLimits: false) must not throw IPv6 errors & must enforce 429
  const liveApp = createApp({ disableRateLimits: false });
  const liveSrv = await new Promise((resolve) => {
    const s = liveApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const livePort = liveSrv.address().port;
    let got429 = false;
    for (let i = 0; i < 12; i++) {
      const r = await fetch(`http://127.0.0.1:${livePort}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'HidInApp' },
        body: JSON.stringify({ username: 'ratelimit_probe', password: 'WrongPassword!1' })
      });
      if (r.status === 429) {
        got429 = true;
        break;
      }
      assert.equal(r.status, 401);
    }
    assert.equal(got429, true, '11th rapid login must trigger HTTP 429');
  } finally {
    await new Promise((resolve) => liveSrv.close(resolve));
  }
});

test('QA-SEC-11..14 & Round 2 Static Bundle & Config Assertions', () => {
  // No leaked database.json in repo
  assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'data', 'database.json')), false);

  // Capacitor config has cleartext: false and NO external allowNavigation (R2-07)
  const capCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend', 'capacitor.config.json'), 'utf-8'));
  assert.equal(capCfg.server.cleartext, false);
  assert.equal(capCfg.server.allowNavigation, undefined);

  // iOS PrivacyInfo.xcprivacy registered in project.pbxproj & includes ProductInteraction (R2-04)
  const pbxproj = fs.readFileSync(
    path.join(ROOT, 'frontend', 'ios', 'App', 'App.xcodeproj', 'project.pbxproj'),
    'utf-8'
  );
  assert.match(pbxproj, /PrivacyInfo\.xcprivacy in Resources/);
  assert.match(pbxproj, /MARKETING_VERSION = 2\.0\.0/);
  const privacyManifest = fs.readFileSync(
    path.join(ROOT, 'frontend', 'ios', 'App', 'App', 'PrivacyInfo.xcprivacy'),
    'utf-8'
  );
  assert.match(privacyManifest, /NSPrivacyCollectedDataTypeProductInteraction/);

  // AndroidManifest & data_extraction_rules.xml hardened; file_paths.xml removed (R2-20)
  const manifest = fs.readFileSync(
    path.join(ROOT, 'frontend', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
    'utf-8'
  );
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /network_security_config/);
  const der = fs.readFileSync(
    path.join(ROOT, 'frontend', 'android', 'app', 'src', 'main', 'res', 'xml', 'data_extraction_rules.xml'),
    'utf-8'
  );
  assert.match(der, /domain="sharedpref" path="\."/);
  assert.equal(
    fs.existsSync(path.join(ROOT, 'frontend', 'android', 'app', 'src', 'main', 'res', 'xml', 'file_paths.xml')),
    false
  );

  // Frontend source has zero alert(, zero '777888', zero 'captain509', zero hashLocalPassword
  const srcDir = path.join(ROOT, 'frontend', 'src');
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
    );
  for (const file of walk(srcDir)) {
    if (!/\.(js|jsx)$/.test(file)) continue;
    const content = fs.readFileSync(file, 'utf-8');
    assert.equal(/\balert\s*\(/.test(content), false, `Found alert() in ${file}`);
    assert.equal(content.includes('777888'), false, `Found hardcoded 777888 in ${file}`);
    assert.equal(content.includes('captain509'), false, `Found hardcoded captain509 in ${file}`);
    assert.equal(content.includes('hashLocalPassword'), false, `Found hashLocalPassword in ${file}`);
  }
});

test('Admin User Management API: token auth, safe fields, email update & 15-min reset with session revocation', async () => {
  const prevAdminToken = process.env.ADMIN_MODERATION_TOKEN;
  const testAdminToken = 'test-admin-secret-token-2026-hidin-secure';
  process.env.ADMIN_MODERATION_TOKEN = testAdminToken;
  try {
    // Missing or wrong admin token must return 403
    assert.equal((await req('/api/admin/health')).status, 403);
    assert.equal((await req('/api/admin/users', { headers: { 'X-Admin-Token': 'wrong-token' } })).status, 403);

    // Valid admin token returns users list without password_hash
    const listRes = await req('/api/admin/users', { headers: { 'X-Admin-Token': testAdminToken } });
    assert.equal(listRes.status, 200);
    assert.ok(Array.isArray(listRes.json.users) && listRes.json.users.length >= 2);
    const alice = listRes.json.users.find((u) => u.username === 'alice_kjv');
    const bob = listRes.json.users.find((u) => u.username === 'bob_kjv');
    assert.ok(alice && bob);
    assert.equal(alice.password_hash, undefined, 'Admin API must never expose password_hash');

    // Duplicate email rejected with 409
    const dupRes = await req(`/api/admin/users/${bob.id}/email`, {
      method: 'PATCH',
      headers: { 'X-Admin-Token': testAdminToken },
      body: { email: alice.contact }
    });
    assert.equal(dupRes.status, 409);

    // Valid email update succeeds
    const updRes = await req(`/api/admin/users/${bob.id}/email`, {
      method: 'PATCH',
      headers: { 'X-Admin-Token': testAdminToken },
      body: { email: 'bob.updated@example.com' }
    });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.json.user.contact, 'bob.updated@example.com');

    // Sign Bob in, then trigger admin password reset (code mode) -> revokes Bob's active JWT & returns valid 6-digit code
    const bobLogin = await req('/api/auth/login', {
      method: 'POST',
      headers: { 'X-Client-Platform': 'capacitor' },
      body: { username: 'bob_kjv', password: 'BobPassword!2026' }
    });
    assert.equal(bobLogin.status, 200);
    const bobOldTok = bobLogin.json.token;

    const resetInit = await req(`/api/admin/users/${bob.id}/reset-password`, {
      method: 'POST',
      headers: { 'X-Admin-Token': testAdminToken },
      body: { delivery: 'code' }
    });
    assert.equal(resetInit.status, 200);
    assert.equal(resetInit.json.sessionsRevoked, true);
    assert.match(String(resetInit.json.resetCode), /^\d{6}$/);

    // Bob's old JWT must now be rejected (token_version bumped)
    const afterRevoke = await req('/api/friends', { headers: { Authorization: `Bearer ${bobOldTok}` } });
    assert.equal(afterRevoke.status, 401);

    // Generated code works in /api/auth/reset-password
    const completeReset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: {
        contact: 'bob.updated@example.com',
        resetCode: resetInit.json.resetCode,
        newPassword: 'BobNewPassword!2026'
      }
    });
    assert.equal(completeReset.status, 200);
  } finally {
    if (prevAdminToken === undefined) delete process.env.ADMIN_MODERATION_TOKEN;
    else process.env.ADMIN_MODERATION_TOKEN = prevAdminToken;
  }
});

test('QA-R3-03: External /delete-account allows Origin https://api.hidin.app (200) and blocks evil origin (403)', async () => {
  const reg = await req('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'del_portal_user', contact: 'delportal@example.com', password: 'DeleteMe!2026' }
  });
  assert.equal(reg.status, 201);

  const page = await fetch(`${baseUrl}/delete-account`);
  assert.equal(page.status, 200);
  const html = await page.text();
  const csrfMatch = html.match(/name="_csrf"\s+value="([^"]+)"/);
  assert.ok(csrfMatch && csrfMatch[1], 'Delete account page must render _csrf token');
  const csrfToken = csrfMatch[1];
  const delCookie = cookieHeaderFrom(page.headers.getSetCookie ? page.headers.getSetCookie() : []);
  assert.ok(delCookie.includes('hidin_del_csrf='), 'Delete account page must set hidin_del_csrf cookie');

  const formBody = new URLSearchParams({
    _csrf: csrfToken,
    username: 'del_portal_user',
    password: 'DeleteMe!2026',
    confirmation: 'DELETE'
  }).toString();

  // Evil origin rejected with 403
  const evilRes = await fetch(`${baseUrl}/delete-account`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://evil.example',
      Cookie: delCookie
    },
    body: formBody
  });
  assert.equal(evilRes.status, 403);

  // Legitimate API origin succeeds with 200 and permanently deletes the user
  const okRes = await fetch(`${baseUrl}/delete-account`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://api.hidin.app',
      Cookie: delCookie
    },
    body: formBody
  });
  assert.equal(okRes.status, 200);

  const loginAfter = await req('/api/auth/login', {
    method: 'POST',
    body: { username: 'del_portal_user', password: 'DeleteMe!2026' }
  });
  assert.equal(loginAfter.status, 401);
});

test('QA-R3-05, QA-R3-06, QA-R3-07: Economy caps, UUID/lesson validation, pass-by-attempts gate, verse validation & sync delta clamp', async () => {
  const reg = await req('/api/auth/register', {
    method: 'POST',
    headers: { 'X-Client-Platform': 'capacitor' },
    body: { username: 'econ_tester', contact: 'econ@example.com', password: 'EconPassword!2026' }
  });
  assert.equal(reg.status, 201);
  const tok = reg.json.token;

  // Fabricated custom lesson ID rejected with 400
  const fakeLesson = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      lessonId: 'custom-fake-l7',
      score: 100,
      elapsedSeconds: 120,
      isSectionFinal: true,
      clientEventId: crypto.randomUUID()
    }
  });
  assert.equal(fakeLesson.status, 400);

  // Missing clientEventId rejected with 400
  const missingUuid = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 60 }
  });
  assert.equal(missingUuid.status, 400);

  // Non-UUID clientEventId rejected with 400
  const badUuid = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 60, clientEventId: 'evt-not-a-uuid' }
  });
  assert.equal(badUuid.status, 400);

  // QA-R3-06: pass-by-attempts returns 403 with 0 fails, 403 after 1 fail, 200 after 2 fails
  const pass0 = await req('/api/lessons/pass-by-attempts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-review', score: 60 }
  });
  assert.equal(pass0.status, 403);

  const fail1 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      lessonId: 'lesson-1-review',
      score: 50,
      elapsedSeconds: 60,
      isPassed: false,
      clientEventId: crypto.randomUUID()
    }
  });
  assert.equal(fail1.status, 200);

  const pass1 = await req('/api/lessons/pass-by-attempts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-review', score: 50 }
  });
  assert.equal(pass1.status, 403);

  const fail2 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      lessonId: 'lesson-1-review',
      score: 60,
      elapsedSeconds: 60,
      isPassed: false,
      clientEventId: crypto.randomUUID()
    }
  });
  assert.equal(fail2.status, 200);

  const pass2 = await req('/api/lessons/pass-by-attempts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-review', score: 60 }
  });
  assert.equal(pass2.status, 200);

  // Non-final lesson cannot be passed via pass-by-attempts
  const passNonFinal = await req('/api/lessons/pass-by-attempts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-1', score: 50 }
  });
  assert.equal(passNonFinal.status, 403);

  // QA-R3-05: Duplicate UUID returns 0 XP/Coins; daily cap clamps at 600 XP / 120 Coins
  const dupId = crypto.randomUUID();
  const firstRun = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 300, clientEventId: dupId }
  });
  assert.equal(firstRun.status, 200);
  const replayRun = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 300, clientEventId: dupId }
  });
  assert.equal(replayRun.status, 200);
  assert.equal(replayRun.json.duplicate, true);
  assert.equal(replayRun.json.reward.totalXp, 0);
  assert.equal(replayRun.json.reward.totalCoins, 0);

  // Hammer section finals to verify daily cap clamp (600 XP / 120 Coins max earned today)
  let totalDailyXp = fail1.json.reward.totalXp + fail2.json.reward.totalXp + firstRun.json.reward.totalXp;
  let totalDailyCoins = fail1.json.reward.totalCoins + fail2.json.reward.totalCoins + firstRun.json.reward.totalCoins;
  for (let u = 2; u <= 12; u++) {
    const r = await req('/api/lessons/complete', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: {
        lessonId: `lesson-${u}-review`,
        score: 100,
        elapsedSeconds: 900,
        clientEventId: crypto.randomUUID()
      }
    });
    assert.equal(r.status, 200);
    totalDailyXp += r.json.reward.totalXp;
    totalDailyCoins += r.json.reward.totalCoins;
  }
  assert.equal(totalDailyXp, 600, `Daily lesson XP must clamp at 600, got ${totalDailyXp}`);
  assert.equal(totalDailyCoins, 120, `Daily lesson Coins must clamp at 120, got ${totalDailyCoins}`);

  // Next completion today yields 0 XP & 0 Coins
  const afterCap = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      lessonId: 'lesson-2-1',
      score: 100,
      elapsedSeconds: 300,
      clientEventId: crypto.randomUUID()
    }
  });
  assert.equal(afterCap.status, 200);
  assert.equal(afterCap.json.reward.totalXp, 0);
  assert.equal(afterCap.json.reward.totalCoins, 0);

  // Sync a valid custom course -> its real lesson IDs succeed, but l7 never gets Section Final 2x bonus
  const customSync = await req('/api/auth/sync-stats', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      customCourses: [
        {
          id: 'custom-valid-1',
          title: 'John 3 Study',
          selectedVerses: [
            { id: 'john-3-16', reference: 'John 3:16', text: 'For God so loved the world...' },
            { id: 'rom-3-23', reference: 'Romans 3:23', text: 'For all have sinned...' }
          ],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      ]
    }
  });
  assert.equal(customSync.status, 200);

  const validCustomL7 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      lessonId: 'custom-valid-1-u1-l7',
      score: 100,
      elapsedSeconds: 60,
      isSectionFinal: true,
      clientEventId: crypto.randomUUID()
    }
  });
  assert.equal(validCustomL7.status, 200);
  assert.equal(validCustomL7.json.reward.isSectionFinal, false, 'Custom l7 must NOT be granted Section Final status');

  // Out-of-range unit on valid custom course is rejected with 400
  const badCustomUnit = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      lessonId: 'custom-valid-1-u9-review',
      score: 100,
      elapsedSeconds: 60,
      clientEventId: crypto.randomUUID()
    }
  });
  assert.equal(badCustomUnit.status, 400);

  // QA-R3-07: verse-result rejects invalid verseId (400), accepts known, kjv-* & custom course IDs, sync-stats clamps delta <= 25
  const badVerse = await req('/api/progress/verse-result', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { verseId: 'fabricated-bloat-id-999', isCorrect: true }
  });
  assert.equal(badVerse.status, 400);

  const okKnownVerse = await req('/api/progress/verse-result', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { verseId: 'rom-3-10', isCorrect: true }
  });
  assert.equal(okKnownVerse.status, 200);

  const okKjvVerse = await req('/api/progress/verse-result', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: { verseId: 'kjv-john-3-16', isCorrect: true }
  });
  assert.equal(okKjvVerse.status, 200);

  const syncClamp = await req('/api/auth/sync-stats', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tok}` },
    body: {
      verseProgress: [
        { verse_id: 'rom-3-10', times_correct: 500, times_incorrect: 200 },
        { verse_id: 'rom-3-23', times_correct: 900, times_incorrect: 0 },
        { verse_id: 'bogus-bloat-verse', times_correct: 10, times_incorrect: 0 }
      ]
    }
  });
  assert.equal(syncClamp.status, 200);
  const rom310 = syncClamp.json.verseProgress.find((v) => v.verse_id === 'rom-3-10');
  const rom323 = syncClamp.json.verseProgress.find((v) => v.verse_id === 'rom-3-23');
  const bogus = syncClamp.json.verseProgress.find((v) => v.verse_id === 'bogus-bloat-verse');
  assert.equal(rom310.times_correct, 26, 'Existing verse times_correct delta must clamp at +25 (1 -> 26)');
  assert.equal(rom310.times_incorrect, 25, 'Existing verse times_incorrect delta must clamp at +25 (0 -> 25)');
  assert.equal(rom323.times_correct, 25, 'New verse times_correct must clamp at <= 25');
  assert.equal(bogus, undefined, 'Invalid verse ID must be ignored during sync-stats');
});

test('QA-R3-10: Strict contact validation (rejects abcde & phone without Twilio), duplicate 409, malformed forgot-password 400', async () => {
  const prevSid = process.env.TWILIO_ACCOUNT_SID;
  const prevTok = process.env.TWILIO_AUTH_TOKEN;
  const prevFrom = process.env.TWILIO_FROM_NUMBER;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
  delete process.env.TWILIO_FROM_NUMBER;
  try {
    assert.equal(normalizeContact('abcde'), '');
    assert.equal(normalizeContact('not-an-email'), '');
    assert.equal(normalizeContact('Alice@Example.COM'), 'alice@example.com');
    assert.equal(normalizeContact('+15551234567'), '+15551234567');

    const badReg1 = await req('/api/auth/register', {
      method: 'POST',
      body: { username: 'badcontact1', contact: 'abcde', password: 'ValidPassword!2026' }
    });
    assert.equal(badReg1.status, 400);

    const phoneReg = await req('/api/auth/register', {
      method: 'POST',
      body: { username: 'phoneuser1', contact: '+15551234567', password: 'ValidPassword!2026' }
    });
    assert.equal(phoneReg.status, 400, 'Phone registration must be rejected when TWILIO_* is unset');

    const dupEmail = await req('/api/auth/register', {
      method: 'POST',
      body: { username: 'econ_dup_email', contact: 'ECON@EXAMPLE.COM', password: 'ValidPassword!2026' }
    });
    assert.equal(dupEmail.status, 409);

    const badForgot1 = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { contact: 'abcde' }
    });
    assert.equal(badForgot1.status, 400);

    const badForgotPhone = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: { contact: '+15551234567' }
    });
    assert.equal(badForgotPhone.status, 400);
  } finally {
    if (prevSid !== undefined) process.env.TWILIO_ACCOUNT_SID = prevSid;
    if (prevTok !== undefined) process.env.TWILIO_AUTH_TOKEN = prevTok;
    if (prevFrom !== undefined) process.env.TWILIO_FROM_NUMBER = prevFrom;
  }
});

test('QA-R3-12: Canonical KJV verification, Scunthorpe-safe filter ("his lute"), and deferred idempotent moderation rewards', async () => {
  const prevAdminToken = process.env.ADMIN_MODERATION_TOKEN;
  const testAdminToken = 'test-admin-secret-token-2026-hidin-secure';
  process.env.ADMIN_MODERATION_TOKEN = testAdminToken;
  try {
    // Scunthorpe safety & KJV ranges unit checks
    assert.equal(containsProfanityOrSpam('David played his lute before the king.').blocked, false);
    assert.equal(containsProfanityOrSpam('f\u200Bu\u200Bc\u200Bk').blocked, true);
    assert.equal(
      validateVerseSubmission({
        verseReference: 'Psalm 23:1',
        verseText: 'The LORD is my shepherd; I shall not want.',
        explanation: 'Classic comfort from his lute and harp.'
      }).ok,
      true
    );
    assert.equal(
      validateVerseSubmission({
        verseReference: 'Proverbs 3:5-6',
        verseText:
          'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.',
        explanation: 'Trusting the Lord.'
      }).ok,
      true
    );

    const reg = await req('/api/auth/register', {
      method: 'POST',
      headers: { 'X-Client-Platform': 'capacitor' },
      body: { username: 'kjv_submitter', contact: 'kjvsub@example.com', password: 'KjvPassword!2026' }
    });
    assert.equal(reg.status, 201);
    const tok = reg.json.token;
    const xpBefore = reg.json.user.xp;
    const coinsBefore = reg.json.user.coins;

    // Non-KJV text for John 3:16 rejected with 400
    const nonKjv = await req('/api/responses/submit', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: {
        questionId: 'q-1',
        verseReference: 'John 3:16',
        verseText: 'God loved everyone in the whole world very much and sent Jesus to save us.'
      }
    });
    assert.equal(nonKjv.status, 400);

    // Valid KJV text with benign Scunthorpe phrase "his lute" -> 201, pending_review, 0 immediate XP/Coins
    const validSub = await req('/api/responses/submit', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      body: {
        questionId: 'q-1',
        verseReference: 'John 3:16',
        verseText:
          'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.',
        explanation: 'A joyful song like his lute praising the gospel.'
      }
    });
    assert.equal(validSub.status, 201);
    assert.equal(validSub.json.rewarded, false);
    assert.equal(validSub.json.submission.status, 'pending_review');
    assert.equal(validSub.json.submission.reward_granted, false);

    const meBeforeApprove = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${tok}` }
    });
    assert.equal(meBeforeApprove.json.xp, xpBefore, 'Pending submission must grant 0 immediate XP');
    assert.equal(meBeforeApprove.json.coins, coinsBefore, 'Pending submission must grant 0 immediate Coins');

    // Admin approval credits +30 XP and +10 Coins ONCE
    const subId = validSub.json.submission.id;
    const approve1 = await req(`/api/admin/moderation/responses/${subId}`, {
      method: 'PATCH',
      headers: { 'X-Admin-Token': testAdminToken },
      body: { status: 'approved' }
    });
    assert.equal(approve1.status, 200);
    assert.equal(approve1.json.submission.status, 'approved');
    assert.equal(approve1.json.submission.reward_granted, true);

    const meAfterApprove1 = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${tok}` }
    });
    assert.equal(meAfterApprove1.json.xp, xpBefore + 30);
    assert.equal(meAfterApprove1.json.coins, coinsBefore + 10);

    // Re-approving the same submission MUST NOT double-award XP or Coins
    const approve2 = await req(`/api/admin/moderation/responses/${subId}`, {
      method: 'PATCH',
      headers: { 'X-Admin-Token': testAdminToken },
      body: { status: 'approved' }
    });
    assert.equal(approve2.status, 200);
    const meAfterApprove2 = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${tok}` }
    });
    assert.equal(meAfterApprove2.json.xp, xpBefore + 30);
    assert.equal(meAfterApprove2.json.coins, coinsBefore + 10);
  } finally {
    if (prevAdminToken === undefined) delete process.env.ADMIN_MODERATION_TOKEN;
    else process.env.ADMIN_MODERATION_TOKEN = prevAdminToken;
  }
});

test('R3-08 & pgStore.js mock-pool smoke test: migrations 004/005 ordering & core store methods', async () => {
  // Verify migration files 004 & 005 exist and contain expected guards/DDL
  const mig004Path = path.join(ROOT, 'backend', 'migrations', '004_drop_legacy_app_state.sql');
  const mig005Path = path.join(ROOT, 'backend', 'migrations', '005_submission_reward_deferral.sql');
  const mig004 = fs.readFileSync(mig004Path, 'utf-8');
  const mig005 = fs.readFileSync(mig005Path, 'utf-8');
  assert.match(mig004, /003_migrated_app_state_v1/);
  assert.match(mig004, /DROP TABLE IF EXISTS app_state/i);
  assert.match(mig005, /ADD COLUMN IF NOT EXISTS reward_granted BOOLEAN NOT NULL DEFAULT FALSE/i);

  // Mock pool capturing SQL order and returning deterministic responses
  const executedSql = [];
  const mockClient = {
    async query(sql, params = []) {
      const s = String(sql).trim();
      executedSql.push(s);
      if (/^(BEGIN|COMMIT|ROLLBACK)$/i.test(s)) return { rows: [], rowCount: 0 };
      if (/SELECT COUNT\(\*\)::int AS cnt FROM users/i.test(s)) return { rows: [{ cnt: 1 }], rowCount: 1 };
      if (/SELECT id FROM users WHERE id = \$1 FOR UPDATE/i.test(s)) return { rows: [{ id: params[0] }], rowCount: 1 };
      if (/SELECT id FROM users WHERE contact_normalized = \$1/i.test(s)) return { rows: [], rowCount: 0 };
      if (/UPDATE users\s+SET contact = \$2/i.test(s)) {
        return {
          rows: [{
            id: params[0], username: 'pg_user', contact: params[1], xp: 50,
            streak: 1, longest_streak: 1, coins: 100, levels_passed: 1,
            duel_wins: 0, last_active_date: '2026-12-30', created_at: new Date().toISOString()
          }],
          rowCount: 1
        };
      }
      if (/SELECT id, payload, deleted_at FROM custom_courses/i.test(s)) return { rows: [], rowCount: 0 };
      if (/SELECT failed_count FROM lesson_failed_attempts/i.test(s)) return { rows: [{ failed_count: 1 }], rowCount: 1 };
      if (/SELECT \* FROM submitted_responses WHERE id::text = \$1 FOR UPDATE/i.test(s)) {
        return {
          rows: [{
            id: 42, user_id: 7, question_id: 'q-1', verse_reference: 'John 3:16',
            verse_text: 'For God so loved the world...', explanation: '', status: 'pending_review',
            reward_granted: false, votes: 1, created_at: new Date().toISOString()
          }],
          rowCount: 1
        };
      }
      if (/SELECT COUNT\(\*\)::int AS cnt FROM submitted_responses/i.test(s)) return { rows: [{ cnt: 0 }], rowCount: 1 };
      if (/UPDATE submitted_responses\s+SET status = \$2/i.test(s)) {
        return {
          rows: [{
            id: 42, user_id: 7, question_id: 'q-1', verse_reference: 'John 3:16',
            verse_text: 'For God so loved the world...', explanation: '', status: params[1],
            reward_granted: Boolean(params[2]), votes: 1, created_at: new Date().toISOString()
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {}
  };

  const mockPool = {
    async connect() {
      return mockClient;
    },
    async query(sql, params = []) {
      const s = String(sql).trim();
      executedSql.push(s);
      if (/SELECT 1 FROM schema_migrations WHERE name = \$1/i.test(s)) return { rows: [], rowCount: 0 };
      if (/SELECT to_regclass/i.test(s)) return { rows: [{ tbl: null }], rowCount: 1 };
      if (/SELECT COUNT\(\*\)::int AS cnt FROM users/i.test(s)) return { rows: [{ cnt: 1 }], rowCount: 1 };
      if (/SELECT id, username, contact, xp/i.test(s)) {
        return {
          rows: [{
            id: 1, username: 'pg_user', contact: 'pg@example.com', xp: 50,
            streak: 1, longest_streak: 1, coins: 100, levels_passed: 1,
            duel_wins: 0, last_active_date: '2026-12-30', created_at: new Date().toISOString()
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const helpers = {
    normalizeContact,
    getEffectiveDate: db.getEffectiveDate,
    isValidUuid,
    resolveAuthorizedLessonFromCourses,
    isAuthorizedVerseFromCourses,
    KNOWN_LESSON_IDS: new Set(['lesson-1-1', 'lesson-1-review', 'review-session']),
    SECTION_FINAL_LESSON_IDS: new Set(['lesson-1-review']),
    KNOWN_VERSE_IDS: new Set(['rom-3-10']),
    RESPONSE_SUBMISSION_XP: 30,
    RESPONSE_SUBMISSION_COINS: 10
  };

  await applyMigrationsAndCutover(
    mockPool,
    [
      path.join(ROOT, 'backend', 'migrations', '001_normalized_schema.sql'),
      path.join(ROOT, 'backend', 'migrations', '002_round2_hardening.sql'),
      path.join(ROOT, 'backend', 'migrations', '003_cutover_columns.sql')
    ],
    helpers,
    [mig004Path, mig005Path]
  );

  const idxCutoverInsert = executedSql.findIndex((s) => /INSERT INTO schema_migrations/i.test(s));
  const idxDropAppState = executedSql.findIndex((s) => /DROP TABLE IF EXISTS app_state/i.test(s));
  const idxRewardCol = executedSql.findIndex((s) => /ADD COLUMN IF NOT EXISTS reward_granted/i.test(s));
  assert.ok(idxCutoverInsert >= 0 && idxDropAppState > idxCutoverInsert, '004_drop_legacy_app_state.sql must run AFTER 003_migrated_app_state_v1');
  assert.ok(idxRewardCol > idxCutoverInsert, '005_submission_reward_deferral.sql must run');

  const store = createPgStore(mockPool, helpers);

  const users = await store.adminListUsers('');
  assert.equal(users.length, 1);
  assert.equal(users[0].username, 'pg_user');

  const emailUpd = await store.adminUpdateUserEmail(1, 'pg.new@example.com');
  assert.equal(emailUpd.ok, true);
  assert.equal(emailUpd.user.contact, 'pg.new@example.com');

  const invalidLesson = await store.recordCompletedLesson(1, 'custom-fake-l7', 100, undefined, {
    clientEventId: crypto.randomUUID()
  });
  assert.equal(invalidLesson.invalidLesson, true);

  const forbiddenPass = await store.passUnitExamByAttempts(1, 'lesson-1-review', 60);
  assert.equal(forbiddenPass.forbidden, true);

  const approved = await store.adminSetResponseStatus(42, 'approved');
  assert.equal(approved.status, 'approved');
  assert.equal(approved.reward_granted, true);
  assert.ok(
    executedSql.some((s) => /UPDATE users\s+SET xp = xp \+ \$2, coins = coins \+ \$3/i.test(s)),
    'Approving unrewarded submission in pgStore must credit user XP and Coins'
  );
});
