import { Readable } from 'node:stream';

const BUCKET = process.env.SUPABASE_BUCKET || 'linecheck';
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Photos live in a private Supabase Storage bucket. Only this server holds the key, so every
// upload and every view goes through it. `prefix` lets the tests work in their own folder.
export async function openStorage({ prefix = '' } = {}) {
  const base = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!base || !key) throw new Error('Photo storage is not configured: set SUPABASE_URL and SUPABASE_SECRET_KEY in .env');
  const call = (method, path, { body, headers } = {}) =>
    fetch(`${base}/storage/v1/${path}`, { method, body, headers: { apikey: key, Authorization: `Bearer ${key}`, ...headers } });
  const json = (data) => ({ body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
  const problem = async (res, doing) => new Error(`Photo storage: ${doing} failed (${res.status} ${(await res.text()).slice(0, 200)})`);
  const object = (name) => `object/${BUCKET}/${prefix}${name}`;

  const made = await call('POST', 'bucket', json({ id: BUCKET, name: BUCKET, public: false, file_size_limit: 8 * 1024 * 1024, allowed_mime_types: Object.values(TYPES) }));
  if (!made.ok && !/exist/i.test(await made.clone().text())) throw await problem(made, 'creating the bucket');

  return {
    async put(name, buffer) {
      const res = await call('POST', object(name), { body: buffer, headers: { 'Content-Type': TYPES[name.split('.').pop()], 'x-upsert': 'true' } });
      if (!res.ok) throw await problem(res, 'saving a photo');
    },
    // Sends the photo to the browser; false when there is no such photo.
    async send(name, res) {
      const got = await call('GET', object(name));
      if (!got.ok) return false;
      res.set({ 'Content-Type': TYPES[name.split('.').pop()], 'Cache-Control': 'private, max-age=2592000, immutable' });
      const size = got.headers.get('content-length');
      if (size) res.set('Content-Length', size);
      Readable.fromWeb(got.body).pipe(res);
      return true;
    },
    async remove(name) {
      await call('DELETE', object(name));
    },
    // Deletes everything under the prefix (used by the tests to clean up their folder).
    async clear() {
      if (!prefix) throw new Error('Refusing to clear the whole bucket');
      const listed = await call('POST', `object/list/${BUCKET}`, json({ prefix: prefix.replace(/\/$/, ''), limit: 1000 }));
      const names = listed.ok ? (await listed.json()).map((o) => `${prefix}${o.name}`) : [];
      if (names.length) await call('DELETE', `object/${BUCKET}`, json({ prefixes: names }));
    },
  };
}
