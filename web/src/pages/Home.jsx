import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BadgeCheck, ChevronLeft, ChevronRight, CircleDashed, Flag, Hourglass } from 'lucide-react';
import { api, prettyDate, shiftDate, statusOf } from '../api.js';
import { useSession } from '../App.jsx';
import { Button, Card, DownloadMenu, IconButton, LoadError, Pill, Progress, Segmented, Loader, cx, useLoad } from '../ui.jsx';

export default function Home() {
  const { user, today, isManager, setToday } = useSession();
  const [params, setParams] = useSearchParams();
  const date = (isManager && params.get('date')) || today.date;
  const shift = params.get('shift') || today.shift;
  const set = (patch) => setParams({ date, shift, ...patch }, { replace: true });

  const { data, error, loading, reload } = useLoad(() => api.get(`/api/board?date=${date}`), [date]);
  useEffect(() => {
    if (data) setToday(data.today);
  }, [data, setToday]);
  // Phones sit idle between checks; refresh when the app comes back to the front.
  useEffect(() => {
    const onShow = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [reload]);

  const [only, setOnly] = useState(''); // which stat tile is filtering the list
  const stations = data?.stations ?? [];
  const FILTERS = {
    review: (c) => c.status === 'submitted',
    verified: (c) => c.status === 'verified',
    open: (c) => c.status === 'draft' || c.status === 'rejected',
    flagged: (c) => c.flagged > 0,
  };
  const shown = only ? stations.filter((s) => FILTERS[only](s[shift])) : stations;
  const tile = (id) => ({ on: only === id, onClick: () => setOnly(only === id ? '' : id) });
  const cells = stations.map((s) => s[shift]);
  const count = (status) => cells.filter((c) => c.status === status).length;
  const sent = count('submitted') + count('verified');
  const flagged = cells.reduce((n, c) => n + c.flagged, 0);
  const hour = new Date().getHours();
  const isToday = date === today.date;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">
            {isManager ? (isToday ? 'Today’s line check' : 'Line check') : `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}`}
          </h1>
          {isManager ? (
            <div className="mt-1 -ml-2.5 flex items-center">
              <IconButton label="Previous day" onClick={() => set({ date: shiftDate(date, -1) })}>
                <ChevronLeft className="size-5" />
              </IconButton>
              <label className="relative cursor-pointer rounded-lg px-1 py-1 font-semibold text-stone-700 hover:bg-stone-200/60">
                {prettyDate(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                <input
                  type="date"
                  value={date}
                  max={today.date}
                  onChange={(e) => e.target.value && set({ date: e.target.value })}
                  onClick={(e) => e.target.showPicker?.()}
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label="Choose date"
                />
              </label>
              <IconButton label="Next day" disabled={isToday} onClick={() => set({ date: shiftDate(date, 1) })}>
                <ChevronRight className="size-5" />
              </IconButton>
              {!isToday && (
                <Button size="sm" variant="ghost" onClick={() => set({ date: today.date })}>
                  Today
                </Button>
              )}
            </div>
          ) : (
            <p className="mt-0.5 text-stone-500">{prettyDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Segmented value={shift} onChange={(v) => set({ shift: v })} options={[{ value: 'AM', label: 'AM' }, { value: 'PM', label: 'PM' }]} />
          {isManager && <DownloadMenu query={`date=${date}`} />}
        </div>
      </div>

      {loading && !data ? (
        <Loader shape="board" />
      ) : error && !data ? (
        <LoadError error={error} onRetry={reload} />
      ) : (
        <>
          {isManager ? (
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat {...tile('review')} icon={Hourglass} color="bg-amber-100 text-amber-800" label="To review" value={count('submitted')} />
              <Stat {...tile('verified')} icon={BadgeCheck} color="bg-emerald-100 text-emerald-800" label="Verified" value={`${count('verified')}/${stations.length}`} />
              <Stat {...tile('open')} icon={CircleDashed} color="bg-stone-100 text-stone-700" label="Still open" value={count('draft') + count('rejected')} />
              <Stat {...tile('flagged')} icon={Flag} color="bg-red-100 text-red-700" label="Flagged" value={flagged} />
            </div>
          ) : (
            <Card className="mt-5 p-4">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="font-semibold">{shift} shift</span>
                <span className="text-sm text-stone-500">
                  {sent} of {stations.length} stations submitted
                </span>
              </div>
              <Progress value={sent} max={stations.length} />
            </Card>
          )}

          <ul className="mt-4 grid gap-3 md:grid-cols-2">
            {shown.map((s) => (
              <li key={s.id}>
                <StationCard station={s} cell={s[shift]} to={`/check/${date}/${shift}/${s.id}`} />
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p className="py-10 text-center text-stone-500">No stations in this group.</p>}
        </>
      )}
    </div>
  );
}

const Stat = ({ label, value, icon: Icon, color, on, onClick }) => (
  <button type="button" aria-pressed={on} onClick={onClick} className={cx('flex items-center gap-3 rounded-2xl bg-surface px-3.5 py-3 text-left transition-shadow hover:shadow-md', on ? 'ring-2 ring-stone-900' : 'ring-1 ring-stone-200/80')}>
    <span className={cx('grid size-10 shrink-0 place-items-center rounded-xl', color)}>
      <Icon className="size-5" />
    </span>
    <span className="min-w-0">
      <span className="block text-xl leading-tight font-bold tabular-nums">{value}</span>
      <span className="block truncate text-sm text-stone-500">{label}</span>
    </span>
  </button>
);

function StationCard({ station, cell, to }) {
  const st = statusOf(cell);
  const closed = cell.status === 'submitted' || cell.status === 'verified';
  return (
    <Link to={to} className="group block rounded-2xl bg-surface p-4 ring-1 ring-stone-200/80 transition-shadow hover:shadow-md active:bg-stone-50">
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 leading-snug font-semibold">{station.name}</h2>
        <Pill tone={st.tone}>{st.label}</Pill>
      </div>
      <div className="mt-3">
        <Progress value={cell.done} max={cell.total} tone={closed ? 'bg-emerald-600' : cell.status === 'rejected' ? 'bg-red-500' : 'bg-stone-800'} />
      </div>
      <div className="mt-2 flex items-center gap-3 text-sm text-stone-500">
        <span className="tabular-nums">
          {cell.done} of {cell.total} checked
        </span>
        {cell.flagged > 0 && (
          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
            <Flag className="size-3.5" />
            {cell.flagged} flagged
          </span>
        )}
        <ChevronRight className="ml-auto size-5 text-stone-300 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}
