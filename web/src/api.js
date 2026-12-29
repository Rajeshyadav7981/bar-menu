let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

// Lets the page show a progress bar whenever a request is in flight.
let inFlight = 0;
const watchers = new Set();
export const onActivity = (fn) => (watchers.add(fn), () => watchers.delete(fn));
const track = (change) => {
  inFlight += change;
  watchers.forEach((fn) => fn(inFlight > 0));
};

async function request(method, url, body) {
  track(1);
  try {
    return await send(method, url, body);
  } finally {
    track(-1);
  }
}

async function send(method, url, body) {
  const isForm = body instanceof FormData;
  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch {
    throw new Error('No connection. Check the Wi-Fi and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.endsWith('/login')) onUnauthorized();
    throw new Error(data.error || 'Something went wrong');
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  patch: (url, body) => request('PATCH', url, body),
  del: (url) => request('DELETE', url),
  upload: (url, blob) => {
    const form = new FormData();
    form.append('photo', blob, 'photo.jpg');
    return request('POST', url, form);
  },
};

// Shrinks a camera photo in the browser so uploads stay small on kitchen Wi-Fi.
export async function compressImage(file, maxSide = 1280, quality = 0.78) {
  let source;
  try {
    source = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('That file could not be read as a picture'));
      img.src = URL.createObjectURL(file);
    });
  }
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('That picture could not be processed');
  return blob;
}

// Result codes, keyed by their letters. Filled from the server (Settings → Result codes) when the session loads.
export const CODES = {};
export function setCodes(list) {
  for (const k of Object.keys(CODES)) delete CODES[k];
  for (const c of list) CODES[c.code] = c;
}
export const codeInfo = (code) => CODES[code] ?? { name: code, hint: '', color: 'stone', active: false };

export const STATUS = {
  draft: { label: 'Not started', tone: 'idle' },
  progress: { label: 'In progress', tone: 'info' },
  submitted: { label: 'Waiting for review', tone: 'warn' },
  verified: { label: 'Verified', tone: 'good' },
  rejected: { label: 'Sent back', tone: 'bad' },
};
export const statusOf = (s) => STATUS[s.status === 'draft' && s.done > 0 ? 'progress' : s.status];

export const prettyDate = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', opts);
export const prettyTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
export const shiftDate = (iso, days) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
