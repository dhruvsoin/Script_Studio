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

## 🏗️ Technical Architecture & System Flows

### High-Level System Diagram

```mermaid
graph TD
    Client[🖥️ Browser SPA] -->|1. Auth Redirect| Supabase[🔑 Supabase Auth]
    Supabase -->|2. Return JWT| Client
    Client -->|3. API Call + Bearer JWT| Flask[🐍 Flask Backend]
    
    subgraph Flask Server [app.py]
        Auth[requires_auth Middleware] --> Limits[Rate Limiter]
        Limits --> Handlers[Route Handlers]
        Handlers --> GroqSDK[Groq SDK]
        Handlers --> DBConnector[db.py Connector]
    end

    GroqSDK -->|4. LPU Chat Stream| Groq[⚡ Groq Cloud Llama 3.3]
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

To protect user privacy, the backend requires authentication on all write and read API routes using Supabase-generated JSON Web Tokens (JWT).

- **Local Mode Bypass**: If no Supabase environment keys are specified in `.env`, the app bypasses authentication, hardcoding `g.user_id = 'local_default'` to support local development.
- **Token Extraction**: Reads `Authorization: Bearer <JWT>` header on incoming requests.
- **Algorithm Check**: Parses the JWT header using `jwt.get_unverified_header(token)` to detect the signing format:
  - *Asymmetric (`RS256`/`ES256`)*: Fetches public keys from Supabase's JWKS endpoint (`/.well-known/jwks.json`) and caches keys in `PyJWKClient`.
  - *Symmetric (`HS256`)*: Verifies signature using the local secret `SUPABASE_JWT_SECRET`.
- **Clock-Skew Leeway**: Decodes with `leeway=60` to prevent JWT expiration errors arising from network delay or small server time drifts.
- **Token Auto-Refresh Interceptor**: The frontend `apiFetch` wrapper captures `401 Unauthorized` responses and runs a silent session refresh using `supabaseClient.auth.refreshSession()`. If successful, it retries the original request seamlessly.

---

## 🐘 Database Schema

The database supports SQLite locally and PostgreSQL in production. The connection manager recycling executes inside a request context hook (`get_db` / `close_db`).

```sql
-- Profiles Table
CREATE TABLE IF NOT EXISTS profiles (
    user_id     VARCHAR(255) PRIMARY KEY, -- Matches Supabase Auth UUID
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
- `GET /config` - Exposes Supabase public parameters and status (`auth_enabled`, `supabase_url`, `supabase_anon_key`).

### Private Routes (Requires JWT Authorization)

| Method | Path | Request Body | Response | Authorization | Status Codes |
|---|---|---|---|---|---|
| `GET` | `/profile` | — | Display name and creator role | Bearer JWT | 200, 401 |
| `POST` | `/profile` | `{"full_name", "role"}` | `{"success": true}` | Bearer JWT | 200, 400, 401 |
| `POST` | `/generate` | `{"script", "vibes"}` | Streaming token segments | Bearer JWT | 200, 400, 401, 429, 502 |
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
