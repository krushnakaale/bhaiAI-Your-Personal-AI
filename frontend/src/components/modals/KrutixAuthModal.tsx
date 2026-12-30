import React, { useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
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
}

export const KrutixAuthModal: React.FC<KrutixAuthModalProps> = ({
  initialIntent,
  status,
  redirectingIntent,
  authError,
  authNotice,
  onClose,
  onBeginAuth,
}) => {
  const [tab, setTab] = useState<'login' | 'register'>(initialIntent);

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
                first on the official KRUTIX Tech portal, then you will return automatically
                logged into bhaiAI.
              </p>
            )}
          </div>

          {!status.sso_configured && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-[var(--dia-radius-card)] border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs text-amber-200"
            >
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-300" />
              <span>
                KRUTIX Tech Single Sign-On is managed centrally by KRUTIX Tech and is
                currently unavailable.
              </span>
            </div>
          )}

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
              disabled={redirectingIntent !== null || !status.sso_configured}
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
                disabled={redirectingIntent !== null || !status.sso_configured}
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
              {status.sso_configured && (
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
              )}
            </div>
          )}

          <div
            className="flex items-center justify-center gap-1.5 border-t pt-3 text-[11px]"
            style={{
              borderColor: 'var(--dia-border-subtle)',
              color: status.sso_configured
                ? 'var(--dia-accent-text)'
                : 'var(--dia-text-muted)',
            }}
          >
            <ShieldCheck size={13} />
            <span>
              {status.sso_configured
                ? 'Protected by KRUTIX Tech Single Sign-On'
                : 'Authentication managed by KRUTIX Tech'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
