import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarDays, Camera, ChefHat, ClipboardList, ListChecks, MessageSquare, Package, RotateCcw, SearchX, SlidersHorizontal, Tag, User, Undo2 } from 'lucide-react';
import { CODES, STATUS, api, prettyDate, prettyTime, shiftDate } from '../api.js';
import { useSession } from '../App.jsx';
import { Button, Card, CodeBadge, DownloadMenu, Empty, LoadError, Pill, Select, Loader, TAG_TONES, TagChip, Thumb, cx } from '../ui.jsx';

const RANGES = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom dates' },
];
const STATUSES = [
  { value: 'sentback', label: 'Sent back at least once', dot: 'bg-red-500' },
  { value: 'rejected', label: 'Sent back, not fixed yet', dot: 'bg-red-500' },
  { value: 'submitted', label: 'Waiting for review', dot: 'bg-amber-500' },
  { value: 'verified', label: 'Verified', dot: 'bg-emerald-500' },
  { value: 'draft', label: 'Not submitted', dot: 'bg-stone-400' },
];
const PAGE = 60;

export default function History() {
  const { today, meta, isManager } = useSession();
  const [params, setParams] = useSearchParams();
  const f = Object.fromEntries(params);
  const range = f.range || '7d';
  const set = (patch) => {
    const next = { ...f, ...patch };
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    setParams(next, { replace: true });
  };

  const [from, to] = useMemo(() => {
    const t = today.date;
    if (range === 'today') return [t, t];
    if (range === 'yesterday') return [shiftDate(t, -1), shiftDate(t, -1)];
    if (range === '30d') return [shiftDate(t, -29), t];
    if (range === 'custom') return [f.from || shiftDate(t, -6), f.to || t];
    return [shiftDate(t, -6), t];
  }, [range, f.from, f.to, today.date]);

  const query = new URLSearchParams({ from, to, ...Object.fromEntries(['shift', 'station', 'item', 'user', 'tag', 'status', 'codes', 'notes', 'photo'].filter((k) => f[k]).map((k) => [k, f[k]])) }).toString();
  const [state, setState] = useState({ rows: [], total: 0, counts: {}, loading: true, error: null, more: false });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    api.get(`/api/history?${query}&limit=${PAGE}`).then(
      (d) => live && setState({ rows: d.rows, total: d.total, counts: d.counts, loading: false, error: null, more: false }),
      (error) => live && setState((s) => ({ ...s, loading: false, error }))
    );
    return () => {
      live = false;
    };
  }, [query]);
  const loadMore = async () => {
    setState((s) => ({ ...s, more: true }));
    try {
      const d = await api.get(`/api/history?${query}&limit=${PAGE}&offset=${state.rows.length}`);
      setState((s) => ({ ...s, rows: [...s.rows, ...d.rows], more: false }));
    } catch (error) {
      setState((s) => ({ ...s, more: false, error }));
    }
  };

  const ISSUE_CODES = Object.keys(CODES).filter((c) => c !== 'OK');
  const codes = (f.codes || '').split(',').filter(Boolean);
  const issuesOnly = codes.length === ISSUE_CODES.length && ISSUE_CODES.every((c) => codes.includes(c));
    const issueCount = ISSUE_CODES.reduce((n, c) => n + (state.counts[c] || 0), 0);
  const allCount = Object.values(state.counts).reduce((a, b) => a + b, 0);
  const activeFilters = ['shift', 'station', 'item', 'user', 'tag', 'status', 'codes', 'notes', 'photo'].filter((k) => f[k]).length + (range !== '7d' ? 1 : 0);
  const moreFilters = ['shift', 'station', 'item', 'user', 'tag', 'status', 'notes', 'photo'].filter((k) => f[k]).length;
  const [showFilters, setShowFilters] = useState(moreFilters > 0);
  const tagById = Object.fromEntries(meta.tags.map((t) => [t.id, t]));
  const stationName = Object.fromEntries(meta.stations.map((s) => [s.id, s.name]));

  const groups = useMemo(() => {
    const out = [];
    for (const r of state.rows) {
      const last = out[out.length - 1];
      if (last && last.date === r.date) last.rows.push(r);
      else out.push({ date: r.date, rows: [r] });
    }
    return out;
  }, [state.rows]);

  const toggle = (key, Icon, label) => (
    <button
      type="button"
      aria-pressed={f[key] === '1'}
      onClick={() => set({ [key]: f[key] === '1' ? '' : '1' })}
      className={cx('inline-flex h-10 w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold ring-1 transition-colors ring-inset sm:w-auto', f[key] === '1' ? 'bg-emerald-50 text-emerald-900 ring-emerald-300' : 'bg-surface text-stone-700 ring-stone-300 hover:ring-stone-400')}
    >
      <Icon className="size-4 opacity-70" />
      {label}
    </button>
  );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">History</h1>
          <p className="mt-0.5 text-stone-500">
            {from === to ? prettyDate(from) : `${prettyDate(from, { day: 'numeric', month: 'short' })} – ${prettyDate(to, { day: 'numeric', month: 'short' })}`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {activeFilters > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setParams({}, { replace: true })}>
              <RotateCcw className="size-4" />
              Clear
            </Button>
          )}
          {isManager && <DownloadMenu query={query} />}
        </div>
      </div>

      <Card className="mt-4 p-3">
        {/* Phones: dates plus a button that opens the rest. Wider screens: everything in one wrapping row. */}
        <div className="flex gap-2 sm:hidden">
          <div className="min-w-0 flex-1">
            <Select block label="Dates" icon={CalendarDays} value={range} onChange={(v) => set({ range: v === '7d' ? '' : v, from: '', to: '' })} options={RANGES} anyLabel={null} />
          </div>
          <button
            type="button"
            aria-expanded={showFilters}
            onClick={() => setShowFilters((v) => !v)}
            className={cx('inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset', moreFilters ? 'bg-emerald-50 text-emerald-900 ring-emerald-300' : 'bg-surface text-stone-700 ring-stone-300')}
          >
            <SlidersHorizontal className="size-4 opacity-70" />
            Filters
            {moreFilters > 0 && <span className="grid size-5 place-items-center rounded-full bg-emerald-600 text-xs text-white">{moreFilters}</span>}
          </button>
        </div>
        {/* The result filter is the one people use most, so phones always show it. */}
        <div className="mt-2 sm:hidden">
          <Select
            block
            label="Result"
            icon={ListChecks}
            value={issuesOnly ? 'issues' : codes.length === 1 ? codes[0] : ''}
            onChange={(v) => set({ codes: v === 'issues' ? ISSUE_CODES.join(',') : v })}
            anyLabel={`All results · ${allCount}`}
            options={[
              { value: 'issues', label: 'Issues only', hint: String(issueCount), dot: 'bg-amber-500' },
              ...Object.entries(CODES)
                .filter(([code, c]) => c.active || state.counts[code])
                .map(([code, c]) => ({ value: code, label: code === 'OK' ? 'OK' : `${code} · ${c.name}`, hint: String(state.counts[code] || 0), dot: (TAG_TONES[c.color] ?? TAG_TONES.stone).dot })),
            ]}
          />
        </div>
        <div className={cx('grid grid-cols-2 gap-2 sm:flex sm:flex-wrap', showFilters ? 'mt-2 sm:mt-0' : 'hidden sm:flex')}>
          <div className="hidden sm:block">
            <Select label="Dates" icon={CalendarDays} value={range} onChange={(v) => set({ range: v === '7d' ? '' : v, from: '', to: '' })} options={RANGES} anyLabel={null} />
          </div>
          <div className="hidden sm:block">
            <Select
              label="Result"
              icon={ListChecks}
              value={issuesOnly ? 'issues' : codes.length === 1 ? codes[0] : ''}
              onChange={(v) => set({ codes: v === 'issues' ? ISSUE_CODES.join(',') : v })}
              anyLabel={`All results · ${allCount}`}
              options={[
                { value: 'issues', label: 'Issues only', hint: String(issueCount), dot: 'bg-amber-500' },
                ...Object.entries(CODES)
                  .filter(([code, c]) => c.active || state.counts[code])
                  .map(([code, c]) => ({ value: code, label: code === 'OK' ? 'OK' : `${code} · ${c.name}`, hint: String(state.counts[code] || 0), dot: (TAG_TONES[c.color] ?? TAG_TONES.stone).dot })),
              ]}
            />
          </div>
          <Select fluid label="Shift" icon={ClipboardList} value={f.shift} onChange={(v) => set({ shift: v })} options={[{ value: 'AM', label: 'AM shift' }, { value: 'PM', label: 'PM shift' }]} anyLabel="Both shifts" />
          <Select fluid label="Station" icon={ChefHat} value={f.station} onChange={(v) => set({ station: v, item: '' })} options={meta.stations.map((s) => ({ value: s.id, label: s.name }))} anyLabel="All stations" searchable />
          <Select
            fluid
            label="Item"
            icon={Package}
            value={f.item}
            onChange={(v) => set({ item: v })}
            options={meta.items.filter((i) => !f.station || String(i.station_id) === f.station).map((i) => ({ value: i.id, label: i.name, hint: f.station ? '' : stationName[i.station_id]?.slice(0, 14) }))}
            anyLabel="All items"
            searchable
          />
          <Select fluid label="Checked by" icon={User} value={f.user} onChange={(v) => set({ user: v })} options={meta.users.map((u) => ({ value: u.id, label: u.name }))} anyLabel="Anyone" />
          <Select fluid label="Review" icon={Undo2} value={f.status} onChange={(v) => set({ status: v })} options={STATUSES} anyLabel="Any review state" />
          <Select fluid label="Tag" icon={Tag} value={f.tag} onChange={(v) => set({ tag: v })} options={meta.tags.map((t) => ({ value: t.id, label: t.name, dot: (TAG_TONES[t.color] ?? TAG_TONES.stone).dot }))} anyLabel="Any tag" />
          {toggle('notes', MessageSquare, 'Comments')}
          {toggle('photo', Camera, 'Photos')}
        </div>
        {range === 'custom' && (
          <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-stone-600 sm:mt-3">
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && set({ from: e.target.value, to })} aria-label="From date" className="h-10 min-w-0 flex-1 rounded-xl border-0 bg-stone-100 px-3 text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none sm:flex-none" />
            to
            <input type="date" value={to} min={from} max={today.date} onChange={(e) => e.target.value && set({ from, to: e.target.value })} aria-label="To date" className="h-10 min-w-0 flex-1 rounded-xl border-0 bg-stone-100 px-3 text-stone-900 focus:ring-2 focus:ring-emerald-600 focus:outline-none sm:flex-none" />
          </div>
        )}
      </Card>

      {state.loading && !state.rows.length ? (
        <Loader />
      ) : state.error && !state.rows.length ? (
        <LoadError error={state.error} onRetry={() => window.location.reload()} />
      ) : !state.rows.length ? (
        <Card className="mt-4">
          <Empty icon={SearchX} title="Nothing matches these filters">
            Try a wider date range or clear a filter.
          </Empty>
        </Card>
      ) : (
        <div className={cx('transition-opacity', state.loading && 'opacity-50')}>
          <p className="mt-4 px-1 text-sm text-stone-500">
            {state.total} result{state.total === 1 ? '' : 's'}
          </p>
          {groups.map((g) => (
            <section key={g.date} className="mt-3">
              <h2 className="sticky top-14 z-10 -mx-1 bg-stone-50/95 px-2 py-1.5 text-sm font-bold text-stone-600 backdrop-blur">
                {prettyDate(g.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                {g.date === today.date && <span className="ml-2 font-semibold text-emerald-700">Today</span>}
              </h2>
              <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-surface ring-1 ring-stone-200/80">
                {g.rows.map((r) => (
                  <li key={`${r.check_id}-${r.item_id}`}>
                    <Link to={`/check/${r.date}/${r.shift}/${r.station_id}?item=${r.item_id}`} className="flex items-center gap-3 px-3 py-3 hover:bg-stone-50 active:bg-stone-100">
                      <Thumb image={r.image} name={r.item} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{r.item}</span>
                        <span className="block truncate text-sm text-stone-500">
                          {r.shift} · {r.station}
                        </span>
                        <span className="block truncate text-sm text-stone-500">
                          {r.checked_by} · {prettyTime(r.updated_at)}
                          {r.comment && <span className="text-stone-700"> — {r.comment}</span>}
                        </span>
                        {(r.tags.length > 0 || r.sent_back || r.note_count > 0 || r.status !== 'verified') && (
                          <span className="mt-1.5 flex flex-wrap items-center gap-1">
                            {r.tags.map((id) => tagById[id] && <TagChip key={id} tag={tagById[id]} small />)}
                            {r.sent_back && <Pill tone="bad" className="!py-0.5">Sent back</Pill>}
                            {r.status !== 'verified' && !(r.sent_back && r.status === 'rejected') && <Pill tone={STATUS[r.status].tone} className="!py-0.5">{r.status === 'draft' ? 'Not submitted' : STATUS[r.status].label}</Pill>}
                            {r.note_count > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500">
                                <MessageSquare className="size-3.5" />
                                {r.note_count}
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                      {r.photo && <img src={`/uploads/${r.photo}`} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-stone-200" />}
                      <CodeBadge code={r.code} className="h-9 min-w-11 text-sm" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {state.rows.length < state.total && (
            <div className="mt-4 text-center">
              <Button variant="outline" busy={state.more} onClick={loadMore}>
                Show more ({state.total - state.rows.length} left)
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
