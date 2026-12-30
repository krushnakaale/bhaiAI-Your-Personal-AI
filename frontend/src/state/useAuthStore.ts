import { create } from 'zustand';
import { api } from '@/services/api';
import type { KrutixAuthStatusResponse, KrutixUserItem } from '@/types/bhaiai';

const OAUTH_STATE_STORAGE_KEY = 'bhaiai.krutix.oauth_state.v1';

const DEFAULT_AUTH_STATUS: KrutixAuthStatusResponse = {
  authenticated: false,
  user: null,
  sso_configured: false,
  krutix_base_url: 'https://krutix-tech.vercel.app',
  client_id: 'bhaiai-web',
  authorize_endpoint: 'https://krutix-tech.vercel.app/sso/authorize',
  register_portal_url: 'https://krutix-tech.vercel.app/register',
};

const processedCallbackCodes = new Set<string>();

function createOAuthState(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${crypto.randomUUID().replace(/-/g, '')}${Date.now().toString(36)}`;
  }
  return `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}st`;
}

export function getKrutixCallbackRedirectUri(): string {
  if (typeof window === 'undefined') {
    return 'http://127.0.0.1:5173/auth/krutix/callback';
  }
  return `${window.location.origin}/auth/krutix/callback`;
}

export const GUEST_LOGIN_PROMPT_DELAY_MS = 150_000;

interface AuthState {
  status: KrutixAuthStatusResponse;
  authHydrated: boolean;
  loading: boolean;
  redirectingIntent: 'login' | 'register' | null;
  callbackProcessing: boolean;
  authModalOpen: boolean;
  authModalIntent: 'login' | 'register';
  guestPromptShown: boolean;
  authError: string | null;
  authNotice: string | null;

  openAuthModal: (intent?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  triggerGuestAuthPrompt: () => void;
  clearAuthMessages: () => void;
  hydrateAuth: () => Promise<void>;
  beginKrutixAuth: (intent: 'login' | 'register') => Promise<void>;
  completeKrutixCallback: (searchParams: URLSearchParams) => Promise<KrutixUserItem | null>;
  saveKrutixSecret: (clientSecret: string) => Promise<boolean>;
  removeKrutixSecret: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: DEFAULT_AUTH_STATUS,
  authHydrated: false,
  loading: false,
  redirectingIntent: null,
  callbackProcessing: false,
  authModalOpen: false,
  authModalIntent: 'login',
  guestPromptShown: false,
  authError: null,
  authNotice: null,

  openAuthModal: (intent = 'login') =>
    set({
      authModalOpen: true,
      authModalIntent: intent,
      authError: null,
    }),

  closeAuthModal: () => set({ authModalOpen: false }),

  triggerGuestAuthPrompt: () =>
    set((state) => {
      if (state.status.authenticated || state.status.user || state.authModalOpen) {
        return state;
      }
      return {
        guestPromptShown: true,
        authModalOpen: true,
        authModalIntent: 'login',
        authError: null,
      };
    }),

  clearAuthMessages: () => set({ authError: null, authNotice: null }),

  hydrateAuth: async () => {
    set({ loading: true });
    try {
      const status = await api.getAuthSession();
      set({ status, loading: false, authHydrated: true });
    } catch {
      set({ loading: false, authHydrated: true });
    }
  },

  beginKrutixAuth: async (intent) => {
    set({ redirectingIntent: intent, authError: null, authNotice: null });
    const state = createOAuthState();
    const redirectUri = getKrutixCallbackRedirectUri();

    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(
          OAUTH_STATE_STORAGE_KEY,
          JSON.stringify({
            state,
            redirectUri,
            intent,
            createdAt: Date.now(),
          }),
        );
      }

      const res = await api.getKrutixAuthorizeUrl(intent, redirectUri, state);
      set({ redirectingIntent: null });
      window.location.assign(res.authorize_url);
    } catch (err) {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to start KRUTIX Tech authentication.';
      set({ redirectingIntent: null, authError: message, authModalOpen: true });
    }
  },

  completeKrutixCallback: async (searchParams) => {
    const errorParam = searchParams.get('error');
    const errorDesc = searchParams.get('error_description');
    if (errorParam) {
      if (typeof window !== 'undefined') {
        window.sessionStorage?.removeItem(OAUTH_STATE_STORAGE_KEY);
        window.history.replaceState(null, '', '/');
      }
      set({
        callbackProcessing: false,
        authError: errorDesc || `KRUTIX sign-in failed (${errorParam}).`,
        authModalOpen: true,
      });
      return null;
    }

    const code = searchParams.get('code')?.trim() ?? '';
    const returnedState = searchParams.get('state')?.trim() ?? '';
    if (!code) {
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
      set({
        callbackProcessing: false,
        authError: 'Missing authorization code from KRUTIX Tech callback.',
        authModalOpen: true,
      });
      return null;
    }

    if (processedCallbackCodes.has(code)) {
      return get().status.user;
    }
    processedCallbackCodes.add(code);

    set({ callbackProcessing: true, authError: null, authNotice: null });

    try {
      let redirectUri = getKrutixCallbackRedirectUri();
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const rawSaved = window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
        window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
        if (!rawSaved) {
          throw new Error('KRUTIX login state expired or missing. Please try signing in again.');
        }
        const saved = JSON.parse(rawSaved) as {
          state?: string;
          redirectUri?: string;
        };
        if (!saved.state || saved.state !== returnedState) {
          throw new Error('KRUTIX login CSRF state mismatch. Please start again.');
        }
        if (saved.redirectUri) {
          redirectUri = saved.redirectUri;
        }
      }

      const nextStatus = await api.exchangeKrutixCallback(code, redirectUri);
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
      set({
        status: nextStatus,
        authHydrated: true,
        callbackProcessing: false,
        authModalOpen: false,
        guestPromptShown: true,
        authError: null,
        authNotice: nextStatus.user
          ? `Signed in with KRUTIX Tech (${nextStatus.user.email})`
          : 'Signed in with KRUTIX Tech.',
      });
      return nextStatus.user;
    } catch (err) {
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
      const message =
        err instanceof Error
          ? err.message
          : 'KRUTIX SSO code verification failed.';
      set({
        callbackProcessing: false,
        authError: message,
        authModalOpen: true,
      });
      return null;
    }
  },

  saveKrutixSecret: async (clientSecret) => {
    set({ authError: null });
    try {
      const res = await api.saveKrutixSecret(clientSecret.trim());
      await get().hydrateAuth();
      set({ authNotice: res.message });
      return true;
    } catch (err) {
      set({
        authError:
          err instanceof Error ? err.message : 'Could not save KRUTIX SSO secret.',
      });
      return false;
    }
  },

  removeKrutixSecret: async () => {
    set({ authError: null });
    try {
      await api.deleteKrutixSecret();
      await get().hydrateAuth();
      set({ authNotice: 'Stored KRUTIX SSO secret removed.' });
    } catch (err) {
      set({
        authError:
          err instanceof Error ? err.message : 'Could not remove KRUTIX SSO secret.',
      });
    }
  },

  logout: async () => {
    set({ authError: null });
    try {
      const nextStatus = await api.logoutAuthSession();
      set({
        status: nextStatus,
        guestPromptShown: false,
        authNotice: 'Signed out of KRUTIX Tech account (Guest mode active).',
      });
    } catch (err) {
      set({
        authError: err instanceof Error ? err.message : 'Sign-out failed.',
      });
    }
  },
}));
