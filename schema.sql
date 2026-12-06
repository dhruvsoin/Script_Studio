-- Script Studio — Database Schema
-- Single table storing every generation as a saved project.

CREATE TABLE IF NOT EXISTS projects (
    -- Identity
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL,
    title       TEXT NOT NULL,

    -- User Input
    raw_script  TEXT NOT NULL,
    vibes       TEXT NOT NULL,          -- JSON array, e.g. '["Funny","Lowkey"]'
    platform    TEXT NOT NULL DEFAULT 'Instagram Reels',
    language    TEXT NOT NULL DEFAULT 'English',

    -- AI-Generated Output (8 sections)
    hook        TEXT,                   -- 1-2 punchy opening lines
    refined     TEXT,                   -- Full refined script in selected tone
    shot_list   TEXT,                   -- JSON: [{"shot": "...", "line": "..."}, ...]
    onscreen    TEXT,                   -- JSON: [{"beat": "...", "text": "..."}, ...]
    dialogue    TEXT,                   -- JSON: [{"moment": "...", "suggestion": "..."}, ...]
    captions    TEXT,                   -- JSON: ["caption1", ..., "caption5"]
    hashtags    TEXT,                   -- JSON: ["#hashtag1", ..., "#hashtag5"]
    keywords    TEXT,                   -- JSON: ["keyword1", ..., "keyword15"]

    -- Metadata
    created_at  TEXT DEFAULT (datetime('now'))
);
