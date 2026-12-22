import React from 'react';
import { BrandLogo } from '@/components/common/BrandLogo';

interface WelcomeScreenProps {
  temporary: boolean;
  children: React.ReactNode;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ temporary, children }) => {
  return (
    <div className="flex flex-1 min-h-0 flex-col items-center justify-center px-4 pb-10 sm:px-6">
      <div className="flex w-full max-w-[46rem] flex-col items-center gap-7">
        <div className="flex flex-col items-center gap-3 text-center">
          <BrandLogo size={42} />
          <h1
            className="text-2xl font-semibold tracking-tight sm:text-[32px]"
            style={{
              fontFamily: 'var(--font-display)',
              color: 'var(--dia-text-primary)',
            }}
          >
            What can I help you build today?
          </h1>
          {temporary && (
            <span
              className="rounded-full border border-dashed px-3 py-1 text-[11px]"
              style={{
                borderColor: 'var(--dia-accent-border)',
                color: 'var(--dia-accent-text)',
                background: 'var(--dia-accent-soft)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              Temporary chat · Not saved to history or memory
            </span>
          )}
        </div>

        <div className="w-full">{children}</div>
      </div>
    </div>
  );
};
