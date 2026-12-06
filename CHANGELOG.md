# Changelog

## v2 — Platform & Language (unreleased)

### Added
- Platform selector: Instagram Reels, TikTok, YouTube Shorts (platform-specific prompt guidance).
- Language selector: English, Hindi, Hinglish, Spanish, French, German, Portuguese, Arabic, Indonesian, Japanese, Korean.
- `platform` and `language` stored per project; shown as tags in History and project detail.
- Regenerate now respects the project's platform and language.

### Fixed
- `/generate` returned 500 when `vibes` contained a non-string (now 400).
- SQLite mode crashed on `/history` and `/project/<id>` (string `created_at` had no `.isoformat()`).
- Regenerate prompt said "CreatorOS"; it now matches the main prompt and no longer sends `user_id`/`id` to the model.

### Migration
- Automatic and idempotent on startup: `ALTER TABLE projects ADD COLUMN` for `platform` and `language`
  (Postgres uses `IF NOT EXISTS`). Existing rows default to Instagram Reels / English.

## v1
- Initial release: 8-section creator pack, vibes, streaming, history, Clerk auth, Postgres/SQLite.
