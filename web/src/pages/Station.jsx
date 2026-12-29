import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Camera, Check, CheckCheck, ImageIcon, Loader2, MessageSquare, RotateCcw, Send, Tag, Trash2 } from 'lucide-react';
import { CODES, STATUS, api, codeInfo, prettyDate, prettyTime } from '../api.js';
import { useSession } from '../App.jsx';
import { Button, Empty, Field, IconButton, Lightbox, LoadError, PhotoPicker, PhotoSlot, Pill, Progress, Sheet, Loader, TagChip, Thumb, codeTone, cx, useLoad, useToast } from '../ui.jsx';

const EVENT = {
  submitted: { label: 'Submitted', dot: 'bg-amber-400' },
  rejected: { label: 'Sent back', dot: 'bg-red-500' },
  verified: { label: 'Verified', dot: 'bg-emerald-500' },
  reopened: { label: 'Reopened', dot: 'bg-stone-400' },
};
const specs = (it) => [it.temp, it.shelf_life, it.utensil].filter((v) => v && v !== 'N/A').join(' · ');

export default function Station() {
  const { date, shift, stationId } = useParams();
  const { today, settings, isManager, meta, user, reloadMeta } = useSession();
  // Tags may have been added or loaded late; make sure this screen has the current list.
  useEffect(() => {
    reloadMeta();
  }, [reloadMeta]);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const base = `/api/checks/${date}/${shift}/${stationId}`;
  const { data, error, loading, reload, setData } = useLoad(() => api.get(base), [base]);

  const [filter, setFilter] = useState('all');
  const [openId, setOpenId] = useState(() => Number(search.get('item')) || null);
  const [viewer, setViewer] = useState(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [confirmPartial, setConfirmPartial] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');

  const items = data?.items ?? [];
  const editable = !!data && ['draft', 'rejected'].includes(data.status) && date === today.date;
  const done = items.filter((i) => i.code).length;
  const left = items.length - done;
  const flagged = items.filter((i) => i.code && i.code !== 'OK');
  const openItem = items.find((i) => i.id === openId);

  const visible = useMemo(() => {
    const list = filter === 'todo' ? items.filter((i) => !i.code) : filter === 'flagged' ? items.filter((i) => i.code && i.code !== 'OK') : items;
    // When reviewing, problems come first.
    const rank = (i) => (!i.code ? 1 : i.code === 'OK' ? 2 : 0);
    return editable ? list : [...list].sort((a, b) => rank(a) - rank(b));
  }, [items, filter, editable]);

  const patchItem = (id, patch) => setData((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  // Go back to wherever the person came from (board or history); fall back to the board on a fresh load.
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/?date=${date}&shift=${shift}`));

  // Saves right away and puts the old value back if the save fails.
  const saveEntry = async (item, patch) => {
    const next = { code: item.code, comment: item.comment ?? '', ...patch };
    patchItem(item.id, next);
    try {
      await api.put(`${base}/entries/${item.id}`, next);
    } catch (err) {
      patchItem(item.id, { code: item.code, comment: item.comment });
      toast(err.message, 'bad');
    }
  };
  const tick = (item) => {
    if (!item.code) saveEntry(item, { code: 'OK' });
    else if (item.code === 'OK') saveEntry(item, { code: null });
    else setOpenId(item.id);
  };

  const run = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy('');
    }
  };
  const markRest = () =>
    run('rest', async () => {
      setData(await api.post(`${base}/ok-rest`));
      setConfirmAll(false);
      setFilter('all');
    });
  const mustCheckAll = settings.require_all === '1';
  const submit = () =>
    run('submit', async () => {
      setConfirmPartial(false);
      await api.post(`${base}/submit`);
      toast('Station submitted');
      navigate(`/?date=${date}&shift=${shift}`);
    });
  const review = (action, okMessage) =>
    run(action, async () => {
      await api.post(`/api/checks/${data.check_id}/review`, { action, note });
      toast(okMessage);
      if (action === 'reopen') reload();
      else navigate(`/?date=${date}&shift=${shift}`);
    });

  if (loading && !data) return <Loader shape="sheet" />;
  if (error && !data) return <LoadError error={error} onRetry={reload} />;

  const st = STATUS[data.status === 'draft' && done ? 'progress' : data.status];
  const filters = [
    { id: 'all', label: `All ${items.length}` },
    ...(editable ? [{ id: 'todo', label: `To do ${left}` }] : left > 0 ? [{ id: 'todo', label: `Not checked ${left}` }] : []),
    { id: 'flagged', label: `Flagged ${flagged.length}` },
  ];
  const canReview = isManager && data.status === 'submitted';
  // A manager can tag or comment on any item once the station has a check started.
  const canTag = isManager && !!data.check_id;
  const tagById = Object.fromEntries(meta.tags.map((t) => [t.id, t]));

  return (
    <div className="mx-auto min-h-dvh max-w-2xl bg-stone-50">
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-stone-50/95 backdrop-blur">
        <div className="flex items-center gap-1 px-2 pt-2">
          <IconButton label="Back" onClick={goBack}>
            <ArrowLeft className="size-5" />
          </IconButton>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] leading-tight font-bold">{data.station.name}</h1>
            <p className="text-sm text-stone-500">
              {shift} · {prettyDate(date)}
            </p>
          </div>
          <Pill tone={st.tone} className="mr-2">
            {st.label}
          </Pill>
        </div>
        <div className="flex items-center gap-3 px-4 pt-2 pb-3">
          <Progress value={done} max={items.length} />
          <span className="shrink-0 text-sm font-semibold text-stone-600 tabular-nums">
            {done}/{items.length}
          </span>
        </div>
      </header>

      <div className={cx('px-4 pt-4', editable || canReview ? 'pb-32' : 'pb-10')}>
        {data.status === 'rejected' && (
          <div className="mb-4 rounded-2xl bg-red-50 p-4 ring-1 ring-red-200">
            <p className="text-sm font-bold text-red-800">Sent back by {data.verified_by}</p>
            <p className="mt-0.5 text-red-900">{data.manager_note}</p>
          </div>
        )}
        {(data.status === 'submitted' || data.status === 'verified') && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl bg-surface p-4 ring-1 ring-stone-200/80">
            {data.station_photo && (
              <button type="button" onClick={() => setViewer(`/uploads/${data.station_photo}`)} aria-label="View station photo">
                <img src={`/uploads/${data.station_photo}`} alt="" className="size-16 rounded-xl object-cover" />
              </button>
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p>
                Submitted by <b>{data.submitted_by}</b> at {prettyTime(data.submitted_at)}
              </p>
              {data.status === 'verified' && (
                <p className="text-emerald-800">
                  Verified by <b>{data.verified_by}</b> at {prettyTime(data.verified_at)}
                </p>
              )}
              {data.status === 'verified' && data.manager_note && <p className="mt-1 text-stone-600">“{data.manager_note}”</p>}
            </div>
            {isManager && data.status === 'verified' && (
              <Button size="sm" variant="outline" busy={busy === 'reopen'} onClick={() => review('reopen', 'Reopened for review')}>
                <RotateCcw className="size-4" />
                Reopen
              </Button>
            )}
          </div>
        )}

        {canReview && <p className="mb-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">Tap any item to add a tag or a note for the team, then verify or send back.</p>}
        <div className="mb-3 flex items-center gap-1.5 overflow-x-auto">
          {filters.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={cx('h-9 shrink-0 rounded-full px-3 text-sm font-semibold', filter === f.id ? 'bg-stone-900 text-stone-50' : 'bg-surface text-stone-700 ring-1 ring-stone-200 ring-inset')}
            >
              {f.label}
            </button>
          ))}
          {editable && left > 0 && (
            <button onClick={() => setConfirmAll(true)} className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200 ring-inset">
              <CheckCheck className="hidden size-4 sm:block" />
              Rest OK
            </button>
          )}
        </div>

        {visible.length === 0 ? (
          <Empty title={filter === 'todo' ? 'Everything is checked' : filter === 'flagged' ? 'Nothing flagged' : 'No items here'}>
            {filter === 'todo' ? 'Add the station photo and submit.' : filter === 'all' ? 'A manager can add items to this station.' : null}
          </Empty>
        ) : (
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-surface ring-1 ring-stone-200/80">
            {visible.map((it) => (
              <li key={it.id} className="flex items-center gap-1 pr-3">
                <button type="button" onClick={() => setOpenId(it.id)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left active:bg-stone-50">
                  <Thumb image={it.image} name={it.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block leading-snug font-semibold">{it.name}</span>
                    <span className="block truncate text-sm text-stone-500">{specs(it) || it.quality}</span>
                    {it.code && it.code !== 'OK' && (
                      <span className="mt-0.5 block truncate text-sm font-semibold text-amber-800">
                        {codeInfo(it.code).name}
                        {it.comment && <span className="font-normal text-stone-600"> — {it.comment}</span>}
                      </span>
                    )}
                    {it.code === 'OK' && it.comment && <span className="mt-0.5 block truncate text-sm text-stone-600">{it.comment}</span>}
                    {(it.tags.length > 0 || it.notes.length > 0 || canTag) && (
                      <span className="mt-1 flex flex-wrap items-center gap-1">
                        {it.tags.map((id) => tagById[id] && <TagChip key={id} tag={tagById[id]} small />)}
                        {it.notes.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-stone-900 px-2 py-0.5 text-xs font-semibold text-stone-50">
                            <MessageSquare className="size-3" />
                            {it.notes.length}
                          </span>
                        )}
                        {canTag && it.tags.length === 0 && it.notes.length === 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-stone-500 ring-1 ring-stone-300 ring-inset">
                            <Tag className="size-3" />
                            Tag or note
                          </span>
                        )}
                      </span>
                    )}
                  </span>
                  {it.photo && <ImageIcon className="size-4 shrink-0 text-stone-400" aria-label="Has photo" />}
                </button>
                {editable ? (
                  <button
                    type="button"
                    onClick={() => tick(it)}
                    aria-label={it.code ? `${it.name}: ${codeInfo(it.code).name}` : `Mark ${it.name} OK`}
                    aria-pressed={!!it.code}
                    className={cx(
                      'grid size-12 shrink-0 place-items-center rounded-full text-sm font-extrabold transition-colors',
                      it.code ? cx(codeTone(it.code), 'animate-pop') : 'border-2 border-stone-300 text-transparent hover:border-emerald-600 hover:text-emerald-600/40'
                    )}
                  >
                    {it.code && it.code !== 'OK' ? it.code : <Check className="size-6" strokeWidth={3} />}
                  </button>
                ) : (
                  <span className={cx('grid h-8 min-w-10 shrink-0 place-items-center rounded-full px-2 text-sm font-extrabold', it.code ? codeTone(it.code) : 'bg-stone-100 text-stone-400')}>
                    {it.code === 'OK' ? <Check className="size-4" strokeWidth={3} /> : (it.code ?? '–')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        {data.events.length > 0 && (
          <div className="mt-6">
            <h2 className="mb-2 px-1 text-sm font-bold tracking-wide text-stone-500 uppercase">Activity</h2>
            <ol className="space-y-3 rounded-2xl bg-surface p-4 ring-1 ring-stone-200/80">
              {data.events.map((e, i) => (
                <li key={i} className="flex gap-3 text-sm">
                  <span className={cx('mt-1.5 size-2.5 shrink-0 rounded-full', EVENT[e.action].dot)} />
                  <span className="min-w-0 flex-1">
                    <b>{EVENT[e.action].label}</b> by {e.by} <span className="text-stone-500">· {prettyDate(e.at.slice(0, 10), { day: 'numeric', month: 'short' })}, {prettyTime(e.at)}</span>
                    {e.note && <span className="mt-0.5 block text-stone-700">“{e.note}”</span>}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {editable && (
        <BottomBar>
          <PhotoPicker onPick={async (blob) => { const { photo } = await api.upload(`${base}/station-photo`, blob); setData((d) => ({ ...d, station_photo: photo })); toast('Station photo saved'); }}>
            {(open, uploading) => (
              <button type="button" onClick={open} disabled={uploading} className="flex h-13 shrink-0 items-center gap-2 rounded-xl bg-stone-100 pr-4 pl-1.5 text-sm font-semibold text-stone-800 active:bg-stone-200">
                {data.station_photo ? (
                  <img src={`/uploads/${data.station_photo}`} alt="" className="size-10 rounded-lg object-cover" />
                ) : (
                  <span className="grid size-10 place-items-center rounded-lg bg-surface text-stone-600 ring-1 ring-stone-200">{uploading ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}</span>
                )}
                <span className="text-left leading-tight">
                  Station photo
                  <span className={cx('block text-xs font-normal', data.station_photo ? 'text-emerald-700' : 'text-stone-500')}>
                    {data.station_photo ? 'Added · tap to retake' : settings.station_photo === '1' ? 'Needed' : 'Optional'}
                  </span>
                </span>
              </button>
            )}
          </PhotoPicker>
          <Button variant="primary" size="lg" className="min-w-0 flex-1" busy={busy === 'submit'} onClick={left > 0 && !mustCheckAll && done > 0 ? () => setConfirmPartial(true) : submit}>
            {left > 0 ? `Submit · ${left} left` : data.status === 'rejected' ? 'Resubmit' : 'Submit'}
          </Button>
        </BottomBar>
      )}
      {canReview && (
        <BottomBar>
          <Button variant="danger" size="lg" className="flex-1" onClick={() => setRejecting(true)}>
            Send back
          </Button>
          <Button variant="primary" size="lg" className="flex-1" busy={busy === 'verify'} onClick={() => review('verify', 'Verified')}>
            <Check className="size-5" strokeWidth={3} />
            Verify
          </Button>
        </BottomBar>
      )}

      <ItemSheet
        item={openItem}
        checkId={data.check_id}
        tags={meta.tags}
        me={user}
        isManager={isManager}
        onPatch={patchItem}
        editable={editable}
        photoNeeded={settings.photo_on_flag === '1'}
        onClose={() => setOpenId(null)}
        onSave={saveEntry}
        onView={setViewer}
        onPhoto={async (blob) => {
          const { photo } = await api.upload(`${base}/entries/${openItem.id}/photo`, blob);
          patchItem(openItem.id, { photo });
        }}
        onRemovePhoto={async () => {
          try {
            await api.del(`${base}/entries/${openItem.id}/photo`);
            patchItem(openItem.id, { photo: null });
          } catch (err) {
            toast(err.message, 'bad');
          }
        }}
      />

      <Sheet
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title={`Mark ${left} item${left === 1 ? '' : 's'} OK?`}
        footer={
          <>
            <Button className="flex-1" onClick={() => setConfirmAll(false)}>
              Cancel
            </Button>
            <Button variant="primary" className="flex-1" busy={busy === 'rest'} onClick={markRest}>
              Mark OK
            </Button>
          </>
        }
      >
        <p className="text-stone-600">Use this after you have looked at every item. Anything you already flagged stays flagged.</p>
      </Sheet>

      <Sheet
        open={confirmPartial}
        onClose={() => setConfirmPartial(false)}
        title={`Submit with ${left} not checked?`}
        footer={
          <>
            <Button className="flex-1" onClick={() => setConfirmPartial(false)}>
              Keep checking
            </Button>
            <Button variant="primary" className="flex-1" busy={busy === 'submit'} onClick={submit}>
              Submit anyway
            </Button>
          </>
        }
      >
        <p className="text-stone-600">
          {done} of {items.length} items are checked. The manager will see the {left} you skipped as “Not checked”.
        </p>
      </Sheet>

      <Sheet
        open={rejecting}
        onClose={() => setRejecting(false)}
        title="Send back to the team"
        footer={
          <Button variant="dark" className="flex-1" busy={busy === 'reject'} disabled={!note.trim()} onClick={() => review('reject', 'Sent back')}>
            Send back
          </Button>
        }
      >
        <Field textarea label="What needs fixing?" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Restock ranch, retake the station photo" autoFocus maxLength={500} />
      </Sheet>

      <Lightbox src={viewer} onClose={() => setViewer(null)} />
    </div>
  );
}

const BottomBar = ({ children }) => (
  <div className="fixed inset-x-0 bottom-0 z-20 border-t border-stone-200 bg-surface/95 backdrop-blur">
    <div className="mx-auto flex max-w-2xl items-center gap-2 px-4 pt-3 pb-safe">{children}</div>
  </div>
);

function ItemSheet(props) {
  if (!props.item) return null;
  // Keyed by item so the comment box starts fresh for each one.
  return <ItemSheetBody key={props.item.id} {...props} />;
}

// Manager tags and the note thread for one item of this check.
function Review({ item, checkId, tags, me, isManager, onPatch }) {
  const toast = useToast();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = isManager ? tags.filter((t) => t.active || item.tags.includes(t.id)) : tags.filter((t) => item.tags.includes(t.id));

  const toggleTag = async (id) => {
    const before = item.tags;
    const next = before.includes(id) ? before.filter((t) => t !== id) : [...before, id];
    onPatch(item.id, { tags: next });
    try {
      await api.put(`/api/checks/${checkId}/items/${item.id}/tags`, { tag_ids: next });
    } catch (err) {
      onPatch(item.id, { tags: before });
      toast(err.message, 'bad');
    }
  };
  const send = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      const note = await api.post(`/api/checks/${checkId}/items/${item.id}/notes`, { body });
      onPatch(item.id, { notes: [...item.notes, note] });
      setBody('');
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (note) => {
    try {
      await api.del(`/api/notes/${note.id}`);
      onPatch(item.id, { notes: item.notes.filter((n) => n.id !== note.id) });
    } catch (err) {
      toast(err.message, 'bad');
    }
  };

  return (
    <div className="mt-6 border-t border-stone-100 pt-4">
      {shown.length > 0 && (
        <>
          <h3 className="mb-2 text-sm font-bold text-stone-700">Tags</h3>
          <div className="mb-5 flex flex-wrap gap-1.5">
            {shown.map((t) => (
              <TagChip key={t.id} tag={t} on={item.tags.includes(t.id)} onClick={isManager ? () => toggleTag(t.id) : undefined} />
            ))}
          </div>
        </>
      )}
      <h3 className="mb-2 text-sm font-bold text-stone-700">Notes {item.notes.length > 0 && <span className="font-normal text-stone-500">· {item.notes.length}</span>}</h3>
      {item.notes.length > 0 && (
        <ul className="mb-3 space-y-2">
          {item.notes.map((n) => {
            const mine = n.user_id === me.id;
            return (
              <li key={n.id} className={cx('group flex', mine && 'justify-end')}>
                <div className={cx('max-w-[85%] rounded-2xl px-3.5 py-2', mine ? 'rounded-br-md bg-brand text-white' : 'rounded-bl-md bg-stone-100 text-stone-900')}>
                  <p className={cx('text-xs font-semibold', mine ? 'text-white/75' : 'text-stone-500')}>
                    {mine ? 'You' : n.by}
                    {n.role === 'manager' && !mine && ' · Manager'} · {prettyTime(n.at)}
                    {(mine || isManager) && (
                      <button type="button" onClick={() => remove(n)} aria-label="Delete note" className="ml-2 inline-grid align-middle opacity-60 hover:opacity-100">
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </p>
                  <p className="text-[15px] leading-snug break-words whitespace-pre-wrap">{n.body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <form onSubmit={send} className="flex items-center gap-2">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={500}
          placeholder={isManager ? 'Write a note for the team' : 'Reply to the manager'}
          aria-label="New note"
          className="h-11 min-w-0 flex-1 rounded-full border-0 bg-stone-100 px-4 text-base placeholder:text-stone-400 focus:bg-surface focus:ring-2 focus:ring-emerald-600 focus:outline-none"
        />
        <button type="submit" disabled={busy || !body.trim()} aria-label="Send note" className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white shadow-sm transition-colors hover:bg-brand-strong disabled:bg-stone-200 disabled:text-stone-400">
          {busy ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
        </button>
      </form>
    </div>
  );
}

function ItemSheetBody({ item, checkId, tags, me, isManager, onPatch, editable, photoNeeded, onClose, onSave, onPhoto, onRemovePhoto, onView }) {
  const [comment, setComment] = useState(item.comment ?? '');
  const isFlag = item.code && item.code !== 'OK';
  const saveComment = () => comment.trim() !== (item.comment ?? '') && onSave(item, { comment: comment.trim() });
  const close = () => {
    if (editable) saveComment();
    onClose();
  };
  const review = checkId && (isManager || !editable || item.notes.length > 0 || item.tags.length > 0) ? <Review {...{ item, checkId, tags, me, isManager, onPatch }} /> : null;
  // Staff fixing a sent-back item should see the manager's notes before anything else.
  const notesFirst = editable && !isManager && (item.notes.length > 0 || item.tags.length > 0);
  const facts = [
    ['Temp', item.temp],
    ['Shelf life', item.shelf_life],
    ['Utensil', item.utensil],
  ].filter(([, v]) => v);

  return (
    <Sheet
      open
      wide
      onClose={close}
      title={item.name}
      footer={
        editable && (
          <Button variant="dark" className="flex-1" onClick={close}>
            Done
          </Button>
        )
      }
    >
      <div className="flex gap-4">
        {item.image ? (
          <button type="button" onClick={() => onView(`/uploads/${item.image}`)} aria-label="View item picture" className="shrink-0">
            <Thumb image={item.image} name={item.name} className="size-28 rounded-2xl" />
          </button>
        ) : (
          <Thumb name={item.name} className="size-20 rounded-2xl text-3xl" />
        )}
        <dl className="min-w-0 flex-1 space-y-1 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="w-20 shrink-0 text-stone-500">{k}</dt>
              <dd className="font-semibold">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      {item.quality && <p className="mt-4 rounded-xl bg-stone-50 px-3.5 py-3 text-[15px] leading-relaxed text-stone-700">{item.quality}</p>}
      {notesFirst && review}

      {editable ? (
        <>
          <div className="mt-5 grid grid-cols-2 gap-2">
            {Object.entries(CODES).filter(([code, c]) => c.active || item.code === code).map(([code, c]) => {
              const on = item.code === code;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSave(item, { code: on ? null : code, comment: comment.trim() })}
                  className={cx('flex h-14 items-center gap-3 rounded-xl px-3 text-left transition-colors', on ? 'bg-stone-900 text-stone-50' : 'bg-stone-100 text-stone-800 hover:bg-stone-200')}
                >
                  <span className={cx('grid size-9 shrink-0 place-items-center rounded-full text-sm font-extrabold', codeTone(code))}>{code === 'OK' ? <Check className="size-5" strokeWidth={3} /> : code}</span>
                  <span className="min-w-0 leading-tight">
                    <span className="block truncate text-sm font-semibold">{c.name}</span>
                    <span className={cx('block truncate text-xs', on ? 'text-stone-300' : 'text-stone-500')}>{c.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-5 flex items-start gap-4">
            <div>
              <PhotoSlot photo={item.photo} onPick={onPhoto} onRemove={onRemovePhoto} onView={onView} />
              {isFlag && photoNeeded && !item.photo && <p className="mt-1 text-center text-xs font-semibold text-amber-700">Photo needed</p>}
            </div>
            <Field textarea className="min-w-0 flex-1" label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} onBlur={saveComment} placeholder="Optional" maxLength={500} />
          </div>
        </>
      ) : (
        <div className="mt-5 space-y-3">
          <div className="flex items-center gap-3">
            <span className={cx('grid h-9 min-w-11 place-items-center rounded-full px-2 text-sm font-extrabold', item.code ? codeTone(item.code) : 'bg-stone-100 text-stone-400')}>
              {item.code === 'OK' ? <Check className="size-5" strokeWidth={3} /> : (item.code ?? '–')}
            </span>
            <div className="text-sm">
              <p className="font-semibold">{item.code ? codeInfo(item.code).name : 'Not checked'}</p>
              {item.updated_by && (
                <p className="text-stone-500">
                  {item.updated_by} · {prettyTime(item.updated_at)}
                </p>
              )}
            </div>
          </div>
          {item.comment && (
            <p className="flex gap-2 text-[15px] text-stone-700">
              <MessageSquare className="mt-0.5 size-4 shrink-0 text-stone-400" />
              {item.comment}
            </p>
          )}
          <PhotoSlot photo={item.photo} onView={onView} readOnly />
        </div>
      )}
      {!notesFirst && review}
    </Sheet>
  );
}
