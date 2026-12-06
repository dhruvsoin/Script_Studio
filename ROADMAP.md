# Roadmap

Ordered by priority. See CHANGELOG.md for what has shipped.

## 1. Deploy & reliability (Render)
- [ ] Gunicorn `--worker-class gthread --threads 8` so streaming generations don't pin a worker each.
- [ ] `ProxyFix` / `X-Forwarded-For` so rate limits key per client, not the Render proxy IP.
- [ ] Redis-backed rate limiter (the in-memory limiter is per worker; 2 workers = double the limit).
- [ ] `/healthz` endpoint + Render health check; `render.yaml` so the setup lives in the repo.
- [ ] Fail loudly in production when `DATABASE_URL` is unset (no silent ephemeral SQLite).
- [ ] Postgres connection pooling; Alembic migrations instead of startup `ALTER TABLE`.
- [ ] Free-tier cold starts: paid instance or uptime ping.

## 2. Security
- [ ] JWT: pin `RS256`, verify issuer and `azp`; stop returning `str(e)` to clients.
- [ ] Validate `role` against the allowlist, cap `full_name` length; rate-limit `/profile`.
- [ ] Pin ClerkJS to an exact version with SRI; drop the unused Tailwind CDN from the CSP; add HSTS.
- [ ] Account deletion / data export.

## 3. Generation quality
- [ ] Typed streaming protocol (SSE/NDJSON) instead of in-band `__PROJECT_ID__` / `__ERROR__` sentinels.
- [ ] Validate model output with Pydantic (counts, types) and retry once on failure.
- [ ] Save the project even if the client disconnects mid-stream.
- [ ] Friendly handling of Groq rate-limit/timeouts; optional fallback model.
- [ ] Target duration picker (15 / 30 / 60 s) per platform.
- [ ] Multiple hook options; "regenerate with a note" ("make it shorter").
- [ ] Per-language quality checks (Hindi/Arabic/CJK rendering, RTL layout for Arabic).

## 4. Product
- [ ] Inline editing of any section; undo/history for regenerated sections.
- [ ] Export: copy-all, Markdown, PDF.
- [ ] History search, filter by platform/language, pagination.
- [ ] Beta usage meter ("3/10 scripts used") instead of a 403.
- [ ] Teleprompter mode for the refined script.
- [ ] Shareable read-only links.
- [ ] More platforms (LinkedIn video, Facebook Reels, X) and "brand voice" learned from past scripts.
- [ ] Billing (Clerk + Stripe) on top of the usage counter.
- [ ] Landing page polish: favicon, Open Graph tags, PWA manifest.

## 5. Engineering hygiene
- [ ] CI: ruff + pytest (mock Groq) covering auth, user isolation, validation, generate/regenerate.
- [ ] One dependency source of truth (`uv.lock` vs `requirements.txt`); Dependabot.
- [ ] Replace `print` with `logging`; add Sentry.
- [ ] Split `app.js` into ES modules; fix the unbounded `textStore` map.
- [ ] Cache static assets; keep `no-store` for API responses only.
- [ ] Unify branding (Script Studio vs CreatorOS).
