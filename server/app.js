import express from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, DEFAULT_SETTINGS } from './db.js';
import { toCsv, toPdf, toXlsx } from './export.js';
import { openStorage } from './storage.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SESSION_DAYS = 30;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const now = () => new Date().toISOString();
// Ids arrive as text; anything that is not a plain number matches no row.
const int = (v) => (/^\d{1,9}$/.test(String(v ?? '')) ? Number(v) : -1);

// The data is in Postgres (db.js) and the photos in Supabase Storage (storage.js); nothing is kept on this machine.
// `pmStartHour` is the hour of the day (0–23, in `timeZone`) at which the PM shift begins.
export async function createApp({ timeZone = 'Asia/Kolkata', pmStartHour = 15, schema, photoPrefix } = {}) {
  const [db, photos] = await Promise.all([openDb({ schema }), openStorage({ prefix: photoPrefix })]);
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    req.body ??= {};
    next();
  });

  // ---------- helpers ----------
  const clock = () => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date())
        .map((p) => [p.type, p.value])
    );
    return { date: `${parts.year}-${parts.month}-${parts.day}`, shift: Number(parts.hour) < pmStartHour ? 'AM' : 'PM' };
  };
  const settings = async () => {
    const { tags_seeded, codes_seeded, ...rest } = Object.fromEntries((await db.all('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
    return rest;
  };
  const logEvent = (q, checkId, kind, userId, note = '') =>
    q.run('INSERT INTO activity (check_id, kind, user_id, body, at) VALUES (?,?,?,?,?)', [checkId, kind, userId, note, now()]);
  const text = (v, max, label, required = false) => {
    const s = String(v ?? '').trim();
    if (required && !s) fail(400, `${label} is required`);
    if (s.length > max) fail(400, `${label} is too long`);
    return s;
  };
  const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, active: !!u.active });

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }).single('photo');
  const imageType = (b) => {
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
    return null;
  };
  // The upload is checked, then passed straight on to Supabase Storage under a random name.
  const saveImage = async (req) => {
    if (!req.file) fail(400, 'No photo was sent');
    const ext = imageType(req.file.buffer);
    if (!ext) fail(400, 'That file is not a JPEG, PNG or WebP image');
    const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
    await photos.put(name, req.file.buffer);
    return name;
  };
  const removeImage = (name) => {
    if (name) photos.remove(name).catch((err) => console.error(err.message));
  };

  // ---------- auth ----------
  const attempts = new Map(); // username -> { count, until }
  const cookieOf = (req) => /(?:^|;\s*)sid=([A-Za-z0-9_-]+)/.exec(req.headers.cookie || '')?.[1];
  const setCookie = (req, res, token, maxAgeSec) =>
    res.append(
      'Set-Cookie',
      `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${req.secure ? '; Secure' : ''}`
    );

  app.use(async (req, res, next) => {
    const token = cookieOf(req);
    if (token) {
      const row = await db.get(
        'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1 AND u.deleted_at IS NULL',
        [sha(token), Date.now()]
      );
      if (row) req.user = row;
    }
    next();
  });
  const auth = (req, res, next) => (req.user ? next() : next(new HttpError(401, 'Please sign in')));
  const manager = (req, res, next) =>
    !req.user ? next(new HttpError(401, 'Please sign in')) : req.user.role === 'manager' ? next() : next(new HttpError(403, 'Managers only'));
  const session = async (user) => ({ user: publicUser(user), settings: await settings(), today: clock() });

  app.post('/api/login', async (req, res) => {
    const username = text(req.body.username, 40, 'Username', true).toLowerCase();
    const secret = String(req.body.secret ?? '');
    const a = attempts.get(username);
    if (a && a.until > Date.now()) fail(429, 'Too many wrong tries. Wait 5 minutes and try again.');
    // Count this try before the database is asked, so guesses sent at the same moment cannot slip past the limit.
    const count = (a && a.until === 0 ? a.count : 0) + 1;
    attempts.set(username, count >= 5 ? { count: 0, until: Date.now() + 5 * 60_000 } : { count, until: 0 });
    const u = await db.get('SELECT * FROM users WHERE username = ? AND active = 1 AND deleted_at IS NULL', [username]);
    if (!u || !bcrypt.compareSync(secret, u.pass_hash)) fail(401, 'Wrong username or PIN');
    attempts.delete(username);
    const token = crypto.randomBytes(32).toString('base64url');
    await db.run('DELETE FROM sessions WHERE expires_at < ?', [Date.now()]);
    await db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)', [sha(token), u.id, Date.now() + SESSION_DAYS * 864e5]);
    setCookie(req, res, token, SESSION_DAYS * 86400);
    res.json(await session(u));
  });

  app.post('/api/logout', async (req, res) => {
    const token = cookieOf(req);
    if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha(token)]);
    setCookie(req, res, '', 0);
    res.json({ ok: true });
  });

  app.get('/api/me', auth, async (req, res) => res.json(await session(req.user)));

  // Photos are private: the browser asks this server, which fetches them from Supabase Storage.
  app.get('/uploads/:name', auth, async (req, res) => {
    const ok = /^[a-f0-9]{24}\.(jpg|png|webp)$/.test(req.params.name) && (await photos.send(req.params.name, res));
    if (!ok) fail(404, 'Photo not found');
  });

  // ---------- checks ----------
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const findCheck = (date, shift, stationId) => db.get('SELECT * FROM checks WHERE date = ? AND shift = ? AND station_id = ?', [date, shift, stationId]);
  // Resolves :date/:shift/:stationId. Anyone signed in may read; `editable` limits changes to today.
  const slot = async (req) => {
    const { date, shift } = req.params;
    const stationId = int(req.params.stationId);
    if (!DATE_RE.test(date) || !['AM', 'PM'].includes(shift)) fail(400, 'Bad date or shift');
    const [station, check] = await Promise.all([db.get('SELECT * FROM stations WHERE id = ?', [stationId]), findCheck(date, shift, stationId)]);
    if (!station) fail(404, 'Station not found');
    return { date, shift, station, check };
  };
  const editable = async (req) => {
    const s = await slot(req);
    if (s.date !== clock().date) fail(403, 'Only today’s check can be changed');
    if (s.check && !['draft', 'rejected'].includes(s.check.status)) fail(409, 'This station is already submitted');
    if (!s.check) {
      if (!s.station.active) fail(404, 'Station not found');
      // Two people can open the same station at once; only one row is ever created.
      await db.run('INSERT INTO checks (date, shift, station_id) VALUES (?,?,?) ON CONFLICT (date, shift, station_id) DO NOTHING', [s.date, s.shift, s.station.id]);
      s.check = await findCheck(s.date, s.shift, s.station.id);
    }
    return s;
  };
  // Runs a change only while the check is still open, holding its row so a submit cannot slip in between.
  const whileOpen = (check, change) =>
    db.tx(async (t) => {
      const row = await t.get('SELECT status FROM checks WHERE id = ? FOR UPDATE', [check.id]);
      if (!row || !['draft', 'rejected'].includes(row.status)) fail(409, 'This station is already submitted');
      return change(t);
    });
  // Stores an uploaded photo, then records it; the stored file is removed again if the check has closed meanwhile.
  const addPhoto = async (req, check, record) => {
    const photo = await saveImage(req);
    try {
      await whileOpen(check, (t) => record(t, photo));
    } catch (err) {
      removeImage(photo);
      throw err;
    }
    return photo;
  };
  const isLocked = (check) => check && ['submitted', 'verified'].includes(check.status);
  // While a sheet is open it lists the current items; once submitted it shows what was recorded.
  const sheetItems = async (station, check, q = db) => {
    const rows = await q.all(
      `SELECT i.id, i.name, i.temp, i.shelf_life, i.utensil, i.quality, i.image, i.active,
              e.code, e.comment, e.photo, e.updated_at, u.name AS updated_by
         FROM items i
         LEFT JOIN entries e ON e.item_id = i.id AND e.check_id = ?
         LEFT JOIN users u ON u.id = e.updated_by
        WHERE i.station_id = ? ORDER BY i.sort, i.id`,
      [check?.id ?? -1, station.id]
    );
    // Submitting records a row for every item on the sheet (checked or not), so `updated_at` marks membership.
    return rows.filter((r) => (isLocked(check) ? r.updated_at : r.active)).map(({ active, ...r }) => r);
  };
  const NOTE_COLUMNS = 'n.id, n.item_id, n.body, n.at, n.user_id, u.name AS "by", u.role';
  const noteRow = (n) => ({ id: n.id, body: n.body, at: n.at, by: n.by, role: n.role, user_id: n.user_id });
  const sheet = async ({ date, shift, station, check }) => {
    const id = check?.id ?? -1;
    const [items, tags, notes, events, people] = await Promise.all([
      sheetItems(station, check),
      db.all('SELECT item_id, tag_id FROM entry_tags WHERE check_id = ?', [id]),
      db.all(`SELECT ${NOTE_COLUMNS} FROM activity n JOIN users u ON u.id = n.user_id WHERE n.kind = 'note' AND n.check_id = ? ORDER BY n.id`, [id]),
      db.all(`SELECT a.kind AS action, a.body AS note, a.at, u.name AS "by" FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.check_id = ? AND a.kind != 'note' ORDER BY a.id`, [id]),
      db.all('SELECT id, name FROM users WHERE id IN (?, ?)', [check?.submitted_by ?? -1, check?.verified_by ?? -1]),
    ]);
    const name = (userId) => people.find((p) => p.id === userId)?.name ?? null;
    return {
      date, shift,
      station: { id: station.id, name: station.name },
      status: check?.status ?? 'draft',
      check_id: check?.id ?? null,
      station_photo: check?.station_photo ?? null,
      manager_note: check?.manager_note ?? '',
      submitted_by: name(check?.submitted_by), submitted_at: check?.submitted_at ?? null,
      verified_by: name(check?.verified_by), verified_at: check?.verified_at ?? null,
      items: items.map((it) => ({
        ...it,
        tags: tags.filter((t) => t.item_id === it.id).map((t) => t.tag_id),
        notes: notes.filter((n) => n.item_id === it.id).map(noteRow),
      })),
      events,
    };
  };

  app.get('/api/board', auth, async (req, res) => {
    const today = clock();
    const date = req.user.role === 'manager' && DATE_RE.test(req.query.date) ? req.query.date : today.date;
    const [stations, checks, items, entries] = await Promise.all([
      db.all('SELECT * FROM stations ORDER BY sort, id'),
      db.all('SELECT * FROM checks WHERE date = ?', [date]),
      db.all('SELECT id, station_id, active FROM items'),
      db.all('SELECT e.check_id, e.item_id, e.code FROM entries e JOIN checks c ON c.id = e.check_id WHERE c.date = ?', [date]),
    ]);
    const out = [];
    for (const st of stations) {
      const row = { id: st.id, name: st.name };
      for (const shift of ['AM', 'PM']) {
        const check = checks.find((c) => c.station_id === st.id && c.shift === shift);
        const codes = new Map(entries.filter((e) => e.check_id === check?.id).map((e) => [e.item_id, e.code]));
        // Same rule as the sheet: current items while open, recorded items once submitted.
        const onSheet = items.filter((i) => i.station_id === st.id && (isLocked(check) ? codes.has(i.id) : i.active));
        row[shift] = {
          status: check?.status ?? 'draft',
          total: onSheet.length,
          done: onSheet.filter((i) => codes.get(i.id)).length,
          flagged: onSheet.filter((i) => codes.get(i.id) && codes.get(i.id) !== 'OK').length,
        };
      }
      const hasItems = row.AM.total || row.PM.total;
      if (st.active ? hasItems : checks.some((c) => c.station_id === st.id && isLocked(c))) out.push(row);
    }
    res.json({ date, today, stations: out });
  });

  app.get('/api/checks/:date/:shift/:stationId', auth, async (req, res) => res.json(await sheet(await slot(req))));

  const stationItem = async (station, itemId) =>
    (await db.get('SELECT * FROM items WHERE id = ? AND station_id = ? AND active = 1', [int(itemId), station.id])) || fail(404, 'Item not found');

  app.put('/api/checks/:date/:shift/:stationId/entries/:itemId', auth, async (req, res) => {
    const s = await editable(req);
    const item = await stationItem(s.station, req.params.itemId);
    const code = req.body.code == null ? null : String(req.body.code);
    if (code !== null && !(await db.get('SELECT 1 FROM codes WHERE code = ? AND active = 1', [code]))) fail(400, 'Unknown code');
    const comment = text(req.body.comment, 500, 'Comment');
    await whileOpen(s.check, (t) =>
      t.run(
        `INSERT INTO entries (check_id, item_id, code, comment, updated_by, updated_at) VALUES (?,?,?,?,?,?)
         ON CONFLICT (check_id, item_id) DO UPDATE SET code = EXCLUDED.code, comment = EXCLUDED.comment, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
        [s.check.id, item.id, code, comment, req.user.id, now()]
      )
    );
    res.json({ ok: true });
  });

  app.post('/api/checks/:date/:shift/:stationId/entries/:itemId/photo', auth, upload, async (req, res) => {
    const s = await editable(req);
    const item = await stationItem(s.station, req.params.itemId);
    const old = await db.get('SELECT photo FROM entries WHERE check_id = ? AND item_id = ?', [s.check.id, item.id]);
    const photo = await addPhoto(req, s.check, (t, name) =>
      t.run(
        `INSERT INTO entries (check_id, item_id, photo, updated_by, updated_at) VALUES (?,?,?,?,?)
         ON CONFLICT (check_id, item_id) DO UPDATE SET photo = EXCLUDED.photo, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
        [s.check.id, item.id, name, req.user.id, now()]
      )
    );
    removeImage(old?.photo);
    res.json({ photo });
  });

  app.delete('/api/checks/:date/:shift/:stationId/entries/:itemId/photo', auth, async (req, res) => {
    const s = await editable(req);
    const key = [s.check.id, int(req.params.itemId)];
    const old = await db.get('SELECT photo FROM entries WHERE check_id = ? AND item_id = ?', key);
    await whileOpen(s.check, (t) => t.run('UPDATE entries SET photo = NULL WHERE check_id = ? AND item_id = ?', key));
    removeImage(old?.photo);
    res.json({ ok: true });
  });

  // Marks every item that has no result yet as OK, keeping any comment or photo already on it.
  app.post('/api/checks/:date/:shift/:stationId/ok-rest', auth, async (req, res) => {
    const s = await editable(req);
    await whileOpen(s.check, (t) =>
      t.run(
        `INSERT INTO entries (check_id, item_id, code, updated_by, updated_at)
         SELECT ?::int, i.id, 'OK', ?::int, ?::timestamptz
           FROM items i LEFT JOIN entries e ON e.item_id = i.id AND e.check_id = ?
          WHERE i.station_id = ? AND i.active = 1 AND e.code IS NULL
         ON CONFLICT (check_id, item_id) DO UPDATE SET code = 'OK', updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
        [s.check.id, req.user.id, now(), s.check.id, s.station.id]
      )
    );
    res.json(await sheet(s));
  });

  app.post('/api/checks/:date/:shift/:stationId/station-photo', auth, upload, async (req, res) => {
    const s = await editable(req);
    const photo = await addPhoto(req, s.check, (t, name) => t.run('UPDATE checks SET station_photo = ? WHERE id = ?', [name, s.check.id]));
    removeImage(s.check.station_photo);
    res.json({ photo });
  });

  app.post('/api/checks/:date/:shift/:stationId/submit', auth, async (req, res) => {
    const s = await editable(req);
    const cfg = await settings();
    const at = now();
    // The rules are checked while the check's row is held, so nothing can change between the check and the submit.
    await whileOpen(s.check, async (t) => {
      const [items, current] = await Promise.all([sheetItems(s.station, s.check, t), t.get('SELECT station_photo FROM checks WHERE id = ?', [s.check.id])]);
      const missing = items.filter((i) => !i.code).length;
      if (!items.length) fail(400, 'This station has no items');
      if (missing === items.length) fail(400, 'Check at least one item first');
      if (missing && cfg.require_all === '1') fail(400, `${missing} item${missing > 1 ? 's are' : ' is'} not checked yet`);
      if (cfg.photo_on_flag === '1') {
        const noPhoto = items.filter((i) => i.code && i.code !== 'OK' && !i.photo);
        if (noPhoto.length) fail(400, `Add a photo for: ${noPhoto.slice(0, 3).map((i) => i.name).join(', ')}${noPhoto.length > 3 ? '…' : ''}`);
      }
      if (cfg.station_photo === '1' && !current.station_photo) fail(400, 'Add a photo of the station');
      // Keep unchecked items on the submitted sheet so the manager sees what was skipped.
      await t.run(
        `INSERT INTO entries (check_id, item_id, updated_at) SELECT ?::int, i.id, ?::timestamptz FROM items i
          WHERE i.station_id = ? AND i.active = 1 ON CONFLICT DO NOTHING`,
        [s.check.id, at, s.station.id]
      );
      await t.run("UPDATE checks SET status = 'submitted', submitted_by = ?, submitted_at = ?, verified_by = NULL, verified_at = NULL WHERE id = ?", [req.user.id, at, s.check.id]);
      await logEvent(t, s.check.id, 'submitted', req.user.id);
    });
    res.json({ ok: true });
  });

  const getCheck = async (id) => (await db.get('SELECT * FROM checks WHERE id = ?', [int(id)])) || fail(404, 'Check not found');

  app.post('/api/checks/:id/review', manager, async (req, res) => {
    const check = await getCheck(req.params.id);
    const action = req.body.action;
    const note = text(req.body.note, 500, 'Note');
    if (action === 'verify' || action === 'reject') {
      if (check.status !== 'submitted') fail(409, 'This check is not waiting for review');
      if (action === 'reject' && !note) fail(400, 'Write a short note so the team knows what to fix');
      const status = action === 'verify' ? 'verified' : 'rejected';
      await db.tx(async (t) => {
        const done = await t.run("UPDATE checks SET status = ?, verified_by = ?, verified_at = ?, manager_note = ? WHERE id = ? AND status = 'submitted'", [status, req.user.id, now(), note, check.id]);
        if (!done.changes) fail(409, 'This check is not waiting for review');
        await logEvent(t, check.id, status, req.user.id, note);
      });
    } else if (action === 'reopen') {
      if (check.status !== 'verified') fail(409, 'Only a verified check can be reopened');
      await db.tx(async (t) => {
        const done = await t.run("UPDATE checks SET status = 'submitted', verified_by = NULL, verified_at = NULL WHERE id = ? AND status = 'verified'", [check.id]);
        if (!done.changes) fail(409, 'Only a verified check can be reopened');
        await logEvent(t, check.id, 'reopened', req.user.id);
      });
    } else fail(400, 'Unknown action');
    res.json({ ok: true });
  });

  // ---------- notes & tags on one item of one check ----------
  const checkItem = async (req) => {
    const check = await getCheck(req.params.id);
    const item = (await db.get('SELECT * FROM items WHERE id = ? AND station_id = ?', [int(req.params.itemId), check.station_id])) || fail(404, 'Item not found');
    return { check, item };
  };

  app.post('/api/checks/:id/items/:itemId/notes', auth, async (req, res) => {
    const { check, item } = await checkItem(req);
    const body = text(req.body.body, 500, 'Note', true);
    const { row } = await db.run(
      "INSERT INTO activity (check_id, item_id, kind, user_id, body, at) VALUES (?,?,'note',?,?,?) RETURNING id, at",
      [check.id, item.id, req.user.id, body, now()]
    );
    res.json({ id: row.id, body, at: row.at, by: req.user.name, role: req.user.role, user_id: req.user.id });
  });

  app.delete('/api/notes/:id', auth, async (req, res) => {
    const n = (await db.get("SELECT * FROM activity WHERE id = ? AND kind = 'note'", [int(req.params.id)])) || fail(404, 'Note not found');
    if (n.user_id !== req.user.id && req.user.role !== 'manager') fail(403, 'You can only delete your own notes');
    await db.run('DELETE FROM activity WHERE id = ?', [n.id]);
    res.json({ ok: true });
  });

  app.put('/api/checks/:id/items/:itemId/tags', manager, async (req, res) => {
    const { check, item } = await checkItem(req);
    const ids = Array.isArray(req.body.tag_ids) ? [...new Set(req.body.tag_ids.map(Number))] : fail(400, 'tag_ids is required');
    const known = new Set((await db.all('SELECT id FROM tags')).map((t) => t.id));
    if (ids.some((id) => !known.has(id))) fail(400, 'Unknown tag');
    await db.tx(async (t) => {
      await t.run('DELETE FROM entry_tags WHERE check_id = ? AND item_id = ?', [check.id, item.id]);
      for (const id of ids) await t.run('INSERT INTO entry_tags (check_id, item_id, tag_id) VALUES (?,?,?)', [check.id, item.id, id]);
    });
    res.json({ tags: ids });
  });

  const COLORS = ['emerald', 'amber', 'red', 'sky', 'violet', 'stone'];
  const tagList = async () => (await db.all('SELECT * FROM tags ORDER BY id')).map((t) => ({ ...t, active: !!t.active }));
  app.post('/api/tags', manager, async (req, res) => {
    const name = text(req.body.name, 24, 'Tag name', true);
    if (await db.get('SELECT 1 FROM tags WHERE lower(name) = lower(?)', [name])) fail(409, 'That tag already exists');
    await db.run('INSERT INTO tags (name, color) VALUES (?, ?)', [name, COLORS.includes(req.body.color) ? req.body.color : 'stone']);
    res.json(await tagList());
  });
  app.patch('/api/tags/:id', manager, async (req, res) => {
    const t = (await db.get('SELECT * FROM tags WHERE id = ?', [int(req.params.id)])) || fail(404, 'Tag not found');
    const name = req.body.name === undefined ? t.name : text(req.body.name, 24, 'Tag name', true);
    if (await db.get('SELECT 1 FROM tags WHERE lower(name) = lower(?) AND id != ?', [name, t.id])) fail(409, 'That tag already exists');
    const color = COLORS.includes(req.body.color) ? req.body.color : t.color;
    const active = req.body.active === undefined ? t.active : req.body.active ? 1 : 0;
    await db.run('UPDATE tags SET name = ?, color = ?, active = ? WHERE id = ?', [name, color, active, t.id]);
    res.json(await tagList());
  });

  // ---------- result codes (OK plus the manager's own issue codes) ----------
  const codeList = async () => (await db.all('SELECT * FROM codes ORDER BY sort, id')).map((c) => ({ ...c, active: !!c.active }));
  const codeFields = (body, base = {}) => ({
    name: body.name === undefined ? base.name : text(body.name, 30, 'Name', true),
    hint: body.hint === undefined ? base.hint ?? '' : text(body.hint, 80, 'Note'),
    color: COLORS.includes(body.color) ? body.color : base.color ?? 'amber',
  });
  app.post('/api/codes', manager, async (req, res) => {
    const code = text(req.body.code, 3, 'Code', true).toUpperCase();
    if (!/^[A-Z0-9]{1,3}$/.test(code)) fail(400, 'A code is 1 to 3 letters or numbers');
    if (await db.get('SELECT 1 FROM codes WHERE code = ?', [code])) fail(409, 'That code already exists');
    const f = codeFields(req.body);
    await db.run('INSERT INTO codes (code, name, hint, color, sort) SELECT ?, ?, ?, ?, COALESCE(MAX(sort), 0) + 1 FROM codes', [code, f.name, f.hint, f.color]);
    res.json(await codeList());
  });
  app.patch('/api/codes/:id', manager, async (req, res) => {
    const c = (await db.get('SELECT * FROM codes WHERE id = ?', [int(req.params.id)])) || fail(404, 'Code not found');
    const f = codeFields(req.body, c);
    const active = req.body.active === undefined ? c.active : req.body.active ? 1 : 0;
    if (c.code === 'OK' && !active) fail(400, 'OK cannot be switched off');
    await db.run('UPDATE codes SET name = ?, hint = ?, color = ?, active = ? WHERE id = ?', [f.name, f.hint, f.color, active, c.id]);
    if (req.body.move && c.code !== 'OK') await swapSort('codes', c, req.body.move, "code != 'OK'", []);
    res.json(await codeList());
  });

  // Lists for the filter dropdowns.
  app.get('/api/meta', auth, async (req, res) => {
    const [tags, codes, stations, items, users] = await Promise.all([
      tagList(),
      codeList(),
      db.all('SELECT id, name FROM stations ORDER BY sort, id'),
      db.all('SELECT id, name, station_id FROM items ORDER BY lower(name), id'),
      db.all('SELECT id, name FROM users ORDER BY lower(name), id'),
    ]);
    res.json({ tags, codes, stations, items, users });
  });

  // ---------- history: every checked item, filterable ----------
  const HISTORY_FROM = 'FROM entries e JOIN checks c ON c.id = e.check_id JOIN items i ON i.id = e.item_id JOIN stations s ON s.id = c.station_id';
  const SENT_BACK = "EXISTS (SELECT 1 FROM activity v WHERE v.check_id = c.id AND v.kind = 'rejected')";
  const codeFilter = (codes) => [`e.code IN (${codes.map(() => '?').join(',')})`, ...codes];
  // Builds the WHERE clause shared by the history list and the downloads.
  const historyFilter = async (q) => {
    const today = clock().date;
    const to = DATE_RE.test(q.to) ? q.to : today;
    const from = DATE_RE.test(q.from) ? q.from : to;
    const where = ['e.code IS NOT NULL', 'c.date BETWEEN ? AND ?'];
    const params = [from, to];
    const add = (sql, ...p) => (where.push(sql), params.push(...p));
    const id = (v) => (int(v) > 0 ? int(v) : null);
    if (q.shift === 'AM' || q.shift === 'PM') add('c.shift = ?', q.shift);
    if (id(q.station)) add('c.station_id = ?', id(q.station));
    if (id(q.item)) add('e.item_id = ?', id(q.item));
    if (id(q.user)) add('e.updated_by = ?', id(q.user));
    if (id(q.tag)) add('EXISTS (SELECT 1 FROM entry_tags t WHERE t.check_id = c.id AND t.item_id = e.item_id AND t.tag_id = ?)', id(q.tag));
    if (['draft', 'submitted', 'verified', 'rejected'].includes(q.status)) add('c.status = ?', q.status);
    if (q.status === 'sentback') add(SENT_BACK);
    if (q.notes === '1') add("(e.comment != '' OR EXISTS (SELECT 1 FROM activity n WHERE n.kind = 'note' AND n.check_id = c.id AND n.item_id = e.item_id))");
    if (q.photo === '1') add('e.photo IS NOT NULL');
    const all = await codeList();
    const known = new Set(all.map((c) => c.code));
    const codes = String(q.codes ?? '').split(',').filter((c) => known.has(c));
    return { from, to, where, params, add, codes, codeMap: Object.fromEntries(all.map((c) => [c.code, c])) };
  };

  app.get('/api/history', auth, async (req, res) => {
    const q = req.query;
    const { from, to, where, params, add, codes } = await historyFilter(q);
    // Code counts ignore the code filter itself, so the dropdown always shows what is available.
    const counting = db.all(`SELECT e.code, COUNT(*) AS n ${HISTORY_FROM} WHERE ${where.join(' AND ')} GROUP BY e.code`, [...params]);
    if (codes.length) add(...codeFilter(codes));
    const limit = Math.min(Number(q.limit) || 60, 200);
    const offset = Math.max(Number(q.offset) || 0, 0);
    const [counted, total, rows] = await Promise.all([
      counting,
      db.get(`SELECT COUNT(*) AS n ${HISTORY_FROM} WHERE ${where.join(' AND ')}`, params),
      db.all(
        `SELECT c.id AS check_id, c.date, c.shift, c.status, c.station_id, s.name AS station, i.id AS item_id, i.name AS item, i.image,
                e.code, e.comment, e.photo, e.updated_at, u.name AS checked_by,
                (SELECT COUNT(*) FROM activity n WHERE n.kind = 'note' AND n.check_id = c.id AND n.item_id = i.id) AS note_count,
                ARRAY(SELECT t.tag_id FROM entry_tags t WHERE t.check_id = c.id AND t.item_id = i.id ORDER BY t.tag_id) AS tags,
                ${SENT_BACK} AS sent_back
           ${HISTORY_FROM} LEFT JOIN users u ON u.id = e.updated_by
          WHERE ${where.join(' AND ')}
          ORDER BY c.date DESC, c.shift DESC, s.sort, i.sort, i.id LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      ),
    ]);
    res.json({ from, to, total: total.n, counts: Object.fromEntries(counted.map((r) => [r.code, r.n])), rows });
  });

  // ---------- manage: stations & items ----------
  app.get('/api/stations', manager, async (req, res) => {
    const [stations, items] = await Promise.all([db.all('SELECT * FROM stations ORDER BY sort, id'), db.all('SELECT * FROM items ORDER BY sort, id')]);
    res.json(stations.map((s) => ({ ...s, active: !!s.active, items: items.filter((i) => i.station_id === s.id).map((i) => ({ ...i, active: !!i.active })) })));
  });

  app.post('/api/stations', manager, async (req, res) => {
    const { row } = await db.run('INSERT INTO stations (name, sort) SELECT ?, COALESCE(MAX(sort), 0) + 1 FROM stations RETURNING id', [text(req.body.name, 80, 'Name', true)]);
    res.json({ id: row.id });
  });

  app.patch('/api/stations/:id', manager, async (req, res) => {
    const st = (await db.get('SELECT * FROM stations WHERE id = ?', [int(req.params.id)])) || fail(404, 'Station not found');
    const name = req.body.name === undefined ? st.name : text(req.body.name, 80, 'Name', true);
    const active = req.body.active === undefined ? st.active : req.body.active ? 1 : 0;
    await db.run('UPDATE stations SET name = ?, active = ? WHERE id = ?', [name, active, st.id]);
    if (req.body.move) await swapSort('stations', st, req.body.move, '1 = 1', []);
    res.json({ ok: true });
  });

  // Moves a row one place up or down by swapping sort values with its neighbour.
  async function swapSort(table, row, direction, scope, params) {
    const up = direction === 'up';
    await db.tx(async (t) => {
      const other = await t.get(
        `SELECT id, sort FROM ${table} WHERE ${scope} AND (sort, id) ${up ? '<' : '>'} (?, ?) ORDER BY sort ${up ? 'DESC' : 'ASC'}, id ${up ? 'DESC' : 'ASC'} LIMIT 1`,
        [...params, row.sort, row.id]
      );
      if (!other) return;
      // Equal sort values can exist after imports; nudge so the swap always changes the order.
      await t.run(`UPDATE ${table} SET sort = ? WHERE id = ?`, [other.sort === row.sort ? row.sort + (up ? 1 : -1) : row.sort, other.id]);
      await t.run(`UPDATE ${table} SET sort = ? WHERE id = ?`, [other.sort, row.id]);
    });
  }

  const itemFields = (body, base = {}) => ({
    name: body.name === undefined ? base.name : text(body.name, 120, 'Name', true),
    temp: body.temp === undefined ? base.temp ?? '' : text(body.temp, 60, 'Temperature'),
    shelf_life: body.shelf_life === undefined ? base.shelf_life ?? '' : text(body.shelf_life, 60, 'Shelf life'),
    utensil: body.utensil === undefined ? base.utensil ?? '' : text(body.utensil, 60, 'Utensil'),
    quality: body.quality === undefined ? base.quality ?? '' : text(body.quality, 600, 'Quality notes'),
  });
  const getItem = async (id) => (await db.get('SELECT * FROM items WHERE id = ?', [int(id)])) || fail(404, 'Item not found');
  const getStation = async (id) => (await db.get('SELECT * FROM stations WHERE id = ?', [int(id)])) || fail(400, 'Choose a station');
  const nextItemSort = async (stationId) => (await db.get('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM items WHERE station_id = ?', [stationId])).n;

  app.post('/api/items', manager, async (req, res) => {
    const st = await getStation(req.body.station_id);
    const f = itemFields(req.body);
    if (!f.name) fail(400, 'Name is required');
    const { row } = await db.run(
      'INSERT INTO items (station_id, name, temp, shelf_life, utensil, quality, sort) VALUES (?,?,?,?,?,?,?) RETURNING id',
      [st.id, f.name, f.temp, f.shelf_life, f.utensil, f.quality, await nextItemSort(st.id)]
    );
    res.json({ id: row.id });
  });

  app.patch('/api/items/:id', manager, async (req, res) => {
    const it = await getItem(req.params.id);
    const f = itemFields(req.body, it);
    const active = req.body.active === undefined ? it.active : req.body.active ? 1 : 0;
    let { station_id, sort } = it;
    if (req.body.station_id !== undefined && Number(req.body.station_id) !== it.station_id) {
      station_id = (await getStation(req.body.station_id)).id;
      sort = await nextItemSort(station_id);
    }
    await db.run('UPDATE items SET name=?, temp=?, shelf_life=?, utensil=?, quality=?, active=?, station_id=?, sort=? WHERE id=?', [
      f.name, f.temp, f.shelf_life, f.utensil, f.quality, active, station_id, sort, it.id,
    ]);
    if (req.body.move) await swapSort('items', { ...it, sort, station_id }, req.body.move, 'station_id = ?', [station_id]);
    res.json({ ok: true });
  });

  app.post('/api/items/:id/image', manager, upload, async (req, res) => {
    const it = await getItem(req.params.id);
    const image = await saveImage(req);
    await db.run('UPDATE items SET image = ? WHERE id = ?', [image, it.id]);
    removeImage(it.image);
    res.json({ image });
  });

  app.delete('/api/items/:id/image', manager, async (req, res) => {
    const it = await getItem(req.params.id);
    await db.run('UPDATE items SET image = NULL WHERE id = ?', [it.id]);
    removeImage(it.image);
    res.json({ ok: true });
  });

  // ---------- manage: team & settings ----------
  const secretHash = (secret, role) => {
    const s = String(secret ?? '');
    if (role === 'manager' ? s.length < 8 : !/^\d{4,8}$/.test(s)) {
      fail(400, role === 'manager' ? 'A manager password needs at least 8 characters' : 'A staff PIN is 4 to 8 digits');
    }
    return bcrypt.hashSync(s, 10);
  };

  // Changes to people run one at a time, on a freshly read row, so two managers acting at the same moment
  // cannot switch off the last manager or bring back someone who was just removed.
  const changeUser = (req, change) =>
    db.tx(async (t) => {
      await t.run('SELECT pg_advisory_xact_lock(7301)');
      const u = (await t.get('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL FOR UPDATE', [int(req.params.id)])) || fail(404, 'User not found');
      if (!(await t.get('SELECT 1 FROM users WHERE id = ? AND active = 1 AND deleted_at IS NULL', [req.user.id]))) fail(401, 'Please sign in');
      const lastManager = async () =>
        u.role === 'manager' && u.active && (await t.get("SELECT COUNT(*) AS n FROM users WHERE role = 'manager' AND active = 1 AND deleted_at IS NULL")).n <= 1;
      return change(t, u, lastManager);
    });

  const USERNAME_RE = /^[a-z0-9._-]{2,40}$/;
  const cleanUsername = (v) => {
    const username = text(v, 40, 'Username', true).toLowerCase();
    if (!USERNAME_RE.test(username)) fail(400, 'Username: letters, numbers, dot, dash or underscore');
    return username;
  };

  app.get('/api/users', manager, async (req, res) => res.json((await db.all('SELECT * FROM users WHERE deleted_at IS NULL ORDER BY active DESC, role, lower(name), id')).map(publicUser)));

  app.post('/api/users', manager, async (req, res) => {
    const role = req.body.role === 'manager' ? 'manager' : 'staff';
    const username = cleanUsername(req.body.username);
    if (await db.get('SELECT 1 FROM users WHERE username = ?', [username])) fail(409, 'That username is taken');
    const { row } = await db.run('INSERT INTO users (username, name, role, pass_hash) VALUES (?,?,?,?) RETURNING id', [
      username, text(req.body.name, 60, 'Name', true), role, secretHash(req.body.secret, role),
    ]);
    res.json({ id: row.id });
  });

  app.patch('/api/users/:id', manager, async (req, res) => {
    const saved = await changeUser(req, async (t, u, lastManager) => {
      const name = req.body.name === undefined ? u.name : text(req.body.name, 60, 'Name', true);
      // The username is what the person types to sign in; changing it does not sign them out.
      const username = req.body.username === undefined ? u.username : cleanUsername(req.body.username);
      if (username !== u.username && (await t.get('SELECT 1 FROM users WHERE username = ?', [username]))) fail(409, 'That username is taken');
      const active = req.body.active === undefined ? u.active : req.body.active ? 1 : 0;
      if (!active && (await lastManager())) fail(400, 'At least one manager must stay active');
      const hash = req.body.secret ? secretHash(req.body.secret, u.role) : u.pass_hash;
      await t.run('UPDATE users SET name = ?, username = ?, active = ?, pass_hash = ? WHERE id = ?', [name, username, active, hash, u.id]);
      if (!active || req.body.secret) await t.run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', [u.id, sha(cookieOf(req) || '')]);
      return publicUser({ ...u, name, username, active });
    });
    res.json({ ok: true, user: saved });
  });

  // Removes a person for good. Someone with past checks keeps a hidden record so history still shows who did them;
  // their login is wiped and the username becomes free again.
  app.delete('/api/users/:id', manager, async (req, res) => {
    const kept = await changeUser(req, async (t, u, lastManager) => {
      if (u.id === req.user.id) fail(400, 'You cannot remove yourself');
      if (await lastManager()) fail(400, 'At least one manager must stay active');
      await t.run('DELETE FROM sessions WHERE user_id = ?', [u.id]);
      const used = await t.get(
        `SELECT 1 AS yes WHERE EXISTS (SELECT 1 FROM checks WHERE submitted_by = ? OR verified_by = ?)
            OR EXISTS (SELECT 1 FROM entries WHERE updated_by = ?) OR EXISTS (SELECT 1 FROM activity WHERE user_id = ?)`,
        [u.id, u.id, u.id, u.id]
      );
      if (used) await t.run("UPDATE users SET active = 0, pass_hash = '', username = ?, deleted_at = ? WHERE id = ?", [`removed-${u.id}`, now(), u.id]);
      else await t.run('DELETE FROM users WHERE id = ?', [u.id]);
      return !!used;
    });
    res.json({ ok: true, kept_history: kept });
  });

  app.put('/api/settings', manager, async (req, res) => {
    const set = (key, value) => db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, value]);
    if (req.body.venue_name !== undefined) await set('venue_name', text(req.body.venue_name, 60, 'Name', true));
    for (const k of ['photo_on_flag', 'station_photo', 'require_all']) if (req.body[k] !== undefined) await set(k, req.body[k] ? '1' : '0');
    res.json({ ...DEFAULT_SETTINGS, ...(await settings()) });
  });

  // ---------- downloads: Excel, PDF or CSV of the filtered history ----------
  const XLSX_MAX = 100_000;
  const PDF_MAX = 3_000;
  const formatTime = (iso) =>
    iso ? new Intl.DateTimeFormat('en-GB', { timeZone, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : '';

  app.get('/api/export', manager, async (req, res) => {
    const q = { ...req.query };
    if (DATE_RE.test(q.date)) q.from = q.to = q.date;
    const format = ['xlsx', 'pdf', 'csv'].includes(q.format) ? q.format : 'xlsx';
    const { from, to, where, params, add, codes, codeMap } = await historyFilter(q);
    const stationWhere = [...where];
    const stationParams = [...params];
    if (codes.length) add(...codeFilter(codes));
    const max = format === 'pdf' ? PDF_MAX : XLSX_MAX;
    const rows = await db.all(
      `SELECT c.date, c.shift, s.name AS station, i.name AS item, i.temp, i.shelf_life, e.code, e.comment, e.photo, e.updated_at,
              u.name AS checked_by, c.status, v.name AS verified_by, c.manager_note,
              EXISTS (SELECT 1 FROM activity x WHERE x.check_id = c.id AND x.kind = 'rejected') AS sent_back,
              (SELECT string_agg(t.name, ', ' ORDER BY t.id) FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.check_id = c.id AND et.item_id = i.id) AS tags,
              (SELECT string_agg(nu.name || ': ' || n.body, chr(10) ORDER BY n.id) FROM activity n JOIN users nu ON nu.id = n.user_id
                WHERE n.kind = 'note' AND n.check_id = c.id AND n.item_id = i.id) AS notes
         ${HISTORY_FROM} LEFT JOIN users u ON u.id = e.updated_by LEFT JOIN users v ON v.id = c.verified_by
        WHERE ${where.join(' AND ')}
        ORDER BY c.date, c.shift, s.sort, i.sort, i.id LIMIT ?`,
      [...params, max + 1]
    );
    const truncated = rows.length > max;
    if (truncated) rows.length = max;

    const venue = (await settings()).venue_name;
    const title = `${venue} — line check`;
    const subtitle = from === to ? from : `${from} to ${to}`;
    const name = `line-check-${from === to ? from : `${from}_to_${to}`}.${format}`;
    const send = (type, body) => res.set({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' }).send(body);

    if (format === 'csv') return send('text/csv; charset=utf-8', toCsv({ rows, codes: codeMap, formatTime }));
    if (format === 'pdf') {
      const label = async (table, id) => (id ? (await db.get(`SELECT name FROM ${table} WHERE id = ?`, [int(id)]))?.name : null);
      const [station, item, user, tag] = await Promise.all([label('stations', q.station), label('items', q.item), label('users', q.user), label('tags', q.tag)]);
      const filters = [
        q.shift && `${q.shift} shift`,
        station,
        item,
        user && `checked by ${user}`,
        tag && `tag ${tag}`,
        codes.length && `codes ${codes.join(', ')}`,
        q.status && { sentback: 'sent back at least once', rejected: 'sent back', submitted: 'waiting for review', verified: 'verified', draft: 'not submitted' }[q.status],
        q.notes === '1' && 'with comments',
        q.photo === '1' && 'with photo',
      ].filter(Boolean).join(' · ');
      return send('application/pdf', await toPdf({ rows, codes: codeMap, title, subtitle, filters, truncated, formatTime }));
    }
    // One line per station per shift, for the workbook's second sheet.
    const stations = await db.all(
      `SELECT c.date, c.shift, s.name AS station, c.status, COUNT(*) AS done, COUNT(*) FILTER (WHERE e.code != 'OK') AS flagged,
              (SELECT COUNT(*) FROM activity x WHERE x.check_id = c.id AND x.kind = 'rejected') AS sent_back,
              sb.name AS submitted_by, c.submitted_at, vb.name AS verified_by, c.verified_at, c.manager_note
         ${HISTORY_FROM} LEFT JOIN users sb ON sb.id = c.submitted_by LEFT JOIN users vb ON vb.id = c.verified_by
        WHERE ${stationWhere.join(' AND ')} GROUP BY c.id, s.name, s.sort, sb.name, vb.name ORDER BY c.date, c.shift, s.sort`,
      stationParams
    );
    send('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', await toXlsx({ rows, stations, codes: codeMap, title, subtitle, formatTime }));
  });

  // ---------- web app ----------
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  const dist = path.join(here, '..', 'web', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(dist, 'index.html')) : next()));
  }

  // Postgres error codes for input it could not accept (a date like 2026-02-31, a stray byte) and for duplicates.
  const BAD_INPUT = ['22007', '22008', '22P02', '22021', '22003'];
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That photo is too large' : 'Upload failed' });
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large' || BAD_INPUT.includes(err.code)) return res.status(400).json({ error: 'Bad request' });
    if (err.code === '23505') return res.status(409).json({ error: 'That already exists' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });

  app.locals.db = db;
  app.locals.photos = photos;
  return app;
}
