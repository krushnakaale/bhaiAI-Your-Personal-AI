import React from 'react';
import type { ChartSpec } from '@/components/chat/chartSpec';

export const ChartBlock: React.FC<{ spec: ChartSpec }> = ({ spec }) => {
  const width = 560;
  const height = 220;
  const padLeft = 44;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(...spec.data.map((d) => d.value), 1);
  const minVal = Math.min(0, ...spec.data.map((d) => d.value));
  const span = Math.max(maxVal - minVal, 1);

  const yPos = (val: number) => padTop + plotH - ((val - minVal) / span) * plotH;

  return (
    <div
      className="my-3 overflow-hidden rounded-[var(--dia-radius-card)] border p-4"
      style={{
        background: 'var(--dia-bg-surface)',
        borderColor: 'var(--dia-border)',
      }}
    >
      {spec.title && (
        <div
          className="mb-2 flex items-center justify-between text-xs font-medium"
          style={{ fontFamily: 'var(--font-display)', color: 'var(--dia-text-primary)' }}
        >
          <span>{spec.title}</span>
          {spec.unit && (
            <span
              className="text-[11px]"
              style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-muted)' }}
            >
              {spec.unit}
            </span>
          )}
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto"
        role="img"
        aria-label={spec.title ?? 'Data chart'}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((step) => {
          const val = minVal + span * step;
          const y = yPos(val);
          return (
            <g key={step}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--dia-border-subtle)"
                strokeDasharray="3 3"
              />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="var(--dia-text-dim)"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {Math.round(val)}
              </text>
            </g>
          );
        })}

        {spec.type === 'line' ? (
          <>
            <polyline
              fill="none"
              stroke="var(--dia-accent)"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={spec.data
                .map((d, i) => {
                  const x =
                    padLeft +
                    (spec.data.length === 1
                      ? plotW / 2
                      : (i / (spec.data.length - 1)) * plotW);
                  return `${x},${yPos(d.value)}`;
                })
                .join(' ')}
            />
            {spec.data.map((d, i) => {
              const x =
                padLeft +
                (spec.data.length === 1
                  ? plotW / 2
                  : (i / (spec.data.length - 1)) * plotW);
              const y = yPos(d.value);
              return (
                <g key={d.label}>
                  <circle cx={x} cy={y} r="4" fill="var(--dia-accent)" />
                  <text
                    x={x}
                    y={height - 14}
                    textAnchor="middle"
                    fontSize="10"
                    fill="var(--dia-text-muted)"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {d.label}
                  </text>
                </g>
              );
            })}
          </>
        ) : (
          spec.data.map((d, i) => {
            const slotW = plotW / spec.data.length;
            const barW = Math.min(44, slotW * 0.56);
            const x = padLeft + i * slotW + (slotW - barW) / 2;
            const zeroY = yPos(0);
            const valY = yPos(d.value);
            const rectY = Math.min(zeroY, valY);
            const rectH = Math.max(2, Math.abs(zeroY - valY));

            return (
              <g key={d.label}>
                <rect
                  x={x}
                  y={rectY}
                  width={barW}
                  height={rectH}
                  rx="6"
                  fill="var(--dia-accent)"
                  fillOpacity="0.82"
                />
                <text
                  x={x + barW / 2}
                  y={rectY - 5}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--dia-text-secondary)"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {d.value}
                </text>
                <text
                  x={x + barW / 2}
                  y={height - 14}
                  textAnchor="middle"
                  fontSize="10"
                  fill="var(--dia-text-muted)"
                  style={{ fontFamily: 'var(--font-mono)' }}
                >
                  {d.label}
                </text>
              </g>
            );
          })
        )}
      </svg>
    </div>
  );
};
