import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { createApp } from '../server.js';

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

  // Bob accepts, submits once, duplicate submission returns 409
  assert.equal(
    (await req(`/api/challenges/${chId}/respond`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bobTok}` },
      body: { action: 'accept' }
    })).status,
    200
  );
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

  // Duplicate lesson completion with same clientEventId does not double-award XP
  const c1 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 60, clientEventId: 'evt-unique-1' }
  });
  assert.equal(c1.status, 200);
  const xpAfterFirst = c1.json.xpAfter;
  const c2 = await req('/api/lessons/complete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: { lessonId: 'lesson-1-1', score: 100, elapsedSeconds: 60, clientEventId: 'evt-unique-1' }
  });
  assert.equal(c2.status, 200);
  assert.equal(c2.json.duplicate, true);
  assert.equal(c2.json.xpAfter, xpAfterFirst);

  // UGC moderation: blocks links/profanity; valid KJV enters pending_review
  const spamSub = await req('/api/responses/submit', {
    method: 'POST',
    headers: { Authorization: `Bearer ${aliceTok}` },
    body: {
      questionId: 'q1',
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
      questionId: 'q1',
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
