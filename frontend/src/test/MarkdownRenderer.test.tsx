import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';

describe('MarkdownRenderer', () => {
  it('renders markdown, GFM table, KaTeX math, syntax-highlighted code block, and SVG chart', async () => {
    const sample = [
      '## System Summary',
      '',
      '| Component | Status |',
      '|---|---|',
      '| Frontend | Ready |',
      '',
      'Inline math $E = mc^2$ and block:',
      '',
      '$$',
      '\\sum_{i=1}^{n} x_i',
      '$$',
      '',
      '```ts',
      'export const greet = (name: string) => `Hello ${name}`;',
      '```',
      '',
      '```chart',
      '{"type":"bar","title":"Phase Progress","unit":"%","data":[{"label":"P1","value":100},{"label":"P2","value":100}]}',
      '```',
    ].join('\n');

    render(<MarkdownRenderer content={sample} />);

    expect(screen.getByRole('heading', { name: 'System Summary' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('Frontend')).toBeInTheDocument();

    // KaTeX rendered output
    expect(document.querySelector('.katex')).toBeTruthy();

    // Code block header & copy control
    const copyBtn = screen.getByRole('button', { name: /copy code/i });
    expect(copyBtn).toBeInTheDocument();
    await userEvent.click(copyBtn);

    // Chart rendered via SVG
    expect(screen.getByRole('img', { name: 'Phase Progress' })).toBeInTheDocument();
  });
});
