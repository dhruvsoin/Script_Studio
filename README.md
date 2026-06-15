# 🎬 Script Studio — AI Reel Copilot

Script Studio is a local and cloud-ready, AI-powered creator copilot for Instagram Reels, TikToks, and YouTube Shorts. Paste your rough script or idea, pick your vibes, and generate a comprehensive, production-ready creator pack in seconds.

Built with an unapologetic **dark Brutalist editorial aesthetic**, zero heavy JS frameworks, and lightning-fast Groq LPU inference.

---

## ✨ Features

- **8-Part Creator Pack**: Automatically generates:
  1. *Scroll-stopping Hook* (first 3-second hook)
  2. *Refined Script* (tightened version of your draft)
  3. *Shot List* (camera angles, movements, and directions)
  4. *On-Screen Text* (retention-boosting overlays)
  5. *Dialogue Delivery Notes* (tone, pacing, emphasis)
  6. *5-Caption Pack* (highly engaging options)
  7. *Hashtags* (optimized social media tags)
  8. *SEO Keywords* (discoverability keywords)
- **Vibe Selector**: Pick up to 8 preset tones (*Funny*, *Lowkey*, *Raw Honest*, *Motivational*, *Aesthetic*, *Sarcastic*, *Soft Girl*, *Unbothered*) or append up to 5 custom text vibes to steer the LLM's creativity.
- **Creator Onboarding & Profiles**: Input creator names and niches/roles to dynamically customize prompt contexts, tailoring script voice and hashtags to specific niches (e.g. tech, lifestyle).
- **Multi-Tenant User Isolation**: Built-in authentication and request isolation powered by JWT validation.
- **Dual Connection Routing**: Automatic detection of `DATABASE_URL` env variable to route between high-concurrency local SQLite (running in WAL mode) and serverless cloud PostgreSQL (e.g. Neon.tech).
- **Abuse Prevention**: Integrated user-scoped rate limiting (5 reqs/min for generates, 10 reqs/min for regenerates) via `flask-limiter`.
- **Typewriter Token Streaming**: Real-time word-by-word token streaming for instant responsiveness, backed by mid-stream JSON error-sentinel recovery.
- **Targeted Regeneration**: Refresh icon next to each section allows rebuilding specific segments while leaving the rest of your script untouched.

---

## 🎨 Visual Design: Dark Brutalist Editorial

Script Studio is built with a bespoke design system featuring:
- **Off-white and black colors** (fully monochrome aesthetic).
- **Thick black solid borders** (`border: 3px solid #000000`) and flat block offsets (`box-shadow: 4px 4px 0px #000000`).
- **Typography** blending Outfit (clean headers) and Inter (highly readable body text) from Google Fonts CDN.
- **Zero UI Frameworks**: Built using pure vanilla CSS variables, Grid, and Flexbox for sub-millisecond page load times.

---

## 🛠️ Tech Stack

- **Backend**: Python 3.11+, Flask (WSGI serving)
- **Frontend**: Vanilla HTML, CSS, JS
- **Authentication**: Supabase Auth (JWT payload validation)
- **Database**: SQLite (local) / PostgreSQL (production) via `psycopg2-binary`
- **AI Inference**: Groq SDK (`llama-3.3-70b-versatile`)
- **Package Manager**: `uv`

---

## ⚙️ Installation & Setup

1. Ensure you have Python 3.11+ and [`uv`](https://docs.astral.sh/uv/) installed.
2. Clone this repository or open the folder.
3. Install dependencies:
   ```cmd
   uv sync
   ```
4. Create a `.env` file in the root directory and add your configurations:
   ```env
   # LLM API Key (Required)
   GROQ_API_KEY=gsk_your_api_key_here

   # Database (Optional: falls back to SQLite if empty)
   DATABASE_URL=postgresql://user:pass@host/dbname?sslmode=require

   # Authentication (Optional: runs in local single-user mode if empty)
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_ANON_KEY=your_anon_key_here
   SUPABASE_JWT_SECRET=your_jwt_secret_here
   ```

---

## 🚀 Running the App

### 1. Local Development Mode

**On Windows:**
Simply double-click the `start.bat` file. It will boot the development server and automatically open the app in your default browser.

**Via Terminal:**
```cmd
uv run flask --app app run --debug
```
Then navigate to `http://127.0.0.1:5000` in your browser.

### 2. Production Server Serving (Linux / Render / Railway)

Gunicorn is used to serve the application concurrently.
```bash
gunicorn app:app --workers 2 --timeout 120 --bind 0.0.0.0:$PORT
```

---

## 🏗️ Technical Architecture details
For a detailed guide on the system design, JWT token validation pipeline, streaming error sentinels, and database migrations, check out [ARCHITECTURE.md](file:///c:/Projects/Script%20Studio/ARCHITECTURE.md).
