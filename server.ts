import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import type { SQLInputValue } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { createServer as createViteServer } from 'vite';
import {
  db,
  UPLOADS_DIR,
  NARRATOR_AUDIO_DIR,
  generateInviteCode,
  DEFAULT_TRANSITION_PHRASES,
} from './server/db.ts';
import {
  ANON_SESSION_DAYS,
  attachAuth,
  clearSessionCookie,
  extractTokenFromRequest,
  computeAnonymousVoterToken,
  createSession,
  hashPassword,
  requireAdmin,
  requireAuth,
  setSessionCookie,
  verifyCsrfProtection,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  computeCategoryStandings,
  parseSpreadsheetBuffer,
  type ImportedCategoryResult,
} from './server/importer.ts';
import {
  buildFallbackScript,
  computeCategoryDataHash,
  computeClipContentHash,
  generateCategoryScriptWithAI,
  generateSamplePresenterSequence,
  getOrBuildDemoNarratorBundle,
  isFileValidWavOnDisk,
  normalizeVoiceId,
  synthesizeAndCacheWavClip,
  warmDefaultDemoNarratorBundle,
  type CategoryScriptInput,
  type GeneratedCategoryScript,
  type NarratorPhase,
  type NarratorVoiceId,
} from './server/geminiNarrator.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));
app.use(attachAuth);
app.use('/api', verifyCsrfProtection);

function cleanString(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidHexColor(val: unknown): boolean {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function getGalaIfOwner(galaId: string, userId: string) {
  return db
    .prepare('SELECT * FROM galas WHERE id = ? AND organizer_id = ?')
    .get(galaId, userId) as Record<string, SQLInputValue> | undefined;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function shuffleStrings(items: string[]): string[] {
  return shuffleArray(items);
}

function deterministicShuffle<T>(items: T[], seed: string, keyFn: (item: T) => string): T[] {
  return [...items]
    .map((item) => ({
      item,
      sortKey: crypto.createHash('sha256').update(`${seed}|${keyFn(item)}`).digest('hex'),
    }))
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
    .map((entry) => entry.item);
}

function serializeGalaSummary(row: Record<string, unknown>) {
  const revealedCategories = JSON.parse((row.revealed_categories_json as string) || '[]') as string[];
  const customPhrases = JSON.parse(
    (row.custom_phrases_json as string) || JSON.stringify(DEFAULT_TRANSITION_PHRASES)
  ) as string[];
  return {
    id: row.id as string,
    name: row.name as string,
    logoUrl: (row.logo_url as string) || '',
    style: row.style as 'oscar' | 'grammy' | 'red_carpet',
    primaryColor: row.primary_color as string,
    secondaryColor: row.secondary_color as string,
    status: row.status as 'draft' | 'voting_open' | 'voting_closed' | 'ceremony_ready' | 'completed',
    resultsUnlocked: Boolean(row.results_unlocked),
    publicResultsPublished: Boolean(row.public_results_published),
    votingStart: (row.voting_start as string) || '',
    votingEnd: (row.voting_end as string) || '',
    allowSelfVote: Boolean(row.allow_self_vote),
    oneVotePerCategory: Boolean(row.one_vote_per_category),
    nomineesCount: Number(row.nominees_count || 6),
    inviteCode: row.invite_code as string,
    introMusic: row.intro_music as string,
    suspenseMusic: row.suspense_music as string,
    victoryMusic: row.victory_music as string,
    animDurationMs: Number(row.anim_duration_ms || 1800),
    revealStyle: (row.reveal_style as string) || 'varied',
    customPhrases,
    ceremonySource: (row.ceremony_source as 'votes' | 'imported') || 'votes',
    hasImportedResults: Boolean(row.imported_results_json),
    revealedCategories,
    showReasonsInGala: row.show_reasons_in_gala === undefined ? true : Boolean(row.show_reasons_in_gala),
    narratorEnabled: row.narrator_enabled === undefined ? true : Boolean(row.narrator_enabled),
    narratorVoice: normalizeVoiceId(row.narrator_voice),
    narratorMode: row.narrator_mode === 'auto' ? 'auto' : 'manual',
    narratorVolume: row.narrator_volume === undefined ? 0.92 : Number(row.narrator_volume),
    musicVolume: row.music_volume === undefined ? 0.65 : Number(row.music_volume),
    sfxVolume: row.sfx_volume === undefined ? 0.8 : Number(row.sfx_volume),
    narratorSpeed: row.narrator_speed === undefined ? 1.0 : Number(row.narrator_speed),
    paEffectEnabled: row.pa_effect_enabled === undefined ? true : Boolean(row.pa_effect_enabled),
    reverbLevel: row.reverb_level === undefined ? 0.28 : Number(row.reverb_level),
    createdAt: row.created_at as string,
  };
}

// Serve uploaded images safely
app.get('/api/uploads/:filename', (req: Request, res: Response) => {
  const raw = cleanString(req.params.filename, 120);
  if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/.test(raw)) {
    res.status(400).json({ error: 'Nombre de archivo inválido.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, raw);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Imagen no encontrada.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(resolved);
});

// Serve cached WAV narrator clips safely
app.get('/api/narrator-audio/:filename', (req: Request, res: Response) => {
  const raw = cleanString(req.params.filename, 140);
  if (!/^[a-zA-Z0-9_-]+\.wav$/.test(raw)) {
    res.status(400).json({ error: 'Nombre de audio inválido.' });
    return;
  }
  const resolved = path.resolve(NARRATOR_AUDIO_DIR, raw);
  if (!resolved.startsWith(NARRATOR_AUDIO_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Audio no encontrado.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'audio/wav');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.sendFile(resolved);
});

function saveUploadedDataUrl(dataUrl: string): { url?: string; error?: string } {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return { error: 'Formato de imagen no válido. Usa PNG, JPG o WEBP.' };
  }
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 2.5 * 1024 * 1024) {
    return { error: 'La imagen debe pesar menos de 2.5 MB.' };
  }
  const filename = `${crypto.randomUUID()}.${ext}`;
  const target = path.resolve(UPLOADS_DIR, filename);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    return { error: 'Ruta inválida.' };
  }
  fs.writeFileSync(target, buffer);
  return { url: `/api/uploads/${filename}` };
}

app.post('/api/uploads', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  const saved = saveUploadedDataUrl(dataUrl);
  if (saved.error || !saved.url) {
    res.status(400).json({ error: saved.error || 'No se pudo guardar la imagen.' });
    return;
  }
  res.json({ url: saved.url });
});

// ================= AUTH & INVITES =================

// Acceso anónimo: cada navegador recibe una identidad automática (sin correo ni contraseña).
// Todos los visitantes pueden crear galas propias y unirse a otras con un código.
const anonCreationLog = new Map<string, number[]>();
function allowAnonCreation(ip: string): boolean {
  const now = Date.now();
  const recent = (anonCreationLog.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  if (recent.length >= 60) {
    anonCreationLog.set(ip, recent);
    return false;
  }
  recent.push(now);
  anonCreationLog.set(ip, recent);
  return true;
}

app.post('/api/auth/anonymous', (req: AuthenticatedRequest, res: Response) => {
  if (req.user) {
    res.json({ user: req.user, token: extractTokenFromRequest(req) });
    return;
  }
  const ip = req.ip || 'unknown';
  if (!allowAnonCreation(ip)) {
    res.status(429).json({ error: 'Demasiados accesos nuevos desde tu red. Inténtalo más tarde.' });
    return;
  }
  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const email = `anon-${userId}@anonimo.invalid`;
  const pwHash = hashPassword(crypto.randomBytes(32).toString('hex'));
  db.prepare(
    'INSERT INTO users (id, email, display_name, photo_url, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, email, 'Invitado', '', pwHash, 'admin', now);
  const session = createSession(userId, ANON_SESSION_DAYS);
  setSessionCookie(res, req, session.token, ANON_SESSION_DAYS);
  res.status(201).json({
    user: { id: userId, email, displayName: 'Invitado', photoUrl: '', role: 'admin' },
    token: session.token,
  });
});

app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    res.json({ user: null, memberships: [] });
    return;
  }
  const memberships = db
    .prepare(
      `SELECT gm.gala_id, gm.participant_id, g.name as gala_name, g.status as gala_status, g.invite_code
       FROM gala_memberships gm
       JOIN galas g ON g.id = gm.gala_id
       WHERE gm.user_id = ?`
    )
    .all(req.user.id);
  res.json({ user: req.user, memberships });
});

app.post('/api/auth/register-organizer', (req: Request, res: Response) => {
  const displayName = cleanString(req.body?.displayName, 80);
  const email = cleanString(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const photoDataUrl = typeof req.body?.photoDataUrl === 'string' ? req.body.photoDataUrl : '';

  if (displayName.length < 2) {
    res.status(400).json({ error: 'Introduce tu nombre o alias (mínimo 2 caracteres).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Introduce un correo electrónico válido.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'La contraseña debe tener entre 6 y 128 caracteres.' });
    return;
  }

  let photoUrl = '';
  if (photoDataUrl) {
    const saved = saveUploadedDataUrl(photoDataUrl);
    if (saved.error || !saved.url) {
      res.status(400).json({ error: saved.error || 'Foto de perfil no válida.' });
      return;
    }
    photoUrl = saved.url;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Ya existe una cuenta registrada con ese correo.' });
    return;
  }

  const userId = crypto.randomUUID();
  const pwHash = hashPassword(password);
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO users (id, email, display_name, photo_url, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, email, displayName, photoUrl, pwHash, 'admin', now);

  const session = createSession(userId);
  setSessionCookie(res, req, session.token);

  res.status(201).json({
    user: { id: userId, email, displayName, photoUrl, role: 'admin' },
    token: session.token,
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const email = cleanString(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Introduce correo y contraseña.' });
    return;
  }

  const userRow = db
    .prepare('SELECT id, email, display_name, photo_url, password_hash, role FROM users WHERE email = ?')
    .get(email) as
    | {
        id: string;
        email: string;
        display_name: string;
        photo_url: string;
        password_hash: string;
        role: 'admin' | 'participant';
      }
    | undefined;

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    res.status(401).json({ error: 'Correo o contraseña incorrectos.' });
    return;
  }

  const session = createSession(userRow.id);
  setSessionCookie(res, req, session.token);

  res.json({
    user: {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      photoUrl: userRow.photo_url || '',
      role: userRow.role,
    },
    token: session.token,
  });
});

app.post('/api/auth/logout', (req: AuthenticatedRequest, res: Response) => {
  if (req.sessionTokenHash) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(req.sessionTokenHash);
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

app.post('/api/auth/validate-invite', (req: Request, res: Response) => {
  const code = cleanString(req.body?.code, 40).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Introduce un código de invitación.' });
    return;
  }

  const participant = db
    .prepare('SELECT * FROM participants WHERE invite_code = ?')
    .get(code) as Record<string, unknown> | undefined;

  if (participant) {
    const gala = db
      .prepare('SELECT * FROM galas WHERE id = ?')
      .get(participant.gala_id as string) as Record<string, unknown> | undefined;
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }
    res.json({
      valid: true,
      kind: 'participant',
      participantName: participant.name as string,
      participantPhotoUrl: (participant.photo_url as string) || '',
      alreadyRegistered: Boolean(participant.registered_user_id),
      gala: {
        id: gala.id as string,
        name: gala.name as string,
        style: gala.style as string,
        primaryColor: gala.primary_color as string,
        secondaryColor: gala.secondary_color as string,
        logoUrl: (gala.logo_url as string) || '',
        status: gala.status as string,
      },
    });
    return;
  }

  const gala = db
    .prepare('SELECT * FROM galas WHERE invite_code = ?')
    .get(code) as Record<string, unknown> | undefined;
  if (!gala) {
    res.status(404).json({ error: 'Código de invitación no válido o caducado.' });
    return;
  }

  res.json({
    valid: true,
    kind: 'gala',
    alreadyRegistered: false,
    gala: {
      id: gala.id as string,
      name: gala.name as string,
      style: gala.style as string,
      primaryColor: gala.primary_color as string,
      secondaryColor: gala.secondary_color as string,
      logoUrl: (gala.logo_url as string) || '',
      status: gala.status as string,
    },
  });
});

app.post('/api/auth/register-invite', (req: Request, res: Response) => {
  const code = cleanString(req.body?.code, 40).toUpperCase();
  const displayName = cleanString(req.body?.displayName, 80);
  const email = cleanString(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const photoDataUrl = typeof req.body?.photoDataUrl === 'string' ? req.body.photoDataUrl : '';

  if (!code) {
    res.status(400).json({ error: 'El código de invitación es obligatorio.' });
    return;
  }
  if (displayName.length < 2) {
    res.status(400).json({ error: 'Introduce tu nombre (mínimo 2 caracteres).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Introduce un correo electrónico válido.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres.' });
    return;
  }

  let uploadedPhotoUrl = '';
  if (photoDataUrl) {
    const saved = saveUploadedDataUrl(photoDataUrl);
    if (saved.error || !saved.url) {
      res.status(400).json({ error: saved.error || 'Foto de perfil no válida.' });
      return;
    }
    uploadedPhotoUrl = saved.url;
  }

  const participant = db
    .prepare('SELECT * FROM participants WHERE invite_code = ?')
    .get(code) as Record<string, unknown> | undefined;

  let galaId = '';
  let participantId: string | null = null;
  let existingParticipantPhoto = '';

  if (participant) {
    if (participant.registered_user_id) {
      res.status(409).json({
        error: 'Este código personal ya ha sido registrado. Inicia sesión con tu correo y contraseña.',
      });
      return;
    }
    galaId = participant.gala_id as string;
    participantId = participant.id as string;
    existingParticipantPhoto = (participant.photo_url as string) || '';
  } else {
    const gala = db.prepare('SELECT id FROM galas WHERE invite_code = ?').get(code) as
      | { id: string }
      | undefined;
    if (!gala) {
      res.status(404).json({ error: 'Código de invitación no reconocido.' });
      return;
    }
    galaId = gala.id;
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existingUser) {
    res.status(409).json({
      error: 'Ese correo ya está registrado. Inicia sesión para entrar con tu código.',
    });
    return;
  }

  const userId = crypto.randomUUID();
  const pwHash = hashPassword(password);
  const now = new Date().toISOString();
  const clearPhoto = req.body?.clearPhoto === true;
  const finalUserPhoto = clearPhoto ? '' : uploadedPhotoUrl || existingParticipantPhoto;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'INSERT INTO users (id, email, display_name, photo_url, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(userId, email, displayName, finalUserPhoto, pwHash, 'participant', now);

    if (participantId) {
      // Sync registered user's chosen name and optional photo onto the nominee/participant entry
      db.prepare(
        'UPDATE participants SET registered_user_id = ?, name = ?, photo_url = ? WHERE id = ?'
      ).run(userId, displayName, finalUserPhoto, participantId);
    } else {
      // Joined via general gala invite code: link existing unlinked participant by name or create nominee entry
      const byName = db
        .prepare(
          'SELECT id, photo_url FROM participants WHERE gala_id = ? AND registered_user_id IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?))'
        )
        .get(galaId, displayName) as { id: string; photo_url: string } | undefined;

      if (byName) {
        participantId = byName.id;
        const resolvedPhoto = uploadedPhotoUrl || byName.photo_url || '';
        db.prepare(
          'UPDATE participants SET registered_user_id = ?, name = ?, photo_url = ? WHERE id = ?'
        ).run(userId, displayName, resolvedPhoto, participantId);
      } else {
        participantId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO participants (id, gala_id, name, photo_url, bio, invite_code, registered_user_id, created_at)
           VALUES (?, ?, ?, ?, '', ?, ?, ?)`
        ).run(
          participantId,
          galaId,
          displayName,
          finalUserPhoto,
          generateInviteCode('INV'),
          userId,
          now
        );
      }
    }

    db.prepare(
      'INSERT INTO gala_memberships (id, gala_id, user_id, participant_id, joined_via_code, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), galaId, userId, participantId, code, now);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const session = createSession(userId);
  setSessionCookie(res, req, session.token);

  res.status(201).json({
    user: { id: userId, email, displayName, photoUrl: finalUserPhoto, role: 'participant' },
    token: session.token,
    galaId,
  });
});

app.post('/api/auth/join-gala', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const code = cleanString(req.body?.code, 40).toUpperCase();
  if (!code || !req.user) {
    res.status(400).json({ error: 'Código inválido.' });
    return;
  }

  const requestedName = cleanString(req.body?.displayName, 80);
  if (requestedName) {
    if (requestedName.length < 2) {
      res.status(400).json({ error: 'Introduce tu nombre (mínimo 2 caracteres).' });
      return;
    }
    if (requestedName !== req.user.displayName) {
      db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(requestedName, req.user.id);
      db.prepare('UPDATE participants SET name = ? WHERE registered_user_id = ?').run(
        requestedName,
        req.user.id
      );
      req.user.displayName = requestedName;
    }
  }

  const participant = db
    .prepare('SELECT * FROM participants WHERE invite_code = ?')
    .get(code) as Record<string, unknown> | undefined;

  let galaId = '';
  let participantId: string | null = null;
  const now = new Date().toISOString();

  if (participant) {
    if (participant.registered_user_id && participant.registered_user_id !== req.user.id) {
      res.status(409).json({ error: 'Este código personal pertenece a otro usuario.' });
      return;
    }
    galaId = participant.gala_id as string;
    participantId = participant.id as string;
    if (!participant.registered_user_id) {
      const nextPhoto = (participant.photo_url as string) || req.user.photoUrl || '';
      db.prepare(
        'UPDATE participants SET registered_user_id = ?, name = ?, photo_url = ? WHERE id = ?'
      ).run(req.user.id, req.user.displayName, nextPhoto, participantId);
    }
  } else {
    const gala = db.prepare('SELECT id FROM galas WHERE invite_code = ?').get(code) as
      | { id: string }
      | undefined;
    if (!gala) {
      res.status(404).json({ error: 'Código de invitación no encontrado.' });
      return;
    }
    galaId = gala.id;

    const existingParticipant = db
      .prepare('SELECT id, photo_url FROM participants WHERE gala_id = ? AND registered_user_id = ?')
      .get(galaId, req.user.id) as { id: string; photo_url: string } | undefined;

    if (existingParticipant) {
      participantId = existingParticipant.id;
    } else {
      const byName = db
        .prepare(
          'SELECT id, photo_url FROM participants WHERE gala_id = ? AND registered_user_id IS NULL AND LOWER(TRIM(name)) = LOWER(TRIM(?))'
        )
        .get(galaId, req.user.displayName) as { id: string; photo_url: string } | undefined;

      if (byName) {
        participantId = byName.id;
        const nextPhoto = byName.photo_url || req.user.photoUrl || '';
        db.prepare(
          'UPDATE participants SET registered_user_id = ?, name = ?, photo_url = ? WHERE id = ?'
        ).run(req.user.id, req.user.displayName, nextPhoto, participantId);
      } else {
        participantId = crypto.randomUUID();
        db.prepare(
          `INSERT INTO participants (id, gala_id, name, photo_url, bio, invite_code, registered_user_id, created_at)
           VALUES (?, ?, ?, ?, '', ?, ?, ?)`
        ).run(
          participantId,
          galaId,
          req.user.displayName,
          req.user.photoUrl || '',
          generateInviteCode('INV'),
          req.user.id,
          now
        );
      }
    }
  }

  const existingMembership = db
    .prepare('SELECT id FROM gala_memberships WHERE gala_id = ? AND user_id = ?')
    .get(galaId, req.user.id);

  if (!existingMembership) {
    db.prepare(
      'INSERT INTO gala_memberships (id, gala_id, user_id, participant_id, joined_via_code, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(crypto.randomUUID(), galaId, req.user.id, participantId, code, now);
  }

  res.json({ ok: true, galaId, user: req.user, token: extractTokenFromRequest(req) });
});

// Update user profile (name + optional photo or revert to initials) and sync across linked participants/nominees
app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const nextName =
    typeof req.body?.displayName === 'string'
      ? cleanString(req.body.displayName, 80)
      : req.user.displayName;

  if (nextName.length < 2) {
    res.status(400).json({ error: 'Tu nombre debe tener al menos 2 caracteres.' });
    return;
  }

  let nextPhoto = req.user.photoUrl || '';
  if (typeof req.body?.photoDataUrl === 'string' && req.body.photoDataUrl) {
    const saved = saveUploadedDataUrl(req.body.photoDataUrl);
    if (saved.error || !saved.url) {
      res.status(400).json({ error: saved.error || 'Foto de perfil no válida.' });
      return;
    }
    nextPhoto = saved.url;
  } else if (typeof req.body?.photoUrl === 'string') {
    const cleanPhoto = cleanString(req.body.photoUrl, 300);
    if (cleanPhoto === '' || cleanPhoto.startsWith('/api/uploads/')) {
      nextPhoto = cleanPhoto;
    } else {
      res.status(400).json({ error: 'URL de foto no válida.' });
      return;
    }
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE users SET display_name = ?, photo_url = ? WHERE id = ?').run(
      nextName,
      nextPhoto,
      req.user.id
    );
    db.prepare('UPDATE participants SET name = ?, photo_url = ? WHERE registered_user_id = ?').run(
      nextName,
      nextPhoto,
      req.user.id
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      displayName: nextName,
      photoUrl: nextPhoto,
      role: req.user.role,
    },
  });
});

// ================= GALAS (ORGANIZER & HISTORY) =================

app.get('/api/galas', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) {
    res.status(401).json({ error: 'No autenticado.' });
    return;
  }

  if (req.user.role === 'admin') {
    const rows = db
      .prepare('SELECT * FROM galas WHERE organizer_id = ? ORDER BY created_at DESC')
      .all(req.user.id) as Record<string, unknown>[];

    const items = rows.map((row) => {
      const catCount = (
        db.prepare('SELECT COUNT(*) as c FROM categories WHERE gala_id = ?').get(row.id as string) as {
          c: number;
        }
      ).c;
      const partCount = (
        db
          .prepare('SELECT COUNT(*) as c FROM participants WHERE gala_id = ?')
          .get(row.id as string) as { c: number }
      ).c;
      const ballotCount = (
        db.prepare('SELECT COUNT(*) as c FROM ballots WHERE gala_id = ?').get(row.id as string) as {
          c: number;
        }
      ).c;
      return {
        ...serializeGalaSummary(row),
        categoryCount: catCount,
        participantCount: partCount,
        totalVotesCount: ballotCount,
      };
    });

    res.json({ galas: items });
    return;
  }

  // Participant: only joined galas, never unrevealed results
  const rows = db
    .prepare(
      `SELECT g.* FROM galas g
       JOIN gala_memberships gm ON gm.gala_id = g.id
       WHERE gm.user_id = ?
       ORDER BY g.created_at DESC`
    )
    .all(req.user.id) as Record<string, unknown>[];

  res.json({ galas: rows.map(serializeGalaSummary) });
});

app.post('/api/galas', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const name = cleanString(req.body?.name, 100);
  if (name.length < 2) {
    res.status(400).json({ error: 'El nombre de la gala debe tener al menos 2 caracteres.' });
    return;
  }

  const style = ['oscar', 'grammy', 'red_carpet'].includes(req.body?.style)
    ? (req.body.style as 'oscar' | 'grammy' | 'red_carpet')
    : 'oscar';

  const defaultColors: Record<string, { p: string; s: string }> = {
    oscar: { p: '#D4AF37', s: '#07080D' },
    grammy: { p: '#E2E8F0', s: '#090C14' },
    red_carpet: { p: '#B91C2E', s: '#0A0608' },
  };

  const primaryColor = isValidHexColor(req.body?.primaryColor)
    ? req.body.primaryColor
    : defaultColors[style].p;
  const secondaryColor = isValidHexColor(req.body?.secondaryColor)
    ? req.body.secondaryColor
    : defaultColors[style].s;

  const galaId = crypto.randomUUID();
  const inviteCode = generateInviteCode('GALA');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO galas (
      id, name, style, primary_color, secondary_color, status,
      voting_start, voting_end, allow_self_vote, one_vote_per_category, nominees_count,
      invite_code, custom_phrases_json, show_reasons_in_gala, organizer_id, created_at
    ) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    galaId,
    name,
    style,
    primaryColor,
    secondaryColor,
    cleanString(req.body?.votingStart, 40),
    cleanString(req.body?.votingEnd, 40),
    req.body?.allowSelfVote ? 1 : 0,
    req.body?.oneVotePerCategory === false ? 0 : 1,
    Math.min(Math.max(Number(req.body?.nomineesCount || 6), 2), 24),
    inviteCode,
    JSON.stringify(DEFAULT_TRANSITION_PHRASES),
    req.body?.showReasonsInGala === false ? 0 : 1,
    req.user.id,
    now
  );

  if (req.body?.withStarterTemplate) {
    const starterCats = [
      {
        name: 'El más gracioso',
        description: 'Quien convierte cualquier cena o viaje en un espectáculo de risas inolvidable.',
        icon: 'sparkles',
      },
      {
        name: 'Mejor look de la noche',
        description: 'Elegancia, estilo propio y presencia digna de alfombra roja.',
        icon: 'crown',
      },
      {
        name: 'Alma de la fiesta',
        description: 'La energía imprescindible que mantiene vivo el ambiente hasta el final.',
        icon: 'music',
      },
      {
        name: 'Rey o reina del drama',
        description: 'Capacidad cinematográfica para convertir cualquier anécdota en un guion de Oscar.',
        icon: 'film',
      },
      {
        name: 'Llegada triunfal',
        description: 'El arte de aparecer siempre en el momento más inesperado.',
        icon: 'clock',
      },
    ];
    starterCats.forEach((c, idx) => {
      db.prepare(
        `INSERT INTO categories (id, gala_id, name, description, icon, sort_order, active, reveal_effect, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 'auto', ?)`
      ).run(crypto.randomUUID(), galaId, c.name, c.description, c.icon, idx, now);
    });
  }

  const created = db.prepare('SELECT * FROM galas WHERE id = ?').get(galaId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ gala: serializeGalaSummary(created) });
});

app.get('/api/galas/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const categories = db
    .prepare('SELECT * FROM categories WHERE gala_id = ? ORDER BY sort_order ASC, created_at ASC')
    .all(gala.id as string) as Record<string, unknown>[];

  const participants = db
    .prepare('SELECT * FROM participants WHERE gala_id = ? ORDER BY created_at ASC')
    .all(gala.id as string) as Record<string, unknown>[];

  // STRICT BLINDING: Only aggregate counts per category (NO nominee breakdown, NO winners, NO percentages!)
  const ballotTotals = db
    .prepare('SELECT category_id, COUNT(*) as total FROM ballots WHERE gala_id = ? GROUP BY category_id')
    .all(gala.id as string) as { category_id: string; total: number }[];
  const totalMap = new Map(ballotTotals.map((r) => [r.category_id, r.total]));

  const uniqueVoters = (
    db
      .prepare('SELECT COUNT(DISTINCT voter_token_hash) as c FROM voter_receipts WHERE gala_id = ?')
      .get(gala.id as string) as { c: number }
  ).c;

  const totalBallots = ballotTotals.reduce((acc, r) => acc + r.total, 0);

  let importedPreview: ImportedCategoryResult[] | null = null;
  if (gala.imported_results_json) {
    try {
      importedPreview = JSON.parse(gala.imported_results_json as string) as ImportedCategoryResult[];
    } catch {
      importedPreview = null;
    }
  }

  const nomineeMap = getCategoryNomineeMap(gala.id as string);

  res.json({
    gala: serializeGalaSummary(gala),
    categories: categories.map((c) => ({
      id: c.id as string,
      galaId: c.gala_id as string,
      name: c.name as string,
      description: (c.description as string) || '',
      icon: (c.icon as string) || 'trophy',
      sortOrder: Number(c.sort_order),
      active: Boolean(c.active),
      allowReasons: c.allow_reasons === undefined ? true : Boolean(c.allow_reasons),
      revealEffect: (c.reveal_effect as string) || 'auto',
      voteCountOnly: totalMap.get(c.id as string) || 0,
      nomineeIds: nomineeMap.get(c.id as string) || [],
    })),
    participants: participants.map((p) => ({
      id: p.id as string,
      galaId: p.gala_id as string,
      name: p.name as string,
      photoUrl: (p.photo_url as string) || '',
      bio: (p.bio as string) || '',
      inviteCode: p.invite_code as string,
      isRegistered: Boolean(p.registered_user_id),
    })),
    blindStats: {
      uniqueVoters,
      totalBallots,
      registeredParticipants: participants.filter((p) => Boolean(p.registered_user_id)).length,
    },
    importedResults: importedPreview,
  });
});

app.patch('/api/galas/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const body = req.body || {};
  const updates: string[] = [];
  const params: SQLInputValue[] = [];

  if (typeof body.name === 'string' && body.name.trim().length >= 2) {
    updates.push('name = ?');
    params.push(cleanString(body.name, 100));
  }
  if (typeof body.logoUrl === 'string') {
    const cleanLogo = cleanString(body.logoUrl, 300);
    if (cleanLogo === '' || cleanLogo.startsWith('/api/uploads/') || cleanLogo.startsWith('/src/assets/')) {
      updates.push('logo_url = ?');
      params.push(cleanLogo);
    }
  }
  if (['oscar', 'grammy', 'red_carpet'].includes(body.style)) {
    updates.push('style = ?');
    params.push(body.style);
  }
  if (isValidHexColor(body.primaryColor)) {
    updates.push('primary_color = ?');
    params.push(body.primaryColor.trim());
  }
  if (isValidHexColor(body.secondaryColor)) {
    updates.push('secondary_color = ?');
    params.push(body.secondaryColor.trim());
  }
  if (['draft', 'voting_open', 'voting_closed', 'completed'].includes(body.status)) {
    updates.push('status = ?');
    params.push(body.status);
  }
  if (typeof body.publicResultsPublished === 'boolean') {
    // Can only publish to participants if ceremony already unlocked
    if (body.publicResultsPublished && !gala.results_unlocked) {
      res.status(400).json({
        error: 'No puedes publicar resultados antes de generar y celebrar la gala.',
      });
      return;
    }
    updates.push('public_results_published = ?');
    params.push(body.publicResultsPublished ? 1 : 0);
  }
  if (typeof body.votingStart === 'string') {
    updates.push('voting_start = ?');
    params.push(cleanString(body.votingStart, 40));
  }
  if (typeof body.votingEnd === 'string') {
    updates.push('voting_end = ?');
    params.push(cleanString(body.votingEnd, 40));
  }
  if (typeof body.allowSelfVote === 'boolean') {
    updates.push('allow_self_vote = ?');
    params.push(body.allowSelfVote ? 1 : 0);
  }
  if (typeof body.oneVotePerCategory === 'boolean') {
    updates.push('one_vote_per_category = ?');
    params.push(body.oneVotePerCategory ? 1 : 0);
  }
  if (typeof body.nomineesCount === 'number' && Number.isFinite(body.nomineesCount)) {
    updates.push('nominees_count = ?');
    params.push(Math.min(Math.max(Math.round(body.nomineesCount), 2), 24));
  }
  if (typeof body.introMusic === 'string') {
    updates.push('intro_music = ?');
    params.push(cleanString(body.introMusic, 60));
  }
  if (typeof body.suspenseMusic === 'string') {
    updates.push('suspense_music = ?');
    params.push(cleanString(body.suspenseMusic, 60));
  }
  if (typeof body.victoryMusic === 'string') {
    updates.push('victory_music = ?');
    params.push(cleanString(body.victoryMusic, 60));
  }
  if (typeof body.animDurationMs === 'number' && Number.isFinite(body.animDurationMs)) {
    updates.push('anim_duration_ms = ?');
    params.push(Math.min(Math.max(Math.round(body.animDurationMs), 600), 6000));
  }
  if (typeof body.revealStyle === 'string') {
    updates.push('reveal_style = ?');
    params.push(cleanString(body.revealStyle, 40));
  }
  if (Array.isArray(body.customPhrases)) {
    const cleanPhrases = body.customPhrases
      .filter((p: unknown): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p: string) => p.trim().slice(0, 120))
      .slice(0, 12);
    if (cleanPhrases.length > 0) {
      updates.push('custom_phrases_json = ?');
      params.push(JSON.stringify(cleanPhrases));
    }
  }
  if (['votes', 'imported'].includes(body.ceremonySource)) {
    updates.push('ceremony_source = ?');
    params.push(body.ceremonySource);
  }
  if (typeof body.showReasonsInGala === 'boolean') {
    updates.push('show_reasons_in_gala = ?');
    params.push(body.showReasonsInGala ? 1 : 0);
  }
  if (typeof body.narratorEnabled === 'boolean') {
    updates.push('narrator_enabled = ?');
    params.push(body.narratorEnabled ? 1 : 0);
  }
  if (typeof body.narratorVoice === 'string') {
    updates.push('narrator_voice = ?');
    params.push(normalizeVoiceId(body.narratorVoice));
  }
  if (body.narratorMode === 'manual' || body.narratorMode === 'auto') {
    updates.push('narrator_mode = ?');
    params.push(body.narratorMode);
  }
  if (typeof body.narratorVolume === 'number' && Number.isFinite(body.narratorVolume)) {
    updates.push('narrator_volume = ?');
    params.push(Math.min(Math.max(body.narratorVolume, 0), 1));
  }
  if (typeof body.musicVolume === 'number' && Number.isFinite(body.musicVolume)) {
    updates.push('music_volume = ?');
    params.push(Math.min(Math.max(body.musicVolume, 0), 1));
  }
  if (typeof body.sfxVolume === 'number' && Number.isFinite(body.sfxVolume)) {
    updates.push('sfx_volume = ?');
    params.push(Math.min(Math.max(body.sfxVolume, 0), 1));
  }
  if (typeof body.narratorSpeed === 'number' && Number.isFinite(body.narratorSpeed)) {
    updates.push('narrator_speed = ?');
    params.push(Math.min(Math.max(body.narratorSpeed, 0.8), 1.25));
  }
  if (typeof body.paEffectEnabled === 'boolean') {
    updates.push('pa_effect_enabled = ?');
    params.push(body.paEffectEnabled ? 1 : 0);
  }
  if (typeof body.reverbLevel === 'number' && Number.isFinite(body.reverbLevel)) {
    updates.push('reverb_level = ?');
    params.push(Math.min(Math.max(body.reverbLevel, 0), 1));
  }

  if (updates.length > 0) {
    params.push(gala.id);
    db.prepare(`UPDATE galas SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  }

  const updated = db.prepare('SELECT * FROM galas WHERE id = ?').get(gala.id as string) as Record<
    string,
    unknown
  >;
  res.json({ gala: serializeGalaSummary(updated) });
});

app.delete('/api/galas/:id', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }
  db.prepare('DELETE FROM galas WHERE id = ?').run(gala.id as string);
  res.json({ ok: true });
});

app.post('/api/galas/:id/duplicate', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const source = getGalaIfOwner(req.params.id, req.user.id);
  if (!source) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }
  const newId = crypto.randomUUID();
  const now = new Date().toISOString();
  const newCode = generateInviteCode('GALA');

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO galas (
        id, name, logo_url, style, primary_color, secondary_color, status,
        allow_self_vote, one_vote_per_category, nominees_count, invite_code,
        intro_music, suspense_music, victory_music, anim_duration_ms, reveal_style,
        custom_phrases_json, show_reasons_in_gala,
        narrator_enabled, narrator_voice, narrator_mode, narrator_volume,
        music_volume, sfx_volume, narrator_speed, pa_effect_enabled, reverb_level,
        organizer_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId,
      `${source.name as string} (Nueva edición)`,
      source.logo_url,
      source.style,
      source.primary_color,
      source.secondary_color,
      source.allow_self_vote,
      source.one_vote_per_category,
      source.nominees_count,
      newCode,
      source.intro_music,
      source.suspense_music,
      source.victory_music,
      source.anim_duration_ms,
      source.reveal_style,
      source.custom_phrases_json,
      source.show_reasons_in_gala ?? 1,
      source.narrator_enabled ?? 1,
      normalizeVoiceId(source.narrator_voice),
      source.narrator_mode === 'auto' ? 'auto' : 'manual',
      source.narrator_volume ?? 0.92,
      source.music_volume ?? 0.65,
      source.sfx_volume ?? 0.8,
      source.narrator_speed ?? 1.0,
      source.pa_effect_enabled ?? 1,
      source.reverb_level ?? 0.28,
      req.user.id,
      now
    );

    const cats = db
      .prepare('SELECT * FROM categories WHERE gala_id = ?')
      .all(source.id as string) as Record<string, SQLInputValue>[];
    const catIdMap = new Map<string, string>();
    for (const c of cats) {
      const newCatId = crypto.randomUUID();
      catIdMap.set(c.id as string, newCatId);
      db.prepare(
        `INSERT INTO categories (id, gala_id, name, description, icon, sort_order, active, allow_reasons, reveal_effect, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newCatId,
        newId,
        c.name,
        c.description,
        c.icon,
        c.sort_order,
        c.active,
        c.allow_reasons ?? 1,
        c.reveal_effect,
        now
      );
    }

    const parts = db
      .prepare('SELECT * FROM participants WHERE gala_id = ?')
      .all(source.id as string) as Record<string, SQLInputValue>[];
    const partIdMap = new Map<string, string>();
    for (const p of parts) {
      const newPartId = crypto.randomUUID();
      partIdMap.set(p.id as string, newPartId);
      db.prepare(
        `INSERT INTO participants (id, gala_id, name, photo_url, bio, invite_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(newPartId, newId, p.name, p.photo_url, p.bio, generateInviteCode('INV'), now);
    }

    const catNomRows = db
      .prepare(
        `SELECT cn.category_id, cn.participant_id, cn.sort_order
         FROM category_nominees cn
         INNER JOIN categories c ON c.id = cn.category_id
         WHERE c.gala_id = ?`
      )
      .all(source.id as string) as { category_id: string; participant_id: string; sort_order: number }[];
    for (const cn of catNomRows) {
      const mappedCat = catIdMap.get(cn.category_id);
      const mappedPart = partIdMap.get(cn.participant_id);
      if (mappedCat && mappedPart) {
        db.prepare(
          'INSERT OR IGNORE INTO category_nominees (category_id, participant_id, sort_order, created_at) VALUES (?, ?, ?, ?)'
        ).run(mappedCat, mappedPart, cn.sort_order, now);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const duplicated = db.prepare('SELECT * FROM galas WHERE id = ?').get(newId) as Record<
    string,
    unknown
  >;
  res.status(201).json({ gala: serializeGalaSummary(duplicated) });
});

// ================= CATEGORIES =================

function getCategoryNomineeMap(galaId: string): Map<string, string[]> {
  const rows = db
    .prepare(
      `SELECT cn.category_id, cn.participant_id
       FROM category_nominees cn
       INNER JOIN categories c ON c.id = cn.category_id
       WHERE c.gala_id = ?
       ORDER BY cn.sort_order ASC, cn.created_at ASC`
    )
    .all(galaId) as { category_id: string; participant_id: string }[];

  const map = new Map<string, string[]>();
  for (const row of rows) {
    const existing = map.get(row.category_id) || [];
    existing.push(row.participant_id);
    map.set(row.category_id, existing);
  }
  return map;
}

function setCategoryNominees(galaId: string, categoryId: string, rawIds: unknown): string[] {
  const requested = Array.isArray(rawIds)
    ? Array.from(
        new Set(
          rawIds
            .map((id) => cleanString(id, 80))
            .filter(Boolean)
        )
      )
    : [];

  const validRows = db
    .prepare('SELECT id FROM participants WHERE gala_id = ?')
    .all(galaId) as { id: string }[];
  const validSet = new Set(validRows.map((r) => r.id));
  const filtered = requested.filter((id) => validSet.has(id));
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM category_nominees WHERE category_id = ?').run(categoryId);
    const ins = db.prepare(
      'INSERT INTO category_nominees (category_id, participant_id, sort_order, created_at) VALUES (?, ?, ?, ?)'
    );
    filtered.forEach((pid, idx) => {
      ins.run(categoryId, pid, idx, now);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return filtered;
}

app.post('/api/galas/:id/categories', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const name = cleanString(req.body?.name, 100);
  if (name.length < 2) {
    res.status(400).json({ error: 'El nombre de la categoría es obligatorio.' });
    return;
  }

  const maxSort = (
    db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM categories WHERE gala_id = ?')
      .get(gala.id as string) as { m: number }
  ).m;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO categories (id, gala_id, name, description, icon, sort_order, active, allow_reasons, reveal_effect, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    gala.id,
    name,
    cleanString(req.body?.description, 280),
    cleanString(req.body?.icon, 40) || 'trophy',
    maxSort + 1,
    req.body?.active === false ? 0 : 1,
    req.body?.allowReasons === false ? 0 : 1,
    cleanString(req.body?.revealEffect, 40) || 'auto',
    now
  );

  const nomineeIds = Array.isArray(req.body?.nomineeIds)
    ? setCategoryNominees(gala.id as string, id, req.body.nomineeIds)
    : [];

  res.status(201).json({
    category: {
      id,
      galaId: gala.id,
      name,
      description: cleanString(req.body?.description, 280),
      icon: cleanString(req.body?.icon, 40) || 'trophy',
      sortOrder: maxSort + 1,
      active: req.body?.active !== false,
      allowReasons: req.body?.allowReasons !== false,
      revealEffect: cleanString(req.body?.revealEffect, 40) || 'auto',
      voteCountOnly: 0,
      nomineeIds,
    },
  });
});

app.patch(
  '/api/galas/:id/categories/:catId',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }

    const cat = db
      .prepare('SELECT * FROM categories WHERE id = ? AND gala_id = ?')
      .get(req.params.catId, gala.id as string);
    if (!cat) {
      res.status(404).json({ error: 'Categoría no encontrada.' });
      return;
    }

    const updates: string[] = [];
    const params: SQLInputValue[] = [];

    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      updates.push('name = ?');
      params.push(cleanString(req.body.name, 100));
    }
    if (typeof req.body?.description === 'string') {
      updates.push('description = ?');
      params.push(cleanString(req.body.description, 280));
    }
    if (typeof req.body?.icon === 'string') {
      updates.push('icon = ?');
      params.push(cleanString(req.body.icon, 40));
    }
    if (typeof req.body?.active === 'boolean') {
      updates.push('active = ?');
      params.push(req.body.active ? 1 : 0);
    }
    if (typeof req.body?.allowReasons === 'boolean') {
      updates.push('allow_reasons = ?');
      params.push(req.body.allowReasons ? 1 : 0);
    }
    if (typeof req.body?.revealEffect === 'string') {
      updates.push('reveal_effect = ?');
      params.push(cleanString(req.body.revealEffect, 40));
    }

    if (updates.length > 0) {
      params.push(req.params.catId, gala.id);
      db.prepare(`UPDATE categories SET ${updates.join(', ')} WHERE id = ? AND gala_id = ?`).run(
        ...params
      );
    }

    if (Array.isArray(req.body?.nomineeIds)) {
      setCategoryNominees(gala.id as string, req.params.catId, req.body.nomineeIds);
    }

    res.json({ ok: true });
  }
);

app.delete(
  '/api/galas/:id/categories/:catId',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }
    db.prepare('DELETE FROM categories WHERE id = ? AND gala_id = ?').run(
      req.params.catId,
      gala.id as string
    );
    res.json({ ok: true });
  }
);

app.post(
  '/api/galas/:id/categories/reorder',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }
    const orderedIds = Array.isArray(req.body?.orderedIds) ? req.body.orderedIds : [];
    const stmt = db.prepare('UPDATE categories SET sort_order = ? WHERE id = ? AND gala_id = ?');
    db.exec('BEGIN IMMEDIATE');
    try {
      orderedIds.forEach((catId: unknown, idx: number) => {
        if (typeof catId === 'string') {
          stmt.run(idx, catId, gala.id as string);
        }
      });
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    res.json({ ok: true });
  }
);

app.post(
  '/api/galas/:id/categories/seed-defaults',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }
    const defaults = [
      {
        name: 'El más gracioso',
        description: 'Quien logra arrancar carcajadas incluso en los momentos más serios.',
        icon: 'sparkles',
        revealEffect: 'curtains',
      },
      {
        name: 'Mejor outfit de gala',
        description: 'Estilo impecable y elegancia digna de la alfombra roja.',
        icon: 'crown',
        revealEffect: 'gold_flash',
      },
      {
        name: 'Alma de la fiesta',
        description: 'Sin esta persona la noche nunca habría sido igual de épica.',
        icon: 'music',
        revealEffect: 'stage_lights',
      },
      {
        name: 'Anécdota del año',
        description: 'Protagonista indiscutible de la historia más comentada del grupo.',
        icon: 'film',
        revealEffect: 'flip_cards',
      },
      {
        name: 'Siempre tarde pero triunfal',
        description: 'Llega cuando todos ya brindaron, pero siempre con una gran entrada.',
        icon: 'clock',
        revealEffect: 'cinema_zoom',
      },
    ];

    const maxSort = (
      db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) as m FROM categories WHERE gala_id = ?')
        .get(gala.id as string) as { m: number }
    ).m;
    const now = new Date().toISOString();

    defaults.forEach((d, idx) => {
      db.prepare(
        `INSERT INTO categories (id, gala_id, name, description, icon, sort_order, active, reveal_effect, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        crypto.randomUUID(),
        gala.id,
        d.name,
        d.description,
        d.icon,
        maxSort + 1 + idx,
        d.revealEffect,
        now
      );
    });

    res.json({ ok: true });
  }
);

// ================= PARTICIPANTS =================

app.post('/api/galas/:id/participants', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const name = cleanString(req.body?.name, 80);
  if (name.length < 2) {
    res.status(400).json({ error: 'El nombre del participante debe tener al menos 2 caracteres.' });
    return;
  }

  const photoUrl = cleanString(req.body?.photoUrl, 300);
  const safePhoto =
    photoUrl === '' || photoUrl.startsWith('/api/uploads/') || photoUrl.startsWith('/src/assets/')
      ? photoUrl
      : '';

  const id = crypto.randomUUID();
  const inviteCode = generateInviteCode('INV');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO participants (id, gala_id, name, photo_url, bio, invite_code, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, gala.id, name, safePhoto, cleanString(req.body?.bio, 180), inviteCode, now);

  res.status(201).json({
    participant: {
      id,
      galaId: gala.id,
      name,
      photoUrl: safePhoto,
      bio: cleanString(req.body?.bio, 180),
      inviteCode,
      isRegistered: false,
    },
  });
});

app.patch(
  '/api/galas/:id/participants/:partId',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }

    const updates: string[] = [];
    const params: SQLInputValue[] = [];

    if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) {
      updates.push('name = ?');
      params.push(cleanString(req.body.name, 80));
    }
    if (typeof req.body?.bio === 'string') {
      updates.push('bio = ?');
      params.push(cleanString(req.body.bio, 180));
    }
    if (typeof req.body?.photoUrl === 'string') {
      const cleanPhoto = cleanString(req.body.photoUrl, 300);
      if (
        cleanPhoto === '' ||
        cleanPhoto.startsWith('/api/uploads/') ||
        cleanPhoto.startsWith('/src/assets/')
      ) {
        updates.push('photo_url = ?');
        params.push(cleanPhoto);
      }
    }

    if (updates.length > 0) {
      params.push(req.params.partId, gala.id);
      db.prepare(`UPDATE participants SET ${updates.join(', ')} WHERE id = ? AND gala_id = ?`).run(
        ...params
      );
    }

    res.json({ ok: true });
  }
);

app.delete(
  '/api/galas/:id/participants/:partId',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }
    db.prepare('DELETE FROM participants WHERE id = ? AND gala_id = ?').run(
      req.params.partId,
      gala.id as string
    );
    res.json({ ok: true });
  }
);

// ================= ANONYMOUS VOTING =================

app.get('/api/vote/:galaId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = db.prepare('SELECT * FROM galas WHERE id = ?').get(req.params.galaId) as
    | Record<string, unknown>
    | undefined;
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const membership = db
    .prepare('SELECT * FROM gala_memberships WHERE gala_id = ? AND user_id = ?')
    .get(gala.id as string, req.user.id) as Record<string, unknown> | undefined;

  const isOrganizer = gala.organizer_id === req.user.id;
  if (!membership && !isOrganizer) {
    res.status(403).json({
      error: 'Necesitas un código de invitación válido para acceder a las votaciones de esta gala.',
    });
    return;
  }

  const categories = db
    .prepare(
      'SELECT id, name, description, icon, sort_order, allow_reasons FROM categories WHERE gala_id = ? AND active = 1 ORDER BY sort_order ASC, created_at ASC'
    )
    .all(gala.id as string) as Record<string, unknown>[];

  const participants = db
    .prepare('SELECT id, name, photo_url, bio, registered_user_id FROM participants WHERE gala_id = ? ORDER BY name ASC')
    .all(gala.id as string) as Record<string, unknown>[];

  // Check which categories this user already voted in via anonymous receipt hash (NEVER reveals nominee!)
  const votedCategoryIds: string[] = [];
  for (const cat of categories) {
    const tokenHash = computeAnonymousVoterToken(gala.id as string, cat.id as string, req.user.id);
    const receipt = db
      .prepare('SELECT id FROM voter_receipts WHERE gala_id = ? AND category_id = ? AND voter_token_hash = ?')
      .get(gala.id as string, cat.id as string, tokenHash);
    if (receipt) {
      votedCategoryIds.push(cat.id as string);
    }
  }

  const nomineeMap = getCategoryNomineeMap(gala.id as string);

  res.json({
    gala: {
      id: gala.id as string,
      name: gala.name as string,
      logoUrl: (gala.logo_url as string) || '',
      style: gala.style as string,
      primaryColor: gala.primary_color as string,
      secondaryColor: gala.secondary_color as string,
      status: gala.status as string,
      votingStart: (gala.voting_start as string) || '',
      votingEnd: (gala.voting_end as string) || '',
      allowSelfVote: Boolean(gala.allow_self_vote),
      oneVotePerCategory: Boolean(gala.one_vote_per_category),
      nomineesCount: Number(gala.nominees_count || 6),
    },
    categories: categories.map((c) => ({
      id: c.id as string,
      name: c.name as string,
      description: (c.description as string) || '',
      icon: (c.icon as string) || 'trophy',
      allowReasons: c.allow_reasons === undefined ? true : Boolean(c.allow_reasons),
      nomineeIds: nomineeMap.get(c.id as string) || [],
    })),
    participants: participants.map((p) => ({
      id: p.id as string,
      name: p.name as string,
      photoUrl: (p.photo_url as string) || '',
      bio: (p.bio as string) || '',
      isSelf: p.registered_user_id === req.user?.id,
    })),
    votedCategoryIds,
  });
});

app.post('/api/vote/:galaId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = db.prepare('SELECT * FROM galas WHERE id = ?').get(req.params.galaId) as
    | Record<string, unknown>
    | undefined;
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  if (gala.status !== 'voting_open') {
    res.status(403).json({ error: 'Las votaciones de esta gala no están abiertas en este momento.' });
    return;
  }

  const nowMs = Date.now();
  if (typeof gala.voting_start === 'string' && gala.voting_start) {
    const startMs = new Date(gala.voting_start).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) {
      res.status(403).json({ error: 'El periodo de votación aún no ha comenzado.' });
      return;
    }
  }
  if (typeof gala.voting_end === 'string' && gala.voting_end) {
    const endMs = new Date(gala.voting_end).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) {
      res.status(403).json({ error: 'El plazo de votación ha finalizado.' });
      return;
    }
  }

  const membership = db
    .prepare('SELECT id FROM gala_memberships WHERE gala_id = ? AND user_id = ?')
    .get(gala.id as string, req.user.id);
  if (!membership && gala.organizer_id !== req.user.id) {
    res.status(403).json({ error: 'No perteneces a esta gala.' });
    return;
  }

  const rawVotes = Array.isArray(req.body?.votes) ? req.body.votes : [];
  if (rawVotes.length === 0 || rawVotes.length > 50) {
    res.status(400).json({ error: 'Debes seleccionar al menos una categoría para votar.' });
    return;
  }

  const allowSelfVote = Boolean(gala.allow_self_vote);
  const oneVotePerCategory = Boolean(gala.one_vote_per_category);
  const todayStr = new Date().toISOString().slice(0, 10);

  // Deduplicate submitted category IDs inside single request
  const seenCats = new Set<string>();
  const validatedVotes: { categoryId: string; nomineeId: string; reason: string }[] = [];

  for (const item of rawVotes) {
    const categoryId = cleanString(item?.categoryId, 80);
    const nomineeId = cleanString(item?.nomineeId, 80);
    if (!categoryId || !nomineeId || seenCats.has(categoryId)) continue;
    seenCats.add(categoryId);

    const cat = db
      .prepare('SELECT id, allow_reasons FROM categories WHERE id = ? AND gala_id = ? AND active = 1')
      .get(categoryId, gala.id as string) as { id: string; allow_reasons: number } | undefined;
    if (!cat) {
      res.status(400).json({ error: 'Una de las categorías seleccionadas no está disponible.' });
      return;
    }

    const nominee = db
      .prepare('SELECT id, registered_user_id FROM participants WHERE id = ? AND gala_id = ?')
      .get(nomineeId, gala.id as string) as { id: string; registered_user_id: string | null } | undefined;
    if (!nominee) {
      res.status(400).json({ error: 'Uno de los nominados seleccionados no pertenece a la gala.' });
      return;
    }

    const assignedForCategory = db
      .prepare('SELECT participant_id FROM category_nominees WHERE category_id = ?')
      .all(categoryId) as { participant_id: string }[];
    if (
      assignedForCategory.length > 0 &&
      !assignedForCategory.some((row) => row.participant_id === nomineeId)
    ) {
      res.status(400).json({ error: 'El nominado seleccionado no compite en esa categoría.' });
      return;
    }

    if (!allowSelfVote && nominee.registered_user_id === req.user.id) {
      res.status(403).json({ error: 'No está permitido votarse a uno mismo en esta gala.' });
      return;
    }

    const allowReasons = cat.allow_reasons === undefined ? true : Boolean(cat.allow_reasons);
    const reason = allowReasons ? cleanString(item?.reason, 300) : '';
    validatedVotes.push({ categoryId, nomineeId, reason });
  }

  if (validatedVotes.length === 0) {
    res.status(400).json({ error: 'No hay votos válidos para registrar.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const v of validatedVotes) {
      const voterTokenHash = computeAnonymousVoterToken(gala.id as string, v.categoryId, req.user.id);
      const existingReceipt = db
        .prepare('SELECT id FROM voter_receipts WHERE gala_id = ? AND category_id = ? AND voter_token_hash = ?')
        .get(gala.id as string, v.categoryId, voterTokenHash);

      if (existingReceipt && oneVotePerCategory) {
        db.exec('ROLLBACK');
        res.status(409).json({
          error: 'Ya habías registrado tu voto en una de estas categorías. No se permiten votos duplicados.',
        });
        return;
      }

      if (!existingReceipt) {
        db.prepare(
          'INSERT INTO voter_receipts (id, gala_id, category_id, voter_token_hash, voted_day) VALUES (?, ?, ?, ?, ?)'
        ).run(crypto.randomUUID(), gala.id as string, v.categoryId, voterTokenHash, todayStr);
      }

      // Insert completely decoupled anonymous ballot (no user_id, no voter_token_hash)
      db.prepare(
        'INSERT INTO ballots (id, gala_id, category_id, nominee_id, submitted_day, reason) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(crypto.randomUUID(), gala.id as string, v.categoryId, v.nomineeId, todayStr, v.reason);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  res.status(201).json({
    ok: true,
    recordedCategoryIds: validatedVotes.map((v) => v.categoryId),
  });
});

// ================= IMPORT RESULTS (CSV / XLSX / MANUAL) =================

app.get('/api/galas/:id/import/template', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const cats = db
    .prepare('SELECT name FROM categories WHERE gala_id = ? ORDER BY sort_order ASC')
    .all(gala.id as string) as { name: string }[];
  const parts = db
    .prepare('SELECT name FROM participants WHERE gala_id = ? ORDER BY name ASC')
    .all(gala.id as string) as { name: string }[];

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Resultados Gala');
  ws.addRow(['Categoría', 'Participante', 'Votos']);

  const sampleCats = cats.length > 0 ? cats.map((c) => c.name) : ['El más gracioso', 'Mejor look'];
  const sampleParts = parts.length > 0 ? parts.map((p) => p.name) : ['Lucía', 'Marcos', 'Sofía'];

  for (const c of sampleCats) {
    for (const p of sampleParts) {
      ws.addRow([c, p, 0]);
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="plantilla_resultados_gala.xlsx"');
  res.send(Buffer.from(buffer));
});

app.post('/api/galas/:id/import/parse', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const fileName = cleanString(req.body?.fileName, 140);
  const base64Data = typeof req.body?.base64Data === 'string' ? req.body.base64Data : '';

  if (!fileName || !base64Data) {
    res.status(400).json({ error: 'Falta el archivo para analizar.' });
    return;
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'El archivo no debe superar los 5 MB.' });
    return;
  }

  try {
    const parsed = await parseSpreadsheetBuffer(buffer, fileName);
    res.json(parsed);
  } catch {
    res.status(400).json({
      categories: [],
      warnings: [],
      errors: ['No se pudo leer el archivo. Comprueba que sea un CSV o XLSX válido sin contraseña.'],
      detectedFormat: 'long_table',
    });
  }
});

app.post('/api/galas/:id/import/save', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const rawCategories = Array.isArray(req.body?.categories) ? req.body.categories : [];
  if (rawCategories.length === 0) {
    res.status(400).json({ error: 'Debes incluir al menos una categoría con resultados.' });
    return;
  }

  const normalized: ImportedCategoryResult[] = [];

  for (const cat of rawCategories.slice(0, 60)) {
    const categoryName = cleanString(cat?.categoryName, 100);
    if (!categoryName) continue;
    const rawEntries = Array.isArray(cat?.entries) ? cat.entries : [];
    const cleanRows = rawEntries
      .map((e: { participantName?: unknown; votes?: unknown }) => ({
        categoryName,
        participantName: cleanString(e?.participantName, 80),
        votes: Math.max(0, Math.min(1000000, Math.round(Number(e?.votes || 0)))),
      }))
      .filter((r: { participantName: string }) => r.participantName.length > 0);

    if (cleanRows.length === 0) continue;
    const computed = computeCategoryStandings(cleanRows)[0];
    if (computed) {
      computed.tieMode = cat?.tieMode === 'manual_winner' ? 'manual_winner' : 'official_tie';
      if (
        computed.tieMode === 'manual_winner' &&
        typeof cat?.manualWinnerName === 'string' &&
        computed.tiedWinners.includes(cat.manualWinnerName)
      ) {
        computed.manualWinnerName = cat.manualWinnerName;
      }
      normalized.push(computed);
    }
  }

  if (normalized.length === 0) {
    res.status(400).json({ error: 'No hay resultados válidos para guardar.' });
    return;
  }

  db.prepare(
    `UPDATE galas SET imported_results_json = ?, ceremony_source = 'imported' WHERE id = ?`
  ).run(JSON.stringify(normalized), gala.id as string);

  res.json({ ok: true, categories: normalized });
});

// ================= CEREMONY GENERATION & SEALED REVEAL =================

app.post('/api/galas/:id/generate-ceremony', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const requestedSource = req.body?.source === 'imported' ? 'imported' : req.body?.source === 'votes' ? 'votes' : (gala.ceremony_source as 'votes' | 'imported');

  if (requestedSource === 'imported') {
    if (!gala.imported_results_json) {
      res.status(400).json({ error: 'Primero debes importar o introducir resultados manuales.' });
      return;
    }
  } else {
    // Live votes source: MUST close voting first!
    if (gala.status === 'voting_open') {
      res.status(403).json({
        error: 'Cierra definitivamente las votaciones antes de generar la gala.',
      });
      return;
    }
    const ballotCount = (
      db.prepare('SELECT COUNT(*) as c FROM ballots WHERE gala_id = ?').get(gala.id as string) as {
        c: number;
      }
    ).c;
    if (ballotCount === 0) {
      res.status(400).json({
        error: 'Aún no hay votos registrados en la urna. Recibe votos o importa resultados.',
      });
      return;
    }
  }

  db.prepare(
    `UPDATE galas SET status = CASE WHEN status = 'completed' THEN 'completed' ELSE 'ceremony_ready' END,
     results_unlocked = 1, ceremony_source = ? WHERE id = ?`
  ).run(requestedSource, gala.id as string);

  // Note: We intentionally do NOT return winners/tallies in this endpoint response!
  // They are revealed exclusively on the interactive Presentation Stage.
  res.json({ ok: true, ceremonyReady: true, source: requestedSource });
});

interface StageNominee {
  name: string;
  photoUrl: string;
  votes: number;
  percentage: number;
  rank: number;
  isTied: boolean;
}

interface StageCategory {
  id: string;
  name: string;
  description: string;
  icon: string;
  revealEffect: string;
  totalVotes: number;
  nominees: StageNominee[];
  thirdPlace: StageNominee[];
  secondPlace: StageNominee[];
  winners: StageNominee[];
  hasOfficialTie: boolean;
  isUnanimous: boolean;
  winnerReasons: string[];
}

function canRevealGalaWinners(gala: Record<string, unknown>): boolean {
  if (Boolean(gala.results_unlocked)) return true;
  if (gala.ceremony_source === 'imported' && Boolean(gala.imported_results_json)) return true;
  return gala.status === 'voting_closed' || gala.status === 'ceremony_ready' || gala.status === 'completed';
}

function buildStageCategoriesForGala(
  gala: Record<string, unknown>,
  includeWinners: boolean
): StageCategory[] {
  const galaId = gala.id as string;
  const participants = db
    .prepare('SELECT id, name, photo_url, bio FROM participants WHERE gala_id = ? ORDER BY created_at ASC')
    .all(galaId) as { id: string; name: string; photo_url: string; bio: string }[];
  const photoByName = new Map(
    participants.map((p) => [p.name.trim().toLowerCase(), p.photo_url || ''])
  );
  const participantById = new Map(participants.map((p) => [p.id, p]));

  const dbCategories = db
    .prepare('SELECT * FROM categories WHERE gala_id = ? AND active = 1 ORDER BY sort_order ASC, created_at ASC')
    .all(galaId) as Record<string, unknown>[];

  const effectsPool = ['curtains', 'gold_flash', 'flip_cards', 'cinema_zoom', 'stage_lights', 'countdown'];
  const showReasonsInGala =
    gala.show_reasons_in_gala === undefined ? true : Boolean(gala.show_reasons_in_gala);

  const stageCategories: StageCategory[] = [];

  if (gala.ceremony_source === 'imported' && gala.imported_results_json) {
    const imported = JSON.parse(gala.imported_results_json as string) as ImportedCategoryResult[];
    imported.forEach((imp, idx) => {
      const matchedCat = dbCategories.find(
        (c) => (c.name as string).trim().toLowerCase() === imp.categoryName.trim().toLowerCase()
      );
      const chosenEffect =
        matchedCat && matchedCat.reveal_effect && matchedCat.reveal_effect !== 'auto'
          ? (matchedCat.reveal_effect as string)
          : gala.reveal_style && gala.reveal_style !== 'varied'
            ? (gala.reveal_style as string)
            : effectsPool[idx % effectsPool.length];

      const catId = (matchedCat?.id as string) || `imp-${idx}`;
      const allNominees: StageNominee[] = imp.entries.map((e) => ({
        name: e.participantName,
        photoUrl: photoByName.get(e.participantName.trim().toLowerCase()) || '',
        votes: includeWinners ? e.votes : 0,
        percentage: includeWinners ? e.percentage : 0,
        rank: includeWinners ? e.rank : 0,
        isTied: includeWinners ? e.isTied : false,
      }));

      let winners: StageNominee[] = [];
      let secondPlace: StageNominee[] = [];
      let thirdPlace: StageNominee[] = [];
      let isUnanimous = false;

      if (includeWinners) {
        winners = allNominees.filter((n) => n.rank === 1);
        if (imp.hasTopTie && imp.tieMode === 'manual_winner' && imp.manualWinnerName) {
          const picked = winners.find((w) => w.name === imp.manualWinnerName);
          if (picked) {
            winners = [{ ...picked, isTied: false }];
          }
        }
        isUnanimous =
          winners.length === 1 && imp.totalVotes > 0 && winners[0].votes === imp.totalVotes;

        const winnerNames = new Set(winners.map((w) => w.name));
        const remaining = isUnanimous
          ? []
          : allNominees
              .filter((n) => !winnerNames.has(n.name))
              .sort((a, b) => b.votes - a.votes);
        secondPlace =
          remaining.length > 0
            ? remaining
                .filter((n) => n.votes === remaining[0].votes)
                .map((n, _, arr) => ({ ...n, rank: 2, isTied: arr.length > 1 }))
            : [];
        const secondNames = new Set(secondPlace.map((s) => s.name));
        const afterSecond = remaining.filter((n) => !secondNames.has(n.name));
        thirdPlace =
          afterSecond.length > 0
            ? afterSecond
                .filter((n) => n.votes === afterSecond[0].votes)
                .map((n, _, arr) => ({ ...n, rank: 3, isTied: arr.length > 1 }))
            : [];
      }

      const maxNominees = Math.max(2, Number(gala.nominees_count || 6));
      const shuffledNominees = deterministicShuffle(
        allNominees.slice(0, maxNominees),
        `${galaId}:${catId}`,
        (n) => n.name
      );

      stageCategories.push({
        id: catId,
        name: imp.categoryName,
        description: (matchedCat?.description as string) || '',
        icon: (matchedCat?.icon as string) || 'trophy',
        revealEffect: chosenEffect,
        totalVotes: includeWinners ? imp.totalVotes : 0,
        nominees: shuffledNominees,
        thirdPlace,
        secondPlace,
        winners,
        hasOfficialTie: winners.length > 1,
        isUnanimous,
        winnerReasons: [],
      });
    });
    return stageCategories;
  }

  const nomineeMap = getCategoryNomineeMap(galaId);

  if (!includeWinners) {
    // Voting still open: NEVER compute tallies or winners; expose ONLY deterministic nominee pool
    dbCategories.forEach((cat, idx) => {
      const catId = cat.id as string;
      const assignedSet = new Set(nomineeMap.get(catId) || []);
      const eligiblePool =
        assignedSet.size > 0
          ? participants.filter((p) => assignedSet.has(p.id))
          : participants;
      const maxNominees = Math.max(2, Number(gala.nominees_count || 6));
      const baseList: StageNominee[] = eligiblePool.map((p) => ({
        name: p.name,
        photoUrl: p.photo_url || '',
        votes: 0,
        percentage: 0,
        rank: 0,
        isTied: false,
      }));
      const stageNomineesList =
        assignedSet.size > 0 ? baseList : baseList.slice(0, maxNominees);

      stageCategories.push({
        id: catId,
        name: cat.name as string,
        description: (cat.description as string) || '',
        icon: (cat.icon as string) || 'trophy',
        revealEffect: effectsPool[idx % effectsPool.length],
        totalVotes: 0,
        nominees: deterministicShuffle(stageNomineesList, `${galaId}:${catId}`, (n) => n.name),
        thirdPlace: [],
        secondPlace: [],
        winners: [],
        hasOfficialTie: false,
        isUnanimous: false,
        winnerReasons: [],
      });
    });
    return stageCategories;
  }

  // Compute from anonymous ballots table when winners are unlocked / voting is closed
  const counts = db
    .prepare(
      `SELECT category_id, nominee_id, COUNT(*) as votes
       FROM ballots
       WHERE gala_id = ?
       GROUP BY category_id, nominee_id`
    )
    .all(galaId) as { category_id: string; nominee_id: string; votes: number }[];

  const reasonRows = showReasonsInGala
    ? (db
        .prepare(
          `SELECT category_id, nominee_id, reason
           FROM ballots
           WHERE gala_id = ? AND reason != ''`
        )
        .all(galaId) as { category_id: string; nominee_id: string; reason: string }[])
    : [];

  dbCategories.forEach((cat, idx) => {
    const catId = cat.id as string;
    const catCounts = counts
      .filter((r) => r.category_id === catId)
      .sort((a, b) => b.votes - a.votes);

    const totalVotes = catCounts.reduce((acc, r) => acc + r.votes, 0);
    if (totalVotes === 0) return;

    const withVotes: (StageNominee & { nomineeId: string })[] = catCounts.map((r, i) => {
      const p = participantById.get(r.nominee_id);
      return {
        nomineeId: r.nominee_id,
        name: p?.name || 'Participante',
        photoUrl: p?.photo_url || '',
        votes: r.votes,
        percentage: totalVotes > 0 ? Math.round((r.votes / totalVotes) * 1000) / 10 : 0,
        rank: i + 1,
        isTied: false,
      };
    });

    const topVotes = withVotes[0]?.votes || 0;
    const winningRows = withVotes.filter((n) => n.votes === topVotes);
    const winningIds = new Set(winningRows.map((w) => w.nomineeId));
    const winners: StageNominee[] = winningRows.map(({ nomineeId: _nid, ...n }, _, arr) => ({
      ...n,
      rank: 1,
      isTied: arr.length > 1,
    }));

    const isUnanimous = winners.length === 1 && winners[0].votes === totalVotes && totalVotes > 0;
    const winnerNames = new Set(winners.map((w) => w.name));
    const remaining = isUnanimous
      ? []
      : withVotes
          .filter((n) => !winnerNames.has(n.name))
          .map(({ nomineeId: _nid, ...n }) => n);

    const secondPlace =
      remaining.length > 0
        ? remaining
            .filter((n) => n.votes === remaining[0].votes)
            .map((n, _, arr) => ({ ...n, rank: 2, isTied: arr.length > 1 }))
        : [];
    const secondNames = new Set(secondPlace.map((s) => s.name));
    const afterSecond = remaining.filter((n) => !secondNames.has(n.name));
    const thirdPlace =
      afterSecond.length > 0
        ? afterSecond
            .filter((n) => n.votes === afterSecond[0].votes)
            .map((n, _, arr) => ({ ...n, rank: 3, isTied: arr.length > 1 }))
        : [];

    const catAllowsReasons = cat.allow_reasons === undefined ? true : Boolean(cat.allow_reasons);
    const winnerReasons =
      showReasonsInGala && catAllowsReasons
        ? deterministicShuffle(
            reasonRows
              .filter((r) => r.category_id === catId && winningIds.has(r.nominee_id))
              .map((r) => r.reason),
            `${galaId}:${catId}:reasons`,
            (r) => r
          )
        : [];

    const chosenEffect =
      cat.reveal_effect && cat.reveal_effect !== 'auto'
        ? (cat.reveal_effect as string)
        : gala.reveal_style && gala.reveal_style !== 'varied'
          ? (gala.reveal_style as string)
          : effectsPool[idx % effectsPool.length];

    const maxNominees = Math.max(2, Number(gala.nominees_count || 6));
    const assignedNomineeIds = nomineeMap.get(catId) || [];
    const assignedSet = new Set(assignedNomineeIds);
    const votedIds = new Set(withVotes.map((w) => w.nomineeId));

    const eligiblePool =
      assignedSet.size > 0
        ? participants.filter((p) => assignedSet.has(p.id))
        : participants;

    const unvotedNominees: StageNominee[] = eligiblePool
      .filter((p) => !votedIds.has(p.id))
      .map((p, pIdx) => ({
        name: p.name,
        photoUrl: p.photo_url || '',
        votes: 0,
        percentage: 0,
        rank: withVotes.length + pIdx + 1,
        isTied: false,
      }));

    const combinedNominees = [
      ...withVotes.map(({ nomineeId: _nid, ...n }) => n),
      ...unvotedNominees,
    ];
    const stageNomineesList =
      assignedSet.size > 0 ? combinedNominees : combinedNominees.slice(0, maxNominees);

    stageCategories.push({
      id: catId,
      name: cat.name as string,
      description: (cat.description as string) || '',
      icon: (cat.icon as string) || 'trophy',
      revealEffect: chosenEffect,
      totalVotes,
      nominees: deterministicShuffle(stageNomineesList, `${galaId}:${catId}`, (n) => n.name),
      thirdPlace,
      secondPlace,
      winners,
      hasOfficialTie: winners.length > 1,
      isUnanimous,
      winnerReasons,
    });
  });

  return stageCategories;
}

interface ExpectedClipSpec {
  clipKey: string;
  phase: NarratorPhase;
  nomineeIndex: number;
  text: string;
}

function buildExpectedClipSpecs(
  script: GeneratedCategoryScript,
  canRevealWinners: boolean
): ExpectedClipSpec[] {
  const specs: ExpectedClipSpec[] = [];
  if (script.introText.trim()) {
    specs.push({ clipKey: 'intro', phase: 'intro', nomineeIndex: -1, text: script.introText.trim() });
  }
  if (script.nomineesLeadText.trim()) {
    specs.push({
      clipKey: 'nominees_lead',
      phase: 'nominees_lead',
      nomineeIndex: -1,
      text: script.nomineesLeadText.trim(),
    });
  }
  script.nomineeLines.forEach((nom, idx) => {
    if (nom.text.trim()) {
      specs.push({
        clipKey: `nominee_${idx}`,
        phase: 'nominee',
        nomineeIndex: idx,
        text: nom.text.trim(),
      });
    }
  });
  if (script.nomineesOutroText.trim()) {
    specs.push({
      clipKey: 'nominees_outro',
      phase: 'nominees_outro',
      nomineeIndex: -1,
      text: script.nomineesOutroText.trim(),
    });
  }
  if (script.suspenseText.trim()) {
    specs.push({
      clipKey: 'suspense',
      phase: 'suspense',
      nomineeIndex: -1,
      text: script.suspenseText.trim(),
    });
  }
  if (canRevealWinners && script.winnerText.trim()) {
    specs.push({
      clipKey: 'winner',
      phase: 'winner',
      nomineeIndex: -1,
      text: script.winnerText.trim(),
    });
  }
  if (canRevealWinners && script.reasonsText.trim()) {
    specs.push({
      clipKey: 'reasons',
      phase: 'reasons',
      nomineeIndex: -1,
      text: script.reasonsText.trim(),
    });
  }
  if (script.closingText.trim()) {
    specs.push({
      clipKey: 'closing',
      phase: 'closing',
      nomineeIndex: -1,
      text: script.closingText.trim(),
    });
  }
  return specs;
}

function toScriptInput(
  galaName: string,
  stageCats: StageCategory[],
  idx: number,
  canRevealWinners: boolean
): CategoryScriptInput {
  const cat = stageCats[idx];
  return {
    galaName,
    categoryId: cat.id,
    categoryName: cat.name,
    categoryDescription: cat.description,
    nominees: cat.nominees.map((n) => n.name),
    winners: canRevealWinners ? cat.winners.map((w) => w.name) : [],
    hasOfficialTie: canRevealWinners ? cat.hasOfficialTie : false,
    isUnanimous: canRevealWinners ? cat.isUnanimous : false,
    winnerReasons: canRevealWinners ? cat.winnerReasons : [],
    canRevealWinners,
    categoryIndex: idx,
    totalCategories: stageCats.length,
    nextCategoryName: stageCats[idx + 1]?.name,
  };
}

function upsertCategoryScriptRow(
  galaId: string,
  categoryId: string,
  categoryName: string,
  dataHash: string,
  script: GeneratedCategoryScript,
  manuallyEdited: boolean
) {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ceremony_scripts (
      id, gala_id, category_id, category_name, data_hash,
      intro_text, nominees_lead_text, nominee_lines_json, nominees_outro_text,
      suspense_text, winner_text, reasons_text, closing_text, manually_edited, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(gala_id, category_id) DO UPDATE SET
      category_name = excluded.category_name,
      data_hash = excluded.data_hash,
      intro_text = excluded.intro_text,
      nominees_lead_text = excluded.nominees_lead_text,
      nominee_lines_json = excluded.nominee_lines_json,
      nominees_outro_text = excluded.nominees_outro_text,
      suspense_text = excluded.suspense_text,
      winner_text = excluded.winner_text,
      reasons_text = excluded.reasons_text,
      closing_text = excluded.closing_text,
      manually_edited = excluded.manually_edited,
      updated_at = excluded.updated_at`
  ).run(
    crypto.randomUUID(),
    galaId,
    categoryId,
    categoryName,
    dataHash,
    script.introText,
    script.nomineesLeadText,
    JSON.stringify(script.nomineeLines),
    script.nomineesOutroText,
    script.suspenseText,
    script.winnerText,
    script.reasonsText,
    script.closingText,
    manuallyEdited ? 1 : 0,
    now
  );
}

function loadNarratorBundle(gala: Record<string, unknown>) {
  const galaId = gala.id as string;
  const voiceId: NarratorVoiceId = normalizeVoiceId(gala.narrator_voice);
  const canRevealWinners = canRevealGalaWinners(gala);
  const stageCats = buildStageCategoriesForGala(gala, canRevealWinners);

  const savedScripts = db
    .prepare('SELECT * FROM ceremony_scripts WHERE gala_id = ?')
    .all(galaId) as Record<string, unknown>[];
  const scriptByCatId = new Map(savedScripts.map((r) => [r.category_id as string, r]));

  const savedClips = db
    .prepare('SELECT * FROM ceremony_audio_clips WHERE gala_id = ?')
    .all(galaId) as Record<string, unknown>[];
  const clipByKey = new Map(
    savedClips.map((c) => [`${c.category_id as string}::${c.clip_key as string}`, c])
  );

  let totalClips = 0;
  let readyClips = 0;
  let errorClips = 0;
  let pendingClips = 0;

  const scripts = stageCats.map((cat, idx) => {
    const input = toScriptInput(gala.name as string, stageCats, idx, canRevealWinners);
    const currentHash = computeCategoryDataHash(input);
    const row = scriptByCatId.get(cat.id);

    let parsedNomineeLines: { name: string; text: string }[] = [];
    if (row?.nominee_lines_json) {
      try {
        parsedNomineeLines = JSON.parse(row.nominee_lines_json as string) as {
          name: string;
          text: string;
        }[];
      } catch {
        parsedNomineeLines = [];
      }
    }

    const fallback = buildFallbackScript(input);
    const scriptObj: GeneratedCategoryScript = row
      ? {
          introText: (row.intro_text as string) || fallback.introText,
          nomineesLeadText: (row.nominees_lead_text as string) || fallback.nomineesLeadText,
          nomineeLines:
            parsedNomineeLines.length === cat.nominees.length
              ? parsedNomineeLines
              : fallback.nomineeLines,
          nomineesOutroText: (row.nominees_outro_text as string) || fallback.nomineesOutroText,
          suspenseText: (row.suspense_text as string) || fallback.suspenseText,
          winnerText: canRevealWinners
            ? (row.winner_text as string) || fallback.winnerText
            : '',
          reasonsText: canRevealWinners
            ? (row.reasons_text as string) || fallback.reasonsText
            : '',
          closingText: (row.closing_text as string) || fallback.closingText,
        }
      : fallback;

    const specs = buildExpectedClipSpecs(scriptObj, canRevealWinners);
    const clips = specs.map((spec) => {
      const expectedHash = computeClipContentHash(voiceId, spec.phase, spec.text);
      const saved = clipByKey.get(`${cat.id}::${spec.clipKey}`);
      const fileOnDisk = Boolean(
        saved?.filename &&
          isFileValidWavOnDisk(path.resolve(NARRATOR_AUDIO_DIR, saved.filename as string))
      );
      const sameHash = saved?.content_hash === expectedHash;

      let status: 'pending' | 'ready' | 'error' = 'pending';
      let audioUrl = '';
      let errorMessage = '';
      let isStale = false;

      if (saved) {
        if (saved.status === 'ready' && fileOnDisk && sameHash) {
          status = 'ready';
          audioUrl = `/api/narrator-audio/${saved.filename as string}`;
        } else if (saved.status === 'error' && sameHash) {
          status = 'error';
          errorMessage = (saved.error_message as string) || 'Error al sintetizar audio';
        } else if (saved.status === 'ready' && fileOnDisk && !sameHash) {
          // Text/voice changed since last audio generation
          status = 'pending';
          isStale = true;
          audioUrl = `/api/narrator-audio/${saved.filename as string}`;
        }
      }

      totalClips++;
      if (status === 'ready') readyClips++;
      else if (status === 'error') errorClips++;
      else pendingClips++;

      return {
        clipKey: spec.clipKey,
        categoryId: cat.id,
        phase: spec.phase,
        nomineeIndex: spec.nomineeIndex,
        text: spec.text,
        voiceId,
        audioUrl,
        status,
        errorMessage: errorMessage || undefined,
        isStale,
      };
    });

    return {
      categoryId: cat.id,
      categoryName: cat.name,
      ...scriptObj,
      manuallyEdited: Boolean(row?.manually_edited),
      isOutdated: !row || row.data_hash !== currentHash,
      resultsLocked: !canRevealWinners,
      clips,
    };
  });

  return {
    galaId,
    voiceId,
    canRevealWinners,
    scripts,
    summary: {
      totalClips,
      readyClips,
      errorClips,
      pendingClips,
    },
  };
}

app.get('/api/galas/:id/ceremony-stage', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  if (!gala.results_unlocked) {
    res.status(403).json({
      error: 'La ceremonia aún no ha sido generada. Pulsa "GENERAR GALA" tras cerrar votaciones.',
    });
    return;
  }

  const stageCategories = buildStageCategoriesForGala(gala, true);
  const bundle = loadNarratorBundle(gala);
  const scriptMap = new Map(bundle.scripts.map((s) => [s.categoryId, s]));

  res.json({
    gala: serializeGalaSummary(gala),
    categories: stageCategories.map((c) => ({
      ...c,
      narratorScript: scriptMap.get(c.id),
    })),
  });
});

// ================= NARRATOR AI SCRIPTS & PRE-GENERATED AUDIO =================

app.get('/api/galas/:id/narrator', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }
  res.json(loadNarratorBundle(gala));
});

app.post(
  '/api/galas/:id/narrator/generate-scripts',
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }

    const forceRegenerate = Boolean(req.body?.forceRegenerate);
    const targetCategoryId = cleanString(req.body?.categoryId, 80);
    const canRevealWinners = canRevealGalaWinners(gala);
    const stageCats = buildStageCategoriesForGala(gala, canRevealWinners);

    if (stageCats.length === 0) {
      res.status(400).json({
        error: 'Necesitas categorías activas (y votos o resultados importados si ya cerraste votación) para generar guiones.',
      });
      return;
    }

    const existingRows = db
      .prepare('SELECT category_id, data_hash, manually_edited FROM ceremony_scripts WHERE gala_id = ?')
      .all(gala.id as string) as { category_id: string; data_hash: string; manually_edited: number }[];
    const existingMap = new Map(existingRows.map((r) => [r.category_id, r]));

    for (let idx = 0; idx < stageCats.length; idx++) {
      const cat = stageCats[idx];
      if (targetCategoryId && cat.id !== targetCategoryId) continue;

      const input = toScriptInput(gala.name as string, stageCats, idx, canRevealWinners);
      const dataHash = computeCategoryDataHash(input);
      const prev = existingMap.get(cat.id);

      // Preserve untouched up-to-date scripts or manual edits unless forced
      if (prev && prev.data_hash === dataHash && !forceRegenerate) continue;
      if (prev && prev.manually_edited && !forceRegenerate && !targetCategoryId) continue;

      const generated = await generateCategoryScriptWithAI(input);
      upsertCategoryScriptRow(gala.id as string, cat.id, cat.name, dataHash, generated, false);
    }

    res.json(loadNarratorBundle(gala));
  }
);

app.patch(
  '/api/galas/:id/narrator/scripts/:categoryId',
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }

    const categoryId = cleanString(req.params.categoryId, 80);
    const canRevealWinners = canRevealGalaWinners(gala);
    const stageCats = buildStageCategoriesForGala(gala, canRevealWinners);
    const catIdx = stageCats.findIndex((c) => c.id === categoryId);
    if (catIdx === -1) {
      res.status(404).json({ error: 'Categoría no encontrada en la ceremonia.' });
      return;
    }

    const cat = stageCats[catIdx];
    const input = toScriptInput(gala.name as string, stageCats, catIdx, canRevealWinners);
    const dataHash = computeCategoryDataHash(input);
    const fallback = buildFallbackScript(input);
    const body = req.body || {};

    const rawNomineeLines = Array.isArray(body.nomineeLines) ? body.nomineeLines : [];
    const nomineeLines = cat.nominees.map((nom, idx) => {
      const candidate = rawNomineeLines[idx];
      const text =
        typeof candidate?.text === 'string' && candidate.text.trim()
          ? cleanString(candidate.text, 140)
          : fallback.nomineeLines[idx]?.text || `${nom.name}.`;
      return { name: nom.name, text };
    });

    const edited: GeneratedCategoryScript = {
      introText: typeof body.introText === 'string' ? cleanString(body.introText, 450) : fallback.introText,
      nomineesLeadText:
        typeof body.nomineesLeadText === 'string'
          ? cleanString(body.nomineesLeadText, 240)
          : fallback.nomineesLeadText,
      nomineeLines,
      nomineesOutroText:
        typeof body.nomineesOutroText === 'string'
          ? cleanString(body.nomineesOutroText, 280)
          : fallback.nomineesOutroText,
      suspenseText:
        typeof body.suspenseText === 'string'
          ? cleanString(body.suspenseText, 280)
          : fallback.suspenseText,
      winnerText: canRevealWinners
        ? typeof body.winnerText === 'string'
          ? cleanString(body.winnerText, 360)
          : fallback.winnerText
        : '',
      reasonsText: canRevealWinners
        ? typeof body.reasonsText === 'string'
          ? cleanString(body.reasonsText, 450)
          : fallback.reasonsText
        : '',
      closingText:
        typeof body.closingText === 'string'
          ? cleanString(body.closingText, 320)
          : fallback.closingText,
    };

    upsertCategoryScriptRow(gala.id as string, cat.id, cat.name, dataHash, edited, true);
    res.json(loadNarratorBundle(gala));
  }
);

app.post(
  '/api/galas/:id/narrator/prepare-audio',
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }

    const canRevealWinners = canRevealGalaWinners(gala);
    const stageCats = buildStageCategoriesForGala(gala, canRevealWinners);
    if (stageCats.length === 0) {
      res.status(400).json({
        error: 'Añade categorías y nominados (o resultados) antes de preparar el audio de la gala.',
      });
      return;
    }

    const voiceId = normalizeVoiceId(req.body?.voiceId ?? gala.narrator_voice);
    if (voiceId !== gala.narrator_voice) {
      db.prepare('UPDATE galas SET narrator_voice = ? WHERE id = ?').run(voiceId, gala.id as string);
      gala.narrator_voice = voiceId;
    }

    // 1. Ensure scripts exist and refresh any unedited stale scripts
    const existingRows = db
      .prepare('SELECT category_id, data_hash, manually_edited FROM ceremony_scripts WHERE gala_id = ?')
      .all(gala.id as string) as { category_id: string; data_hash: string; manually_edited: number }[];
    const existingMap = new Map(existingRows.map((r) => [r.category_id, r]));

    for (let idx = 0; idx < stageCats.length; idx++) {
      const cat = stageCats[idx];
      const input = toScriptInput(gala.name as string, stageCats, idx, canRevealWinners);
      const dataHash = computeCategoryDataHash(input);
      const prev = existingMap.get(cat.id);
      if (!prev || (!prev.manually_edited && prev.data_hash !== dataHash)) {
        const generated = await generateCategoryScriptWithAI(input);
        upsertCategoryScriptRow(gala.id as string, cat.id, cat.name, dataHash, generated, false);
      }
    }

    // 2. Load current bundle & synthesize ONLY missing, stale, or failed clips
    const bundle = loadNarratorBundle(gala);
    const tasks: {
      categoryId: string;
      clipKey: string;
      phase: NarratorPhase;
      nomineeIndex: number;
      text: string;
    }[] = [];

    for (const script of bundle.scripts) {
      for (const clip of script.clips) {
        if (clip.status !== 'ready' || Boolean(req.body?.forceRegenerate)) {
          tasks.push({
            categoryId: script.categoryId,
            clipKey: clip.clipKey,
            phase: clip.phase,
            nomineeIndex: clip.nomineeIndex,
            text: clip.text,
          });
        }
      }
    }

    // Dual parallel workers with automatic second-pass retry for transient errors
    const concurrency = 2;
    const upsertClipStmt = db.prepare(
      `INSERT INTO ceremony_audio_clips (
        id, gala_id, category_id, clip_key, phase, nominee_index,
        text_content, voice_id, content_hash, filename, status, error_message, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(gala_id, category_id, clip_key) DO UPDATE SET
        phase = excluded.phase,
        nominee_index = excluded.nominee_index,
        text_content = excluded.text_content,
        voice_id = excluded.voice_id,
        content_hash = excluded.content_hash,
        filename = excluded.filename,
        status = excluded.status,
        error_message = excluded.error_message,
        updated_at = excluded.updated_at`
    );

    const runBatch = async (batchTasks: typeof tasks) => {
      if (batchTasks.length === 0) return [] as typeof tasks;
      let cursor = 0;
      const failed: typeof tasks = [];
      const workers = Array.from({ length: Math.min(concurrency, batchTasks.length) }).map(
        async () => {
          while (cursor < batchTasks.length) {
            const item = batchTasks[cursor++];
            const now = new Date().toISOString();
            const hash = computeClipContentHash(voiceId, item.phase, item.text);
            try {
              const synth = await synthesizeAndCacheWavClip({
                text: item.text,
                voiceId,
                phase: item.phase,
              });
              upsertClipStmt.run(
                crypto.randomUUID(),
                gala.id as string,
                item.categoryId,
                item.clipKey,
                item.phase,
                item.nomineeIndex,
                item.text,
                voiceId,
                synth.contentHash,
                synth.filename,
                'ready',
                '',
                now
              );
              await new Promise((r) => setTimeout(r, 80));
            } catch (err) {
              failed.push(item);
              const msg = err instanceof Error ? err.message : 'Error de síntesis TTS';
              upsertClipStmt.run(
                crypto.randomUUID(),
                gala.id as string,
                item.categoryId,
                item.clipKey,
                item.phase,
                item.nomineeIndex,
                item.text,
                voiceId,
                hash,
                '',
                'error',
                msg.slice(0, 220),
                now
              );
            }
          }
        }
      );
      await Promise.all(workers);
      return failed;
    };

    const failedFirstPass = await runBatch(tasks);
    if (failedFirstPass.length > 0 && failedFirstPass.length < tasks.length + 1) {
      await new Promise((r) => setTimeout(r, 900));
      await runBatch(failedFirstPass);
    }

    res.json(loadNarratorBundle(gala));
  }
);

app.post(
  '/api/galas/:id/narrator/prepare-clip',
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) return;
    const gala = getGalaIfOwner(req.params.id, req.user.id);
    if (!gala) {
      res.status(404).json({ error: 'Gala no encontrada.' });
      return;
    }

    const categoryId = cleanString(req.body?.categoryId, 80);
    const clipKey = cleanString(req.body?.clipKey, 60);
    const bundle = loadNarratorBundle(gala);
    const script = bundle.scripts.find((s) => s.categoryId === categoryId);
    const clip = script?.clips.find((c) => c.clipKey === clipKey);

    if (!script || !clip) {
      res.status(404).json({ error: 'Intervención de audio no encontrada.' });
      return;
    }

    const voiceId = normalizeVoiceId(req.body?.voiceId ?? gala.narrator_voice);
    const now = new Date().toISOString();
    const hash = computeClipContentHash(voiceId, clip.phase, clip.text);

    try {
      const synth = await synthesizeAndCacheWavClip({
        text: clip.text,
        voiceId,
        phase: clip.phase,
      });
      db.prepare(
        `INSERT INTO ceremony_audio_clips (
          id, gala_id, category_id, clip_key, phase, nominee_index,
          text_content, voice_id, content_hash, filename, status, error_message, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', '', ?)
        ON CONFLICT(gala_id, category_id, clip_key) DO UPDATE SET
          text_content = excluded.text_content,
          voice_id = excluded.voice_id,
          content_hash = excluded.content_hash,
          filename = excluded.filename,
          status = 'ready',
          error_message = '',
          updated_at = excluded.updated_at`
      ).run(
        crypto.randomUUID(),
        gala.id as string,
        categoryId,
        clipKey,
        clip.phase,
        clip.nomineeIndex,
        clip.text,
        voiceId,
        synth.contentHash,
        synth.filename,
        now
      );
      res.json(loadNarratorBundle(gala));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo regenerar el clip';
      db.prepare(
        `INSERT INTO ceremony_audio_clips (
          id, gala_id, category_id, clip_key, phase, nominee_index,
          text_content, voice_id, content_hash, filename, status, error_message, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'error', ?, ?)
        ON CONFLICT(gala_id, category_id, clip_key) DO UPDATE SET
          status = 'error',
          error_message = excluded.error_message,
          updated_at = excluded.updated_at`
      ).run(
        crypto.randomUUID(),
        gala.id as string,
        categoryId,
        clipKey,
        clip.phase,
        clip.nomineeIndex,
        clip.text,
        voiceId,
        hash,
        msg.slice(0, 220),
        now
      );
      res.status(502).json({ error: msg, bundle: loadNarratorBundle(gala) });
    }
  }
);

app.post('/api/narrator/sample-test', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  const voiceId = normalizeVoiceId(req.body?.voiceId);
  try {
    const sample = await generateSamplePresenterSequence(voiceId);
    res.json(sample);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'No se pudo generar el audio de prueba.',
    });
  }
});

// Public narrator audio bundle for preview / demo galas (#ejemplo-gala)
app.get('/api/narrator/demo-bundle', async (req: Request, res: Response) => {
  const voiceId = normalizeVoiceId(req.query?.voiceId);
  try {
    const bundle = await getOrBuildDemoNarratorBundle(voiceId);
    res.json(bundle);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'No se pudo preparar la voz de la gala de ejemplo.',
    });
  }
});

// Private organizer endpoint to consult anonymous nomination reasons ONLY after voting closes
app.get('/api/galas/:id/reasons', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  if (gala.status === 'draft' || gala.status === 'voting_open') {
    res.status(403).json({
      error: 'Los motivos anónimos permanecen sellados hasta que cierres las votaciones.',
    });
    return;
  }

  const cats = db
    .prepare('SELECT id, name FROM categories WHERE gala_id = ? ORDER BY sort_order ASC')
    .all(gala.id as string) as { id: string; name: string }[];
  const parts = db
    .prepare('SELECT id, name FROM participants WHERE gala_id = ?')
    .all(gala.id as string) as { id: string; name: string }[];
  const partNameById = new Map(parts.map((p) => [p.id, p.name]));

  const rows = db
    .prepare("SELECT category_id, nominee_id, reason FROM ballots WHERE gala_id = ? AND reason != ''")
    .all(gala.id as string) as { category_id: string; nominee_id: string; reason: string }[];

  const result = cats
    .map((c) => {
      const catRows = rows.filter((r) => r.category_id === c.id);
      const byNominee = new Map<string, string[]>();
      for (const row of catRows) {
        const nomName = partNameById.get(row.nominee_id) || 'Participante';
        const list = byNominee.get(nomName) || [];
        list.push(row.reason);
        byNominee.set(nomName, list);
      }
      const nominees = Array.from(byNominee.entries())
        .sort(([a], [b]) => a.localeCompare(b, 'es'))
        .map(([nomineeName, reasons]) => ({
          nomineeName,
          reasons: shuffleStrings(reasons),
        }));
      return {
        categoryId: c.id,
        categoryName: c.name,
        nominees,
      };
    })
    .filter((c) => c.nominees.length > 0);

  res.json({ categories: result });
});

app.post('/api/galas/:id/reveal-category', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = getGalaIfOwner(req.params.id, req.user.id);
  if (!gala || !gala.results_unlocked) {
    res.status(403).json({ error: 'Ceremonia no autorizada.' });
    return;
  }

  const categoryName = cleanString(req.body?.categoryName, 120);
  const markCompleted = Boolean(req.body?.markCompleted);
  const existing = JSON.parse((gala.revealed_categories_json as string) || '[]') as string[];

  if (categoryName && !existing.includes(categoryName)) {
    existing.push(categoryName);
  }

  db.prepare(
    `UPDATE galas SET revealed_categories_json = ?, status = CASE WHEN ? = 1 THEN 'completed' ELSE status END WHERE id = ?`
  ).run(JSON.stringify(existing), markCompleted ? 1 : 0, gala.id as string);

  res.json({ ok: true, revealedCategories: existing });
});

app.get('/api/galas/:id/history-summary', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (!req.user) return;
  const gala = db.prepare('SELECT * FROM galas WHERE id = ?').get(req.params.id) as
    | Record<string, unknown>
    | undefined;
  if (!gala) {
    res.status(404).json({ error: 'Gala no encontrada.' });
    return;
  }

  const isOwner = gala.organizer_id === req.user.id && req.user.role === 'admin';
  const isPublishedToParticipants = Boolean(gala.public_results_published);
  if (!isOwner && !isPublishedToParticipants) {
    res.status(403).json({ error: 'Los resultados aún no han sido publicados.' });
    return;
  }

  if (!gala.results_unlocked) {
    res.status(403).json({ error: 'Los resultados permanecen sellados hasta la ceremonia.' });
    return;
  }

  const revealedSet = new Set(
    JSON.parse((gala.revealed_categories_json as string) || '[]') as string[]
  );

  // Only reveal categories already unveiled during presentation (or all if completed)
  const allowAll = gala.status === 'completed';

  const participants = db
    .prepare('SELECT id, name, photo_url FROM participants WHERE gala_id = ?')
    .all(gala.id as string) as { id: string; name: string; photo_url: string }[];
  const participantById = new Map(participants.map((p) => [p.id, p]));
  const photoByName = new Map(
    participants.map((p) => [p.name.trim().toLowerCase(), p.photo_url || ''])
  );

  const summary: {
    categoryName: string;
    totalVotes: number;
    winners: { name: string; photoUrl: string; votes: number; percentage: number }[];
  }[] = [];

  if (gala.ceremony_source === 'imported' && gala.imported_results_json) {
    const imported = JSON.parse(gala.imported_results_json as string) as ImportedCategoryResult[];
    for (const imp of imported) {
      if (!allowAll && !revealedSet.has(imp.categoryName)) continue;
      let winners = imp.entries.filter((e) => e.rank === 1);
      if (imp.hasTopTie && imp.tieMode === 'manual_winner' && imp.manualWinnerName) {
        const picked = winners.find((w) => w.participantName === imp.manualWinnerName);
        if (picked) winners = [picked];
      }
      summary.push({
        categoryName: imp.categoryName,
        totalVotes: imp.totalVotes,
        winners: winners.map((w) => ({
          name: w.participantName,
          photoUrl: photoByName.get(w.participantName.trim().toLowerCase()) || '',
          votes: w.votes,
          percentage: w.percentage,
        })),
      });
    }
  } else {
    const cats = db
      .prepare('SELECT id, name FROM categories WHERE gala_id = ? AND active = 1 ORDER BY sort_order ASC')
      .all(gala.id as string) as { id: string; name: string }[];
    const counts = db
      .prepare(
        'SELECT category_id, nominee_id, COUNT(*) as votes FROM ballots WHERE gala_id = ? GROUP BY category_id, nominee_id'
      )
      .all(gala.id as string) as { category_id: string; nominee_id: string; votes: number }[];

    for (const c of cats) {
      if (!allowAll && !revealedSet.has(c.name)) continue;
      const catCounts = counts.filter((r) => r.category_id === c.id).sort((a, b) => b.votes - a.votes);
      const totalVotes = catCounts.reduce((acc, r) => acc + r.votes, 0);
      if (totalVotes === 0) continue;
      const topVotes = catCounts[0].votes;
      const winners = catCounts
        .filter((r) => r.votes === topVotes)
        .map((r) => {
          const p = participantById.get(r.nominee_id);
          return {
            name: p?.name || 'Participante',
            photoUrl: p?.photo_url || '',
            votes: r.votes,
            percentage: Math.round((r.votes / totalVotes) * 1000) / 10,
          };
        });
      summary.push({ categoryName: c.name, totalVotes, winners });
    }
  }

  res.json({
    gala: serializeGalaSummary(gala),
    winnersByCategory: summary,
    sealedCount: revealedSet.size,
  });
});

// ================= VITE / STATIC FRONTEND =================

async function startServer() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`GALA AWARDS server running on http://0.0.0.0:${PORT}`);
    warmDefaultDemoNarratorBundle();
  });
  httpServer.requestTimeout = 0;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
