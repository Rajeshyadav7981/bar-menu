import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { ClipboardCheck, History as HistoryIcon, LogOut, Package, Settings as SettingsIcon, Users } from 'lucide-react';
import { api, setCodes, setUnauthorizedHandler } from './api.js';
import { IconButton, LoadError, Splash, ThemeButton, TopBar, cx } from './ui.jsx';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import Station from './pages/Station.jsx';
import History from './pages/History.jsx';
import Items from './pages/Items.jsx';
import Team from './pages/Team.jsx';
import Settings from './pages/Settings.jsx';

const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);

const NAV = [
  { to: '/', label: 'Today', icon: ClipboardCheck },
  { to: '/history', label: 'History', icon: HistoryIcon },
  { to: '/items', label: 'Items', icon: Package, manager: true },
  { to: '/team', label: 'Team', icon: Users, manager: true },
  { to: '/settings', label: 'Settings', icon: SettingsIcon, manager: true },
];

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = loading, null = signed out
  const [meta, setMetaState] = useState(null);
  const [metaError, setMetaError] = useState(null);
  const setMeta = useCallback((m) => {
    setCodes(m.codes);
    setMetaState(m);
    setMetaError(null);
  }, []);
  const signedIn = !!session;
  // Codes, tags and filter lists. Keeps the lists already on screen if a later refresh fails.
  const reloadMeta = useCallback(() => api.get('/api/meta').then(setMeta, setMetaError), [setMeta]);
  useEffect(() => {
    if (signedIn) reloadMeta();
    else setMetaState(null);
  }, [signedIn, reloadMeta]);

  useEffect(() => {
    setUnauthorizedHandler(() => setSession(null));
    api.get('/api/me').then(setSession, () => setSession(null));
  }, []);
  useEffect(() => {
    if (session?.settings) document.title = session.settings.venue_name;
  }, [session]);

  if (session === undefined) return <Splash />;
  if (!session) return <Login onLogin={setSession} />;
  if (!meta) return metaError ? <LoadError error={metaError} onRetry={reloadMeta} /> : <Splash />;

  const value = {
    ...session,
    meta,
    reloadMeta,
    isManager: session.user.role === 'manager',
    setSettings: (settings) => setSession((s) => ({ ...s, settings })),
    setUser: (user) => setSession((s) => ({ ...s, user })),
    setToday: (today) => setSession((s) => (s.today.date === today.date ? s : { ...s, today })),
    logout: async () => {
      await api.post('/api/logout').catch(() => {});
      setSession(null);
    },
  };
  const managerOnly = (el) => (value.isManager ? el : <Navigate to="/" replace />);

  return (
    <SessionContext.Provider value={value}>
      <TopBar />
      <Routes>
        <Route path="/check/:date/:shift/:stationId" element={<Station />} />
        <Route element={<Shell />}>
          <Route index element={<Home />} />
          <Route path="history" element={<History />} />
          <Route path="items" element={managerOnly(<Items />)} />
          <Route path="team" element={managerOnly(<Team />)} />
          <Route path="settings" element={managerOnly(<Settings />)} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </SessionContext.Provider>
  );
}

function Shell() {
  const { user, settings, isManager, logout } = useSession();
  const nav = NAV.filter((n) => isManager || !n.manager);
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-stone-50/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
          <img src="/icon.svg" alt="" className="size-8 rounded-lg" />
          <span className="font-display min-w-0 truncate text-[17px] font-bold tracking-tight">{settings.venue_name}</span>
          {(
            <nav className="ml-4 hidden gap-1 md:flex">
              {nav.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.to === '/'}
                  className={({ isActive }) => cx('rounded-lg px-3 py-1.5 text-sm font-semibold', isActive ? 'bg-stone-900 text-stone-50' : 'text-stone-600 hover:bg-stone-200/70')}
                >
                  {n.label}
                </NavLink>
              ))}
            </nav>
          )}
          <span className="ml-auto hidden text-sm text-stone-500 sm:block">{user.name}</span>
          <ThemeButton className="ml-auto sm:ml-0" />
          <IconButton label="Sign out" onClick={logout}>
            <LogOut className="size-5" />
          </IconButton>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pt-5 pb-28 md:pb-10">
        <Outlet />
      </main>
      {(
        <nav style={{ gridTemplateColumns: `repeat(${nav.length}, 1fr)` }} className="fixed inset-x-0 bottom-0 z-20 grid border-t border-stone-200 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === '/'}
              className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2.5 text-xs font-semibold', isActive ? 'text-emerald-700' : 'text-stone-500')}
            >
              <n.icon className="size-6" />
              {n.label}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
