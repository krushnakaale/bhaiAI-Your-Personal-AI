import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  LogIn,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import type { KrutixAuthStatusResponse } from '@/types/bhaiai';

interface KrutixAuthModalProps {
  initialIntent: 'login' | 'register';
  status: KrutixAuthStatusResponse;
  redirectingIntent: 'login' | 'register' | null;
  authError: string | null;
  authNotice: string | null;
  onClose: () => void;
  onBeginAuth: (intent: 'login' | 'register') => Promise<void>;
  onSaveSecret: (secret: string) => Promise<boolean>;
  onRemoveSecret: () => Promise<void>;
}

export const KrutixAuthModal: React.FC<KrutixAuthModalProps> = ({
  initialIntent,
  status,
  redirectingIntent,
  authError,
  authNotice,
  onClose,
  onBeginAuth,
  onSaveSecret,
  onRemoveSecret,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>(initialIntent);
  const [secretInput, setSecretInput] = useState('');
  const [showSetup, setShowSetup] = useState(!status.sso_configured);
  const [savingSecret, setSavingSecret] = useState(false);

  const handleSaveSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim() || savingSecret) return;
    setSavingSecret(true);
    try {
      const ok = await onSaveSecret(secretInput);
      if (ok) {
        setSecretInput('');
        setShowSetup(false);
      }
    } finally {
      setSavingSecret(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="KRUTIX Tech Account Authentication"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--dia-backdrop-dim)' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="dia-glass-modal w-full max-w-md overflow-hidden rounded-[var(--dia-radius-modal)]"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--dia-border-subtle)' }}
        >
          <div className="flex items-center gap-2.5">
            <BrandLogo size={26} />
            <div>
              <h2
                className="text-base font-semibold"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                KRUTIX Tech Account
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--dia-text-muted)' }}>
                Exclusive Single Sign-On for bhaiAI
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close KRUTIX account dialog"
            className="cursor-pointer rounded-[var(--dia-radius-control)] p-1.5 transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            <X size={17} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div
            className="grid grid-cols-2 gap-1 rounded-[var(--dia-radius-card)] border p-1"
            style={{
              borderColor: 'var(--dia-border-subtle)',
              background: 'var(--dia-bg-surface)',
            }}
          >
            <button
              type="button"
              onClick={() => setTab('login')}
              className="cursor-pointer rounded-[var(--dia-radius-control)] py-1.5 text-xs font-medium transition"
              style={
                tab === 'login'
                  ? {
                      background: 'var(--dia-accent-soft)',
                      color: 'var(--dia-accent-text)',
                    }
                  : { color: 'var(--dia-text-muted)' }
              }
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setTab('register')}
              className="cursor-pointer rounded-[var(--dia-radius-control)] py-1.5 text-xs font-medium transition"
              style={
                tab === 'register'
                  ? {
                      background: 'var(--dia-accent-soft)',
                      color: 'var(--dia-accent-text)',
                    }
                  : { color: 'var(--dia-text-muted)' }
              }
            >
              Register (New Account)
            </button>
          </div>

          <div
            className="rounded-[var(--dia-radius-card)] border p-3.5 text-xs leading-relaxed"
            style={{
              borderColor: 'var(--dia-border)',
              background: 'var(--dia-bg-surface)',
              color: 'var(--dia-text-secondary)',
            }}
          >
            {tab === 'login' ? (
              <p>
                bhaiAI accepts sign-ins strictly using a verified{' '}
                <strong style={{ color: 'var(--dia-text-primary)' }}>KRUTIX Tech</strong>{' '}
                account. Don&apos;t have one yet? Switch to{' '}
                <button
                  type="button"
                  onClick={() => setTab('register')}
                  className="cursor-pointer underline"
                  style={{ color: 'var(--dia-accent)' }}
                >
                  Register
                </button>{' '}
                to create a KRUTIX Tech account first.
              </p>
            ) : (
              <p>
                New to KRUTIX? Create your{' '}
                <strong style={{ color: 'var(--dia-text-primary)' }}>
                  KRUTIX Tech account
                </strong>{' '}
                first at{' '}
                <span style={{ fontFamily: 'var(--font-mono)' }}>
                  {status.krutix_base_url}
                </span>
                , then you will return automatically logged into bhaiAI.
              </p>
            )}
          </div>

          {authError && (
            <div
              role="alert"
              className="rounded-[var(--dia-radius-card)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {authError}
            </div>
          )}

          {authNotice && (
            <div
              role="status"
              className="rounded-[var(--dia-radius-card)] border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-xs text-emerald-200"
            >
              {authNotice}
            </div>
          )}

          {tab === 'login' ? (
            <button
              type="button"
              disabled={redirectingIntent !== null}
              onClick={() => void onBeginAuth('login')}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[var(--dia-radius-card)] py-2.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              style={{ background: 'var(--dia-gradient-cta)' }}
            >
              {redirectingIntent === 'login' ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <LogIn size={15} />
              )}
              <span>Continue with KRUTIX Tech Account</span>
            </button>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                disabled={redirectingIntent !== null}
                onClick={() => void onBeginAuth('register')}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-[var(--dia-radius-card)] py-2.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                {redirectingIntent === 'register' ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <UserPlus size={15} />
                )}
                <span>Create KRUTIX Tech Account &amp; Sign In</span>
              </button>
              <a
                href={status.register_portal_url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex w-full items-center justify-center gap-1.5 rounded-[var(--dia-radius-control)] border py-2 text-[11px] transition hover:bg-white/5"
                style={{
                  borderColor: 'var(--dia-border-subtle)',
                  color: 'var(--dia-text-muted)',
                }}
              >
                <ExternalLink size={12} />
                <span>Open KRUTIX Registration Portal directly</span>
              </a>
            </div>
          )}

          <div
            className="border-t pt-3 space-y-2"
            style={{ borderColor: 'var(--dia-border-subtle)' }}
          >
            <div className="flex items-center justify-between text-[11px]">
              <span
                className="inline-flex items-center gap-1.5"
                style={{
                  color: status.sso_configured
                    ? 'var(--dia-accent-text)'
                    : 'var(--dia-text-muted)',
                }}
              >
                <ShieldCheck size={13} />
                {status.sso_configured
                  ? `KRUTIX SSO connected (${status.client_id})`
                  : 'KRUTIX_CLIENT_SECRET needed'}
              </span>
              <button
                type="button"
                onClick={() => setShowSetup((s) => !s)}
                className="cursor-pointer underline"
                style={{ color: 'var(--dia-text-muted)' }}
              >
                {showSetup ? 'Hide secret setup' : 'Configure secret'}
              </button>
            </div>

            {showSetup && (
              <form onSubmit={(e) => void handleSaveSecret(e)} className="space-y-2">
                <p className="text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
                  Paste the shared <code style={{ fontFamily: 'var(--font-mono)' }}>KRUTIX_SSO_CLIENT_SECRET</code> (encrypted locally via OS vault / DPAPI) or set <code style={{ fontFamily: 'var(--font-mono)' }}>KRUTIX_CLIENT_SECRET</code> in <code style={{ fontFamily: 'var(--font-mono)' }}>backend/.env</code>.
                </p>
                <div className="flex gap-2">
                  <div className="relative flex flex-1 items-center">
                    <KeyRound
                      size={13}
                      className="pointer-events-none absolute left-2.5"
                      style={{ color: 'var(--dia-text-dim)' }}
                    />
                    <input
                      type="password"
                      value={secretInput}
                      onChange={(e) => setSecretInput(e.target.value)}
                      placeholder="Paste KRUTIX SSO client secret…"
                      aria-label="KRUTIX SSO client secret"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded-[var(--dia-radius-control)] border py-1.5 pl-8 pr-2.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingSecret || secretInput.trim().length < 16}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                    style={{ background: 'var(--dia-gradient-cta)' }}
                  >
                    {savingSecret ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={12} />
                    )}
                    Save
                  </button>
                </div>
                {status.sso_configured && (
                  <button
                    type="button"
                    onClick={() => void onRemoveSecret()}
                    className="cursor-pointer text-[11px] text-rose-300 underline"
                  >
                    Remove saved vault secret
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
