# Security & Store Release Audit Report — Hid In (Round 3 Final Re-Audit)

**Project:** Hid In (KJV Scripture Memory)  
**Repository:** `C:\Users\andre\bible-memory-app`  
**Publish Targets:** Web (Production), Android (Google Play Store — API 36), iOS (Apple App Store / TestFlight — Xcode 26 / iOS 26 SDK)  
**Audit Date:** December 29, 2026  
**Prepared by:** Agent #1 — Release Director (synthesizing Threat Researcher, Red Team Pen-Tester, Blue Team Security Hardener, and App Store / Play Store Compliance Auditor)

---

## 1. Executive Verdict & Release Readiness Score

### Overall Release Verdict: **NO-GO (Short 1-Batch Code Remediation + External Pre-Launch Setup Required)**

Independent on-disk re-verification confirms major engineering progress since Round 2: **15 of 24 Round 2 blockers are fully resolved** (including the `R2-01` direct 13-table normalized PostgreSQL cutover with ACID transactions and `ON DELETE CASCADE`, `R2-02`/`R2-03` cookie isolation & `/delete-account` CSRF guards, `R2-04` `PrivacyInfo.xcprivacy` Xcode bundling, `R2-05` branded emerald/gold icons & version parity `2.0.0`/`5`, `R2-06` `macos-26` + `plistlib` iOS CI workflow, `R2-07` `@capacitor/browser` external legal links & `allowNavigation` removal, `R2-10` IPv6-safe `express-rate-limit` v8 with `6/6` passing backend security tests, `R2-11` single-flight refresh mutex, `R2-20` `data_extraction_rules.xml` & `config.xml` hardening, and `R2-21` native Service Worker exclusion & tightened CSP).

However, **Red Team verification uncovered 1 CRITICAL regression (`R3-01`)** introduced by the `R2-17` split-CORS change that silently breaks **100% of API requests on native Android and iOS builds**, alongside **1 CRITICAL unresolved repo hygiene blocker (`R3-02`)**, **5 HIGH code blockers (`R3-03`–`R3-07`)**, and **1 HIGH external/manual provisioning gate (`R3-EXT`)**.

| Publish Target | Round 2 Score | Round 3 Code Readiness | Round 3 Overall Launch Score (incl. External Gates) | Verdict | Primary Blocking Gate(s) |
|---|---:|---:|---:|---|---|
| **Web (Production)** | 54 / 100 | **78 / 100** | **68 / 100** | **NO-GO** | `R3-02` (Git PII scrub), `R3-03` (`/delete-account` 403), `R3-05`, `R3-06`, `R3-07`, `R3-EXT` (DNS/TLS + Render secrets) |
| **Android (Google Play Store)** | 58 / 100 | **62 / 100** | **54 / 100** | **NO-GO** | `R3-01` (**CRITICAL** native CORS deadlock), `R3-02`, `R3-03`, `R3-04` (fail-open signing), `R3-05`, `R3-06`, `R3-EXT` (upload keystore + 14-day/12-tester closed test) |
| **iOS (Apple App Store / TestFlight)** | 42 / 100 | **64 / 100** | **52 / 100** | **NO-GO** | `R3-01` (**CRITICAL** native CORS deadlock), `R3-02`, `R3-03`, `R3-05`, `R3-06`, `R3-09` (duel invite Report/Block), `R3-11A` (Dynamic Island safe areas), `R3-EXT` (Apple Dev certs/ASC key + physical iPhone QA) |

> **Projected Post-Remediation Score:** Completing **Batch 1 + Batch 2** (`R3-01` through `R3-11B`) raises **Code-Level Readiness to ≥ 93 / 100 (CODE GO)** across Web, Android, and iOS, leaving only the clearly isolated external/manual setup gates (`R3-EXT`) before final store submission.

### Severity Summary (Deduplicated Across All Specialists)

| Severity | Count | Finding IDs |
|---|---:|---|
| **CRITICAL** | **2** | `R3-01`, `R3-02` |
| **HIGH** | **6** | `R3-03`, `R3-04`, `R3-05`, `R3-06`, `R3-07`, `R3-EXT` |
| **MEDIUM** | **4** | `R3-08`, `R3-09`, `R3-10`, `R3-11A` |
| **LOW** | **1** | `R3-11B` |
| **Total** | **13** | **12 Code/Repo Items + 1 External/Manual Launch Gate** |

### Verified Resolved Since Round 2 (15 / 24 Fully Resolved)
- **R2-01 (13-Table Normalized PostgreSQL Cutover):** `backend/pgStore.js`, `backend/db.js`, and migrations `001`–`003` run parameterized SQL with ACID transactions, `SELECT ... FOR UPDATE` refresh rotation, `DELETE FROM users WHERE id = $1` with `ON DELETE CASCADE`, and HTTP `503` outage propagation.
- **R2-02 & R2-03 (Cookie Isolation & CSRF):** Strict `arrivedViaCookie` + `isGenuineCapacitorRequest` refresh isolation; HMAC double-submit `hidin_del_csrf` (`SameSite=Strict`) + `Origin`/`Sec-Fetch-Site`/`X-Requested-With` guards.
- **R2-04 (`PrivacyInfo.xcprivacy`):** Registered in all 4 `project.pbxproj` sections with `ProductInteraction` declared, `plutil -lint` validated, and `.ipa` zip-asserted in CI.
- **R2-05 (Branded Icons/Splash & Version Parity):** Opaque 1024×1024 RGB iOS icon, 2732×2732 splash, branded Android PNGs, and iOS/Android `2.0.0` / build `5` parity verified.
- **R2-06 (iOS Cloud CI & 2026 SDK Mandates):** `macos-26` runner (satisfies Apple's April 28, 2026 Xcode 26 / iOS 26 SDK mandate), Python `plistlib` `ExportOptions.plist`, keychain partition list, Manual `Apple Distribution` signing, `arm64`, `TARGETED_DEVICE_FAMILY="1"`, and Android `targetSdkVersion=36` (satisfies Google Play's August 31, 2026 Android 16 mandate).
- **R2-07 (`@capacitor/browser` & `allowNavigation`):** `allowNavigation` removed; legal links open in `SFSafariViewController` / Chrome Custom Tabs; `IosInstallBanner` hidden in native.
- **R2-10, R2-11, R2-17, R2-18, R2-20, R2-21:** IPv6-safe `express-rate-limit` v8 (`6/6` backend security tests passing), single-flight `inFlightRefreshPromise`, expired-access logout revocation, 8s `AbortSignal.timeout` constant-floor mailer, `data_extraction_rules.xml` (`path="."` across all 5 domains), `file_paths.xml` removed, `harden-cap-config-xml.mjs` active, VitePWA disabled on `CAPACITOR_BUILD=true`, tightened CSP, `ensureReviewerDemoAccounts()` seeding 2 demo accounts + duel, and 0 production `npm audit` vulnerabilities.

---

## 2. Critical & High Blockers (Fix Immediately)

| ID | Severity | Area | Exact File / Line | Risk | Concrete Fix |
|---|---|---|---|---|---|
| **R3-01** *(RED-1)* | **CRITICAL** | Capacitor / Native CORS | `frontend/src/api.js:1485-1490, 1544-1550`; `backend/server.js:230-257` | `R2-17` configured server CORS with `credentials: false` for Capacitor origins (`capacitor://localhost`, `https://localhost`), omitting `Access-Control-Allow-Credentials: true`. However, `api.request()` and `api.refreshAccessToken()` still unconditionally pass `credentials: 'include'`. Android WebView and iOS WKWebView abort every cross-origin fetch with a CORS `TypeError`, causing **100% silent failure of native auth, sync, duels, and account deletion**. | Change `credentials` in both `api.request()` and `api.refreshAccessToken()` to `credentials: IS_CAPACITOR ? 'omit' : 'include'`. Keep server split-CORS unchanged and add Vitest + backend CORS regression tests. |
| **R3-02** *(THREAT-1, RED-5, STORE-2)* | **CRITICAL** | Repo Hygiene / Secrets / Privacy | `.git/index`; `.git/objects`; `.github/workflows/ci-security.yml:11-18` | Direct binary inspection of `.git/index` confirms `backend/data/database.json` (real user contact PII + bcrypt password hash) is **still tracked in Git index and commit history** despite `.gitignore`. Violates `/privacy`, Play Data Safety, and Apple Privacy Labels, and fails `gitleaks/gitleaks-action@v2` (`fetch-depth: 0`). | Update `.gitignore` (`backend/data/*` + `!backend/data/kjv-bible.json`), run `git rm --cached backend/data/database.json` + `git filter-repo --path backend/data/database.json --invert-paths --force`, verify `git ls-files` and `git log --all` are empty, add a `git ls-files` assertion in `security.test.mjs`, force-push cleaned refs, and rotate exposed user password(s) + Render `JWT_SECRET` & `OTP_HMAC_SECRET`. |
| **R3-03** *(RED-2)* | **HIGH** | External Account Deletion (Apple 5.1.1(v) & Play) | `backend/server.js:158-184, 411-416`; `frontend/src/api.js:27-39, 922-925`; `render.yaml:24-27` | Mobile links and Play Data Safety URLs open `https://api.hidin.app/delete-account`. Submitting that form sends `Origin: https://api.hidin.app`, which `POST /delete-account` rejects with **HTTP 403 `Invalid request origin.`** because `PUBLIC_API_ORIGIN` is absent from `webCookieOrigins`. | Create a dedicated least-privilege `deleteFormOrigins = new Set([...webCookieOrigins, publicApiOrigin])` in `buildOriginSets()` and validate `POST /delete-account` against `deleteFormOrigins` (without widening cross-origin CORS credentials). Add a regression test posting with `Origin: https://api.hidin.app`. |
| **R3-04** *(THREAT-2, RED-6, STORE-1)* | **HIGH** | Android Release Signing (MASVS-RESILIENCE) | `frontend/android/app/build.gradle:9-58`; `build-apk.ps1:1-61` | Local Gradle `*Release` tasks still succeed silently with unsigned artifacts when `hasReleaseSigning` is false; `build-apk.ps1` still defaults to `-Mode Debug`, falls back to copying `app-release-unsigned.apk` to OneDrive, and skips `VITE_API_BASE_URL` HTTPS validation and `apksigner verify`. | Add a `gradle.taskGraph.whenReady` `GradleException` guard in `build.gradle` failing any `*Release` packaging task when `!hasReleaseSigning`. Update `build-apk.ps1` to default `-Mode Release`, delete the unsigned fallback, enforce HTTPS non-localhost `VITE_API_BASE_URL`, run `apksigner verify --verbose`, and deploy signed `HidIn-KJV.aab` & `HidIn-KJV.apk` to OneDrive. |
| **R3-05** *(THREAT-3, RED-3)* | **HIGH** | Backend Economy & DB Bloat (OWASP API4/API6) | `backend/pgStore.js:734-846, 1214-1254, 1395-1510, 1697-1785`; `backend/server.js:119-146, 1246-1266, 1445-1505` | (1) `recordCompletedLessonTx` awards 2x Section Final XP + 20 Coins to fabricated `custom-*-l7` IDs without validating against `KNOWN_LESSON_IDS` or caller's `custom_courses`, with optional `clientEventId` and no daily earning cap; (2) `passUnitExamByAttempts` ignores `lesson_failed_attempts` (zero-attempt bypass); (3) `recordVerseResult` doesn't validate `verseId` or enforce `MAX_USER_PROGRESS_ROWS` (2,000), and `syncClientStats` accepts `times_correct` up to 1,000; (4) `updateChallengeScore` ignores `challenges.accepted_at` elapsed time and bypasses the 18h `last_study_bonus_utc` cooldown. | Validate `lessonId` against `KNOWN_LESSON_IDS` or active user `custom_courses`; require RFC 4122 UUID `clientEventId`; enforce daily caps (`600 XP` / `120 Coins`); record & require `failed_count >= 2` in `lesson_failed_attempts`; validate `verseId` + enforce 2,000-row cap in `recordVerseResult` + `<= +25` delta cap in `syncClientStats`; enforce `>= 3s` elapsed from `accepted_at` and 18h `last_study_bonus_utc` cooldown in `updateChallengeScore` (both `pgStore.js` & `db.js`). |
| **R3-06** *(THREAT-4, RED-4, STORE-6, THREAT-7)* | **HIGH** | Client Storage Privacy & Policy Enforcement (MASVS-STORAGE-1/2) | `frontend/src/api.js:772-828, 899-906, 1004-1036, 1383-1477, 2722, 2989-3052, 3175-3228, 3313-3358` | `syncUserToOfflineDb()` writes raw `contact` PII & `local_pw_hash` into `kjv_offline_users_db`; `getSavedAccounts()` exposes `contact`; streak/lesson/duel helpers call `setLocalData(USER, ...)` directly, bypassing `api.setUser()`; offline `getProfile()`/`searchUsers()` expose other local accounts on shared devices; `addFriend()`, `completeChallenge()`, `repairStreak()`, and `buyStreakFreeze()` mutate local storage prematurely and swallow `403`/`404`/`409` server rejections. | Implement `sanitizeUserForStorage()` & `scrubLegacyLocalStoragePii()` in `initSession()`; route every `STORAGE_KEYS.USER` write through `api.setUser()`; remove `contact`/`local_pw_hash` from `OFFLINE_USERS` & `SAVED_ACCOUNTS`; delete cross-user `OFFLINE_USERS` fallbacks in `getProfile()`/`searchUsers()`; invoke server before committing local changes (or rollback on error) and rethrow `if (err?.isServerError) throw err`. |
| **R3-07** *(THREAT-5, RED-7)* | **HIGH** | Auth / Account Recovery / DB Constraints | `backend/server.js:62-67, 456-489, 550-585`; `backend/db.js:46-52`; `backend/pgStore.js:933-948, 2065-2090`; `render.yaml:13-39` | `contactSchema` only checks length `5..120`. Non-email/non-digit input normalizes to `''`, bypassing `idx_users_contact_normalized_unique` and colliding in `reset_tokens`. Phone registrants suffer permanent silent password-reset lockout because `TWILIO_*` is unconfigured in `render.yaml`. Concurrent duplicate registrations hitting Postgres `23505` return `500` instead of `409`. | Enforce strict RFC email validation unless `TWILIO_*` env vars are configured (then permit strict E.164); reject empty normalized contacts in `createResetToken`/`verifyAndConsumeResetToken`; map Postgres `23505` to HTTP `409 Conflict` in `/api/auth/register`; align `AuthModal.jsx` to `type="email"` (`"Email Address"`). |
| **R3-EXT** *(STORE-3)* | **HIGH (Manual)** | External Infra, Signing & Store Consoles | `render.yaml:1-39`; `.github/workflows/mobile-release.yml:38-187` | Non-code launch gates remain unprovisioned: custom DNS/TLS (`hidin.app` & `api.hidin.app`), Render secrets & Resend domain verification, Neon pre-drop snapshot, Android upload keystore + Play 14-day/12-tester closed test, and Apple Developer certs/profiles/ASC key + physical iPhone TestFlight QA. | Execute all external provisioning and store console steps documented in **Section 5** and **Batch 3–4** prior to production cutover and store submissions. |

---

## 3. Medium & Low Hardening Items

| ID | Severity | Area | Exact File / Line | Risk | Concrete Fix |
|---|---|---|---|---|---|
| **R3-08** *(RED-8)* | **MEDIUM** | Database Erasure (Apple 5.1.1(v) / GDPR) | `backend/pgStore.js:173-460, 1079-1083` | Legacy `app_state` JSONB table still contains the 8 pre-cutover users' contact PII and bcrypt hashes. `deleteUserAccount()` deletes normalized rows via `ON DELETE CASCADE`, leaving pre-cutover PII indefinitely inside `app_state.data`. | Take a named Neon snapshot (`pre-r3-drop-app-state`), add `backend/migrations/004_drop_legacy_app_state.sql` (`DROP TABLE IF EXISTS app_state` guarded by `003_migrated_app_state_v1`), and execute it during `applyMigrationsAndCutover()`. |
| **R3-09** *(THREAT-7, RED-9, STORE-5)* | **MEDIUM** | UGC Moderation & Apple Guideline 1.2 | `frontend/src/components/HeadToHeadView.jsx:325-380, 445-760`; `backend/utils/moderation.js:29-70`; `backend/pgStore.js` | Incoming duel invites, duel cards, leaderboard rows, and Compare modal lack inline Report/Block controls; `moderation.js` does not validate `verseReference`/`verseText` against canonical KJV and uses space-stripped matching prone to Scunthorpe false positives (`"his lute"` → `slut`); `submitResponse()` credits `+30 XP / +10 Coins` immediately while `pending_review`. | Add Report (`Flag`) & Block (`Ban`) actions to incoming duel invites, active/completed duel cards, leaderboard rows, and Compare modal. Copy `kjv-bible.json` to `backend/data/kjv-bible.json`, enforce canonical KJV validation (`>= 85%` token overlap) & boundary-aware profanity filtering, and add `005_submission_reward_deferral.sql` to defer XP/Coin grant until moderator approval. |
| **R3-10** *(THREAT-6, RED-9, STORE-7)* | **MEDIUM** | Supply Chain, CI & Frontend Testing | `package.json:5-11`; `frontend/package.json:37-42`; `.github/workflows/ci-security.yml:1-42`; `.github/workflows/mobile-release.yml` | Full `npm --prefix frontend audit` reports 4 moderate build-chain advisories (`vite-plugin-pwa -> workbox-build -> glob -> minimatch`) hidden by `--omit=dev`; `engines.node >=22.22.0` permits Node runtimes predating late-2026 Node 22 LTS CVE patches (`22.23.4` / `22.24.0+`); `vitest` has 0 tests and isn't run in CI; GitHub Actions use mutable `@v4`/`@v2` tags. | Tighten `engines.node` to `">=22.24.0 <23.0.0"`, add `glob`/`minimatch` overrides in `frontend/package.json`, remove `--omit=dev` from `audit:security`, add `frontend/src/__tests__/api.security.test.js` & `secureTokenStore.test.js`, execute `npm run test:frontend` in `ci-security.yml`, and pin all third-party GitHub Actions to 40-char commit SHAs. |
| **R3-11A** *(STORE-4, THREAT-8, RED-10)* | **MEDIUM** | Mobile Safe Areas (iOS Dynamic Island & Android 16) | `frontend/src/components/LessonEngine.jsx:1445, 1524, 1629, 1659`; `frontend/src/components/LessonRewardScreen.jsx:369, 555` | All 4 full-screen `fixed inset-0` overlays in `LessonEngine.jsx` and both overlays in `LessonRewardScreen.jsx` omit `safe-top safe-bottom`, risking clipped close buttons, progress bars, and bottom CTAs on iPhone Dynamic Island / Home Indicator and Android 16 (API 36) edge-to-edge system bars (Apple Guideline 4.2 / 2.1 rejection risk). | Add `safe-top safe-bottom` to all 4 `LessonEngine.jsx` overlays (adjusting hardcoded `pt-11`/`pt-10` to `pt-4`/`pt-3`) and both `LessonRewardScreen.jsx` overlays. |
| **R3-11B** *(THREAT-8, RED-10, STORE-7)* | **LOW** | Store Asset & UI Copy Polish | `frontend/src/components/AuthModal.jsx:198, 211, 232, 255, 269, 396`; `frontend/src/components/ProfileView.jsx:761, 788, 854, 857`; `frontend/android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml`; `frontend/android/app/src/main/res/values/ic_launcher_background.xml`; `README.md`; `FREE_HOSTING_GUIDE.md` | UI labels 8-character transfer codes (`ABCD-2345`) as `"6-Digit Code"` and displays `"Waking up the cloud server"` despite Starter tier; unused stock Android robot vector remains in `drawable-v24/`; adaptive icon background is `#FFFFFF` instead of `#1B4332`; docs still reference legacy title/Free tier. | Update copy to `"8-Character Transfer Code"` and `"Connecting to server..."`, delete `drawable-v24/ic_launcher_foreground.xml`, set `ic_launcher_background.xml` to `#1B4332`, and refresh `README.md` & `FREE_HOSTING_GUIDE.md`. |

---

## 4. Blue Team Hardening Configuration Plan

### 4.1 Backend Express, Auth, Origin & Moderation (`backend/`)

1. **Dedicated Deletion Portal Origins (`backend/server.js` — `R3-03`):**
   ```js
   const publicApiOrigin = (process.env.PUBLIC_API_ORIGIN || 'https://api.hidin.app').replace(/\/+$/, '');
   const deleteFormOrigins = new Set([...webCookieOrigins, publicApiOrigin]);
   if (!IS_PROD) {
     deleteFormOrigins.add('http://localhost:4000');
     deleteFormOrigins.add('http://127.0.0.1:4000');
   }
   ```
   Validate `POST /delete-account` against `deleteFormOrigins` while preserving strict split CORS (`webCookieOrigins` → `credentials: true`; `capacitorBearerOrigins` → `credentials: false`).

2. **Strict Contact Normalization & Registration Validation (`backend/db.js` & `backend/server.js` — `R3-07`):**
   - `normalizeContact(raw)` accepts only valid RFC email (`/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/`) or E.164 phone (`/^\+[1-9]\d{7,14}$/`); returns `''` otherwise.
   - `registrationContactSchema` allows email always and E.164 phone **only** when `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` are set.
   - Guard `createResetToken` and `verifyAndConsumeResetToken` to immediately reject empty `contactNorm`.
   - Map PostgreSQL unique constraint violation (`err?.code === '23505'`) in `POST /api/auth/register` to HTTP `409 Conflict`.

3. **Economy Integrity, Schema Activation & Bloat Caps (`backend/pgStore.js`, `backend/db.js`, `backend/server.js` — `R3-05`):**
   - Constants: `MAX_DAILY_LESSON_XP = 600`, `MAX_DAILY_LESSON_COINS = 120`, `MIN_DUEL_DURATION_MS = 3000`, `UNIT_EXAM_REQUIRED_FAILS = 2`, `MAX_SYNC_PROGRESS_DELTA = 25`, `MAX_USER_PROGRESS_ROWS = 2000`.
   - Require `z.string().trim().uuid()` for `clientEventId` in `lessonCompleteSchema` and skip non-UUID `pendingCompletions` in `syncClientStats`.
   - Validate `lessonId` via `resolveAuthorizedLesson(client, uid, cleanLessonId)` against `KNOWN_LESSON_IDS` or active user-owned `custom_courses` rows; ignore client-asserted `isSectionFinal` / `isUnitCompletion`.
   - Clamp daily earned XP/Coins via `SUM(xp_earned)` / `SUM(coins_earned)` in `completed_lessons` for `(user_id, local_date)`.
   - Upsert `lesson_failed_attempts` whenever `isPassed === false`; require `isSectionFinal === true` and `failed_count >= 2` (`FOR UPDATE`) inside `passUnitExamByAttempts` (return `403` otherwise).
   - Validate `verseId` against `KNOWN_VERSE_IDS`, `/^kjv-[a-z0-9]+-\d{1,3}-\d{1,3}$/i`, or caller's `custom_courses` payload; enforce `COUNT(*) < 2000` in `recordVerseResult` and `<= +25` delta in `syncClientStats`.
   - Inside `updateChallengeScore`, verify `Date.now() - Date.parse(ch.accepted_at) >= 3000` and enforce the 18h `last_study_bonus_utc` cooldown before awarding `DAILY_STUDY_GOAL_BONUS_XP`.

4. **Canonical KJV Moderation & Deferred Rewards (`backend/utils/moderation.js` & `backend/pgStore.js` — `R3-09`):**
   - Copy `frontend/public/kjv-bible.json` → `backend/data/kjv-bible.json` (whitelisted via `!backend/data/kjv-bible.json` in `.gitignore`).
   - Require `verseReference` to resolve in `kjv-bible.json` and `verseText` to achieve `>= 85%` token overlap with canonical KJV text.
   - Replace naive `compact.includes(root)` with word-boundary token checks for short stems (`slut`, `dick`, `cunt`, `porn`, `shit`, `whore`) plus spaced-letter obfuscation collapse only for unambiguous long stems (`killyourself`, `cryptogiveaway`, `fuck`, etc.).
   - Defer `+30 XP / +10 Coins` payout until `adminSetResponseStatus(..., 'approved')` when `reward_granted = FALSE` (respecting `MAX_DAILY_REWARDED_SUBMISSIONS = 3`).

### 4.2 Database Migrations (Neon PostgreSQL)

1. **`backend/migrations/004_drop_legacy_app_state.sql` (`R3-08`):**
   ```sql
   DO $$
   BEGIN
     IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '003_migrated_app_state_v1') THEN
       DROP TABLE IF EXISTS app_state;
     END IF;
   END $$;
   ```
   *(Pre-requisite: capture named Neon snapshot `pre-r3-drop-app-state` prior to deploying.)*

2. **`backend/migrations/005_submission_reward_deferral.sql` (`R3-09`):**
   ```sql
   ALTER TABLE submitted_responses
     ADD COLUMN IF NOT EXISTS reward_granted BOOLEAN NOT NULL DEFAULT FALSE;
   ```

### 4.3 Capacitor & Frontend Client (`frontend/`)

1. **Native CORS Credentials Fix (`frontend/src/api.js` — `R3-01`):**
   - Set `credentials: IS_CAPACITOR ? 'omit' : 'include'` in both `api.request()` (L1487) and `api.refreshAccessToken()` (L1546).
2. **Zero `localStorage` PII & Strict Error Propagation (`frontend/src/api.js` — `R3-06`):**
   - Strip `contact`, `email`, `phone`, `password_hash`, `local_pw_hash` via `sanitizeUserForStorage()`; run `scrubLegacyLocalStoragePii()` during `api.initSession()`.
   - Replace all direct `setLocalData(STORAGE_KEYS.USER, ...)` writes with `api.setUser(...)`; remove cross-user `OFFLINE_USERS` fallbacks in `getProfile()` and `searchUsers()`; rethrow `if (err?.isServerError) throw err` in `addFriend`, `completeChallenge`, `repairStreak`, and `buyStreakFreeze` with rollback on server rejection.
3. **Safe-Area Insets & UGC Controls (`frontend/src/components/` — `R3-09`, `R3-11A`, `R3-11B`):**
   - Add `safe-top safe-bottom` to all 4 `fixed inset-0` overlays in `LessonEngine.jsx` and both overlays in `LessonRewardScreen.jsx`.
   - Add inline Report & Block controls on incoming duel invites, active/completed duel cards, leaderboard rows, and Compare modal in `HeadToHeadView.jsx`.
   - Update `AuthModal.jsx` to `type="email"` and replace `"6-Digit Code"` / `"Waking up the cloud server"` across `AuthModal.jsx` & `ProfileView.jsx`.

### 4.4 Android Release Build & Signing (`frontend/android/` & `build-apk.ps1` — `R3-04`, `R3-11B`)

1. **`frontend/android/app/build.gradle`:** Add fail-fast `gradle.taskGraph.whenReady` throwing `GradleException` if any `*Release` assemble/bundle/package task runs with `!hasReleaseSigning`.
2. **`build-apk.ps1`:** Default `[string]$Mode = "Release"`, enforce `VITE_API_BASE_URL` starts with `https://` and excludes `localhost`/`127.0.0.1`, require signing credentials upfront, delete `app-release-unsigned.apk` fallback, verify via `apksigner.bat verify --verbose`, and deploy signed `HidIn-KJV.aab` + `HidIn-KJV.apk` to `C:\Users\andre\OneDrive\Documents\APKs\`.
3. **Android Resources:** Delete unused `frontend/android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml` and set `frontend/android/app/src/main/res/values/ic_launcher_background.xml` to `#1B4332`.

### 4.5 iOS, Supply Chain, Git Hygiene & Hosting Configs (`R3-02`, `R3-10`, `R3-EXT`)

1. **iOS Project & CI:** Retain verified `macos-26` runner, `PrivacyInfo.xcprivacy` bundling + `.ipa` zip verification, `TARGETED_DEVICE_FAMILY="1"`, `arm64`, strict ATS, and TestFlight `xcrun altool` upload.
2. **Supply Chain & CI Pinning:**
   - Root `package.json`: `"engines": { "node": ">=22.24.0 <23.0.0" }`; remove `--omit=dev` from `audit:security`; add `"test:frontend": "npm --prefix frontend run test"`.
   - `frontend/package.json`: add `"test": "vitest run"` and `"overrides": { "tar": "^8.1.7", "glob": "^11.1.0", "minimatch": "^10.2.3" }` (verifying clean `npm audit` and Vite build).
   - `.github/workflows/ci-security.yml` & `mobile-release.yml`: add `npm run test:frontend` step and pin all third-party actions (`checkout`, `setup-node`, `gitleaks-action`, `setup-java`, `upload-artifact`) to full 40-char commit SHAs.
3. **Git Scrub (`R3-02`):** Back up repo via `git bundle create`, run `git rm --cached backend/data/database.json` and `git filter-repo --path backend/data/database.json --invert-paths --force`, verify empty `git ls-files` & `git log --all`, force-push sanitized refs, and rotate exposed credentials.
4. **Hosting (`render.yaml` & DNS):** Provision custom domains `https://hidin.app` (web) and `https://api.hidin.app` (API) under the same eTLD+1 for `SameSite=Lax` web cookies, verify TLS + HTTP 200 on `/privacy`, `/terms`, `/delete-account`, `/api/health`, set Render Starter secrets (`DATABASE_URL`, `RESEND_API_KEY`, `ADMIN_MODERATION_TOKEN`, `REVIEWER_DEMO_PASSWORD`), and verify `noreply@hidin.app` SPF/DKIM in Resend.

---

## 5. App Store & Play Store Submission Checklist

### 5.1 Cross-Platform Mandatory Gates (Web, Google Play & Apple App Store)
- [ ] **Git PII Scrub & Rotation (`R3-02`):** `backend/data/database.json` purged from `.git/index` and all commits; exposed user password(s), `JWT_SECRET`, and `OTP_HMAC_SECRET` rotated.
- [ ] **Mandatory Account Deletion (`R3-03`, `R3-08`):**
  - [ ] In-app deletion (`DELETE /api/auth/account` via Profile settings) verified working on Web, Android, and iOS.
  - [ ] External web deletion portal (`https://api.hidin.app/delete-account`) returns HTTP `200`, passes CSRF + `Origin: https://api.hidin.app` check, and permanently deletes user data.
  - [ ] Legacy `app_state` dropped (`004_drop_legacy_app_state.sql` after Neon snapshot `pre-r3-drop-app-state`) so zero pre-cutover PII survives deletion.
- [ ] **Live Legal & Support Endpoints:** `https://hidin.app` / `https://api.hidin.app` serve HTTP `200` over valid TLS for `/privacy`, `/terms`, `/delete-account`, and `/api/health`; Resend SPF/DKIM verified for `noreply@hidin.app` (password reset & 24h UGC moderation alerts).
- [ ] **UGC Moderation Compliance (Apple Guideline 1.2 & Play UGC Policy):** Canonical KJV validation, Report & Block on search, profiles, responses, incoming duel invites, duel cards, leaderboard rows, and Compare modal; admin moderation queue monitored within 24 hours.

### 5.2 Google Play Store Checklist (Android — API 36)
- [ ] Generate production Android Upload Keystore (`.jks`), store encrypted offline backup, and add GitHub Secrets (`ANDROID_UPLOAD_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`).
- [ ] Verify fail-fast signing in `build.gradle` and signed `HidIn-KJV.aab` + `HidIn-KJV.apk` verified with `apksigner verify` and deployed to `C:\Users\andre\OneDrive\Documents\APKs\`.
- [ ] Enroll in **Google Play App Signing** and upload signed `.aab` (`versionCode 5`, `versionName 2.0.0`, `targetSdkVersion 36`).
- [ ] Complete **Data Safety** form (declare account email, username, gameplay/progress data, encrypted in transit, no third-party ad/tracker SDKs, external deletion URL `https://api.hidin.app/delete-account`) and **IARC Content Rating**.
- [ ] Upload Play Store listing assets (512×512 icon, 1024×500 feature graphic, phone screenshots showing edge-to-edge safe areas).
- [ ] Complete Google Play's mandatory **Closed Testing Track (14 consecutive days with ≥ 12 opted-in testers)** for personal developer accounts prior to Production rollout.

### 5.3 Apple App Store Checklist (Windows-to-iOS Cloud CI Path — Xcode 26 / iOS 26 SDK)
- [ ] Maintain active **Apple Developer Program** membership ($99/yr) and register App ID `com.hidin.scripture` in Apple Developer Portal.
- [ ] Generate Apple Distribution Certificate (`.p12`), App Store Provisioning Profile (`.mobileprovision`), and App Store Connect API Key (`.p8` with App Manager role) — all doable from Windows using OpenSSL + Apple Developer Portal.
- [ ] Populate GitHub Secrets for `.github/workflows/mobile-release.yml` (`macos-26` cloud runner):
  - `APPLE_TEAM_ID`, `IOS_DIST_CERT_P12_B64`, `IOS_DIST_CERT_PASSWORD`, `IOS_PROVISIONING_PROFILE_B64`, `IOS_KEYCHAIN_PASSWORD`, `IOS_ASC_API_KEY_ID`, `IOS_ASC_ISSUER_ID`, `IOS_ASC_PRIVATE_KEY_P8_B64`.
- [ ] Trigger `mobile-release.yml` on `macos-26` (complying with Apple's April 28, 2026 Xcode 26 / iOS 26 SDK mandate); confirm `plutil -lint PrivacyInfo.xcprivacy`, `.ipa` `PrivacyInfo.xcprivacy` bundling check, and automated TestFlight upload succeed.
- [ ] Install TestFlight build on a **physical iPhone** (with Dynamic Island / Face ID) and verify login, cloud sync (`R3-01` fix), lessons/rewards safe areas (`R3-11A`), duels + Report/Block (`R3-09`), external Safari legal links, and full account deletion.
- [ ] Complete **App Store Connect Privacy Nutrition Labels** (matching `PrivacyInfo.xcprivacy` including `ProductInteraction`), upload iPhone 6.9"/6.5" screenshots, and fill **App Review Notes**:
  - Demo credentials (`reviewer_demo` / seeded `REVIEWER_DEMO_PASSWORD` + pre-seeded friend & 1v1 challenge).
  - Explicit disclosure that **Coins are 100% free earned gameplay rewards with zero IAP or real-money purchase**.
  - Explicit **Guideline 4.8** disclosure (first-party email/password authentication only; no third-party social login SDKs).

---

## 6. Phased Execution Roadmap

### Batch 1 — Critical Auth, CORS, Secrets & High-Impact API Fixes (Immediate — Day 1)
1. **`R3-01` [CRITICAL]:** Fix native Capacitor CORS deadlock in `frontend/src/api.js` (`credentials: IS_CAPACITOR ? 'omit' : 'include'`).
2. **`R3-03` [HIGH]:** Add `deleteFormOrigins` including `PUBLIC_API_ORIGIN` in `backend/server.js` so `POST /delete-account` succeeds on `https://api.hidin.app`.
3. **`R3-05` [HIGH]:** Implement full economy integrity, UUID `clientEventId`, daily XP/Coin caps, `lesson_failed_attempts` enforcement, `verseId` + 2,000-row cap, `syncClientStats` delta cap, and duel `accepted_at` + 18h cooldown in `pgStore.js`, `db.js`, and `server.js`.
4. **`R3-06` [HIGH]:** Eliminate all `localStorage` PII/legacy hashes, remove cross-user `OFFLINE_USERS` leaks, and rethrow `err.isServerError` across `frontend/src/api.js`.
5. **`R3-07` [HIGH]:** Harden `normalizeContact`, enforce email/conditional-E.164 validation, map Postgres `23505` → `409 Conflict`, and update `AuthModal.jsx` email fields.
6. **`R3-02` [CRITICAL — Repo Action]:** Whitelist `kjv-bible.json`, scrub `backend/data/database.json` from `.git/index` & Git history (`git filter-repo`), force-push sanitized refs, and add `git ls-files` CI assertion.

### Batch 2 — Hardening, UGC Moderation, Safe Areas & Automated Tests (Day 2)
1. **`R3-04` [HIGH]:** Add `GradleException` fail-fast guard to `frontend/android/app/build.gradle` and harden `build-apk.ps1` (default `Release`, HTTPS URL check, `apksigner verify`, no unsigned fallback).
2. **`R3-08` [MEDIUM]:** Create `004_drop_legacy_app_state.sql` and wire into `applyMigrationsAndCutover()`.
3. **`R3-09` [MEDIUM]:** Add `backend/data/kjv-bible.json` canonical KJV verification, Scunthorpe-safe moderation, `005_submission_reward_deferral.sql`, and complete Report/Block buttons in `HeadToHeadView.jsx`.
4. **`R3-11A` & `R3-11B` [MEDIUM/LOW]:** Add `safe-top safe-bottom` to `LessonEngine.jsx` (4 overlays) & `LessonRewardScreen.jsx` (2 overlays); remove dead `drawable-v24/ic_launcher_foreground.xml`; set `#1B4332` adaptive background; fix `"8-Character Transfer Code"` copy & docs.
5. **`R3-10` [MEDIUM]:** Tighten `engines.node` to `>=22.24.0 <23.0.0`, add `glob`/`minimatch` overrides in `frontend/package.json`, remove `--omit=dev`, author Vitest security regression tests (`api.security.test.js` & `secureTokenStore.test.js`), add frontend tests to `ci-security.yml`, and pin all GitHub Actions to 40-char SHAs.
6. **Agent #6 QA Gate:** Execute full Section 7 verification checklist (`QA-R3-01` through `QA-R3-14`) to confirm **≥ 93 / 100 Code GO**.

### Batch 3 — External Infrastructure Provisioning & Signed iOS/Android Release Builds (Day 3–4)
1. Take Neon snapshot `pre-r3-drop-app-state`, rotate `JWT_SECRET`, `OTP_HMAC_SECRET`, and exposed user password(s), provision Render Starter secrets, configure `hidin.app` & `api.hidin.app` DNS/TLS, verify Resend SPF/DKIM, and deploy backend + web.
2. Generate Android Upload Keystore (`.jks`) and Apple `.p12`/`.mobileprovision`/`.p8`; populate all GitHub Actions secrets.
3. Run `build-apk.ps1 -Mode Release` (deploying verified `HidIn-KJV.aab` & `HidIn-KJV.apk` to `C:\Users\andre\OneDrive\Documents\APKs\`) and trigger `.github/workflows/mobile-release.yml` for signed Android AAB + iOS `macos-26` TestFlight upload.

### Batch 4 — QA on Physical Devices & Store Submissions (Day 5–19)
1. Run physical Android & iPhone (TestFlight) end-to-end verification (auth, sync, lessons, duels, Report/Block, legal links, and in-app + web account deletion).
2. Submit Google Play **Closed Testing track** (14 consecutive days with ≥ 12 opted-in testers) and complete Data Safety + IARC forms.
3. Submit **Apple App Store** build for review with Privacy Nutrition Labels, screenshots, and App Review Notes (`reviewer_demo` credentials, 100% free Coins disclosure, Guideline 4.8 disclosure).
4. Promote Google Play to Production once the 14-day closed test gate completes.

---

## 7. Agent #6 QA Security Verification Checklist

Verify every item below passes after Agent #5 applies Batches 1 & 2:

- [ ] **QA-R3-01 (`R3-01` — Native Capacitor CORS):** Vitest confirms `IS_CAPACITOR=true` sends `credentials: 'omit'` + `Authorization: Bearer` / `X-Refresh-Token` in `api.request()` and `api.refreshAccessToken()`; backend test confirms `Origin: capacitor://localhost` and `Origin: https://localhost` return matching `Access-Control-Allow-Origin` with `Access-Control-Allow-Credentials` absent (`undefined`).
- [ ] **QA-R3-02 (`R3-02` — Git History Hygiene):** `!fs.existsSync('backend/data/database.json')`, `git ls-files backend/data/database.json` is empty, `git log --all -- backend/data/database.json` is empty, and Gitleaks passes cleanly.
- [ ] **QA-R3-03 (`R3-03` — External Deletion Portal):** `POST /delete-account` with valid `hidin_del_csrf` cookie + `_csrf` field + `Origin: https://api.hidin.app` returns HTTP `200` and permanently deletes account; `Origin: https://evil.example` returns HTTP `403`.
- [ ] **QA-R3-04 (`R3-04` — Fail-Fast Android Signing):** `gradlew.bat assembleRelease` without signing credentials exits non-zero with `GradleException`; `gradlew.bat assembleDebug` succeeds; `build-apk.ps1` defaults to `-Mode Release`, has zero `app-release-unsigned.apk` references, enforces HTTPS `VITE_API_BASE_URL`, and runs `apksigner verify --verbose`.
- [ ] **QA-R3-05 (`R3-05` — Lesson Validation, UUID & Daily Caps):** `POST /api/lessons/complete` rejects fabricated `custom-fake-l7` (`400`) and missing/non-UUID `clientEventId` (`400`); replaying a UUID returns `duplicate: true` with 0 XP/Coins; completions beyond daily limits clamp at `600 XP` / `120 Coins`.
- [ ] **QA-R3-06 (`R3-05` — Unit Exam Fail-Attempt Gate):** `POST /api/lessons/pass-by-attempts` returns `403` with 0 recorded failures; after 2 `isPassed: false` submissions, returns `200` and passes the exam.
- [ ] **QA-R3-07 (`R3-05` — Verse Cap & Duel Timing):** `POST /api/progress/verse-result` rejects invalid `verseId` (`400`) and enforces 2,000-row cap; `sync-stats` clamps `times_correct` delta to `<= +25`; duel score submitted `< 3s` after `accepted_at` returns `400`; second 10-min study bonus within 18h is not double-awarded.
- [ ] **QA-R3-08 (`R3-06` — Zero `localStorage` PII & Cache Isolation):** Seeding legacy `contact`/`local_pw_hash` and calling `api.initSession()` scrubs all keys; subsequent streak/lesson/duel writes keep `localStorage` free of `contact`, `password_hash`, and `local_pw_hash`; offline `getProfile('other')` and `searchUsers('other')` return zero cross-user data.
- [ ] **QA-R3-09 (`R3-06` — Policy Error Propagation):** Mocked server `403`/`404`/`409` responses cause `addFriend`, `completeChallenge`, `repairStreak`, and `buyStreakFreeze` to reject with `err.isServerError === true` and leave local state uncorrupted.
- [ ] **QA-R3-10 (`R3-07` — Strict Contact Validation & `23505` → `409`):** `POST /api/auth/register` rejects `"abcde"` and phone numbers (when `TWILIO_*` unset) with `400`; duplicate/concurrent email returns `409 Conflict` (never `500`); malformed `/api/auth/forgot-password` returns `400`.
- [ ] **QA-R3-11 (`R3-08` — Legacy `app_state` Purge):** `004_drop_legacy_app_state.sql` drops `app_state` when `003_migrated_app_state_v1` exists; `SELECT to_regclass('public.app_state')` returns `NULL` on staging/test Postgres and `DELETE FROM users` leaves zero PII residue.
- [ ] **QA-R3-12 (`R3-09` — KJV Moderation, Deferred Payouts & Duel Report/Block):** Non-KJV text for `John 3:16` returns `400`; valid KJV text containing benign phrases (`"his lute"`) succeeds (`201`, `pending_review`) with 0 immediate XP/Coins until moderator approval grants `+30 XP / +10 Coins` once; `HeadToHeadView.jsx` exposes Report & Block on search, incoming duel invites, duel cards, leaderboard rows, and Compare modal.
- [ ] **QA-R3-13 (`R3-10` — Supply Chain, Tests & CI Pinning):** `npm run audit:security` (full frontend + backend, no `--omit=dev`) exits 0 with 0 vulnerabilities; `npm run test:security` and `npm run test:frontend` pass 100%; `npm --prefix frontend run build` succeeds; `engines.node` is `>=22.24.0 <23.0.0`; all workflow actions are pinned to 40-char SHAs.
- [ ] **QA-R3-14 (`R3-11A` & `R3-11B` — Safe Areas, Assets & Copy):** All 4 `LessonEngine.jsx` and both `LessonRewardScreen.jsx` `fixed inset-0` overlays include `safe-top safe-bottom`; `drawable-v24/ic_launcher_foreground.xml` is deleted; `ic_launcher_background.xml` is `#1B4332`; grep for `"6-digit"` / `"6-Digit"` in `frontend/src` returns 0 hits; Web + Capacitor sync smoke test passes cleanly.
