import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { createApp } from './app.js';

process.env.ADMIN_PASSWORD = 'manager-pass';
// The tests use the database and photo bucket from .env, inside a throwaway schema and folder removed at the end.
const schema = `test_${Date.now().toString(36)}`;
const app = await createApp({ schema, photoPrefix: `${schema}/` });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;
test.after(async () => {
  server.close();
  await app.locals.photos.clear();
  await app.locals.db.run(`DROP SCHEMA ${schema} CASCADE`);
  await app.locals.db.close();
});

// Smallest valid JPEG header is enough for the server's type check.
const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], { type: 'image/jpeg' });

function client() {
  let cookie = '';
  const call = async (method, url, body) => {
    const isForm = body instanceof FormData;
    const res = await fetch(base + url, {
      method,
      headers: { cookie, ...(body && !isForm ? { 'content-type': 'application/json' } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : await res.text() };
  };
  const photo = (url) => {
    const f = new FormData();
    f.append('photo', jpeg, 'p.jpg');
    return call('POST', url, f);
  };
  return { call, photo, cookie: () => cookie };
}

test('full day: staff fills a station, manager sends it back, then verifies', async () => {
  const mgr = client();
  assert.equal((await mgr.call('GET', '/api/me')).status, 401);
  assert.equal((await mgr.call('POST', '/api/login', { username: 'manager', secret: 'nope' })).status, 401);
  const login = await mgr.call('POST', '/api/login', { username: 'Manager', secret: 'manager-pass' });
  assert.equal(login.status, 200);
  const today = login.body.today.date;

  // The workbook was imported.
  const stations = (await mgr.call('GET', '/api/stations')).body;
  assert.equal(stations.length, 14);
  assert.equal(stations.reduce((n, s) => n + s.items.length, 0), 315);

  // This run uses the strict rule: every item must be checked.
  assert.equal((await mgr.call('PUT', '/api/settings', { require_all: true })).body.require_all, '1');

  // Manager adds a small station with two items and a staff login.
  const stId = (await mgr.call('POST', '/api/stations', { name: 'Test Bar' })).body.id;
  const a = (await mgr.call('POST', '/api/items', { station_id: stId, name: 'Limes', temp: '41°F' })).body.id;
  const b = (await mgr.call('POST', '/api/items', { station_id: stId, name: 'Mint' })).body.id;
  assert.equal((await mgr.call('POST', '/api/users', { username: 'ravi', name: 'Ravi', role: 'staff', secret: '12' })).status, 400);
  assert.equal((await mgr.call('POST', '/api/users', { username: 'ravi', name: 'Ravi', role: 'staff', secret: '1234' })).status, 200);
  assert.equal((await mgr.photo(`/api/items/${a}/image`)).status, 200);

  const staff = client();
  assert.equal((await staff.call('POST', '/api/login', { username: 'ravi', secret: '1234' })).status, 200);
  assert.equal((await staff.call('GET', '/api/stations')).status, 403);
  // Staff can read past days but not change them.
  assert.equal((await staff.call('GET', `/api/checks/2020-01-01/AM/${stId}`)).status, 200);
  assert.equal((await staff.call('PUT', `/api/checks/2020-01-01/AM/${stId}/entries/${a}`, { code: 'OK' })).status, 403);

  const url = `/api/checks/${today}/AM/${stId}`;
  assert.equal((await staff.call('PUT', `${url}/entries/${a}`, { code: 'BU', comment: 'low' })).status, 200);
  let r = await staff.call('POST', `${url}/submit`);
  assert.match(r.body.error, /1 item is not checked/);
  r = await staff.call('POST', `${url}/ok-rest`);
  assert.deepEqual(r.body.items.map((i) => i.code), ['BU', 'OK']);
  assert.match((await staff.call('POST', `${url}/submit`)).body.error, /Add a photo for: Limes/);
  assert.equal((await staff.photo(`${url}/entries/${a}/photo`)).status, 200);
  assert.match((await staff.call('POST', `${url}/submit`)).body.error, /photo of the station/);
  const bad = new FormData();
  bad.append('photo', new Blob(['<script>']), 'x.jpg');
  assert.equal((await staff.call('POST', `${url}/station-photo`, bad)).status, 400);
  assert.equal((await staff.photo(`${url}/station-photo`)).status, 200);
  assert.equal((await staff.call('POST', `${url}/submit`)).status, 200);
  assert.equal((await staff.call('PUT', `${url}/entries/${b}`, { code: 'X' })).status, 409);

  const board = (await mgr.call('GET', '/api/board')).body.stations.find((s) => s.id === stId);
  assert.deepEqual(board.AM, { status: 'submitted', total: 2, done: 2, flagged: 1 });
  const checkId = (await mgr.call('GET', url)).body.check_id;
  assert.equal((await staff.call('POST', `/api/checks/${checkId}/review`, { action: 'verify' })).status, 403);
  assert.equal((await mgr.call('POST', `/api/checks/${checkId}/review`, { action: 'reject' })).status, 400);
  assert.equal((await mgr.call('POST', `/api/checks/${checkId}/review`, { action: 'reject', note: 'Restock limes' })).status, 200);

  // Manager tags the problem item and leaves a note on it; staff sees both and can reply.
  const tags = (await mgr.call('GET', '/api/meta')).body.tags;
  assert.equal(tags.length, 5);
  assert.equal((await staff.call('PUT', `/api/checks/${checkId}/items/${a}/tags`, { tag_ids: [tags[0].id] })).status, 403);
  assert.equal((await mgr.call('PUT', `/api/checks/${checkId}/items/${a}/tags`, { tag_ids: [tags[0].id] })).status, 200);
  const note = (await mgr.call('POST', `/api/checks/${checkId}/items/${a}/notes`, { body: 'Bring a fresh case' })).body;
  assert.equal((await staff.call('DELETE', `/api/notes/${note.id}`)).status, 403);
  assert.equal((await staff.call('POST', `/api/checks/${checkId}/items/${a}/notes`, { body: 'Done' })).status, 200);
  const seen = (await staff.call('GET', url)).body;
  assert.deepEqual(seen.items[0].tags, [tags[0].id]);
  assert.deepEqual(seen.items[0].notes.map((n) => n.body), ['Bring a fresh case', 'Done']);
  assert.deepEqual(seen.events.map((e) => e.action), ['submitted', 'rejected']);

  // History filters: by issue code, tag, person and send-backs.
  const hist = async (qs) => (await staff.call('GET', `/api/history?from=${today}&to=${today}&${qs}`)).body;
  assert.equal((await hist('')).total, 2);
  assert.deepEqual((await hist('codes=BU')).rows.map((r) => r.item), ['Limes']);
  assert.deepEqual((await hist('codes=BU')).counts, { BU: 1, OK: 1 });
  assert.equal((await hist(`tag=${tags[0].id}`)).total, 1);
  assert.equal((await hist(`tag=${tags[1].id}`)).total, 0);
  assert.equal((await hist('status=sentback')).total, 2);
  assert.equal((await hist('status=verified')).total, 0);
  assert.equal((await hist(`item=${b}`)).rows[0].item, 'Mint');
  assert.equal((await hist('user=999')).total, 0);
  assert.equal((await hist('notes=1')).total, 1);

  // Staff fixes and resubmits; manager verifies; the sheet is then frozen.
  assert.equal((await staff.call('PUT', `${url}/entries/${a}`, { code: 'OK', comment: '' })).status, 200);
  assert.equal((await staff.call('POST', `${url}/submit`)).status, 200);
  assert.equal((await mgr.call('POST', `/api/checks/${checkId}/review`, { action: 'verify' })).status, 200);
  await mgr.call('PATCH', `/api/items/${b}`, { active: false });
  const done = (await mgr.call('GET', url)).body;
  assert.equal(done.status, 'verified');
  assert.equal(done.items.length, 2, 'history keeps items that were later removed');
  assert.equal((await staff.call('GET', `/api/checks/${today}/PM/${stId}`)).body.items.length, 1);

  // Downloads: CSV text, a real Excel workbook and a real PDF; managers only.
  const csv = (await mgr.call('GET', `/api/export?format=csv&date=${today}`)).body;
  assert.match(csv, /"Test Bar","Limes"/);
  assert.match(csv, /Manager: Bring a fresh case/);
  const file = async (qs) => Buffer.from(await (await fetch(`${base}/api/export?${qs}`, { headers: { cookie: mgr.cookie() } })).arrayBuffer());
  const xlsx = await file(`format=xlsx&from=${today}&to=${today}`);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsx);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Checked items', 'Stations', 'About']);
  assert.equal(wb.getWorksheet('Checked items').rowCount, 3);
  assert.equal(wb.getWorksheet('Checked items').getRow(2).getCell(4).value, 'Limes');
  assert.equal(wb.getWorksheet('Stations').getRow(2).getCell(7).value, 1, 'counts the send-back');
  assert.equal((await file(`format=pdf&from=${today}&to=${today}&codes=OK`)).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await staff.call('GET', '/api/export?format=xlsx')).status, 403);

  // Uploaded files need a session.
  const photo = done.station_photo;
  assert.equal((await fetch(`${base}/uploads/${photo}`)).status, 401);
});

test('a station can be submitted with items left unchecked when the strict rule is off', async () => {
  const mgr = client();
  const today = (await mgr.call('POST', '/api/login', { username: 'manager', secret: 'manager-pass' })).body.today.date;
  await mgr.call('PUT', '/api/settings', { require_all: false, station_photo: false });
  const stId = (await mgr.call('POST', '/api/stations', { name: 'Partial' })).body.id;
  const a = (await mgr.call('POST', '/api/items', { station_id: stId, name: 'Salt' })).body.id;
  await mgr.call('POST', '/api/items', { station_id: stId, name: 'Pepper' });
  const url = `/api/checks/${today}/PM/${stId}`;
  await mgr.call('GET', url);
  assert.match((await mgr.call('POST', `${url}/submit`)).body.error, /at least one item/);
  await mgr.call('PUT', `${url}/entries/${a}`, { code: 'OK' });
  assert.equal((await mgr.call('POST', `${url}/submit`)).status, 200);
  const sheet = (await mgr.call('GET', url)).body;
  assert.deepEqual(sheet.items.map((i) => [i.name, i.code]), [['Salt', 'OK'], ['Pepper', null]]);
  const cell = (await mgr.call('GET', '/api/board')).body.stations.find((s) => s.id === stId).PM;
  assert.deepEqual(cell, { status: 'submitted', total: 2, done: 1, flagged: 0 });
  // Unchecked items stay out of history.
  assert.equal((await mgr.call('GET', `/api/history?from=${today}&to=${today}&station=${stId}`)).body.total, 1);
});

test('managers can add and edit result codes; old entries keep working', async () => {
  const mgr = client();
  const today = (await mgr.call('POST', '/api/login', { username: 'manager', secret: 'manager-pass' })).body.today.date;
  const before = (await mgr.call('GET', '/api/meta')).body.codes;
  assert.deepEqual(before.map((c) => c.code), ['OK', 'N', 'BU', 'X', 'P', 'F']);
  assert.equal((await mgr.call('POST', '/api/codes', { code: 'bu', name: 'Dup' })).status, 409);
  assert.equal((await mgr.call('POST', '/api/codes', { code: 'too long', name: 'x' })).status, 400);
  const codes = (await mgr.call('POST', '/api/codes', { code: 'ex', name: 'Expired', hint: 'Past shelf life', color: 'violet' })).body;
  const ex = codes.at(-1);
  assert.deepEqual([ex.code, ex.name, ex.color], ['EX', 'Expired', 'violet']);
  const ok = codes.find((c) => c.code === 'OK');
  assert.equal((await mgr.call('PATCH', `/api/codes/${ok.id}`, { active: false })).status, 400);

  await mgr.call('PUT', '/api/settings', { photo_on_flag: false, station_photo: false });
  const stId = (await mgr.call('POST', '/api/stations', { name: 'Codes' })).body.id;
  const a = (await mgr.call('POST', '/api/items', { station_id: stId, name: 'Milk' })).body.id;
  const url = `/api/checks/${today}/PM/${stId}`;
  assert.equal((await mgr.call('PUT', `${url}/entries/${a}`, { code: 'ZZ' })).status, 400);
  assert.equal((await mgr.call('PUT', `${url}/entries/${a}`, { code: 'EX' })).status, 200);
  // A retired code can no longer be picked, but what was recorded stays and still exports by name.
  await mgr.call('PATCH', `/api/codes/${ex.id}`, { active: false, name: 'Out of date' });
  assert.equal((await mgr.call('PUT', `${url}/entries/${a}`, { code: 'EX' })).status, 400);
  const hist = (await mgr.call('GET', `/api/history?from=${today}&to=${today}&codes=EX`)).body;
  assert.equal(hist.rows[0].item, 'Milk');
  assert.match((await mgr.call('GET', `/api/export?format=csv&date=${today}&station=${stId}`)).body, /"EX","Out of date"/);
});

test('reordering, last-manager guard and login lockout', async () => {
  const mgr = client();
  await mgr.call('POST', '/api/login', { username: 'manager', secret: 'manager-pass' });
  const first = (await mgr.call('GET', '/api/stations')).body[0];
  const [i1, i2] = first.items;
  await mgr.call('PATCH', `/api/items/${i2.id}`, { move: 'up' });
  const after = (await mgr.call('GET', '/api/stations')).body[0].items;
  assert.deepEqual([after[0].id, after[1].id], [i2.id, i1.id]);

  const me = (await mgr.call('GET', '/api/me')).body.user;
  assert.equal((await mgr.call('PATCH', `/api/users/${me.id}`, { active: false })).status, 400);
  assert.equal((await mgr.call('DELETE', `/api/users/${me.id}`)).status, 400, 'cannot remove yourself');

  // Renaming: the new username signs in, the old one does not, and a taken username is refused.
  const pat = (await mgr.call('POST', '/api/users', { name: 'Pat', username: 'pat', role: 'staff', secret: '2468' })).body.id;
  const renamed = await mgr.call('PATCH', `/api/users/${pat}`, { name: 'Patricia', username: 'Patricia.K' });
  assert.deepEqual([renamed.body.user.name, renamed.body.user.username], ['Patricia', 'patricia.k']);
  assert.equal((await client().call('POST', '/api/login', { username: 'patricia.k', secret: '2468' })).status, 200);
  assert.equal((await client().call('POST', '/api/login', { username: 'pat', secret: '2468' })).status, 401);
  assert.equal((await mgr.call('PATCH', `/api/users/${pat}`, { username: 'manager' })).status, 409);
  assert.equal((await mgr.call('PATCH', `/api/users/${pat}`, { username: 'bad name!' })).status, 400);
  assert.equal((await mgr.call('DELETE', `/api/users/${pat}`)).status, 200);

  // Removing: someone with no history disappears; someone with past checks is hidden but stays in history.
  const names = async () => (await mgr.call('GET', '/api/users')).body.map((u) => u.username);
  const fresh = (await mgr.call('POST', '/api/users', { name: 'Temp', username: 'temp1', role: 'staff', secret: '4321' })).body.id;
  assert.deepEqual((await mgr.call('DELETE', `/api/users/${fresh}`)).body, { ok: true, kept_history: false });
  const worked = (await mgr.call('GET', '/api/users')).body.find((u) => u.role === 'staff');
  assert.ok(worked, 'an earlier test left a staff member with checks');
  const gone = await mgr.call('DELETE', `/api/users/${worked.id}`);
  assert.equal(gone.body.kept_history, true);
  assert.ok(!(await names()).includes(worked.username) && !(await names()).includes('temp1'));
  assert.equal((await client().call('POST', '/api/login', { username: worked.username, secret: '1234' })).status, 401);
  assert.equal((await mgr.call('POST', '/api/users', { name: 'Again', username: worked.username, role: 'staff', secret: '9876' })).status, 200, 'username is free again');

  const x = client();
  for (let i = 0; i < 5; i++) await x.call('POST', '/api/login', { username: 'ravi', secret: '0000' });
  assert.equal((await x.call('POST', '/api/login', { username: 'ravi', secret: '1234' })).status, 429);
});
