import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, EyeOff, ImagePlus, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { Button, Card, Empty, Field, IconButton, LoadError, PhotoPicker, Pill, Sheet, Loader, Thumb, Toggle, cx, useLoad, useToast } from '../ui.jsx';

const BLANK = { name: '', temp: '', shelf_life: '', utensil: '', quality: '', active: true, image: null };

export default function Items() {
  const toast = useToast();
  const { data: stations, error, loading, reload } = useLoad(() => api.get('/api/stations'), []);
  const [stationId, setStationId] = useState(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // item being edited, or a blank one
  const [stationForm, setStationForm] = useState(null); // { id?, name }

  useEffect(() => {
    if (stations?.length && !stations.some((s) => s.id === stationId)) setStationId(stations[0].id);
  }, [stations, stationId]);

  const station = stations?.find((s) => s.id === stationId);
  const q = query.trim().toLowerCase();
  const results = useMemo(() => {
    if (!stations) return [];
    if (!q) return station?.items ?? [];
    return stations.flatMap((s) => s.items.filter((i) => i.name.toLowerCase().includes(q)).map((i) => ({ ...i, stationName: s.name })));
  }, [stations, station, q]);

  const act = async (fn, message) => {
    try {
      await fn();
      await reload();
      if (message) toast(message);
    } catch (err) {
      toast(err.message, 'bad');
    }
  };

  if (loading && !stations) return <Loader />;
  if (error && !stations) return <LoadError error={error} onRetry={reload} />;
  const withPhoto = stations.reduce((n, s) => n + s.items.filter((i) => i.image).length, 0);
  const total = stations.reduce((n, s) => n + s.items.length, 0);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Items</h1>
          <p className="mt-0.5 text-stone-500">
            {total} items in {stations.length} stations · {withPhoto} with a picture
          </p>
        </div>
        <Button variant="primary" onClick={() => setEditing({ ...BLANK, station_id: stationId })} disabled={!stationId}>
          <Plus className="size-5" />
          Add item
        </Button>
      </div>

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-stone-400" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search all items"
          className="h-12 w-full rounded-xl border-0 bg-surface pr-4 pl-11 text-base ring-1 ring-stone-200 ring-inset placeholder:text-stone-400 focus:ring-2 focus:ring-emerald-600 focus:outline-none"
        />
      </div>

      <div className="mt-4 gap-5 lg:grid lg:grid-cols-[17rem_1fr]">
        {/* Stations: a dropdown on phones, a side list on wide screens */}
        <div className={cx(q && 'hidden lg:block')}>
          <select value={stationId ?? ''} onChange={(e) => setStationId(Number(e.target.value))} aria-label="Station" className="mb-3 h-12 w-full rounded-xl border-0 bg-surface px-3 text-base font-semibold ring-1 ring-stone-200 ring-inset lg:hidden">
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.items.length}){s.active ? '' : ' — hidden'}
              </option>
            ))}
          </select>
          <Card className="hidden overflow-hidden p-1.5 lg:block">
            {stations.map((s) => (
              <button
                key={s.id}
                onClick={() => { setStationId(s.id); setQuery(''); }}
                className={cx('flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold', s.id === stationId && !q ? 'bg-stone-900 text-stone-50' : 'text-stone-700 hover:bg-stone-100', !s.active && 'opacity-50')}
              >
                <span className="min-w-0 flex-1 truncate">{s.name}</span>
                <span className="text-xs font-normal tabular-nums opacity-70">{s.items.length}</span>
              </button>
            ))}
          </Card>
          <div className="mt-2 hidden lg:block">
            <Button variant="ghost" size="sm" onClick={() => setStationForm({ name: '' })}>
              <Plus className="size-4" />
              Add station
            </Button>
          </div>
        </div>

        <div className="min-w-0">
          {!q && station && (
            <div className="mb-3 flex flex-wrap items-center gap-1">
              <h2 className="mr-auto min-w-0 truncate text-lg font-bold">
                {station.name} {!station.active && <Pill className="ml-1 align-middle">Hidden</Pill>}
              </h2>
              <IconButton label="Move station up" onClick={() => act(() => api.patch(`/api/stations/${station.id}`, { move: 'up' }))}>
                <ArrowUp className="size-4.5" />
              </IconButton>
              <IconButton label="Move station down" onClick={() => act(() => api.patch(`/api/stations/${station.id}`, { move: 'down' }))}>
                <ArrowDown className="size-4.5" />
              </IconButton>
              <IconButton label="Rename or hide station" onClick={() => setStationForm({ id: station.id, name: station.name, active: station.active })}>
                <Pencil className="size-4.5" />
              </IconButton>
              <div className="lg:hidden">
                <Button variant="ghost" size="sm" onClick={() => setStationForm({ name: '' })}>
                  <Plus className="size-4" />
                  Station
                </Button>
              </div>
            </div>
          )}
          {q && <p className="mb-3 text-sm text-stone-500">{results.length} found</p>}

          {results.length === 0 ? (
            <Card>
              <Empty icon={q ? Search : Plus} title={q ? 'No item matches' : 'No items yet'}>
                {q ? 'Try a shorter word.' : 'Add the first item for this station.'}
              </Empty>
            </Card>
          ) : (
            <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-surface ring-1 ring-stone-200/80">
              {results.map((it, idx) => (
                <li key={it.id} className={cx('flex items-center gap-1 pr-2', !it.active && 'bg-stone-50')}>
                  <button type="button" onClick={() => setEditing(it)} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 text-left hover:bg-stone-50">
                    <Thumb image={it.image} name={it.name} className={cx('size-12 rounded-xl text-lg', !it.active && 'opacity-50')} />
                    <span className={cx('min-w-0 flex-1', !it.active && 'opacity-60')}>
                      <span className="block truncate font-semibold">{it.name}</span>
                      <span className="block truncate text-sm text-stone-500">{it.stationName ?? ([it.temp, it.shelf_life, it.utensil].filter(Boolean).join(' · ') || it.quality || '—')}</span>
                    </span>
                    {!it.active && (
                      <Pill>
                        <EyeOff className="size-3.5" />
                        Hidden
                      </Pill>
                    )}
                  </button>
                  {!q && (
                    <>
                      <IconButton label={`Move ${it.name} up`} disabled={idx === 0} onClick={() => act(() => api.patch(`/api/items/${it.id}`, { move: 'up' }))}>
                        <ArrowUp className="size-4.5" />
                      </IconButton>
                      <IconButton label={`Move ${it.name} down`} disabled={idx === results.length - 1} onClick={() => act(() => api.patch(`/api/items/${it.id}`, { move: 'down' }))}>
                        <ArrowDown className="size-4.5" />
                      </IconButton>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editing && <ItemForm key={editing.id ?? 'new'} item={editing} stations={stations} onClose={() => setEditing(null)} onSaved={async (msg) => { setEditing(null); await reload(); toast(msg); }} />}
      {stationForm && <StationForm form={stationForm} onClose={() => setStationForm(null)} onSaved={async (id) => { setStationForm(null); await reload(); if (id) setStationId(id); toast('Saved'); }} />}
    </div>
  );
}

function ItemForm({ item, stations, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !item.id;
  const [f, setF] = useState({ ...item });
  const [picture, setPicture] = useState(null); // { blob, url } chosen but not uploaded yet
  const [removePicture, setRemovePicture] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  useEffect(() => () => picture && URL.revokeObjectURL(picture.url), [picture]);

  const preview = picture?.url ?? (!removePicture && f.image ? `/uploads/${f.image}` : null);

  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      const body = { name: f.name, temp: f.temp, shelf_life: f.shelf_life, utensil: f.utensil, quality: f.quality, station_id: Number(f.station_id), active: f.active };
      const id = isNew ? (await api.post('/api/items', body)).id : (await api.patch(`/api/items/${item.id}`, body), item.id);
      if (picture) await api.upload(`/api/items/${id}/image`, picture.blob);
      else if (removePicture && item.image) await api.del(`/api/items/${id}/image`);
      await onSaved(isNew ? 'Item added' : 'Item saved');
    } catch (err) {
      toast(err.message, 'bad');
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      wide
      onClose={onClose}
      title={isNew ? 'New item' : 'Edit item'}
      footer={
        <>
          <Button className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" className="flex-1" busy={busy} disabled={!f.name.trim()} onClick={save}>
            {isNew ? 'Add item' : 'Save'}
          </Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-center gap-4">
          {preview ? <img src={preview} alt="" className="size-28 shrink-0 rounded-2xl object-cover ring-1 ring-stone-200" /> : <Thumb name={f.name || '?'} className="size-28 rounded-2xl text-4xl" />}
          <div className="flex flex-col items-start gap-2">
            <PhotoPicker camera={false} maxSide={800} onPick={(blob) => { setPicture({ blob, url: URL.createObjectURL(blob) }); setRemovePicture(false); }}>
              {(open, working) => (
                <Button variant="outline" size="sm" onClick={open} disabled={working}>
                  {working ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                  {preview ? 'Change picture' : 'Add picture'}
                </Button>
              )}
            </PhotoPicker>
            {preview && (
              <Button variant="ghost" size="sm" onClick={() => { setPicture(null); setRemovePicture(true); }}>
                <Trash2 className="size-4" />
                Remove
              </Button>
            )}
            <p className="text-xs text-stone-500">Shown to staff as the reference for this item.</p>
          </div>
        </div>
        <Field label="Name" value={f.name} onChange={set('name')} required maxLength={120} autoFocus={isNew} />
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-stone-700">Station</span>
          <select value={f.station_id} onChange={set('station_id')} className="h-12 w-full rounded-xl border-0 bg-stone-100 px-3 text-base focus:ring-2 focus:ring-emerald-600 focus:outline-none">
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Temperature" value={f.temp} onChange={set('temp')} placeholder="41°F/5°C" maxLength={60} />
          <Field label="Shelf life" value={f.shelf_life} onChange={set('shelf_life')} placeholder="2 Days" maxLength={60} />
        </div>
        <Field label="Utensil" value={f.utensil} onChange={set('utensil')} placeholder="2oz ladle" maxLength={60} />
        <Field textarea label="Quality identifiers" value={f.quality} onChange={set('quality')} placeholder="What good looks, smells and tastes like" maxLength={600} />
        {!isNew && <Toggle label="Show in daily checks" hint="Turn off to retire an item. Past checks keep it." checked={f.active} onChange={(v) => setF((x) => ({ ...x, active: v }))} />}
      </form>
    </Sheet>
  );
}

function StationForm({ form, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(form.name);
  const [active, setActive] = useState(form.active ?? true);
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      const res = form.id ? await api.patch(`/api/stations/${form.id}`, { name, active }) : await api.post('/api/stations', { name });
      await onSaved(res.id);
    } catch (err) {
      toast(err.message, 'bad');
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={form.id ? 'Edit station' : 'New station'}
      footer={
        <Button variant="primary" className="flex-1" busy={busy} disabled={!name.trim()} onClick={save}>
          Save
        </Button>
      }
    >
      <form onSubmit={save}>
        <Field label="Station name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
        {form.id && <Toggle label="Show in daily checks" hint="Turn off to hide the whole station." checked={active} onChange={setActive} />}
      </form>
    </Sheet>
  );
}
