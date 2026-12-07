import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
const uploadsDir = path.join(dataDir, 'uploads');
const narratorAudioDir = path.join(dataDir, 'narrator_audio');

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
if (!fs.existsSync(narratorAudioDir)) {
  fs.mkdirSync(narratorAudioDir, { recursive: true });
}

export const dbPath = path.join(dataDir, 'gala_awards.db');
export const UPLOADS_DIR = uploadsDir;
export const NARRATOR_AUDIO_DIR = narratorAudioDir;

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS server_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    photo_url TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin', 'participant')),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS galas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    logo_url TEXT NOT NULL DEFAULT '',
    style TEXT NOT NULL DEFAULT 'oscar' CHECK(style IN ('oscar', 'grammy', 'red_carpet')),
    primary_color TEXT NOT NULL DEFAULT '#D4AF37',
    secondary_color TEXT NOT NULL DEFAULT '#0B0D14',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'voting_open', 'voting_closed', 'ceremony_ready', 'completed')),
    results_unlocked INTEGER NOT NULL DEFAULT 0,
    public_results_published INTEGER NOT NULL DEFAULT 0,
    voting_start TEXT NOT NULL DEFAULT '',
    voting_end TEXT NOT NULL DEFAULT '',
    allow_self_vote INTEGER NOT NULL DEFAULT 0,
    one_vote_per_category INTEGER NOT NULL DEFAULT 1,
    nominees_count INTEGER NOT NULL DEFAULT 6,
    invite_code TEXT UNIQUE NOT NULL,
    intro_music TEXT NOT NULL DEFAULT 'orchestral_grand',
    suspense_music TEXT NOT NULL DEFAULT 'heartbeat_strings',
    victory_music TEXT NOT NULL DEFAULT 'golden_fanfare',
    anim_duration_ms INTEGER NOT NULL DEFAULT 1800,
    reveal_style TEXT NOT NULL DEFAULT 'varied',
    custom_phrases_json TEXT NOT NULL DEFAULT '[]',
    imported_results_json TEXT,
    ceremony_source TEXT NOT NULL DEFAULT 'votes' CHECK(ceremony_source IN ('votes', 'imported')),
    revealed_categories_json TEXT NOT NULL DEFAULT '[]',
    show_reasons_in_gala INTEGER NOT NULL DEFAULT 1,
    narrator_enabled INTEGER NOT NULL DEFAULT 1,
    narrator_voice TEXT NOT NULL DEFAULT 'male_charon',
    narrator_mode TEXT NOT NULL DEFAULT 'manual',
    narrator_volume REAL NOT NULL DEFAULT 0.92,
    music_volume REAL NOT NULL DEFAULT 0.65,
    sfx_volume REAL NOT NULL DEFAULT 0.8,
    narrator_speed REAL NOT NULL DEFAULT 1.0,
    pa_effect_enabled INTEGER NOT NULL DEFAULT 1,
    reverb_level REAL NOT NULL DEFAULT 0.28,
    organizer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS participants (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    photo_url TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    invite_code TEXT UNIQUE NOT NULL,
    registered_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'trophy',
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    allow_reasons INTEGER NOT NULL DEFAULT 1,
    reveal_effect TEXT NOT NULL DEFAULT 'auto',
    tie_resolution_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gala_memberships (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    participant_id TEXT REFERENCES participants(id) ON DELETE SET NULL,
    joined_via_code TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(gala_id, user_id)
  );

  -- ANONYMITY GUARANTEE:
  -- voter_receipts stores ONLY a keyed HMAC hash to block duplicate votes. It NEVER stores nominee_id.
  CREATE TABLE IF NOT EXISTS voter_receipts (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    voter_token_hash TEXT NOT NULL,
    voted_day TEXT NOT NULL,
    UNIQUE(gala_id, category_id, voter_token_hash)
  );

  -- ballots stores ONLY the voted nominee (and optional anonymous reason) without any user_id, email, IP, or receipt link.
  CREATE TABLE IF NOT EXISTS ballots (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    nominee_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    submitted_day TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT ''
  );

  -- Optional per-category nominee subset. When empty for a category, all gala participants compete.
  CREATE TABLE IF NOT EXISTS category_nominees (
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    PRIMARY KEY (category_id, participant_id)
  );

  -- AI & manually editable ceremony presenter scripts per category
  CREATE TABLE IF NOT EXISTS ceremony_scripts (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL,
    category_name TEXT NOT NULL,
    data_hash TEXT NOT NULL,
    intro_text TEXT NOT NULL DEFAULT '',
    nominees_lead_text TEXT NOT NULL DEFAULT '',
    nominee_lines_json TEXT NOT NULL DEFAULT '[]',
    nominees_outro_text TEXT NOT NULL DEFAULT '',
    suspense_text TEXT NOT NULL DEFAULT '',
    winner_text TEXT NOT NULL DEFAULT '',
    reasons_text TEXT NOT NULL DEFAULT '',
    closing_text TEXT NOT NULL DEFAULT '',
    manually_edited INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    UNIQUE(gala_id, category_id)
  );

  -- Pre-generated WAV audio clips cached on disk by content+voice hash
  CREATE TABLE IF NOT EXISTS ceremony_audio_clips (
    id TEXT PRIMARY KEY,
    gala_id TEXT NOT NULL REFERENCES galas(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL,
    clip_key TEXT NOT NULL,
    phase TEXT NOT NULL,
    nominee_index INTEGER NOT NULL DEFAULT -1,
    text_content TEXT NOT NULL,
    voice_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'ready', 'error')),
    error_message TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    UNIQUE(gala_id, category_id, clip_key)
  );
`);

function ensureColumn(tableName: string, columnName: string, definitionSql: string): void {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all() as { name: string }[];
  if (!columns.some((col) => col.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

ensureColumn('users', 'photo_url', "TEXT NOT NULL DEFAULT ''");
ensureColumn('galas', 'show_reasons_in_gala', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('galas', 'narrator_enabled', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('galas', 'narrator_voice', "TEXT NOT NULL DEFAULT 'male_charon'");
ensureColumn('galas', 'narrator_mode', "TEXT NOT NULL DEFAULT 'manual'");
ensureColumn('galas', 'narrator_volume', 'REAL NOT NULL DEFAULT 0.92');
ensureColumn('galas', 'music_volume', 'REAL NOT NULL DEFAULT 0.65');
ensureColumn('galas', 'sfx_volume', 'REAL NOT NULL DEFAULT 0.8');
ensureColumn('galas', 'narrator_speed', 'REAL NOT NULL DEFAULT 1.0');
ensureColumn('galas', 'pa_effect_enabled', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('galas', 'reverb_level', 'REAL NOT NULL DEFAULT 0.28');
ensureColumn('categories', 'allow_reasons', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('ballots', 'reason', "TEXT NOT NULL DEFAULT ''");

export function getServerHmacSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
    return process.env.SESSION_SECRET;
  }
  const row = db
    .prepare("SELECT value FROM server_config WHERE key = 'hmac_secret'")
    .get() as { value: string } | undefined;
  if (row?.value) {
    return row.value;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT OR IGNORE INTO server_config (key, value) VALUES ('hmac_secret', ?)").run(generated);
  const saved = db
    .prepare("SELECT value FROM server_config WHERE key = 'hmac_secret'")
    .get() as { value: string };
  return saved.value;
}

export function generateInviteCode(prefix = 'GALA'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return `${prefix}-${code.slice(0, 3)}${code.slice(3)}`;
}

export const DEFAULT_TRANSITION_PHRASES = [
  'Y el siguiente premio es para...',
  'La emoción continúa',
  'Pero todavía queda lo mejor',
  'Y el ganador es...',
];
