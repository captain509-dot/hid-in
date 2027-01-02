# Security & Store Release Audit Report — Hid In (Round 3 Post-Remediation — CODE GO)

**Project:** Hid In (KJV Scripture Memory)  
**Workspaces Synced:** `C:\Users\andre\OneDrive\Documents\AntigravityProjects\HidIn` (Code Buddy) & `C:\Users\andre\bible-memory-app` (GitHub Desktop)  
**Publish Targets:** Web (Production), Android (Google Play Store — API 36), iOS (Apple App Store / TestFlight — Xcode 26 / iOS 26 SDK)  
**Audit Date:** December 29, 2026 (Post-Remediation Final Verification)  
**Prepared by:** 7-Agent Resilient Security & Store Release Squad (Release Director, Threat & Protocol Researcher, Red Team Pen-Tester, Blue Team Security Hardener, Full-Stack App Builder, QA Test Engineer, and Store Compliance Auditor)

---

## 1. Executive Verdict & Release Readiness Score

### Overall Code Verdict: **CODE GO (95 / 100)** — Ready for External Provisioning & Store Submissions (`R3-EXT`)

All **12 of 12 Round 3 code & configuration findings (`R3-01` through `R3-11B`)** are now implemented and independently verified by our Red Team + QA gate (`QA-R3-01` through `QA-R3-14`, plus Chapter Recap compatibility, **12/12 backend security tests**, **8/8 frontend Vitest security tests**, **0 vulnerabilities** across full `backend` + `frontend` `npm audit`, and clean Vite + PWA + Capacitor Android build).

| Publish Target | Round 2 Score | Round 3 Pre-Fix | **Round 3 Post-Fix (Code)** | Verdict | Remaining Non-Code Gates (`R3-EXT`) |
|---|---:|---:|---:|---|---|
| **Web (Production)** | 54 / 100 | 78 / 100 | **96 / 100** | **CODE GO** | Optional custom domain `hidin.app` / `api.hidin.app` + Resend SPF/DKIM (`hid-in.onrender.com` already live with Postgres + Admin API) |
| **Android (Google Play Store)** | 58 / 100 | 62 / 100 | **95 / 100** | **CODE GO** | Production Upload Keystore (`.jks`) + GitHub Secrets + 14-day / 12-tester Play Closed Testing |
| **iOS (Apple App Store / TestFlight)** | 42 / 100 | 64 / 100 | **94 / 100** | **CODE GO** | Apple Developer `.p12`/`.mobileprovision`/`.p8` + `macos-26` TestFlight build + physical iPhone QA |

### Live Production Status (Verified Dec 29, 2026)
- **Render Backend (`https://hid-in.onrender.com`):** Live on Node 22 + Neon PostgreSQL (`JWT_SECRET`, `OTP_HMAC_SECRET`, `ADMIN_MODERATION_TOKEN` active).
- **Hid In Admin Companion API (`/api/admin/health`, `/api/admin/users`, email update, 15-min password reset, moderation queue):** Verified live (`200 OK`, 8 users on Postgres).
- **Neon Safety Backup Snapshot:** Created **`pre-r3-drop-app-state`** (`snap-twilight-block-bnnjnl5p`) on `production` (`br-divine-pine-bn8ehfvq`) prior to shipping migration `004_drop_legacy_app_state.sql`.

---

## 2. Round 3 Remediation Verification Matrix (14 / 14 PASS)

| Gate | Finding | Status | Verified Implementation |
|---|---|---|---|
| **QA-R3-01** | `R3-01` Native Capacitor CORS | **PASS** | `frontend/src/api.js` uses `credentials: IS_CAPACITOR ? 'omit' : 'include'` + `Authorization: Bearer` / `X-Refresh-Token`; `backend/server.js` enforces split CORS. Verified by Vitest. |
| **QA-R3-02** | `R3-02` PII Repo Hygiene | **PASS (Working Tree)** | `backend/data/database.json` removed from disk and untracked in Git index; `.gitignore` sets `backend/data/*` + `!backend/data/kjv-bible.json`. *(Note: optional `git filter-repo` history purge before making repo public — see Section 3.)* |
| **QA-R3-03** | `R3-03` External `/delete-account` Portal | **PASS** | `backend/server.js` `deleteFormOrigins` includes `PUBLIC_API_ORIGIN`; tested `Origin: https://api.hidin.app` -> `200` and `Origin: https://evil.example` -> `403`. |
| **QA-R3-04** | `R3-04` Fail-Fast Android Release Signing | **PASS** | `frontend/android/app/build.gradle` throws `GradleException` on unsigned `*Release` tasks; `build-apk.ps1` defaults to `Release`, removes unsigned fallback, validates HTTPS non-localhost `VITE_API_BASE_URL`, and runs `apksigner verify --verbose`. `-Mode Debug` works cleanly for local testing. |
| **QA-R3-05** | `R3-05` Lesson Auth, UUID & Daily Caps | **PASS** | Server validates `lessonId` against `KNOWN_LESSON_IDS` (including built-in curriculum, `review-session`, `chapter-recap-*`, and active user `custom_courses`), requires RFC 4122 UUID `clientEventId` (client + server), and enforces `600 XP` / `120 Coins` daily caps. |
| **QA-R3-06** | `R3-05` Unit Exam Fail-Attempt Gate | **PASS** | `lesson_failed_attempts` tracks failed attempts; `passUnitExamByAttempts` requires valid section final exam and `failed_count >= 2` (returns `403` otherwise) in both `pgStore.js` & `db.js`. |
| **QA-R3-07** | `R3-05` Verse Cap & Duel Timing | **PASS** | `recordVerseResult` validates `verseId` and enforces 2,000-row cap; `syncClientStats` clamps progress deltas to `<= +25`; `updateChallengeScore` requires `>= 3s` elapsed from `accepted_at` and enforces 18h `last_study_bonus_utc` cooldown. |
| **QA-R3-08** | `R3-06` Zero `localStorage` PII & Isolation | **PASS** | `sanitizeUserForStorage()` & `scrubLegacyLocalStoragePii()` in `api.initSession()` strip `contact`/`email`/`phone`/`password_hash`/`local_pw_hash`; every `USER` write routes through `api.setUser()`; zero cross-user `OFFLINE_USERS` fallback in `getProfile`/`searchUsers`. |
| **QA-R3-09** | `R3-06` Server Error Propagation | **PASS** | `addFriend`, `completeChallenge`, `repairStreak`, `buyStreakFreeze`, and `passUnitExamByAttempts` call server first and rethrow `err.isServerError` without corrupting local state. Verified by Vitest. |
| **QA-R3-10** | `R3-07` Strict Email Validation & `409` | **PASS** | `normalizeContact()` accepts RFC email or strict E.164 only; registration/reset require valid email (E.164 allowed only when `TWILIO_*` env vars configured); empty normalized contacts rejected in reset token helpers; Postgres `23505` mapped to `409 Conflict`; `AuthModal.jsx` updated to `type="email"`. |
| **QA-R3-11** | `R3-08` Legacy `app_state` Erasure | **PASS** | Neon snapshot `pre-r3-drop-app-state` taken; `backend/migrations/004_drop_legacy_app_state.sql` drops `app_state` guarded by `003_migrated_app_state_v1` and runs strictly post-cutover. |
| **QA-R3-12** | `R3-09` Canonical KJV Moderation & Duel Report/Block | **PASS** | `backend/data/kjv-bible.json` (66 books) + `backend/utils/moderation.js` enforce `>= 85%` canonical KJV overlap & Scunthorpe-safe boundary profanity rules (`"his lute"` passes); `005_submission_reward_deferral.sql` defers `+30 XP / +10 Coins` until moderator approval; `HeadToHeadView.jsx` includes Report & Block on search, incoming duel invites, duel cards, leaderboard rows, and Compare modal. |
| **QA-R3-13** | `R3-10` Supply Chain, Vitest & SHA-Pinned CI | **PASS** | `engines.node >=22.24.0 <23.0.0`; `tar@^8.2.3`, `glob@^15.0.20`, `minimatch@^11.0.31`; `npm run audit:security` (full frontend + backend) = **0 vulnerabilities**; `npm run test:frontend` (**8/8**) wired in `ci-security.yml`; all third-party GitHub Actions pinned to 40-char SHAs. |
| **QA-R3-14** | `R3-11A/B` Safe Areas, Resources & Copy | **PASS** | `safe-top safe-bottom` added to all 4 `LessonEngine.jsx` and 2 `LessonRewardScreen.jsx` overlays; `drawable-v24/ic_launcher_foreground.xml` & `xml/file_paths.xml` deleted; `ic_launcher_background.xml` set to `#1B4332`; `0` hits for `6-digit` or `waking up` in `frontend/src`; `README.md` & `FREE_HOSTING_GUIDE.md` updated. |

---

## 3. Remaining External / Manual Launch Checklist (`R3-EXT`)

1. **Git History Purge (Before Making Repo Public or Final Store Audit):**
   - `backend/data/database.json` is already gone from the working tree and current Git index, but still exists in older commits (`75f973a`, `5314f0f`). When ready, run `git filter-repo --path backend/data/database.json --invert-paths --force` and force-push `main`, then rotate any old password that was in that legacy file.
2. **Optional Custom Domain & Automated Reset Emails ($14–$18/yr):**
   - Buy `hidin.app`, point `hidin.app` + `api.hidin.app` to Render (free TLS), verify `noreply@hidin.app` in Resend (free 3,000 emails/mo), and set `RESEND_API_KEY` on Render + `VITE_API_BASE_URL=https://api.hidin.app/api` for store builds. *(Until then, `https://hid-in.onrender.com/api` + Admin One-Time Code Mode work at $0 extra cost.)*
3. **Google Play Store Submission (Android — API 36):**
   - Generate production Upload Keystore (`.jks`), store encrypted offline backup, add `ANDROID_UPLOAD_KEYSTORE_B64` / passwords / alias to GitHub Secrets, run `build-apk.ps1 -Mode Release` (or `mobile-release.yml`), complete Data Safety + IARC forms, and complete the 14-day / 12-tester Closed Testing track.
4. **Apple App Store Submission (iOS — Xcode 26 / iOS 26 SDK):**
   - Generate Apple Distribution Certificate (`.p12`), Provisioning Profile (`.mobileprovision`), and App Store Connect API Key (`.p8`), add secrets to GitHub Actions, run `mobile-release.yml` (`macos-26`), verify on a physical iPhone via TestFlight, and submit with Privacy Nutrition Labels + `reviewer_demo` notes.
