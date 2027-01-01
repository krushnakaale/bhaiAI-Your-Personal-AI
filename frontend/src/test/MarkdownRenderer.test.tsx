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

  it('allows safe external links with noopener and neutralizes dangerous javascript/data links', () => {
    const content = [
      '[Safe Docs](https://example.com/docs)',
      '[Evil XSS](javascript:alert(1))',
      '[Data XSS](data:text/html,<script>alert(1)</script>)',
    ].join(' ');

    render(<MarkdownRenderer content={content} />);

    const safeLink = screen.getByRole('link', { name: 'Safe Docs' });
    expect(safeLink).toHaveAttribute('href', 'https://example.com/docs');
    expect(safeLink).toHaveAttribute('target', '_blank');
    expect(safeLink).toHaveAttribute('rel', 'noopener noreferrer');

    expect(screen.queryByRole('link', { name: 'Evil XSS' })).not.toBeInTheDocument();
    expect(screen.getByText('Evil XSS')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Data XSS' })).not.toBeInTheDocument();
    expect(screen.getByText('Data XSS')).toBeInTheDocument();
  });

  it('provides snippet download and sandboxed live preview for HTML/SVG code blocks', async () => {
    const htmlSample = [
      '```html',
      '<div class="card"><h1>Hello DIA</h1></div>',
      '```',
    ].join('\n');

    render(<MarkdownRenderer content={htmlSample} />);

    expect(screen.getByRole('button', { name: /download code snippet/i })).toBeInTheDocument();
    const previewBtn = screen.getByRole('button', { name: /preview/i });
    await userEvent.click(previewBtn);

    const frame = screen.getByTitle('Sandboxed snippet preview');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame.getAttribute('srcdoc')).toContain('Hello DIA');
  });
});
