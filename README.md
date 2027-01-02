# Hid In — KJV Scripture Memory

> *"Thy word have I hid in mine heart, that I might not sin against thee."* — Psalm 119:11 (KJV)

A structured, gamified Scripture memory and soulwinning training application built exclusively on the **King James Version (KJV)** of the Holy Bible for Web (PWA), Android (Google Play / Capacitor), and iOS (App Store / Capacitor).

---

## Key Features

1. **Structured KJV Learning Journeys & Custom Courses**:
   - **Soulwinning & Salvation Pathways**: Romans Road, Grace vs. Works, Deity of Jesus Christ, Eternal Security, The Judgment & Lake of Fire, and The Soulwinner's Mandate.
   - **Chapter-by-Chapter Tracks & Optional Chapter Recaps**: Progressive 8-lesson units with built-in recaps of previously learned verses and same-chapter sequence drills.
   - **Custom Course Builder**: Search any passage in the full KJV Bible (`kjv-bible.json`), build custom courses, and weave in previously learned or hard review verses.

2. **Interactive Scripture Drill Modes**:
   - **Reference Match & Reverse Reference**: Match KJV scripture texts to exact citations from the same chapter.
   - **Fill in the Blank & Phrase Completion**: Strengthen phrase-by-phrase recall.
   - **Word Bank Assembly (Smart Word Freeze)**: Reconstruct phrases and full verses while retaining correctly ordered runs on retries.
   - **Biblical Verse Ordering & First-Letter Recitation**: Build sequential chapter fluency and full-verse recall.
   - **"What's Your Response?" (Evangelism Roleplay)**: Answer real-world gospel questions with KJV scripture and submit moderated community KJV verses.

3. **Encouraging Gamification (100% Free — Zero IAP)**:
   - **Cumulative XP, Coins & Daily Streaks**: Earn XP for friend rankings and free Coins for Streak Freezes and Streak Restores.
   - **No Punitive Hearts**: Incorrect answers loop back for mastery without locking you out.
   - **Weak Verses Review Deck & Pocket Witness**: Automatically tracks verses needing review alongside a quick-reference evangelism drawer.

4. **Friends Leaderboard, 1v1 Duels & Community Safety**:
   - Search believers by username, compare lifetime metrics (XP, Study Time, Levels Passed, Accuracy, Streak, Verses, Duel Wins), and compete in 1v1 Scripture Duels.
   - Built-in **Report & Block** controls across friend search, incoming duel invites, duel cards, leaderboard rows, comparison modals, profiles, and community responses.

5. **Security, Privacy & Cross-Device Cloud Sync**:
   - **Normalized 13-Table PostgreSQL Backend (Neon)**: ACID-transactional persistence across `users`, `refresh_tokens`, `completed_lessons`, `lesson_failed_attempts`, `user_progress`, `daily_study_time`, `custom_courses`, `friends`, `challenges`, `submitted_responses`, `user_blocks`, `content_reports`, and `device_transfer_codes` with `ON DELETE CASCADE`.
   - **Hardened Auth**: `HttpOnly; Secure; SameSite=Lax` cookies on Web; hardware-backed iOS Keychain / Android Keystore tokens on native Capacitor apps; 8-character single-use cross-device transfer codes; out-of-band email password resets via Resend.
   - **Full Account Deletion**: Available both in-app (Profile &rarr; Delete Account) and via the public `/delete-account` web portal.

---

## Local Development

1. **Install dependencies**:
   ```powershell
   npm --prefix frontend install
   npm --prefix backend install
   ```
2. **Start the backend API** (uses PostgreSQL when `DATABASE_URL` is configured, or local fallback for dev):
   ```powershell
   cd backend
   node server.js
   ```
3. **Start the Vite dev server**:
   ```powershell
   npm --prefix frontend run dev
   ```
4. **Run automated test suites & security checks**:
   ```powershell
   npm run test:security
   npx --prefix frontend vitest run
   npm --prefix frontend run build
   ```

---

## Platform Deployment: Web, Android & iOS

### Web (Render Starter + Neon PostgreSQL)
See [FREE_HOSTING_GUIDE.md](FREE_HOSTING_GUIDE.md) for the full Render + Neon PostgreSQL deployment and custom domain (`hidin.app` / `api.hidin.app`) setup guide.

### Android (Capacitor — API 36 / Google Play)
Release builds require signing credentials (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` or `frontend/android/keystore.properties`). Gradle fails fast if release signing is missing.

- **Signed Release AAB + APK** (default mode, verified via `apksigner verify --verbose` and deployed to `C:\Users\andre\OneDrive\Documents\APKs\`):
  ```powershell
  .\build-apk.ps1 -Mode Release
  ```
- **Local Debug APK**:
  ```powershell
  .\build-apk.ps1 -Mode Debug
  ```

### iOS (Capacitor — Xcode 26 / iOS 26 SDK via GitHub Actions)
Native iOS archives (`.ipa`) and automated TestFlight uploads run on GitHub Actions `macos-26` via `.github/workflows/mobile-release.yml` with `PrivacyInfo.xcprivacy` verification and App Store Connect API key upload.
