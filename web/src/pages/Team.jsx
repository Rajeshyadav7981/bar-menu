import { useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api.js';
import { useSession } from '../App.jsx';
import { Button, Field, LoadError, Pill, Segmented, Sheet, Loader, Toggle, cx, useLoad, useToast } from '../ui.jsx';

export default function Team() {
  const { user: me, setUser, reloadMeta } = useSession();
  const toast = useToast();
  const { data: users, error, loading, reload } = useLoad(() => api.get('/api/users'), []);
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [editing, setEditing] = useState(null);

  if (loading && !users) return <Loader />;
  if (error && !users) return <LoadError error={error} onRetry={reload} />;

  const setActive = async (u, active) => {
    try {
      await api.patch(`/api/users/${u.id}`, { active });
      await reload();
    } catch (err) {
      toast(err.message, 'bad');
    }
  };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Team</h1>
          <p className="mt-0.5 text-stone-500">Who can sign in.</p>
        </div>
        <Button variant="primary" onClick={() => setAdding(true)}>
          <Plus className="size-5" />
          Add person
        </Button>
      </div>

      <ul className="mt-4 divide-y divide-stone-100 overflow-hidden rounded-2xl bg-surface ring-1 ring-stone-200/80">
        {users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
            <div className={cx('min-w-0 flex-1', !u.active && 'opacity-50')}>
              <p className="truncate font-semibold">
                {u.name} {u.id === me.id && <span className="font-normal text-stone-500">(you)</span>}
              </p>
              <p className="truncate text-sm text-stone-500">{u.username}</p>
            </div>
            <Pill tone={u.role === 'manager' ? 'good' : 'idle'}>{u.role === 'manager' ? 'Manager' : 'Staff'}</Pill>
            <Button size="sm" variant="ghost" aria-label={`Edit ${u.name}`} onClick={() => setEditing(u)}>
              <Pencil className="size-4" />
              <span className="hidden sm:inline">Edit</span>
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResetting(u)}>
              <KeyRound className="size-4" />
              <span className="hidden sm:inline">{u.role === 'manager' ? 'Password' : 'PIN'}</span>
            </Button>
            <Toggle compact label={`${u.name} can sign in`} checked={u.active} onChange={(v) => setActive(u, v)} />
            {u.id !== me.id && (
              <button type="button" aria-label={`Remove ${u.name}`} title="Remove" onClick={() => setRemoving(u)} className="grid size-9 shrink-0 place-items-center rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-700">
                <Trash2 className="size-4.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 px-1 text-sm text-stone-500">Switch a person off to stop them signing in for now, or remove them for good with the bin. Their past checks stay either way.</p>

      {adding && <AddPerson onClose={() => setAdding(false)} onSaved={async () => { setAdding(false); await reload(); toast('Person added'); }} />}
      {editing && (
        <EditPerson
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={async (saved) => {
            setEditing(null);
            if (saved.id === me.id) setUser(saved);
            await Promise.all([reload(), reloadMeta()]);
            toast('Saved');
          }}
        />
      )}
      {removing && <RemovePerson user={removing} onClose={() => setRemoving(null)} onDone={async () => { setRemoving(null); await reload(); toast('Person removed'); }} />}
      {resetting && <ResetSecret user={resetting} onClose={() => setResetting(null)} onSaved={() => { setResetting(null); toast('Saved'); }} />}
    </div>
  );
}

const secretProps = (role) =>
  role === 'manager'
    ? { label: 'Password', hint: 'At least 8 characters.', type: 'text' }
    : { label: 'PIN', hint: '4 to 8 digits.', type: 'text', inputMode: 'numeric', pattern: '[0-9]*' };

function AddPerson({ onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ name: '', username: '', role: 'staff', secret: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/users', f);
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
      title="Add person"
      footer={
        <Button variant="primary" className="flex-1" busy={busy} disabled={!f.name.trim() || !f.username.trim() || !f.secret} onClick={save}>
          Add
        </Button>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <Segmented value={f.role} onChange={(role) => setF((v) => ({ ...v, role, secret: '' }))} options={[{ value: 'staff', label: 'Staff' }, { value: 'manager', label: 'Manager' }]} />
        <Field label="Full name" value={f.name} onChange={set('name')} maxLength={60} autoFocus />
        <Field label="Username" value={f.username} onChange={set('username')} autoCapitalize="none" autoCorrect="off" maxLength={40} hint="What they type to sign in, e.g. ravi" />
        <Field {...secretProps(f.role)} value={f.secret} onChange={set('secret')} autoComplete="off" />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function EditPerson({ user, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ name: user.name, username: user.username });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
  const changed = f.name.trim() !== user.name || f.username.trim().toLowerCase() !== user.username;
  const save = async (e) => {
    e?.preventDefault();
    if (!changed) return onClose();
    setBusy(true);
    try {
      const res = await api.patch(`/api/users/${user.id}`, f);
      await onSaved(res.user);
    } catch (err) {
      toast(err.message, 'bad');
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Edit ${user.name}`}
      footer={
        <Button variant="primary" className="flex-1" busy={busy} disabled={!f.name.trim() || !f.username.trim() || !changed} onClick={save}>
          Save
        </Button>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <Field label="Full name" value={f.name} onChange={set('name')} maxLength={60} autoFocus hint="Shown on checks and in History." />
        <Field label="Username" value={f.username} onChange={set('username')} autoCapitalize="none" autoCorrect="off" maxLength={40} hint="What they type to sign in. Tell them if you change it." />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function RemovePerson({ user, onClose, onDone }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    try {
      await api.del(`/api/users/${user.id}`);
      await onDone();
    } catch (err) {
      toast(err.message, 'bad');
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Remove ${user.name}?`}
      footer={
        <>
          <Button className="flex-1" onClick={onClose}>Cancel</Button>
          <Button variant="danger" className="flex-1" busy={busy} onClick={remove}>
            <Trash2 className="size-4" />
            Remove
          </Button>
        </>
      }
    >
      <p className="text-stone-600">
        <span className="font-semibold text-stone-900">{user.name}</span> ({user.username}) will no longer be able to sign in and will disappear from this list.
        This cannot be undone. Checks they already did stay in History under their name.
      </p>
    </Sheet>
  );
}

function ResetSecret({ user, onClose, onSaved }) {
  const toast = useToast();
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e?.preventDefault();
    setBusy(true);
    try {
      await api.patch(`/api/users/${user.id}`, { secret });
      onSaved();
    } catch (err) {
      toast(err.message, 'bad');
      setBusy(false);
    }
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={`New ${user.role === 'manager' ? 'password' : 'PIN'} for ${user.name}`}
      footer={
        <Button variant="primary" className="flex-1" busy={busy} disabled={!secret} onClick={save}>
          Save
        </Button>
      }
    >
      <form onSubmit={save}>
        <Field {...secretProps(user.role)} value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" autoFocus />
      </form>
    </Sheet>
  );
}
