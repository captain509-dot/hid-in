# Cloud Hosting Guide — Hid In (KJV Scripture Memory)

This guide covers deploying **Hid In — KJV Scripture Memory** on **Render** with a permanent **Neon PostgreSQL** database (normalized 13-table schema with ACID transactions), automatic HTTPS, and Resend transactional email.

---

## Architecture Overview

- **Backend & Web Service (Render)**: Node.js Express API + built React/Vite PWA (`render.yaml` configured for Render Starter tier for zero cold-start sleep).
- **Database (Neon PostgreSQL)**: Serverless PostgreSQL (`DATABASE_URL`) storing all 13 normalized tables (`users`, `refresh_tokens`, `completed_lessons`, `lesson_failed_attempts`, `user_progress`, `daily_study_time`, `custom_courses`, `friends`, `challenges`, `submitted_responses`, `user_blocks`, `content_reports`, `device_transfer_codes`).
- **Transactional Email (Resend)**: Out-of-band email password reset codes and 24-hour UGC moderation alerts.
- **Default Cloud API URL**: `https://hid-in.onrender.com/api` (overrideable at build time via `VITE_API_BASE_URL`, e.g., `https://api.hidin.app/api` once custom domains are configured).

---

## Step-by-Step Deployment

### Step 1: Provision Neon PostgreSQL
1. Create a project at [Neon.tech](https://neon.tech).
2. Copy the pooled PostgreSQL connection string (`postgresql://...?sslmode=require`).
3. Database migrations in `backend/migrations/` run automatically on server boot and initialize the normalized schema.

### Step 2: Deploy on Render
1. Push your repository to GitHub (never commit `backend/data/database.json` or `.env` secrets).
2. In [Render.com](https://render.com), select **New +** &rarr; **Blueprint** (or **Web Service**) and connect your GitHub repository.
3. Render reads `render.yaml`:
   - **Build Command**: `cd frontend && npm ci && npm run build && cd ../backend && npm ci`
   - **Start Command**: `cd backend && node server.js`
   - **Plan**: Starter (recommended for always-on mobile & web sync; Free tier works for staging with idle spin-down)

### Step 3: Configure Required Render Environment Variables
In Render Dashboard &rarr; **Environment**, set:
- `NODE_ENV=production`
- `DATABASE_URL` — your Neon PostgreSQL connection string
- `JWT_SECRET` — strong random 64+ character hex secret
- `OTP_HMAC_SECRET` — strong random 64+ character hex secret
- `RESEND_API_KEY` — Resend API key (with verified sender domain, e.g., `noreply@hidin.app`)
- `MAIL_FROM` — e.g. `Hid In <noreply@hidin.app>`
- `ADMIN_MODERATION_TOKEN` — strong secret for moderation queue endpoints
- `REVIEWER_DEMO_PASSWORD` — password for the seeded `reviewer_demo` App Review account
- `PUBLIC_API_ORIGIN` & `ALLOWED_ORIGINS` — e.g. `https://hid-in.onrender.com` (or `https://api.hidin.app` + `https://hidin.app`)

### Step 4: Verify Health & Legal Endpoints
Confirm all endpoints return HTTP `200` over HTTPS:
- `https://hid-in.onrender.com/api/health` &rarr; confirms `"mode": "postgres"` and `"persistent": true`
- `https://hid-in.onrender.com/privacy`
- `https://hid-in.onrender.com/terms`
- `https://hid-in.onrender.com/delete-account`

---

## Custom Domain Setup (Production Launch)

For production Web + Store launch, attach custom domains sharing the same eTLD+1 (`hidin.app` for web, `api.hidin.app` for API) so `SameSite=Lax` web cookies work seamlessly across subdomains, verify `noreply@hidin.app` SPF/DKIM in Resend, and build mobile releases with:

```powershell
$env:VITE_API_BASE_URL = "https://api.hidin.app/api"
.\build-apk.ps1 -Mode Release
```

---

## Installing on Mobile Devices

- **Android (Native)**: Build and deploy a signed Release AAB/APK via `.\build-apk.ps1 -Mode Release` (outputs verified `HidIn-KJV.aab` and `HidIn-KJV.apk` to `C:\Users\andre\OneDrive\Documents\APKs\`).
- **iOS (Native)**: Trigger `.github/workflows/mobile-release.yml` on `macos-26` to upload to TestFlight / App Store Connect.
- **PWA (Safari / Chrome)**: Open your live HTTPS URL and choose **Add to Home Screen** / **Install App**.
