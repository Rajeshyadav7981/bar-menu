import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Camera, Check, ChevronDown, Download, ImagePlus, Loader2, Monitor, Moon, Search, Sun, X } from 'lucide-react';
import { codeInfo, compressImage, onActivity } from './api.js';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

const BUTTON = {
  primary: 'bg-brand text-white hover:bg-brand-strong active:bg-brand-strong shadow-sm',
  dark: 'bg-stone-900 text-stone-50 hover:bg-stone-800 active:bg-stone-700 shadow-sm',
  soft: 'bg-stone-100 text-stone-800 hover:bg-stone-200 active:bg-stone-300',
  outline: 'bg-surface text-stone-800 ring-1 ring-inset ring-stone-300 hover:bg-stone-50 active:bg-stone-100',
  danger: 'bg-surface text-red-700 ring-1 ring-inset ring-red-200 hover:bg-red-50 active:bg-red-100',
  ghost: 'text-stone-600 hover:bg-stone-100 active:bg-stone-200',
};
export function Button({ variant = 'soft', size = 'md', busy, className, children, ...props }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none select-none',
        size === 'lg' ? 'h-13 px-5 text-base' : size === 'sm' ? 'h-9 px-3 text-sm' : 'h-11 px-4 text-[15px]',
        BUTTON[variant],
        className
      )}
    >
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, ...props }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cx('grid size-10 shrink-0 place-items-center rounded-full text-stone-600 hover:bg-stone-100 active:bg-stone-200 disabled:opacity-30', className)}
    >
      {children}
    </button>
  );
}

const TONES = {
  idle: 'bg-stone-100 text-stone-600',
  info: 'bg-sky-50 text-sky-800',
  warn: 'bg-amber-100 text-amber-900',
  good: 'bg-emerald-100 text-emerald-900',
  bad: 'bg-red-100 text-red-800',
};
export const Pill = ({ tone = 'idle', children, className }) => (
  <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap', TONES[tone], className)}>{children}</span>
);

export function Segmented({ value, onChange, options }) {
  return (
    <div className="inline-flex rounded-xl bg-stone-200/70 p-1" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'h-9 min-w-16 rounded-lg px-4 text-sm font-semibold transition-colors',
            value === o.value ? 'bg-raised text-stone-900 shadow-sm' : 'text-stone-600 hover:text-stone-900'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const Progress = ({ value, max, tone = 'bg-emerald-600' }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200" role="progressbar" aria-valuenow={value} aria-valuemax={max}>
    <div className={cx('h-full rounded-full transition-[width] duration-300', tone)} style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
  </div>
);

// Item picture, or a soft coloured tile with the item's initial when there is none yet.
export function Thumb({ image, name, className = 'size-12 rounded-xl text-lg' }) {
  if (image) return <img src={`/uploads/${image}`} alt="" loading="lazy" className={cx('shrink-0 bg-stone-100 object-cover', className)} />;
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return (
    <div
      aria-hidden
      className={cx('grid shrink-0 place-items-center font-bold', className)}
      style={{ background: `hsl(${hash} var(--tile-bg))`, color: `hsl(${hash} var(--tile-ink))` }}
    >
      {name.trim().charAt(0).toUpperCase()}
    </div>
  );
}

export function Sheet({ open, onClose, title, children, footer, wide }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/50 animate-fade" onClick={onClose} />
      <div className={cx('relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-surface shadow-2xl ring-1 ring-stone-200/70 animate-rise sm:rounded-3xl', wide ? 'sm:max-w-xl' : 'sm:max-w-md')}>
        <div className="flex items-center gap-2 px-5 pt-4 pb-2">
          <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
          <IconButton label="Close" onClick={onClose} className="-mr-2">
            <X className="size-5" />
          </IconButton>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="flex gap-2 border-t border-stone-100 px-5 pt-3 pb-safe sm:pb-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Lightbox({ src, onClose }) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [src, onClose]);
  if (!src) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/90 p-4 animate-fade" onClick={onClose} role="dialog" aria-label="Photo">
      <img src={src} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
      <IconButton label="Close" className="absolute top-3 right-3 bg-white/10 text-white hover:bg-white/20">
        <X className="size-5" />
      </IconButton>
    </div>
  );
}

// Opens the camera (or the gallery when `camera` is false), shrinks the picture and hands back a blob.
export function PhotoPicker({ camera = true, maxSide, onPick, children }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const onChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      await onPick(await compressImage(file, maxSide));
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input ref={input} type="file" accept="image/*" capture={camera ? 'environment' : undefined} onChange={onChange} className="hidden" />
      {children(() => input.current?.click(), busy)}
    </>
  );
}

export function PhotoSlot({ photo, onPick, onRemove, onView, label = 'Add photo', camera = true, maxSide, readOnly }) {
  if (photo) {
    return (
      <div className="relative inline-block">
        <button type="button" onClick={() => onView(`/uploads/${photo}`)} aria-label="View photo">
          <img src={`/uploads/${photo}`} alt="" className="size-24 rounded-2xl object-cover ring-1 ring-stone-200" />
        </button>
        {!readOnly && onRemove && (
          <button type="button" onClick={onRemove} aria-label="Remove photo" className="absolute -top-2 -right-2 grid size-7 place-items-center rounded-full bg-stone-900 text-stone-50 shadow">
            <X className="size-4" />
          </button>
        )}
      </div>
    );
  }
  if (readOnly) return null;
  return (
    <PhotoPicker camera={camera} maxSide={maxSide} onPick={onPick}>
      {(open, busy) => (
        <button
          type="button"
          onClick={open}
          disabled={busy}
          className="flex size-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-stone-300 text-xs font-semibold text-stone-600 hover:border-stone-400 hover:bg-stone-50"
        >
          {busy ? <Loader2 className="size-6 animate-spin" /> : camera ? <Camera className="size-6" /> : <ImagePlus className="size-6" />}
          {busy ? 'Uploading' : label}
        </button>
      )}
    </PhotoPicker>
  );
}

export function Field({ label, hint, className, textarea, ...props }) {
  const Tag = textarea ? 'textarea' : 'input';
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-sm font-semibold text-stone-700">{label}</span>
      <Tag
        {...props}
        className={cx(
          'w-full rounded-xl border-0 bg-stone-100 px-3.5 text-base text-stone-900 placeholder:text-stone-400 focus:bg-surface focus:ring-2 focus:ring-emerald-600 focus:outline-none',
          textarea ? 'min-h-24 py-3' : 'h-12'
        )}
      />
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

// `compact` shows only the switch; the label is still read out by screen readers.
export function Toggle({ checked, onChange, label, hint, compact }) {
  return (
    <label className={cx('flex cursor-pointer items-center', compact ? 'py-1' : 'gap-4 py-3')}>
      <span className={compact ? 'sr-only' : 'min-w-0 flex-1'}>
        <span className="block font-semibold">{label}</span>
        {hint && <span className="block text-sm text-stone-500">{hint}</span>}
      </span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative h-7 w-12 shrink-0 rounded-full bg-stone-300 transition-colors peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-600 peer-focus-visible:ring-offset-2 after:absolute after:top-0.5 after:left-0.5 after:size-6 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-5" />
    </label>
  );
}

export const Card = ({ className, ...props }) => <div {...props} className={cx('rounded-2xl bg-surface shadow-xs ring-1 ring-stone-200/80', className)} />;

export const Empty = ({ icon: Icon = Check, title, children }) => (
  <div className="flex flex-col items-center px-6 py-14 text-center">
    <div className="mb-3 grid size-12 place-items-center rounded-full bg-stone-100 text-stone-500">
      <Icon className="size-6" />
    </div>
    <p className="font-semibold">{title}</p>
    {children && <p className="mt-1 max-w-xs text-sm text-stone-500">{children}</p>}
  </div>
);

// ---------- loading ----------
const Bone = ({ className }) => <div className={cx('skeleton rounded-md', className)} />;
const BoneRow = () => (
  <div className="flex items-center gap-3 px-4 py-3">
    <Bone className="size-11 shrink-0 rounded-xl" />
    <div className="min-w-0 flex-1 space-y-2">
      <Bone className="h-3.5 w-2/5" />
      <Bone className="h-3 w-3/5" />
    </div>
    <Bone className="size-8 shrink-0 rounded-full" />
  </div>
);
const BoneList = ({ rows }) => (
  <div className="divide-y divide-stone-100 overflow-hidden rounded-2xl bg-surface ring-1 ring-stone-200">
    {Array.from({ length: rows }, (_, i) => <BoneRow key={i} />)}
  </div>
);

// A grey outline of the page that is about to appear. `shape` matches the page: the Today board,
// a plain list, or a station's check sheet.
export function Loader({ shape = 'list' }) {
  const label = <span className="sr-only" role="status">Loading</span>;
  if (shape === 'board') {
    return (
      <div className="animate-fade space-y-4">
        {label}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl bg-surface p-3 ring-1 ring-stone-200">
              <Bone className="size-10 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-2"><Bone className="h-4 w-10" /><Bone className="h-3 w-16" /></div>
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="space-y-3 rounded-2xl bg-surface p-4 ring-1 ring-stone-200">
              <div className="flex items-center justify-between gap-3"><Bone className="h-4 w-1/2" /><Bone className="h-5 w-20 rounded-full" /></div>
              <Bone className="h-1.5 w-full rounded-full" />
              <Bone className="h-3 w-24" />
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (shape === 'sheet') {
    return (
      <div className="animate-fade mx-auto max-w-2xl space-y-4 px-4 py-4">
        {label}
        <div className="flex items-center gap-3">
          <Bone className="size-9 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2"><Bone className="h-4 w-40" /><Bone className="h-3 w-24" /></div>
          <Bone className="h-5 w-20 rounded-full" />
        </div>
        <Bone className="h-1.5 w-full rounded-full" />
        <div className="flex gap-2"><Bone className="h-8 w-16 rounded-full" /><Bone className="h-8 w-20 rounded-full" /><Bone className="h-8 w-24 rounded-full" /></div>
        <BoneList rows={9} />
      </div>
    );
  }
  return (
    <div className="animate-fade space-y-4">
      {label}
      <BoneList rows={7} />
    </div>
  );
}

// Shown while the app itself is starting: the logo with a moving bar under it.
export const Splash = () => (
  <div className="animate-fade grid min-h-dvh place-items-center" role="status" aria-label="Loading">
    <div className="flex flex-col items-center gap-5">
      <img src="/icon.svg" alt="" className="size-14 rounded-2xl shadow-sm" />
      <div className="h-1 w-28 overflow-hidden rounded-full bg-stone-200">
        <div className="topbar h-full w-1/3 rounded-full bg-brand" />
      </div>
    </div>
  </div>
);

// A thin bar across the top whenever a request takes longer than a blink.
export function TopBar() {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let timer;
    const stop = onActivity((active) => {
      clearTimeout(timer);
      if (active) timer = setTimeout(() => setBusy(true), 180);
      else setBusy(false);
    });
    return () => (clearTimeout(timer), stop());
  }, []);
  if (!busy) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden bg-brand/15">
      <div className="topbar h-full w-1/3 rounded-full bg-brand" />
    </div>
  );
}

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef();
  const show = useCallback((message, tone = 'good') => {
    clearTimeout(timer.current);
    setToast({ message, tone, key: Date.now() });
    timer.current = setTimeout(() => setToast(null), tone === 'bad' ? 4500 : 2200);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4" role="status" aria-live="polite">
          <div key={toast.key} className={cx('max-w-sm rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-lg animate-rise', toast.tone === 'bad' ? 'bg-red-600' : 'bg-neutral-800 ring-1 ring-white/10')}>
            {toast.message}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
}

// Loads data for a page and exposes reload + local patching.
export function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const run = useRef(0);
  const reload = useCallback(async () => {
    const id = ++run.current;
    try {
      const data = await loader();
      if (id === run.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (id === run.current) setState((s) => ({ ...s, error, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  const setData = useCallback((fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), []);
  return { ...state, reload, setData };
}

export const LoadError = ({ error, onRetry }) => (
  <div className="px-6 py-14 text-center">
    <p className="font-semibold">Could not load this page</p>
    <p className="mt-1 text-sm text-stone-500">{error.message}</p>
    <Button className="mt-4" onClick={onRetry}>
      Try again
    </Button>
  </div>
);

// ---------- result codes ----------
export const CODE_TONES = {
  emerald: 'bg-emerald-600 text-white',
  amber: 'bg-amber-400 text-amber-950',
  red: 'bg-red-600 text-white',
  sky: 'bg-sky-600 text-white',
  violet: 'bg-violet-600 text-white',
  stone: 'bg-neutral-500 text-white',
};
export const codeTone = (code) => CODE_TONES[codeInfo(code).color] ?? CODE_TONES.amber;
export const CodeBadge = ({ code, className = 'h-8 min-w-10 text-sm' }) => (
  <span className={cx('grid shrink-0 place-items-center rounded-full px-2 font-extrabold', code ? codeTone(code) : 'bg-stone-100 text-stone-400', className)}>
    {code === 'OK' ? <Check className="size-4" strokeWidth={3} /> : (code ?? '–')}
  </span>
);

// ---------- tags ----------
export const TAG_TONES = {
  red: { chip: 'bg-red-50 text-red-800 ring-red-200', on: 'bg-red-600 text-white ring-red-600', dot: 'bg-red-500' },
  amber: { chip: 'bg-amber-50 text-amber-900 ring-amber-200', on: 'bg-amber-500 text-white ring-amber-500', dot: 'bg-amber-500' },
  emerald: { chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', on: 'bg-emerald-600 text-white ring-emerald-600', dot: 'bg-emerald-500' },
  sky: { chip: 'bg-sky-50 text-sky-800 ring-sky-200', on: 'bg-sky-600 text-white ring-sky-600', dot: 'bg-sky-500' },
  violet: { chip: 'bg-violet-50 text-violet-800 ring-violet-200', on: 'bg-violet-600 text-white ring-violet-600', dot: 'bg-violet-500' },
  stone: { chip: 'bg-stone-100 text-stone-700 ring-stone-200', on: 'bg-stone-700 text-stone-50 ring-stone-700', dot: 'bg-stone-500' },
};
export function TagChip({ tag, on, onClick, small }) {
  const tone = TAG_TONES[tag.color] ?? TAG_TONES.stone;
  const cls = cx('inline-flex items-center gap-1.5 rounded-full font-semibold whitespace-nowrap ring-1 ring-inset', small ? 'px-2 py-0.5 text-xs' : 'h-9 px-3 text-sm', onClick && on ? tone.on : tone.chip);
  if (!onClick) return <span className={cls}>{tag.name}</span>;
  return (
    <button type="button" aria-pressed={!!on} onClick={onClick} className={cx(cls, 'transition-colors')}>
      {on ? <Check className="size-3.5" strokeWidth={3} /> : <span className={cx('size-2 rounded-full', tone.dot)} />}
      {tag.name}
    </button>
  );
}

// ---------- dropdown ----------
// A filter-style dropdown: a popover on wide screens, a bottom sheet on phones.
// `fluid` makes it fill its grid cell on phones and shrink to its content on wider screens.
export function Select({ label, value, onChange, options, anyLabel = 'Any', searchable, icon: Icon, align = 'left', block, fluid }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const root = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !root.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((o) => String(o.value) === String(value ?? ''));
  const list = q ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())) : options;
  const pick = (v) => {
    onChange(v);
    setOpen(false);
    setQ('');
  };
  const row = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[15px] hover:bg-stone-100 sm:py-2 sm:text-sm';

  return (
    <div ref={root} className={cx('relative', block ? 'block' : fluid ? 'block min-w-0 sm:inline-block sm:max-w-full' : 'inline-block max-w-full')}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          'inline-flex h-10 max-w-full items-center gap-2 rounded-xl px-3 text-sm font-semibold ring-1 transition-colors ring-inset',
          block && 'w-full',
          fluid && 'w-full sm:w-auto',
          current ? 'bg-emerald-50 text-emerald-900 ring-emerald-300' : 'bg-surface text-stone-700 ring-stone-300 hover:ring-stone-400'
        )}
      >
        {Icon && <Icon className="size-4 shrink-0 opacity-70" />}
        <span className="min-w-0 flex-1 truncate text-left">{current ? current.label : label}</span>
        <ChevronDown className={cx('size-4 shrink-0 opacity-60 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30 bg-black/50 animate-fade sm:hidden" onClick={() => setOpen(false)} />
          <div
            role="listbox"
            aria-label={label}
            className={cx(
              'fixed inset-x-0 bottom-0 z-40 flex max-h-[70dvh] flex-col rounded-t-3xl bg-surface p-2 pb-safe shadow-2xl ring-1 ring-stone-200 animate-rise',
              'sm:absolute sm:inset-x-auto sm:top-full sm:bottom-auto sm:mt-1.5 sm:max-h-80 sm:w-72 sm:rounded-2xl sm:pb-2 sm:ring-1 sm:ring-stone-200',
              align === 'right' ? 'sm:right-0' : 'sm:left-0'
            )}
          >
            <p className="px-3 pt-2 pb-1 text-xs font-bold tracking-wide text-stone-500 uppercase sm:hidden">{label}</p>
            {searchable && (
              <div className="relative m-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && list[0] && pick(list[0].value)}
                  placeholder="Search"
                  className="h-10 w-full rounded-xl border-0 bg-stone-100 pr-3 pl-9 text-base focus:ring-2 focus:ring-emerald-600 focus:outline-none sm:text-sm"
                />
              </div>
            )}
            <ul className="min-h-0 overflow-y-auto">
              {anyLabel && !q && (
                <li>
                  <button type="button" role="option" aria-selected={!current} onClick={() => pick('')} className={cx(row, 'text-stone-600')}>
                    <span className="flex-1">{anyLabel}</span>
                    {!current && <Check className="size-4 text-emerald-700" strokeWidth={3} />}
                  </button>
                </li>
              )}
              {list.map((o) => (
                <li key={o.value}>
                  <button type="button" role="option" aria-selected={o === current} onClick={() => pick(o.value)} className={cx(row, o === current && 'font-semibold')}>
                    {o.dot && <span className={cx('size-2.5 shrink-0 rounded-full', o.dot)} />}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.hint && <span className="shrink-0 text-xs text-stone-400">{o.hint}</span>}
                    {o === current && <Check className="size-4 shrink-0 text-emerald-700" strokeWidth={3} />}
                  </button>
                </li>
              ))}
              {list.length === 0 && <li className="px-3 py-4 text-center text-sm text-stone-500">Nothing matches</li>}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

// Download menu: `query` is the filter part of the export URL.
export const DownloadMenu = ({ query, align = 'right' }) => (
  <Select
    label="Download"
    icon={Download}
    align={align}
    value=""
    anyLabel={null}
    onChange={(format) => format && window.location.assign(`/api/export?format=${format}&${query}`)}
    options={[
      { value: 'xlsx', label: 'Excel workbook', hint: '.xlsx' },
      { value: 'pdf', label: 'PDF report', hint: '.pdf' },
      { value: 'csv', label: 'CSV', hint: '.csv' },
    ]}
  />
);

// ---------- theme ----------
const THEMES = ['dark', 'light', 'system'];
const THEME_KEY = 'lc-theme';
const THEME_META = { light: { icon: Sun, label: 'Light theme' }, dark: { icon: Moon, label: 'Dark theme' }, system: { icon: Monitor, label: 'Match this device' } };
const prefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && prefersDark());
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f0e0d' : '#fafaf9');
}
const savedTheme = () => {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return THEMES.includes(t) ? t : 'dark';
  } catch {
    return 'dark';
  }
};

// Dark by default. Cycles dark → light → match device; a choice is remembered on this device once made.
export function ThemeButton({ className }) {
  const [theme, setTheme] = useState(savedTheme);
  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);
  const pick = () => {
    const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* private mode: the choice just will not be remembered */
    }
  };
  const { icon: Icon, label } = THEME_META[theme];
  return (
    <IconButton label={`${label} (tap to change)`} className={className} onClick={pick}>
      <Icon className="size-5" />
    </IconButton>
  );
}
