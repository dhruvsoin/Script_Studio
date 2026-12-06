# V2 changes (temporary notes)

> Temporary file describing what changed in this push and why. Fold into README/CHANGELOG and delete when no longer needed.

## Features
| Change | Where | Why |
|---|---|---|
| Platform selector (Instagram Reels / TikTok / YouTube Shorts) | `index.html`, `app.js`, `app.py` (`PLATFORMS`) | Each platform wants different length, hook style and hashtags; the prompt now carries platform-specific guidance. |
| Language selector (11 languages incl. Hindi, Hinglish) | same, `LANGUAGES` | Creators want output in their audience's language. JSON keys stay English so parsing is unaffected. |
| `platform` + `language` saved per project | `db.py`, `schema.sql` | Shown as tags in History/detail; regenerate reuses them so a section never switches language. |
| Auto migration | `db.py` `init_db` | Idempotent `ALTER TABLE ADD COLUMN` (Postgres uses `IF NOT EXISTS`); old rows default to Instagram Reels / English. **Runs on the live Neon DB at first startup after deploy.** |

## Bug fixes
- `/generate` returned 500 when `vibes` held a non-string (e.g. a list). Now validates types first and returns 400.
- SQLite mode crashed on `/history` and `/project/<id>` (`created_at` is a string there, code called `.isoformat()`). Added `_iso()` helper.
- Regenerate prompt called the product "CreatorOS" and sent `user_id`/`id`/`created_at` to the model; renamed and stripped.

## Docs
- `README.md`: v2 features, API contract, schema, link to roadmap.
- `ROADMAP.md`: prioritized future improvements (deploy/reliability, security, quality, product, hygiene).
- `CHANGELOG.md`: v1 and v2 history.
- `SARVAM_PLAN.md`: plan for Indian-language support via Sarvam AI (not implemented).
- `.gitignore`: whitelisted the new `.md` files (everything except README was ignored before).

## Not done (see ROADMAP.md)
Render fixes (gthread workers, proxy-aware rate limits, `/healthz`), JWT hardening, Sarvam provider, tests.

## Testing done
Local run on a temporary SQLite DB with Groq mocked: generate with platform+language, invalid language -> 400, bad vibes -> 400, history and detail return new fields. **Not tested:** Postgres migration, browser UI, real model output quality.
