# 🎬 Script Studio (CreatorOS) — AI Reel Copilot

CreatorOS is a local and cloud-ready, AI-powered creator copilot for Instagram Reels, TikToks, and YouTube Shorts. Paste your rough script or idea, pick your vibes, and generate a comprehensive, production-ready creator pack in seconds.

Built with a **premium, dynamic Light & Dark aesthetic**, zero heavy JS frameworks, and lightning-fast Groq LPU inference.

**Live App / Demo:** [https://script-studio-g1fj.onrender.com](https://script-studio-g1fj.onrender.com)  
*(Hosted on Render free tier — first load after inactivity may take ~30 seconds to wake up.)*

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
- **Platform Selection (v2)**: Tailor the pack to *Instagram Reels*, *TikTok* or *YouTube Shorts*. Each platform injects its own guidance (ideal length, hook style, hashtag mix) into the prompt.
- **Language Selection (v2)**: Generate everything in English, Hindi (Devanagari), Hinglish, Spanish, French, German, Portuguese, Arabic, Indonesian, Japanese or Korean. JSON keys stay in English; all creative content follows the chosen language. Regeneration keeps the project's platform and language.
- **Vibe Selector**: Pick up to 8 preset tones (*Funny*, *Lowkey*, *Raw Honest*, *Motivational*, *Aesthetic*, *Sarcastic*, *Soft Girl*, *Unbothered*) or append up to 5 custom text vibes to steer the LLM's creativity.
- **Creator Onboarding & Profiles**: Input creator names and niches/roles to dynamically customize prompt contexts, tailoring script voice and hashtags to specific niches (e.g. tech, lifestyle).
- **Multi-Tenant User Isolation**: Built-in authentication and request isolation powered by JWT validation.
- **Dual Connection Routing**: Automatic detection of `DATABASE_URL` env variable to route between high-concurrency local SQLite (running in WAL mode) and serverless cloud PostgreSQL (e.g. Neon.tech).
- **Abuse Prevention**: Integrated user-scoped rate limiting (5 reqs/min for generates, 10 reqs/min for regenerates) via `flask-limiter`.
- **Typewriter Token Streaming**: Real-time word-by-word token streaming for instant responsiveness, backed by mid-stream JSON error-sentinel recovery.
- **Targeted Regeneration**: Refresh icon next to each section allows rebuilding specific segments while leaving the rest of your script untouched.
- **Video Duration Estimation**: Automatic duration badge calculation on generated scripts (e.g., "≈ 60s") to help creators hit optimal platform-specific runtimes.

---

## 🎨 Visual Design: Premium Light & Dark Themes

CreatorOS is built with a bespoke, fully responsive design system featuring:
- **Dynamic Light and Dark Modes** with a seamless, state-persisted toggle.
- **Glassmorphism elements** (blurred backdrops) for a sleek, modern interface.
- **Typography** blending Outfit (clean headers), Inter (highly readable body text), and elegant DM Serif Display accents.
- **Mobile Responsiveness**: Fluid layouts and `@media` query breakpoints ensure the studio, timeline, and navigation stack perfectly on phones and tablets.
- **Zero UI Frameworks**: Built using pure vanilla CSS variables, Grid, and Flexbox for sub-millisecond page load times.

---

## 🏗️ Technical Architecture & System Flows

### High-Level System Diagram

```mermaid
graph TD
    Client[🖥️ Browser SPA] -->|1. Auth Redirect| Clerk[🔑 Clerk Auth]
    Clerk -->|2. Return JWT| Client
    Client -->|3. API Call + Bearer JWT| Flask[🐍 Flask Backend]
    
    subgraph Flask Server [app.py]
        Auth[requires_auth Middleware] --> Limits[Rate Limiter]
        Limits --> Handlers[Route Handlers]
        Handlers --> GroqSDK[Groq SDK]
        Handlers --> DBConnector[db.py Connector]
    end

    GroqSDK -->|4. LPU Chat Stream| Groq[⚡ Groq Cloud LLM]
    DBConnector -->|5. SQL Query| CloudDB[(🐘 Neon PostgreSQL)]
    DBConnector -->|5. Local SQL| LocalDB[(📁 SQLite WAL Mode)]
```

### Complete Request Lifecycle (Generation Stream)

```mermaid
sequenceDiagram
    actor User as 👤 Creator
    participant Browser as 🖥️ Browser (app.js)
    participant Flask as 🐍 Flask Backend (app.py)
    participant Groq as ⚡ Groq Cloud API
    participant DB as 💾 Database (Postgres/SQLite)

    User->>Browser: Enter script + vibes + click Generate
    Browser->>Flask: POST /generate {script, vibes} [Auth: Bearer JWT]
    Flask->>Flask: Authenticate JWT (extract user_id, check leeway)
    Flask->>Flask: Verify Rate Limit (max 5/min per user_id)
    
    Flask->>Groq: ChatCompletion.create(model, messages, stream=True)
    activate Flask
    Groq-->>Flask: Text Tokens Stream
    Flask-->>Browser: Stream Chunks (stream_with_context)
    Browser->>Browser: Parse chunks and render Typewriter output
    deactivate Flask

    alt Completion Complete
        Flask->>DB: Save project (user_id, title, sections...)
        DB-->>Flask: Return new project ID
        Flask-->>Browser: Yield sentinel `__PROJECT_ID__:<id>`
        Browser->>Browser: Enable Copy options and link history card
    else Error Encountered Mid-Stream
        Flask-->>Browser: Yield sentinel `__ERROR__:<message>`
        Browser->>Browser: Stop stream and display error banner
    end
```

---

## 🔑 JWT Authentication Lifecycle & Verification

To protect user privacy, the backend requires authentication on all write and read API routes using Clerk-issued JSON Web Tokens (JWT).

- **Local Mode Bypass**: If no Clerk environment keys are specified in `.env`, the app bypasses authentication, hardcoding `g.user_id = 'local_default'` to support local development.
- **Token Extraction**: Reads `Authorization: Bearer <JWT>` header on incoming requests.
- **Verification**: Fetches public keys from Clerk's JWKS endpoint (`/.well-known/jwks.json`) and verifies the JWT signature asymmetrically using `PyJWKClient` and `PyJWT` (RS256/ES256). Token issuer verification is deliberately bypassed to ensure robust support for cross-domain production deployments (e.g. Render/Vercel mismatches).
- **Clock-Skew Leeway**: Decodes with `leeway=60` to prevent JWT expiration errors arising from network delay or small server time drifts.
- **Session Token Refresh**: Handles session refresh automatically on the frontend client side via the ClerkJS SDK, retrieving fresh JWTs on demand before calling backend APIs.

---

## 🐘 Database Schema

The database supports SQLite locally and PostgreSQL in production. The connection manager recycling executes inside a request context hook (`get_db` / `close_db`).

```sql
-- Profiles Table
CREATE TABLE IF NOT EXISTS profiles (
    user_id     VARCHAR(255) PRIMARY KEY, -- Matches Clerk User ID
    full_name   VARCHAR(255) NOT NULL,
    role        VARCHAR(255) NOT NULL
);

-- Projects Table
CREATE TABLE IF NOT EXISTS projects (
    id          SERIAL PRIMARY KEY,
    user_id     VARCHAR(255) NOT NULL,
    title       VARCHAR(255) NOT NULL,
    raw_script  TEXT NOT NULL,
    vibes       TEXT NOT NULL,            -- JSON array format
    platform    VARCHAR(50) NOT NULL DEFAULT 'Instagram Reels',  -- v2
    language    VARCHAR(50) NOT NULL DEFAULT 'English',          -- v2
    hook        TEXT,
    refined     TEXT,
    shot_list   TEXT,                     -- JSON format
    onscreen    TEXT,                     -- JSON format
    dialogue    TEXT,                     -- JSON format
    captions    TEXT,                     -- JSON format
    hashtags    TEXT,                     -- JSON format
    keywords    TEXT,                     -- JSON format
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_projects_user ON projects (user_id);
```

---

## ⚡ API Endpoints Contract

### Public Routes
- `GET /` - Serves the frontend SPA (`index.html`).
- `GET /config` - Exposes Clerk public parameters and status (`auth_enabled`, `clerk_publishable_key`, `clerk_frontend_api`).

### Private Routes (Requires JWT Authorization)

| Method | Path | Request Body | Response | Authorization | Status Codes |
|---|---|---|---|---|---|
| `GET` | `/profile` | — | Display name and creator role | Bearer JWT | 200, 401 |
| `POST` | `/profile` | `{"full_name", "role"}` | `{"success": true}` | Bearer JWT | 200, 400, 401 |
| `POST` | `/generate` | `{"script", "vibes", "platform"?, "language"?}` | Streaming token segments | Bearer JWT | 200, 400, 401, 429, 502 |
| `POST` | `/regenerate/<id>`| `{"section"}` | `{"<section>": "<new_val>"}` | Bearer JWT | 200, 400, 401, 404, 429, 500 |
| `GET` | `/history` | — | User's project card summaries | Bearer JWT | 200, 401 |
| `GET` | `/project/<id>`| — | Full project details JSON | Bearer JWT | 200, 401, 404 |
| `DELETE`| `/project/<id>`| — | Empty response | Bearer JWT | 204, 401, 404 |

---

## 🛡️ Security Controls

- **Rate Limiting**: Integrated `flask-limiter`. Requests are dynamically limited per user (5 reqs/min for generates; 10 reqs/min for regenerates; 20 reqs/min for profiles).
- **Request Size Limiting**: `MAX_CONTENT_LENGTH` is set to `16 KB` to avoid payload-based memory consumption.
- **Response Headers**:
  - `X-Frame-Options: DENY` (anti-clickjacking)
  - `X-Content-Type-Options: nosniff` (anti-MIME type sniffing)
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Content-Security-Policy` (strict sources restriction)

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
   CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_FRONTEND_API=your-clerk-frontend-api.clerk.accounts.dev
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

## 🗺️ What's next

See [ROADMAP.md](ROADMAP.md) for planned improvements and [CHANGELOG.md](CHANGELOG.md) for release history.
