# Production-Ready YouTube + Facebook + Instagram + TikTok + Pinterest Media Downloader (Next.js + FastAPI)

This repository contains a deployable monorepo:

- `frontend/`: Next.js app (deploy on Vercel)
- `backend/`: FastAPI + `yt-dlp` + `ffmpeg` API (deploy on Render)

You can:
- Probe a YouTube, Facebook, Instagram, TikTok, or Pinterest URL (including `pin.it` short links)
- Choose output type: `mp3` or `mp4`
- Select bitrate/quality
- Create async jobs
- Poll job status
- Download generated output file

## Important usage note

Use this only for content you own or have permission to download. Respect platform terms and copyright law in your region.

## Architecture

- Browser calls frontend proxy routes:
  - `POST /api/proxy/api/v1/probe`
  - `POST /api/proxy/api/v1/jobs`
  - `GET /api/proxy/api/v1/jobs/{id}`
  - `GET /api/proxy/api/v1/jobs/{id}/download`
- Frontend server forwards requests to backend using secret env vars:
  - `BACKEND_API_BASE_URL`
  - `BACKEND_API_KEY`
- Backend:
  - Validates supported YouTube/Facebook/Instagram/TikTok/Pinterest URLs
  - Uses `yt-dlp` to extract/download
  - Uses `ffmpeg` for MP3 extraction/merge
  - Stores jobs in memory
  - Cleans expired files via background cleanup loop

## Local development

### Quick local run

On Windows PowerShell, run this from the repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-local.ps1
```

The script creates or repairs the backend virtual environment with Python 3.11-3.13, installs Python and Node dependencies when needed, builds the frontend if needed, and starts both services. If Python 3.14 is your default Python, install Python 3.12 as well; the backend script will prefer the compatible runtime.

- Frontend: `http://localhost:3000`
- Backend health: `http://localhost:8000/health`
- Logs: `logs/`

Make sure `ffmpeg` is installed on your machine if you want MP3 extraction or video merging to work. On Windows, `winget install -e --id Gyan.FFmpeg` is a quick option; the backend start script also checks the standard Winget install folder.

### Manual local run

### 1) Backend

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 2) Frontend

```bash
cd frontend
copy .env.example .env.local
npm install
npm run dev
```

Frontend runs on `http://localhost:3000`, backend on `http://localhost:8000`.

## Windows auto start

If you want the local server to start automatically when you sign in to Windows:

```powershell
cd c:\Users\USER\Desktop\Youtube
powershell -ExecutionPolicy Bypass -File .\scripts\register-local-startup.ps1
```

This creates two Task Scheduler tasks:

- `fetchVid Backend`
- `fetchVid Frontend`

After that, when you log in to Windows, backend starts on port `8000` and frontend starts on port `3000`.

If you want tasks to start at machine boot instead of user logon, run:

```powershell
cd c:\Users\USER\Desktop\Youtube
powershell -ExecutionPolicy Bypass -File .\scripts\register-local-startup.ps1 -AtStartup
```

The startup-trigger version runs the tasks as `SYSTEM`, so it can start before Windows sign-in. You may be asked for admin permission.

## Deploy to Render (Backend)

Two options:

1. Use `render.yaml` from the repo root (Blueprint deploy), or
2. Create a web service manually:
   - Root directory: `backend`
   - Environment: Docker
   - Dockerfile path: `./Dockerfile`

Set environment variables:

- `CORS_ORIGINS=https://your-vercel-app.vercel.app`
- `API_KEY=<strong-random-secret>`
- Optional YouTube auth:
  - `YOUTUBE_COOKIES=<raw Netscape cookies.txt content>`
  - or `YOUTUBE_COOKIES_B64=<base64-encoded cookies.txt content>`
  - `YOUTUBE_EXTRACTOR_ARGS=player-client=default,mweb;po_token=mweb.gvs+...,mweb.player+...`
- Optional tuning:
  - `FILE_TTL_MINUTES=60`
  - `MAX_CONCURRENT_JOBS=2`
  - `CLEANUP_INTERVAL_SECONDS=300`

## Deploy to Vercel (Frontend)

- Import repo
- Framework preset: Next.js
- Root directory: `frontend`
- Environment variables:
  - `BACKEND_API_BASE_URL=https://your-render-service.onrender.com`
  - `BACKEND_API_KEY=<same-value-as-render-API_KEY>`

Then redeploy frontend after backend URL is set.

## YouTube anti-bot on Render

YouTube can block public datacenter IPs with `Sign in to confirm you're not a bot`.

This repo now supports server-side YouTube auth via backend env vars:

- `YOUTUBE_COOKIES`
- `YOUTUBE_COOKIES_B64`
- `YOUTUBE_EXTRACTOR_ARGS`

If a public Render instance starts failing on YouTube only, add cookies first. If needed, add extractor args / PO token based on the current `yt-dlp` YouTube extractor docs.

## Production hardening recommendations

Current implementation is deployable and reliable for small-to-medium traffic. For higher load, add:

- Redis + worker queue (RQ/Celery) instead of in-memory jobs
- S3/R2 object storage instead of local filesystem
- Auth + per-user rate limits
- Anti-abuse and URL/content validation policies
- Persistent DB for job history
