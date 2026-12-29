import { useState } from 'react';
import { api } from '../api.js';
import { Button, Field, ThemeButton } from '../ui.jsx';

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onLogin(await api.post('/api/login', { username, secret }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="relative grid min-h-dvh place-items-center px-5 py-10">
      <ThemeButton className="absolute top-3 right-3" />
      <form onSubmit={submit} className="w-full max-w-sm">
        <img src="/icon.svg" alt="" className="size-14 rounded-2xl shadow-sm" />
        <h1 className="mt-5 text-3xl font-bold tracking-tight">Line Check</h1>
        <p className="mt-1 text-stone-500">Sign in to start today’s check.</p>
        <div className="mt-7 space-y-4">
          <Field label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" autoFocus required />
          <Field label="PIN or password" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" required />
        </div>
        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-800">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" busy={busy} className="mt-6 w-full">
          Sign in
        </Button>
      </form>
    </div>
  );
}
