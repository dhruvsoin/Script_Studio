"""
app.py — Flask application for Script Studio.

Routes:
    GET  /              → Serves the single-page app (index.html)
    GET  /config        → Exposes Clerk auth credentials & enabled state
    GET  /profile       → Get user profile (name, role) (Auth protected)
    POST /profile       → Save user profile (name, role) (Auth protected)
    POST /generate      → Streams creator pack generation chunks (Auth protected)
    POST /regenerate/<id> → Regenerates single output section (Auth protected)
    GET  /history       → Returns all saved projects for user (Auth protected)
    GET  /project/<id>  → Returns one project details for user (Auth protected)
"""

from functools import wraps
import json
import os

from flask import Flask, jsonify, request, send_from_directory, g, Response, stream_with_context
from dotenv import load_dotenv
from groq import Groq
import jwt
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

import db

# Load .env into os.environ (GROQ_API_KEY, DATABASE_URL, etc.)
load_dotenv()

app = Flask(__name__, static_folder='static', static_url_path='')
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024  # 16 KB max request body

# Initialize database (creates tables on first run, registers teardown)
db.init_app(app)

# Initialize Groq client
groq_client = Groq(api_key=os.environ.get("GROQ_API_KEY"))


def _create_chat_completion(messages, max_tokens: int, stream: bool = False):
    """Call Groq chat completions with automatic fallback if primary model is unavailable or rate-limited."""
    models_to_try = [GROQ_MODEL]
    if GROQ_FALLBACK_MODEL and GROQ_FALLBACK_MODEL != GROQ_MODEL:
        models_to_try.append(GROQ_FALLBACK_MODEL)

    last_err = None
    for idx, model_name in enumerate(models_to_try):
        try:
            return groq_client.chat.completions.create(
                model=model_name,
                messages=messages,
                response_format={"type": "json_object"},
                temperature=0.8,
                max_tokens=max_tokens,
                stream=stream,
            )
        except Exception as err:
            last_err = err
            if idx < len(models_to_try) - 1:
                print(f"Groq model {model_name} failed ({err}), retrying with {models_to_try[idx + 1]}")
                continue
            raise last_err


# ─── Rate Limiting ────────────────────────────────────────────────────────────

def get_rate_limit_key():
    """
    Use authenticated user_id as rate-limit key so VPNs/proxies can't bypass.
    Falls back to IP for unauthenticated requests.
    """
    return getattr(g, 'user_id', None) or get_remote_address()

limiter = Limiter(
    key_func=get_rate_limit_key,
    app=app,
    default_limits=["120 per minute"],
    storage_uri="memory://",
)


@app.errorhandler(429)
def handle_rate_limit(e):
    """Return JSON instead of default HTML on rate limit exceeded."""
    return jsonify({"error": "Too many requests. Please wait a minute and try again."}), 429


# ─── Security Headers ─────────────────────────────────────────────────────────

@app.after_request
def add_security_headers(response):
    """Inject security headers on every response."""
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    
    clerk_api = os.environ.get("CLERK_FRONTEND_API", "")
    clerk_connect = f"https://{clerk_api}" if clerk_api and not clerk_api.startswith("http") else clerk_api
    clerk_connect_src = f" {clerk_connect}" if clerk_connect else ""
    
    response.headers['Content-Security-Policy'] = (
        "default-src 'self'; "
        f"script-src 'self' blob: https://cdn.jsdelivr.net https://cdn.tailwindcss.com https://*.clerk.accounts.dev{clerk_connect_src}; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com; "
        "img-src 'self' data: https://img.clerk.com; "
        f"connect-src 'self' https://*.clerk.accounts.dev https://api.clerk.com https://clerk-telemetry.com{clerk_connect_src}; "
        "worker-src 'self' blob:; "
        "child-src 'self' blob:;"
    )
    return response


# ─── Constants ────────────────────────────────────────────────────────────────

VALID_VIBES = {
    "Funny", "Lowkey", "Raw Honest", "Motivational",
    "Aesthetic", "Sarcastic", "Soft Girl", "Unbothered"
}

GROQ_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")
GROQ_FALLBACK_MODEL = os.environ.get("GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b")

# v2: platform + language selection.
# Each platform carries guidance that is injected into the prompt.
PLATFORMS = {
    "Instagram Reels": (
        "Instagram Reels. Aim for 15-45 seconds, a visual-first hook in the first 3 seconds, "
        "and captions that invite saves, shares and comments. Hashtags should mix niche and broad tags."
    ),
    "TikTok": (
        "TikTok. Aim for 15-40 seconds, trend-aware pacing with fast cuts, a pattern-interrupt hook, "
        "and a conversational, native voice. Captions should be short and searchable; "
        "hashtags should include a mix of niche tags and one or two broad ones."
    ),
    "YouTube Shorts": (
        "YouTube Shorts. Aim for under 60 seconds, a clear promise in the first 2 seconds, "
        "a loop-friendly ending, and search-friendly captions (they work like titles). "
        "Include #Shorts among the hashtags."
    ),
}
DEFAULT_PLATFORM = "Instagram Reels"

# Language -> extra instruction. Keys of the JSON stay in English regardless.
LANGUAGES = {
    "English": "English",
    "Hindi": "Hindi written in Devanagari script",
    "Hinglish": "Hinglish: Hindi mixed with English, written in Roman (Latin) script, the way young Indian creators talk",
    "Spanish": "Spanish",
    "French": "French",
    "German": "German",
    "Portuguese": "Portuguese (Brazilian)",
    "Arabic": "Arabic",
    "Indonesian": "Indonesian",
    "Japanese": "Japanese",
    "Korean": "Korean",
}
DEFAULT_LANGUAGE = "English"


def get_system_prompt(role: str, platform: str = DEFAULT_PLATFORM, language: str = DEFAULT_LANGUAGE) -> str:
    """Return the system prompt customized with the user's role, target platform and language."""
    platform_guide = PLATFORMS.get(platform, PLATFORMS[DEFAULT_PLATFORM])
    language_guide = LANGUAGES.get(language, LANGUAGES[DEFAULT_LANGUAGE])
    return f"""You are Script Studio, an expert {role} content strategist and scriptwriter.

The user will give you a rough script or idea for a short-form video. Your job is to transform it into a complete, production-ready creator pack.

Target platform: {platform_guide}
Output language: write ALL creative content (hook, script, shot directions, on-screen text, delivery notes, captions, hashtags, keywords) in {language_guide}. The JSON keys themselves must stay exactly as listed below, in English. If the user's rough script is in another language, translate and adapt it rather than copying it.

You MUST respond with a single JSON object containing exactly these keys:

1. "title" — A short, catchy title for this project (3-6 words)
2. "hook" — The first 1-2 punchy lines designed to stop the scroll in the first 3 seconds. This is the most important part.
3. "refined_script" — A cleaner, tighter, more engaging version of the user's rough script. Keep their voice but make it land harder.
4. "shot_list" — An array of objects, each with "shot" (camera direction) and "line" (the script line it accompanies). Think like a director — be specific about angles, movements, framing.
5. "onscreen_text" — An array of objects, each with "beat" (the moment in the video) and "text" (the overlay text viewers see on screen). These should boost retention and be punchy/relatable.
6. "dialogue_notes" — An array of objects, each with "moment" (which part of the script) and "suggestion" (delivery notes — tone, pacing, emphasis, alternate wording).
7. "captions" — An array of exactly 5 Instagram captions. Each should be scroll-stopping, relatable, and match the tone. Include emojis where natural.
8. "hashtags" — An array of exactly 5 relevant hashtags (include the # symbol).
9. "keywords" — An array of 10 to 15 SEO-style keywords for discoverability (no # symbol, lowercase).

Rules:
- Every section must be filled — never leave any empty.
- shot_list should have at least 4 entries.
- onscreen_text should have at least 3 entries.
- dialogue_notes should have at least 3 entries.
- Write in a way that feels authentic to social media — not corporate, not AI-sounding.
- The entire response must be valid JSON. No markdown, no explanation, no extra text."""


# ─── Auth Middleware ─────────────────────────────────────────────────────────

jwks_clients = {}

def get_jwks_client(jwks_url):
    """Retrieve or cache PyJWKClient instance for JWKS key rotation caching."""
    if jwks_url not in jwks_clients:
        jwks_clients[jwks_url] = jwt.PyJWKClient(jwks_url)
    return jwks_clients[jwks_url]


def requires_auth(f):
    """
    Decorator to verify Clerk JWT token from Authorization header or cookie.
    If valid, sets g.user_id to the Clerk user ID.
    """
    @wraps(f)
    def decorated(*args, **kwargs):
        clerk_publishable_key = os.environ.get("CLERK_PUBLISHABLE_KEY")
        clerk_frontend_api = os.environ.get("CLERK_FRONTEND_API")
        
        # Local Mode: auth is bypassed if credentials are not configured
        if not clerk_publishable_key or not clerk_frontend_api:
            g.user_id = 'local_default'
            return f(*args, **kwargs)

        auth_header = request.headers.get("Authorization", None)
        if not auth_header:
            return jsonify({"error": "Authorization header is missing"}), 401

        parts = auth_header.split()
        if parts[0].lower() != "bearer" or len(parts) != 2:
            return jsonify({"error": "Authorization header must be Bearer token"}), 401

        token = parts[1]
        try:
            # Extract header to identify the signing algorithm (RS256/ES256)
            unverified_header = jwt.get_unverified_header(token)
            alg = unverified_header.get("alg", "RS256")
            
            # Construct JWKS URL from Frontend API domain
            frontend_url = clerk_frontend_api
            if not frontend_url.startswith("http"):
                frontend_url = f"https://{frontend_url}"
                
            jwks_url = f"{frontend_url.rstrip('/')}/.well-known/jwks.json"
            jwks_client = get_jwks_client(jwks_url)
            signing_key = jwks_client.get_signing_key_from_jwt(token)
            
            # Clerk session tokens are issued by the frontend API URL
            # and do not use a standard audience field by default
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                options={"verify_aud": False, "verify_iss": False},
                leeway=60
            )
                
            g.user_id = payload["sub"] # Clerk user ID (e.g., user_...)
        except jwt.ExpiredSignatureError:
            return jsonify({"error": "Token has expired"}), 401
        except jwt.InvalidTokenError as e:
            return jsonify({"error": f"Invalid token: {str(e)}"}), 401
        except Exception as e:
            print(f"Clerk verification error: {e}")
            return jsonify({"error": f"Authentication failed: {str(e)}"}), 401

        return f(*args, **kwargs)
    return decorated


# ─── Routes ───────────────────────────────────────────────────────────────────

@app.route('/')
def index():
    """Serve the main single-page app."""
    return send_from_directory('static', 'index.html')


@app.route('/config')
def get_config():
    """Return auth settings to the frontend UI."""
    clerk_publishable_key = os.environ.get("CLERK_PUBLISHABLE_KEY")
    clerk_frontend_api = os.environ.get("CLERK_FRONTEND_API")
    
    # Active if both keys are provided
    auth_enabled = bool(clerk_publishable_key) and bool(clerk_frontend_api)
    
    return jsonify({
        "auth_enabled": auth_enabled,
        "clerk_publishable_key": clerk_publishable_key or "",
        "clerk_frontend_api": clerk_frontend_api or ""
    }), 200


@app.route('/profile')
@requires_auth
def get_profile():
    """Get the user's profile details."""
    profile = db.get_profile(g.user_id)
    if not profile:
        return jsonify({"profile_exists": False}), 200
    return jsonify({
        "profile_exists": True,
        "full_name": profile["full_name"],
        "role": profile["role"]
    }), 200


@app.route('/profile', methods=['POST'])
@requires_auth
def save_profile():
    """Create or update user profile."""
    if not request.is_json:
        return jsonify({"error": "Content-Type must be application/json"}), 400

    data = request.get_json(silent=True)
    if data is None:
        return jsonify({"error": "Invalid JSON body"}), 400

    full_name = data.get('full_name', '').strip()
    role = data.get('role', '').strip()

    if not full_name:
        return jsonify({"error": "Full name is required"}), 400
    if not role:
        return jsonify({"error": "Role is required"}), 400

    db.save_profile(g.user_id, full_name, role)
    return jsonify({"success": True}), 200


@app.route('/generate', methods=['POST'])
@requires_auth
@limiter.limit("5 per minute")
def generate():
    """
    Generate a full creator pack from a rough script + vibes.
    Streams back JSON tokens to frontend for real-time typewriter effect.
    """
    # ── Validate request ──────────────────────────────────────────────────
    if not request.is_json:
        return jsonify({"error": "Content-Type must be application/json"}), 400

    data = request.get_json(silent=True)
    if data is None:
        return jsonify({"error": "Invalid JSON body"}), 400

    script = (data.get('script') or '').strip() if isinstance(data.get('script'), str) else ''
    vibes = data.get('vibes', [])
    platform = data.get('platform') or DEFAULT_PLATFORM
    language = data.get('language') or DEFAULT_LANGUAGE

    if platform not in PLATFORMS:
        return jsonify({"error": "Unsupported platform"}), 400
    if language not in LANGUAGES:
        return jsonify({"error": "Unsupported language"}), 400

    if not script:
        return jsonify({"error": "Script is required and must be a non-empty string"}), 400

    if len(script) > 10000:
        return jsonify({"error": "Script is too long (max 10,000 characters)"}), 400

    if not isinstance(vibes, list) or len(vibes) == 0:
        return jsonify({"error": "At least one vibe is required"}), 400

    if len(vibes) > 15:
        return jsonify({"error": "Too many vibes selected"}), 400

    # Every vibe must be a string (also keeps the set lookup below from raising on lists/dicts)
    if not all(isinstance(v, str) for v in vibes):
        return jsonify({"error": "Vibes must be text"}), 400

    # Check script generation limit (Beta limit flag)
    max_limit_env = os.environ.get("MAX_FREE_LIMIT")
    if max_limit_env:
        try:
            max_limit = int(max_limit_env)
            script_count = db.count_user_projects(g.user_id)
            if script_count >= max_limit:
                return jsonify({
                    "error": f"Beta limit reached. You can generate a maximum of {max_limit} scripts."
                }), 403
        except ValueError:
            pass

    # Separate standard pills and custom vibes
    valid_selected = [v for v in vibes if v in VALID_VIBES]
    custom_selected = [v for v in vibes if v not in VALID_VIBES]

    # Validate custom vibes
    for v in custom_selected:
        if len(v.strip()) == 0 or len(v) > 50:
            return jsonify({"error": "Custom vibes must be text under 50 characters each"}), 400
    if len(custom_selected) > 5:
        return jsonify({"error": "Too many custom vibes (max 5)"}), 400

    # Get user profile role for prompt injection
    profile = db.get_profile(g.user_id)
    user_role = profile["role"] if profile else "Content Creator"

    # ── Build prompts ─────────────────────────────────────────────────────
    vibe_string = " + ".join(vibes)
    user_prompt = f"Write in a blended tone of: {vibe_string}.\n\nHere is the rough script/idea:\n---\n{script}\n---"
    system_prompt = get_system_prompt(user_role, platform, language)

    # ── Streaming completion generator ────────────────────────────────────
    def generate_chunks(user_id_val):
        accumulated = []
        try:
            completion = _create_chat_completion(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                max_tokens=4096,
                stream=True,
            )

            for chunk in completion:
                if not chunk.choices:
                    continue
                content = chunk.choices[0].delta.content
                if content:
                    accumulated.append(content)
                    yield content

            # Once streaming completes, auto-save to database
            full_text = "".join(accumulated)
            try:
                parsed = json.loads(full_text)
                project_data = {
                    "title": parsed.get("title") or "Untitled Pack",
                    "raw_script": script,
                    "vibes": vibes,
                    "platform": platform,
                    "language": language,
                    "hook": parsed.get("hook", ""),
                    "refined_script": parsed.get("refined_script", ""),
                    "shot_list": parsed.get("shot_list", []),
                    "onscreen_text": parsed.get("onscreen_text", []),
                    "dialogue_notes": parsed.get("dialogue_notes", []),
                    "captions": parsed.get("captions", []),
                    "hashtags": parsed.get("hashtags", []),
                    "keywords": parsed.get("keywords", []),
                }
                project_id = db.save_project(user_id_val, project_data)
                # Yield project ID at the end of the text stream for client parsing
                yield f"\n__PROJECT_ID__:{project_id}"
            except Exception as e:
                print(f"Error parsing final JSON stream data: {e}")
                yield "\n__ERROR__:Failed to process the generated content. Please try again."
        except Exception as e:
            # Emit error sentinel so the frontend can surface a clean failure message
            print(f"Error in Groq completions stream: {e}")
            yield "\n__ERROR__:Generation failed. Please try again in a moment."

    # Return stream context (disable proxy buffering for real-time streaming)
    response = Response(stream_with_context(generate_chunks(g.user_id)), mimetype='text/plain')
    response.headers['X-Accel-Buffering'] = 'no'
    return response


@app.route('/regenerate/<int:project_id>', methods=['POST'])
@requires_auth
@limiter.limit("10 per minute")
def regenerate(project_id):
    """
    Regenerate only a single output section of a creator pack,
    leaving other sections untouched.
    """
    if not request.is_json:
        return jsonify({"error": "Content-Type must be application/json"}), 400

    data = request.get_json(silent=True)
    if data is None:
        return jsonify({"error": "Invalid JSON body"}), 400

    section = data.get('section', '').strip()

    valid_sections = {
        "hook", "refined_script", "shot_list",
        "onscreen_text", "dialogue_notes", "captions",
        "hashtags", "keywords"
    }

    if section not in valid_sections:
        return jsonify({"error": f"Invalid section name: {section}"}), 400

    # Retrieve current project state
    project = db.get_project(g.user_id, project_id)
    if not project:
        return jsonify({"error": "Project not found"}), 404

    # Get user role for dynamic prompting
    profile = db.get_profile(g.user_id)
    user_role = profile["role"] if profile else "Content Creator"

    # Define prompts for single section rewrite
    platform = project.get('platform') or DEFAULT_PLATFORM
    language = project.get('language') or DEFAULT_LANGUAGE
    platform_guide = PLATFORMS.get(platform, PLATFORMS[DEFAULT_PLATFORM])
    language_guide = LANGUAGES.get(language, LANGUAGES[DEFAULT_LANGUAGE])

    regen_system_prompt = f"""You are Script Studio, an expert {user_role} content strategist.
Your job is to regenerate ONLY the "{section}" section of a creator pack based on the original rough script and current project details.
Target platform: {platform_guide}
Write the new content in {language_guide}. The JSON key stays in English.

You MUST respond with a single JSON object containing exactly one key: "{section}".

Ensure the new content is creative, scroll-stopping, and fits the vibe. Keep the tone authentic.
The response must be valid JSON. No markdown, no extra explanation."""

    user_prompt = f"""Original Script:
---
{project['raw_script']}
---

Current Creator Pack Details:
{json.dumps({k: v for k, v in project.items() if k not in ("user_id", "id", "created_at")}, ensure_ascii=False)}

Please regenerate only the "{section}" section and return it in JSON format."""

    try:
        completion = _create_chat_completion(
            messages=[
                {"role": "system", "content": regen_system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            max_tokens=2048,
            stream=False,
        )

        response_text = completion.choices[0].message.content
        parsed = json.loads(response_text)

        if section not in parsed:
            return jsonify({"error": "AI response missing regenerated section key"}), 500

        new_val = parsed[section]
        db.update_project_section(g.user_id, project_id, section, new_val)

        return jsonify({section: new_val}), 200

    except Exception as e:
        print(f"Regeneration error: {e}")
        return jsonify({"error": "Failed to regenerate section. Please try again."}), 500


@app.route('/history')
@requires_auth
def history():
    """Return all saved projects as summary cards (id, title, vibes, created_at) for user."""
    projects = db.get_all_projects(g.user_id)
    return jsonify(projects), 200


@app.route('/project/<int:project_id>')
@requires_auth
def project_detail(project_id):
    """Return a single project with all fields for user."""
    project = db.get_project(g.user_id, project_id)
    if project is None:
        return jsonify({"error": "Project not found"}), 404
    return jsonify(project), 200


@app.route('/project/<int:project_id>', methods=['DELETE'])
@requires_auth
def delete_project(project_id):
    """Delete a single project for the current user."""
    deleted = db.delete_project(g.user_id, project_id)
    if not deleted:
        return jsonify({"error": "Project not found"}), 404
    return '', 204


# ─── Run ──────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    app.run(debug=True)
