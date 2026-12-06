"""
db.py — Database helper module for Script Studio.

Provides request-scoped database connections (supporting SQLite locally and PostgreSQL 
in production) and CRUD operations scoped by user_id for multi-tenancy.
"""

import json
import os
import sqlite3
import psycopg2
from psycopg2.extras import RealDictCursor

from flask import g, current_app


DATABASE = 'scriptstudio.db'


# ─── Connection Management ────────────────────────────────────────────────────

def get_db():
    """
    Get a database connection scoped to the current Flask request.

    - Reuses database connection within a request.
    - Connects to PostgreSQL if DATABASE_URL is set in environment.
    - Otherwise falls back to SQLite.
    """
    if 'db' not in g:
        db_url = os.environ.get("DATABASE_URL")
        if db_url and (db_url.startswith("postgres://") or db_url.startswith("postgresql://")):
            # PostgreSQL connection
            g.db = psycopg2.connect(db_url, cursor_factory=RealDictCursor)
            g.is_postgres = True
        else:
            # SQLite connection
            db_path = os.path.join(current_app.instance_path, DATABASE)
            g.db = sqlite3.connect(db_path, detect_types=sqlite3.PARSE_DECLTYPES)
            g.db.row_factory = sqlite3.Row
            g.db.execute("PRAGMA journal_mode=WAL")
            g.is_postgres = False
    return g.db


def close_db(e=None):
    """Close the database connection at the end of a request."""
    db = g.pop('db', None)
    if db is not None:
        db.close()


def init_db():
    """
    Initialize database schema.
    - For SQLite: runs schema.sql and alters table if user_id is missing.
    - For PostgreSQL: runs target schema creation query.
    """
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        # Create schema for PostgreSQL
        cursor = db.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS projects (
                id          SERIAL PRIMARY KEY,
                user_id     VARCHAR(255) NOT NULL,
                title       VARCHAR(255) NOT NULL,
                raw_script  TEXT NOT NULL,
                vibes       TEXT NOT NULL,
                hook        TEXT,
                refined     TEXT,
                shot_list   TEXT,
                onscreen    TEXT,
                dialogue    TEXT,
                captions    TEXT,
                hashtags    TEXT,
                keywords    TEXT,
                created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            );
        ''')
        cursor.execute('CREATE INDEX IF NOT EXISTS idx_projects_user ON projects (user_id);')
        # v2 migration: platform + language
        cursor.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS platform VARCHAR(50) NOT NULL DEFAULT 'Instagram Reels'")
        cursor.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS language VARCHAR(50) NOT NULL DEFAULT 'English'")
        
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS profiles (
                user_id     VARCHAR(255) PRIMARY KEY,
                full_name   VARCHAR(255) NOT NULL,
                role        VARCHAR(255) NOT NULL
            );
        ''')
        db.commit()
        cursor.close()
    else:
        # Create schema for SQLite
        os.makedirs(current_app.instance_path, exist_ok=True)
        with current_app.open_resource('schema.sql') as f:
            db.executescript(f.read().decode('utf8'))
        
        # Create profiles table for SQLite
        db.execute('''
            CREATE TABLE IF NOT EXISTS profiles (
                user_id     TEXT PRIMARY KEY,
                full_name   TEXT NOT NULL,
                role        TEXT NOT NULL
            );
        ''')
        db.commit()
        
        # SQLite migration: Safely add user_id column if upgrading an existing DB
        try:
            db.execute("ALTER TABLE projects ADD COLUMN user_id TEXT DEFAULT 'local_default'")
            db.commit()
        except sqlite3.OperationalError as e:
            if "duplicate column name" not in str(e).lower():
                raise e

        # v2 migration: platform + language
        for col, default in (("platform", "Instagram Reels"), ("language", "English")):
            try:
                db.execute(f"ALTER TABLE projects ADD COLUMN {col} TEXT NOT NULL DEFAULT '{default}'")
                db.commit()
            except sqlite3.OperationalError as e:
                if "duplicate column name" not in str(e).lower():
                    raise e


def init_app(app):
    """Register database lifecycle hooks with the Flask app."""
    app.teardown_appcontext(close_db)

    with app.app_context():
        init_db()


# ─── CRUD Operations ──────────────────────────────────────────────────────────

def save_project(user_id: str, data: dict) -> int:
    """
    Insert a new project for a specific user into the database and return its ID.
    """
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    params = (
        user_id,
        data['title'],
        data['raw_script'],
        json.dumps(data['vibes']),
        data.get('platform', 'Instagram Reels'),
        data.get('language', 'English'),
        data['hook'],
        data['refined_script'],
        json.dumps(data['shot_list']),
        json.dumps(data['onscreen_text']),
        json.dumps(data['dialogue_notes']),
        json.dumps(data['captions']),
        json.dumps(data['hashtags']),
        json.dumps(data['keywords']),
    )

    if is_pg:
        cursor = db.cursor()
        cursor.execute(
            '''INSERT INTO projects
               (user_id, title, raw_script, vibes, platform, language, hook, refined, shot_list,
                onscreen, dialogue, captions, hashtags, keywords)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id''',
            params
        )
        project_id = cursor.fetchone()['id']
        db.commit()
        cursor.close()
        return project_id
    else:
        cursor = db.execute(
            '''INSERT INTO projects
               (user_id, title, raw_script, vibes, platform, language, hook, refined, shot_list,
                onscreen, dialogue, captions, hashtags, keywords)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
            params
        )
        db.commit()
        return cursor.lastrowid


def _iso(value):
    """Return an ISO string for datetimes (Postgres) or pass strings through (SQLite)."""
    return value.isoformat() if hasattr(value, 'isoformat') else str(value)


def get_all_projects(user_id: str) -> list[dict]:
    """
    Return all projects for a specific user, summary fields only, newest first.
    """
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        cursor = db.cursor()
        cursor.execute(
            'SELECT id, title, vibes, platform, language, created_at FROM projects WHERE user_id = %s ORDER BY created_at DESC',
            (user_id,)
        )
        rows = cursor.fetchall()
        cursor.close()
    else:
        rows = db.execute(
            'SELECT id, title, vibes, platform, language, created_at FROM projects WHERE user_id = ? ORDER BY created_at DESC',
            (user_id,)
        ).fetchall()

    projects = []
    for row in rows:
        project = dict(row)
        # Parse vibes from JSON string if it is a string
        if isinstance(project['vibes'], str):
            try:
                project['vibes'] = json.loads(project['vibes'])
            except Exception:
                project['vibes'] = []
        # Convert datetime to ISO string
        if project.get('created_at'):
            project['created_at'] = _iso(project['created_at'])
        projects.append(project)
    return projects


def get_project(user_id: str, project_id: int) -> dict | None:
    """
    Return a single project for a specific user, or None if not found.
    """
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        cursor = db.cursor()
        cursor.execute(
            'SELECT * FROM projects WHERE id = %s AND user_id = %s',
            (project_id, user_id)
        )
        row = cursor.fetchone()
        cursor.close()
    else:
        row = db.execute(
            'SELECT * FROM projects WHERE id = ? AND user_id = ?',
            (project_id, user_id)
        ).fetchone()

    if row is None:
        return None

    project = dict(row)

    # Parse all JSON fields back to native types if they are strings
    json_fields = ['vibes', 'shot_list', 'onscreen', 'dialogue',
                   'captions', 'hashtags', 'keywords']
    for field in json_fields:
        if project.get(field) and isinstance(project[field], str):
            try:
                project[field] = json.loads(project[field])
            except Exception:
                project[field] = [] if field in ['vibes', 'hashtags', 'keywords'] else None

    # Convert datetime to ISO string
    if project.get('created_at'):
        project['created_at'] = _iso(project['created_at'])

    return project


def get_profile(user_id: str) -> dict | None:
    """Retrieve user profile (full name, role) from profiles table."""
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        cursor = db.cursor()
        cursor.execute('SELECT * FROM profiles WHERE user_id = %s', (user_id,))
        row = cursor.fetchone()
        cursor.close()
    else:
        row = db.execute('SELECT * FROM profiles WHERE user_id = ?', (user_id,)).fetchone()

    return dict(row) if row else None


def save_profile(user_id: str, full_name: str, role: str):
    """Save or update user profile."""
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        cursor = db.cursor()
        cursor.execute(
            '''INSERT INTO profiles (user_id, full_name, role) VALUES (%s, %s, %s)
               ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name, role = EXCLUDED.role''',
            (user_id, full_name, role)
        )
        db.commit()
        cursor.close()
    else:
        db.execute(
            '''INSERT OR REPLACE INTO profiles (user_id, full_name, role) VALUES (?, ?, ?)''',
            (user_id, full_name, role)
        )
        db.commit()


def update_project_section(user_id: str, project_id: int, section_name: str, value) -> bool:
    """Update a single section column of a project for a specific user."""
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    col_map = {
        "hook": "hook",
        "refined_script": "refined",
        "shot_list": "shot_list",
        "onscreen_text": "onscreen",
        "dialogue_notes": "dialogue",
        "captions": "captions",
        "hashtags": "hashtags",
        "keywords": "keywords"
    }

    db_col = col_map.get(section_name)
    if not db_col:
        return False

    val_to_save = json.dumps(value) if isinstance(value, (list, dict)) else value

    if is_pg:
        cursor = db.cursor()
        cursor.execute(
            f'UPDATE projects SET {db_col} = %s WHERE id = %s AND user_id = %s',
            (val_to_save, project_id, user_id)
        )
        db.commit()
        cursor.close()
    else:
        db.execute(
            f'UPDATE projects SET {db_col} = ? WHERE id = ? AND user_id = ?',
            (val_to_save, project_id, user_id)
        )
        db.commit()

    return True


def delete_project(user_id: str, project_id: int) -> bool:
    """
    Delete a single project belonging to a specific user.
    Returns True if a row was deleted, False if not found.
    """
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        cursor = db.cursor()
        cursor.execute(
            'DELETE FROM projects WHERE id = %s AND user_id = %s',
            (project_id, user_id)
        )
        deleted = cursor.rowcount > 0
        db.commit()
        cursor.close()
        return deleted
    else:
        cursor = db.execute(
            'DELETE FROM projects WHERE id = ? AND user_id = ?',
            (project_id, user_id)
        )
        db.commit()
        return cursor.rowcount > 0


def count_user_projects(user_id: str) -> int:
    """Return the total number of projects for a specific user."""
    db = get_db()
    is_pg = getattr(g, 'is_postgres', False)

    if is_pg:
        cursor = db.cursor()
        cursor.execute('SELECT COUNT(*) as count FROM projects WHERE user_id = %s', (user_id,))
        row = cursor.fetchone()
        cursor.close()
        return row['count'] if row else 0
    else:
        row = db.execute('SELECT COUNT(*) as count FROM projects WHERE user_id = ?', (user_id,)).fetchone()
        return row['count'] if row else 0
