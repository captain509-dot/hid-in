# Sword of the Spirit (KJV)
### Fundamental Independent Baptist Scripture Memory & Soulwinning Training App

A Duolingo-style, gamified Scripture memory and soulwinning preparation app built strictly on the **King James Version (KJV)** of the Holy Bible.

---

## Key Features

1. **Pathway of Salvation (Duolingo Style)**:
   - **Unit 1: The Romans Road** (Romans 3:10, 3:23, 6:23, 5:8, 10:9, 10:10, 10:13)
   - **Unit 2: Grace vs Works** (Ephesians 2:8-9, Titus 3:5, Galatians 2:16)
   - **Unit 3: The Deity of Jesus Christ** (John 1:1, 1:14, 14:6, 1 Timothy 3:16, Acts 4:12)
   - **Unit 4: Eternal Security (Once Saved, Always Saved)** (1 John 5:13, John 10:28-29, John 5:24)
   - **Unit 5: The Judgment & Lake of Fire** (Revelation 20:12, 20:15, Hebrews 9:27)
   - **Unit 6: The Soulwinner's Mandate** (Proverbs 11:30, Daniel 12:3, Matthew 28:19-20)

2. **Gamification & Mechanics**:
   - **Daily Challenge & Streaks**: Continuous flame counter (🔥) rewarding daily fidelity.
   - **Talents (Gems 💎) & XP (⚡)**: Earned through faithful practice and scripture defense.
   - **No Punitive Heart Loss**: No hearts system! Users never lose points or get locked out for mistakes. Incorrect answers loop back to the end of the lesson so they master the scripture before finishing.
   - **Replayability**: Any completed challenge or lesson can be repeated anytime.

3. **5 Scripture Challenge Game Modes**:
   - **Reference Match ("Where is this verse?")**: Given the passage text, choose the correct KJV citation.
   - **Fill in the Blank**: Tap the missing key theological words.
   - **Word Bank / Scramble**: Reconstruct the exact King James verse phrase by phrase.
   - **Repeat Entire Verse (Full Recitation)**: Unlocks only after learning a verse for at least 2 days; uses first-letter rapid recall (capped at 1 per session).
   - **"What's Your Response?" (Evangelism Roleplay)**: Real-life objections asked by unbelievers answered solely with multiple choice KJV scripture passages.

4. **Community Verse Submissions**:
   - Users can suggest additional KJV verses to answer specific questions in "What's Your Response?" to enrich the soulwinning defense pool.

5. **Soulwinner's Pocket Witness Tool**:
   - A quick-reference lookup drawer organized by soulwinning topic with large font and 1-tap copy, designed for door-to-door or street evangelism.

6. **Custom Review Deck ("Weak Verses")**:
   - Verses where mistakes were made are automatically collected in a dedicated practice deck until mastered.

7. **Friends & 1v1 Verse Memory Duels**:
   - Search other believers by unique username.
   - View their Duolingo-style public profile (Streak, Gems, XP, Verses Memorized, Badges).
   - Challenge friends to a 5-verse head-to-head memory duel.

8. **Frictionless Authentication**:
   - Register with a unique username, password, and SMS phone number or email.
   - Persistent login: users stay logged in across sessions (stored in local storage).
   - Password reset via 6-digit confirmation code.

---

## Platform Deployment: Android APK & iOS Web App

### Option A: Progressive Web App (PWA) — Zero Installation Warnings
1. Open the app in Safari on iOS: Tap **Share** &rarr; **Add to Home Screen**.
2. Open in Google Chrome on Android: Tap the **Install App** banner.
3. **No security warnings, no sideload flags, works completely offline.**

### Option B: Native Android APK
The project includes a Capacitor-configured Android project under `frontend/android`.
To build the `.apk`:
```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "C:\Users\andre\AppData\Local\Android\Sdk"
cd frontend/android
./gradlew assembleDebug
```
Output APK is located at:
`frontend/android/app/build/outputs/apk/debug/app-debug.apk`

---

## How to Get Google Play Approved & Avoid Installation Warnings

When self-distributing raw `.apk` files outside the Google Play Store, Android displays a *"Blocked by Play Protect"* or *"File might be harmful"* warning because the APK lacks Google Play developer verification.

To bypass or eliminate this warning:

### 1. Release Keystore Signing (Crucial)
Debug APKs always trigger warnings. Build a release APK signed with your own private cryptographic keystore:
```powershell
keytool -genkey -v -keystore sword-release-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias sword-key
```

### 2. Submit to Google Play Protect for Whitelisting (Free)
If you wish to distribute the APK directly from your church or ministry website:
- Visit Google's [Play Protect Whitelisting Portal](https://support.google.com/googleplay/android-developer/contact/protectappeals).
- Submit your signed APK download link. Google scans the file, confirms it is clean of malware, and removes the Play Protect warning flag for all Android users.

### 3. Google Play Store Submission
To publish officially on Google Play:
1. Register a Google Play Developer Account at `play.google.com/console` ($25 one-time fee).
2. Generate an Android App Bundle (`.aab`):
   ```powershell
   ./gradlew bundleRelease
   ```
3. Create your store listing with screenshots and privacy policy.
4. Upload to **Internal Testing** or **Production Track** for automated Google Play approval.

---

## Running the Application Locally

1. **Start the API & Web App**:
   ```powershell
   cd backend
   node server.js
   ```
2. Open `http://localhost:4000/` in any browser or mobile browser on your local network.
