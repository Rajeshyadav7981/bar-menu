import { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Pencil, Plus } from 'lucide-react';
import { api } from '../api.js';
import { useSession } from '../App.jsx';
import { Button, CODE_TONES, Card, CodeBadge, Field, IconButton, Sheet, TAG_TONES, TagChip, Toggle, cx, useToast } from '../ui.jsx';

export default function Settings() {
  const { settings, setSettings, meta, reloadMeta } = useSession();
  const [codeForm, setCodeForm] = useState(null);
  const codeCall = (fn) => tagCall(fn);
  const [tagName, setTagName] = useState('');
  const [tagColor, setTagColor] = useState('amber');
  const tagCall = async (fn) => {
    try {
      await fn();
      await reloadMeta();
    } catch (err) {
      toast(err.message, 'bad');
    }
  };
  const toast = useToast();
  const [name, setName] = useState(settings.venue_name);
  const [busy, setBusy] = useState(false);

  const save = async (patch, message) => {
    try {
      setSettings(await api.put('/api/settings', patch));
      if (message) toast(message);
    } catch (err) {
      toast(err.message, 'bad');
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold tracking-tight">Settings</h1>

      <Card className="mt-4 p-4">
        <form
          className="flex items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await save({ venue_name: name }, 'Name saved');
            setBusy(false);
          }}
        >
          <Field className="min-w-0 flex-1" label="Name shown at the top" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          <Button type="submit" variant="dark" className="h-12" busy={busy} disabled={!name.trim() || name.trim() === settings.venue_name}>
            Save
          </Button>
        </form>
      </Card>

      <h2 className="mt-7 mb-2 px-1 text-sm font-bold tracking-wide text-stone-500 uppercase">Submitting</h2>
      <Card className="px-4">
        <Toggle label="Every item must be checked" hint="Off: staff can submit a station with items left unchecked. The manager sees which ones were skipped." checked={settings.require_all === '1'} onChange={(v) => save({ require_all: v })} />
      </Card>

      <h2 className="mt-7 mb-2 px-1 text-sm font-bold tracking-wide text-stone-500 uppercase">Photos</h2>
      <Card className="divide-y divide-stone-100 px-4">
        <Toggle label="Photo for every flagged item" hint="Staff must add a photo when an item is not OK." checked={settings.photo_on_flag === '1'} onChange={(v) => save({ photo_on_flag: v })} />
        <Toggle label="Station photo before submitting" hint="One overall photo of each station per shift." checked={settings.station_photo === '1'} onChange={(v) => save({ station_photo: v })} />
      </Card>

      <h2 className="mt-7 mb-2 px-1 text-sm font-bold tracking-wide text-stone-500 uppercase">Tags</h2>
      <Card className="p-4">
        <p className="text-sm text-stone-500">Tags you can put on an item while reviewing a check. Tap a tag to switch it off or on.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {meta.tags.map((t) => (
            <span key={t.id} className={cx(!t.active && 'opacity-40')}>
              <TagChip tag={t} on={false} onClick={() => tagCall(() => api.patch(`/api/tags/${t.id}`, { active: !t.active }))} />
            </span>
          ))}
        </div>
        <form
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            tagCall(async () => {
              await api.post('/api/tags', { name: tagName, color: tagColor });
              setTagName('');
            });
          }}
        >
          <input value={tagName} onChange={(e) => setTagName(e.target.value)} maxLength={24} placeholder="New tag name" aria-label="New tag name" className="h-11 min-w-0 flex-1 rounded-xl border-0 bg-stone-100 px-3.5 text-base placeholder:text-stone-400 focus:bg-surface focus:ring-2 focus:ring-emerald-600 focus:outline-none" />
          <div className="flex gap-1.5" role="radiogroup" aria-label="Tag colour">
            {Object.entries(TAG_TONES).map(([color, tone]) => (
              <button key={color} type="button" role="radio" aria-checked={tagColor === color} aria-label={color} onClick={() => setTagColor(color)} className={cx('size-7 rounded-full ring-offset-2', tone.dot, tagColor === color && 'ring-2 ring-stone-900')} />
            ))}
          </div>
          <Button type="submit" variant="dark" disabled={!tagName.trim()}>
            <Plus className="size-4" />
            Add
          </Button>
        </form>
      </Card>

      <div className="mt-7 mb-2 flex items-end justify-between px-1">
        <h2 className="text-sm font-bold tracking-wide text-stone-500 uppercase">Result codes</h2>
        <Button size="sm" variant="outline" onClick={() => setCodeForm({ code: '', name: '', hint: '', color: 'amber', active: true })}>
          <Plus className="size-4" />
          Add code
        </Button>
      </div>
      <Card className="overflow-hidden">
        <div className="hidden grid-cols-[4.5rem_1fr_1.4fr_auto] gap-3 border-b border-stone-100 bg-stone-50 px-4 py-2 text-xs font-bold tracking-wide text-stone-500 uppercase sm:grid">
          <span>Code</span>
          <span>Name</span>
          <span>Note shown to staff</span>
          <span className="w-36 text-right">Order · Edit</span>
        </div>
        <ul className="divide-y divide-stone-100">
          {meta.codes.map((c, i) => (
            <li key={c.id} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-x-3 px-4 py-2.5 sm:grid-cols-[4.5rem_1fr_1.4fr_auto]">
              <button type="button" onClick={() => setCodeForm(c)} aria-label={`Edit ${c.name}`} className={cx('justify-self-start', !c.active && 'opacity-40')}>
                <CodeBadge code={c.code} className="h-9 min-w-11 text-sm" />
              </button>
              <button type="button" onClick={() => setCodeForm(c)} className={cx('min-w-0 text-left', !c.active && 'opacity-50')}>
                <span className="block truncate font-semibold">{c.name}</span>
                <span className="block truncate text-sm text-stone-500 sm:hidden">{c.hint || 'No note'}</span>
              </button>
              <span className={cx('hidden min-w-0 truncate text-sm text-stone-600 sm:block', !c.active && 'opacity-50')}>{c.hint || '—'}</span>
              <span className="flex w-36 items-center justify-end">
                {c.code !== 'OK' && (
                  <>
                    <IconButton label={`Move ${c.name} up`} disabled={i <= 1} onClick={() => codeCall(() => api.patch(`/api/codes/${c.id}`, { move: 'up' }))}>
                      <ArrowUp className="size-4" />
                    </IconButton>
                    <IconButton label={`Move ${c.name} down`} disabled={i === meta.codes.length - 1} onClick={() => codeCall(() => api.patch(`/api/codes/${c.id}`, { move: 'down' }))}>
                      <ArrowDown className="size-4" />
                    </IconButton>
                  </>
                )}
                <IconButton label={`Edit ${c.name}`} onClick={() => setCodeForm(c)}>
                  <Pencil className="size-4" />
                </IconButton>
              </span>
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-2 px-1 text-sm text-stone-500">OK is the one-tap tick. Every other code counts as an issue. Switching a code off hides it from staff but keeps it in past checks.</p>

      {codeForm && <CodeForm code={codeForm} onClose={() => setCodeForm(null)} onSaved={async () => { setCodeForm(null); await reloadMeta(); toast('Saved'); }} />}
    </div>
  );
}

function CodeForm({ code, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !code.id;
  const isOk = code.code === 'OK';
  const [f, setF] = useState({ ...code });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const letters = f.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      const body = { name: f.name, hint: f.hint, color: f.color, active: f.active };
      if (isNew) await api.post('/api/codes', { ...body, code: letters });
      else await api.patch(`/api/codes/${code.id}`, body);
      await onSaved();
    } catch (err) {
      toast(err.message, 'bad');
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? 'New result code' : `Edit ${code.name}`}
      footer={
        <>
          <Button className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" className="flex-1" busy={busy} disabled={!f.name.trim() || (isNew && !letters)} onClick={save}>
            {isNew ? 'Add code' : 'Save'}
          </Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-end gap-3">
          <span className={cx('grid h-12 min-w-14 shrink-0 place-items-center rounded-full px-3 font-extrabold', CODE_TONES[f.color])}>{isOk ? <Check className="size-5" strokeWidth={3} /> : letters || '?'}</span>
          {isNew ? (
            <Field className="min-w-0 flex-1" label="Code" value={letters} onChange={set('code')} placeholder="EX" hint="1 to 3 letters or numbers. It cannot be changed later." autoCapitalize="characters" autoFocus />
          ) : (
            <p className="pb-2 text-sm text-stone-500">The short code stays fixed so past checks keep their meaning.</p>
          )}
        </div>
        <Field label="Name" value={f.name} onChange={set('name')} maxLength={30} placeholder="Expired" />
        <Field label="Note shown to staff" value={f.hint} onChange={set('hint')} maxLength={80} placeholder="Past its shelf life" />
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-stone-700">Colour</span>
          <div className="flex gap-2" role="radiogroup" aria-label="Colour">
            {Object.entries(CODE_TONES).map(([color, tone]) => (
              <button key={color} type="button" role="radio" aria-checked={f.color === color} aria-label={color} onClick={() => setF((v) => ({ ...v, color }))} className={cx('size-9 rounded-full ring-offset-2 ring-offset-surface', tone, f.color === color && 'ring-2 ring-stone-900')} />
            ))}
          </div>
        </div>
        {!isNew && !isOk && <Toggle label="In use" hint="Off: staff can no longer pick it. Past checks keep it." checked={f.active} onChange={(v) => setF((x) => ({ ...x, active: v }))} />}
      </form>
    </Sheet>
  );
}
