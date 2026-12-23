# Free Cloud Hosting Guide for "Hid In"

This guide explains how to host **Hid In** completely for **FREE** with automatic HTTPS, persistent accounts, global 1v1 duels, and zero server maintenance.

---

## Recommended Free Host: Render.com

[Render.com](https://render.com) offers a generous **Free Tier Web Service** that will run your Node.js backend and serve the PWA web app under a custom URL like `https://hid-in.onrender.com`.

### Why Render is Best for Hid In:
1. **100% Free**: No credit card required.
2. **Automatic SSL / HTTPS**: Required for iOS PWA installation and Android security.
3. **Persistent Cloud Database**: Users register from anywhere in the world and their progress, streaks, gems, and badges are saved in the cloud.
4. **Global 1v1 Duels**: Allows friends on cellular data or in different cities to find each other by username and duel in real time.

---

### Step-by-Step Deployment (5 Minutes)

#### Step 1: Create a Free GitHub Repository
1. Log into your [GitHub.com](https://github.com) account.
2. Create a new repository named `hid-in-kjv`.
3. Push your `bible-memory-app` code to GitHub:
   ```powershell
   cd C:\Users\andre\bible-memory-app
   git init
   git add .
   git commit -m "Initial commit of Hid In KJV"
   git branch -M main
   git remote add origin https://github.com/<your-username>/hid-in-kjv.git
   git push -u origin main
   ```

#### Step 2: Connect to Render
1. Go to [Render.com](https://render.com) and click **Sign Up** (choose "Sign in with GitHub").
2. Click **New +** &rarr; **Web Service**.
3. Select your `hid-in-kjv` repository.
4. Render will read the included `render.yaml` automatically:
   - **Build Command**: `cd frontend && npm install && npm run build && cd ../backend && npm install`
   - **Start Command**: `cd backend && node server.js`
   - **Plan**: Free
5. Click **Create Web Service**.

#### Step 3: Your App is Live!
Render will build and give you a public URL such as:
`https://hid-in.onrender.com`

---

### Step 3: Add Permanent Free Cloud Database (Required for Cross-Device Sync!)

Render's free web tier resets its local filesystem whenever the server sleeps (~15 min idle) or redeploys. To make sure accounts, XP, streaks, coins, and lessons **never wipe** and always sync between your phone and computer:

1. Create a free PostgreSQL database at [Neon.tech](https://neon.tech) (free forever, no credit card) or [Supabase](https://supabase.com).
2. Copy the PostgreSQL **Connection String** (`postgresql://...`).
3. In your Render Web Service dashboard, open **Environment** &rarr; **Add Environment Variable**:
   - **Key**: `DATABASE_URL`
   - **Value**: paste your PostgreSQL connection string
4. Click **Save Changes** (Render will automatically redeploy).
5. Visit `https://hid-in.onrender.com/api/health` and confirm `"mode": "postgres"` and `"persistent": true`!

---

## How Users Install on iOS & Android

Once your Render URL is live:
- **iOS Users (iPhone / iPad)**:
  Open `https://hid-in.onrender.com` in Safari &rarr; Tap **Share** &rarr; Tap **Add to Home Screen**.
- **Android Users**:
  Open `https://hid-in.onrender.com` in Chrome &rarr; Tap **Install App**, or download the native APK from your OneDrive!
