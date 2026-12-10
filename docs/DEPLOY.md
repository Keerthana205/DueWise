# Deploying DueWise (Zero-Cost Stack)

Architecture:
- **Frontend:** GitHub Pages (`frontend/`)
- **Backend:** Vercel Hobby (single Python FastAPI Function, root directory `backend`, Python `3.13`, `maxDuration: 60`)
- **Database:** Neon Free PostgreSQL (pooled connection string)

---

## Step 0: Secret Scan & Push to GitHub

Before pushing to a public repository, run these two secret checks from the project root:

```bash
git log --all --oneline -- .env
git log --all --oneline -S"AIza"
```

Both commands must print **nothing**. If either prints a commit, stop and do not push.

Once both checks pass:
1. Create an empty public GitHub repository named `duewise` (do **not** add a `README` or `.gitignore`).
2. Link and push your local `main` branch:
   ```bash
   git remote add origin https://github.com/<USERNAME>/duewise.git
   git branch -M main
   git push -u origin main
   ```

---

## Step 1: Create the Neon PostgreSQL Database

1. Sign in to [Neon](https://neon.tech) and create a new project (free tier).
2. In the Neon dashboard, select **Pooled connection** (`-pooler` in the hostname) and copy the connection string (`postgresql://user:password@ep-...-pooler...neon.tech/neondb?sslmode=require`).
   - Do **not** use the unpooled direct URL for Vercel serverless functions.
   - DueWise automatically converts `postgresql://` to `postgresql+psycopg://`, enforces `sslmode=require`, and uses `NullPool` so connections are not held open across invocations.

---

## Step 2: Initialize Database Tables Once

Run the one-time table creation script from your laptop using your Neon pooled `DATABASE_URL` (and any `SECRET_KEY` value):

Windows (PowerShell):
```powershell
cd backend
$env:DATABASE_URL="postgresql://YOUR-NEON-POOLED-URL"
$env:SECRET_KEY="temp-init-key"
.\.venv\Scripts\python scripts/init_db.py
```

macOS / Linux:
```bash
cd backend
DATABASE_URL="postgresql://YOUR-NEON-POOLED-URL" SECRET_KEY="temp-init-key" .venv/bin/python scripts/init_db.py
```

---

## Step 3: Deploy the Backend to Vercel

1. Sign in to [Vercel](https://vercel.com) (Hobby plan) and click **Add New -> Project**.
2. Import your GitHub repository.
3. Set **Root Directory** to `backend`.
4. Leave Build & Output settings at their defaults (`backend/vercel.json` sets `maxDuration: 60` on `app/main.py`, and `backend/.python-version` pins Python `3.13`).
5. Add these **Environment Variables** in Vercel Project Settings (never commit secrets to git):
   - `SECRET_KEY` (generate a strong random string, e.g. `python -c "import secrets; print(secrets.token_urlsafe(32))"`)
   - `DATABASE_URL` (your Neon **pooled** `postgresql://...` connection string)
   - `GEMINI_API_KEY` (your Google Gemini API key)
   - `GEMINI_MODEL` (use the same model ID as your local `.env`, currently `gemini-3.5-flash-lite`; do not use models with a 20 requests a day free limit)
   - `CORS_ORIGINS` (temporary `http://127.0.0.1:5500` until Step 5, then your GitHub Pages origin)
   - `EXTRACTION_DAILY_LIMIT` (`30`)
   - `GLOBAL_DAILY_AI_LIMIT` (`300`)
   - `MAX_NEW_USERS_PER_DAY` (`50`)
6. Click **Deploy** and copy your deployed backend URL (for example, `https://duewise-api.vercel.app`).

---

## Step 4: Point the Frontend at Your Vercel Backend

1. Open `frontend/js/config.js` and set `API_BASE` to your exact Vercel URL (no trailing slash):
   ```js
   export const API_BASE = "https://duewise-api.vercel.app";
   ```
2. Open `frontend/index.html` and replace `https://YOUR-VERCEL-APP.vercel.app` in the `<meta http-equiv="Content-Security-Policy" ...>` `connect-src` list with your exact Vercel origin:
   ```html
   connect-src 'self' http://127.0.0.1:8000 http://localhost:8000 https://duewise-api.vercel.app
   ```
3. Commit and push these two edits to `main`.

---

## Step 5: Enable GitHub Pages & Lock Down CORS

1. In your GitHub repository, go to **Settings -> Pages**.
2. Under **Build and deployment -> Source**, select **GitHub Actions**.
3. Wait for the **Deploy Frontend to GitHub Pages** workflow to finish and note your Pages origin (`https://<USERNAME>.github.io`).
4. In Vercel Project Settings -> **Environment Variables**, update `CORS_ORIGINS` to your exact GitHub Pages origin with **no path and no trailing slash**:
   ```text
   https://<USERNAME>.github.io
   ```
5. Trigger a **Redeploy** in Vercel so the updated `CORS_ORIGINS` takes effect.

---

## Step 6: Post-Deploy Smoke-Test Checklist

- [ ] `GET https://<your-vercel-app>.vercel.app/health` returns `{"status":"ok"}`.
- [ ] Open `https://<USERNAME>.github.io/<REPO>/` (or `https://<USERNAME>.github.io/`): Sign-in page shows the server warm-up notice until `/health` responds, with zero browser console or CSP errors.
- [ ] Create a fresh account and verify it signs in and loads the empty Deadlines screen.
- [ ] Paste a sample message on **Add from text**, verify the privacy notice, run **Find deadlines**, review, and save.
- [ ] Mark a deadline done, toggle **Show completed**, and generate **What to do first** summary.
- [ ] Click **Download .ics** and verify a valid `.ics` file downloads.
- [ ] Sign out, sign back in, open **Settings**, and delete the test account (verify `204` and redirect to Sign in).
