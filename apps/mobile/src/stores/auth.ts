import { create } from 'zustand';
import type { AuthTokens } from '@vox/shared';
import { api, tokens } from '../lib/api';

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthState {
  status: Status;
  bootstrap: () => Promise<void>;
  signIn: (t: AuthTokens) => Promise<void>;
  signOut: () => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  status: 'loading',
  bootstrap: async () => {
    const t = await tokens.load();
    set({ status: t ? 'signedIn' : 'signedOut' });
  },
  signIn: async (t) => {
    await tokens.set(t);
    set({ status: 'signedIn' });
  },
  signOut: async () => {
    const t = tokens.current;
    if (t) await api('/auth/logout', { body: { refreshToken: t.refreshToken }, auth: false }).catch(() => undefined);
    await tokens.set(null);
    set({ status: 'signedOut' });
  },
}));

// A failed refresh (expired/revoked session, blocked account) signs the user out everywhere.
tokens.subscribe((t) => {
  if (!t && useAuth.getState().status === 'signedIn') useAuth.setState({ status: 'signedOut' });
});
