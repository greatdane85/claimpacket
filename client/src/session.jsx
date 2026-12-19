import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';

const STORAGE_KEY = 'claimpacket.session';

export const ROLE_ACTORS = {
  contractor: 'Alex Ruiz (demo)',
  homeowner: 'Homeowner (demo)',
  public_adjuster: 'Jordan Ellis (demo)',
  appraiser: 'Sam Okonkwo (demo)',
  attorney: 'Riley Chen (demo)',
};

const SessionContext = createContext(null);
const MetaContext = createContext(null);
const RouteContext = createContext(null);

function readHostIdentity() {
  if (typeof window === 'undefined') return null;
  const host = window.__GROK_APP_IDENTITY__;
  if (!host || typeof host !== 'object') return null;
  const name = typeof host.name === 'string' ? host.name : '';
  const email = typeof host.email === 'string' ? host.email : '';
  if (!name && !email) return null;
  return { name, email };
}

function loadSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.role && ROLE_ACTORS[saved.role]) {
      return { role: saved.role, actor: String(saved.actor || ROLE_ACTORS[saved.role]).slice(0, 80) };
    }
  } catch {
    /* use the default demo session */
  }
  return { role: 'contractor', actor: ROLE_ACTORS.contractor };
}

function writeCookies(session) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `cp_role=${encodeURIComponent(session.role)}; Path=/; SameSite=Lax${secure}`;
  document.cookie = `cp_actor=${encodeURIComponent(session.actor || '')}; Path=/; SameSite=Lax${secure}`;
}

export function SessionProvider({ children }) {
  const [session, setSession] = useState(loadSession);
  const identity = useMemo(() => readHostIdentity(), []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    writeCookies(session);
  }, [session]);

  const value = useMemo(
    () => ({
      session,
      identity,
      setRole(role) {
        setSession({ role, actor: ROLE_ACTORS[role] || role });
      },
      setActor(actor) {
        setSession((current) => ({ ...current, actor: actor.slice(0, 80) }));
      },
    }),
    [session, identity]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  return useContext(SessionContext);
}

export function MetaProvider({ children }) {
  const { session } = useSession();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    api('/api/meta', { session }).then(
      (data) => {
        if (live) setMeta(data);
      },
      (err) => {
        if (live) setError(err.message);
      }
    );
    return () => {
      live = false;
    };
  }, [session.role]);

  if (error) {
    return (
      <p className="boot-error" role="alert">
        ClaimPacket could not load. {error}
      </p>
    );
  }
  if (!meta) {
    return (
      <p className="boot" role="status">
        Opening ClaimPacket…
      </p>
    );
  }
  return <MetaContext.Provider value={meta}>{children}</MetaContext.Provider>;
}

export function useMeta() {
  return useContext(MetaContext);
}

export function RouteProvider({ children }) {
  const [path, setPath] = useState(() => window.location.pathname || '/');

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const value = useMemo(
    () => ({
      path,
      go(next) {
        const url = next.startsWith('/') ? next : `/${next}`;
        window.history.pushState({}, '', url);
        setPath(window.location.pathname || '/');
        window.scrollTo(0, 0);
      },
    }),
    [path]
  );

  return <RouteContext.Provider value={value}>{children}</RouteContext.Provider>;
}

export function useRoute() {
  return useContext(RouteContext);
}

export function matchRoute(path) {
  if (path === '/' || path === '') return { name: 'home' };
  if (path === '/bridge') return { name: 'bridge' };
  if (path === '/packets/new') return { name: 'new' };
  let match = path.match(/^\/packets\/([^/]+)\/print\/?$/);
  if (match) return { name: 'print', id: decodeURIComponent(match[1]) };
  match = path.match(/^\/packets\/([^/]+)\/?$/);
  if (match) return { name: 'packet', id: decodeURIComponent(match[1]) };
  match = path.match(/^\/h\/([^/]+)\/report\/?$/);
  if (match) return { name: 'packet', id: decodeURIComponent(match[1]), homeowner: true, report: true };
  match = path.match(/^\/h\/([^/]+)\/?$/);
  if (match) return { name: 'packet', id: decodeURIComponent(match[1]), homeowner: true };
  return { name: 'missing' };
}
