import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    api('/api/auth/me')
      .then((u) => {
        if (!cancelled) setUser(u);
      })
      .catch((err) => {
        // 401 just means "not logged in"; anything else (for example the API being down) is worth showing
        if (!cancelled && !(err instanceof ApiError && err.status === 401)) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
    }
  }, []);

  // Turns any error into a message. A 401 anywhere means the session ended, so we log out locally.
  const describeError = useCallback((err) => {
    if (err instanceof ApiError && err.status === 401) setUser(null);
    return err?.message ?? 'Something went wrong';
  }, []);

  const value = useMemo(
    () => ({ user, loading, error, logout, describeError }),
    [user, loading, error, logout, describeError],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);