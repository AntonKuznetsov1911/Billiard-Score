import React, { useEffect, useState, useMemo, useRef } from 'react';
import BilliardsTracker from './BilliardsTracker.jsx';
import { getSession, onAuthChange, getMyClub } from './clubSync.js';
import { workspaceId, workspaceStorage, preserveLegacyClub, restoreLegacyClub } from './workspaceStorage.js';
import { blockedClubs, clubSafetyStorage } from './clubSafety.js';

export default function AccountWorkspace() {
  const [session, setSession] = useState(undefined);
  const [club, setClub] = useState(null);
  const [selectedClub, setSelectedClub] = useState(null);
  const [error, setError] = useState('');
  const [offlineProfile, setOfflineProfile] = useState(false);
  const fallbackRef = useRef(false);
  const explicitSignOut = useRef(false);
  const screenRef = useRef(false);
  const previousUser = useRef(undefined);
  useEffect(() => {
    let alive = true;
    try { preserveLegacyClub(window.localStorage); } catch { setError('Не удалось сохранить данные прежней версии. Освободите место и перезапустите приложение.'); return; }
    let revision = 0;
    let pending = false;
    let retry;
    const localCopy = () => {
      if (!alive || explicitSignOut.current || previousUser.current === null) return;
      try {
        const identity = JSON.parse(window.localStorage.getItem('billiards-last-account') || 'null');
        if (identity && typeof identity.id === 'string' && identity.id && typeof identity.email === 'string'
          && (previousUser.current === undefined || previousUser.current === identity.id)) {
          setOfflineProfile(true);
          previousUser.current = identity.id;
          setSession({ user: identity });
          return;
        }
      } catch { /* No readable local account. */ }
      setSession(current => current === undefined ? null : current);
      setOfflineProfile(true);
    };
    const apply = next => {
      clearTimeout(retry);
      const id = next?.user?.id ?? null;
      if (previousUser.current !== undefined && previousUser.current !== id) screenRef.current = true;
      previousUser.current = id;
      explicitSignOut.current = false;
      setOfflineProfile(false);
      try {
        if (next) window.localStorage.setItem('billiards-last-account', JSON.stringify({ id, email: next.user.email || '' }));
        else window.localStorage.removeItem('billiards-last-account');
      } catch { /* Account data is persisted separately and errors are reported there. */ }
      setSession(next);
    };
    const recheck = async () => {
      if (!alive || pending) return;
      pending = true;
      const before = revision;
      try {
        const next = await getSession();
        if (alive && before === revision && !explicitSignOut.current) apply(next);
      } catch {
        if (alive && before === revision) {
          localCopy();
          clearTimeout(retry);
          retry = setTimeout(recheck, 10000);
        }
      } finally { pending = false; }
    };
    const off = onAuthChange((event, next) => {
      // The SDK emits INITIAL_SESSION(null) for both an empty session and a
      // failed refresh. Only the explicit read can distinguish them.
      if (!alive || (event === 'INITIAL_SESSION' && !next)) return;
      revision++;
      apply(next);
    });
    recheck();
    const fallbackTimer = setTimeout(() => { if (pending && revision === 0) localCopy(); }, 2000);
    window.addEventListener('online', recheck);
    return () => { alive = false; off(); clearTimeout(fallbackTimer); clearTimeout(retry); window.removeEventListener('online', recheck); };
  }, []);
  const userId = session?.user?.id;
  const retryMembership = useRef(null);
  const liveSession = useRef(false);
  liveSession.current = !!session && !offlineProfile;
  useEffect(() => {
    let alive = true;
    setClub(null); setSelectedClub(null);
    if (!userId) return () => { alive = false; };
    const preferences = workspaceStorage(window.localStorage, workspaceId(userId));
    try {
      const cached = JSON.parse(preferences.getItem('billiards-known-club') || 'null');
      if (cached && typeof cached.id === 'string' && typeof cached.name === 'string') {
        setClub({ owner: userId, value: cached });
        if (preferences.getItem('billiards-active-club') === cached.id && !blockedClubs(clubSafetyStorage, userId).some(item => item.id === cached.id)) {
          setSelectedClub({ owner: userId, club: cached });
        }
      }
    } catch { /* Cloud membership will recover an unavailable local preference. */ }
    const load = () => {
      if (!liveSession.current) return;
      getMyClub().then(value => {
        if (!alive || !liveSession.current || !value) return;
        restoreLegacyClub(window.localStorage, userId, value.id);
        setClub({ owner: userId, value });
        preferences.setItem('billiards-known-club', JSON.stringify(value));
      }).catch(() => {});
    };
    retryMembership.current = load;
    window.addEventListener('online', load);
    window.addEventListener('focus', load);
    return () => { alive = false; retryMembership.current = null; window.removeEventListener('online', load); window.removeEventListener('focus', load); };
  }, [userId]);
  useEffect(() => {
    if (!userId || offlineProfile) return;
    // Re-run the existing guarded membership lookup when local-only mode ends.
    retryMembership.current?.();
  }, [userId, offlineProfile]);
  const activeClub = selectedClub && selectedClub.owner === userId ? selectedClub.club : null;
  const id = workspaceId(userId, activeClub?.id);
  const storage = useMemo(() => workspaceStorage(window.localStorage, id), [id]);
  if (error) return <main className="privacy-welcome"><p role="alert">{error}</p></main>;
  if (session === undefined) return <main className="privacy-welcome"><p role="status">Открываем приложение…</p></main>;
  const workspace = {
    id, storage, session, club: activeClub, initialAccount: screenRef.current, offlineProfile,
    beforeSignOut: () => { explicitSignOut.current = true; },
    signOutFailed: () => { explicitSignOut.current = false; },
    availableClub: club && club.owner === userId ? club.value : null,
    selectClub: value => {
      if (value && blockedClubs(clubSafetyStorage, userId).some(item => item.id === value.id)) {
        window.alert('Этот клуб заблокирован на устройстве. Сначала снимите блокировку.'); return;
      }
      try {
        const preferences = workspaceStorage(window.localStorage, workspaceId(userId));
        if (value) {
          preferences.setItem('billiards-known-club', JSON.stringify(value));
          preferences.setItem('billiards-active-club', value.id);
        } else {
          preferences.removeItem('billiards-known-club'); preferences.removeItem('billiards-active-club');
        }
      } catch { window.alert('Не удалось сохранить выбор. Проверьте свободное место.'); return; }
      screenRef.current = true; setClub(value ? { owner: userId, value } : null); setSelectedClub(value ? { owner: userId, club: value } : null);
    },
    selectPersonal: () => {
      try { workspaceStorage(window.localStorage, workspaceId(userId)).removeItem('billiards-active-club'); }
      catch { window.alert('Не удалось сохранить выбор. Проверьте свободное место.'); return; }
      screenRef.current = true; setSelectedClub(null);
    },
  };
  return <BilliardsTracker key={id} workspace={workspace} />;
}
