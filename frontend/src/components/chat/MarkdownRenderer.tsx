import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import rehypeHighlight from 'rehype-highlight';
import { Check, Code2, Copy, Download, Eye } from 'lucide-react';
import { ChartBlock } from '@/components/chat/ChartBlock';
import { parseChartSpec } from '@/components/chat/chartSpec';

const SNIPPET_EXTENSIONS: Record<string, string> = {
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  js: 'js',
  javascript: 'js',
  jsx: 'jsx',
  py: 'py',
  python: 'py',
  html: 'html',
  htm: 'html',
  css: 'css',
  json: 'json',
  sh: 'sh',
  bash: 'sh',
  zsh: 'sh',
  ps1: 'ps1',
  powershell: 'ps1',
  sql: 'sql',
  md: 'md',
  markdown: 'md',
  yaml: 'yaml',
  yml: 'yml',
  svg: 'svg',
  xml: 'xml',
};

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

const CodeFence: React.FC<{
  className?: string;
  children?: React.ReactNode;
}> = ({ className, children }) => {
  const [copied, setCopied] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const rawCode = extractText(children).replace(/\n$/, '');
  const langMatch = /language-([^\s]+)/.exec(className ?? '');
  const language = (langMatch?.[1] ?? 'text').toLowerCase();
  const isPreviewable = language === 'html' || language === 'htm' || language === 'svg';

  if (language === 'chart' || language === 'bhaiai-chart') {
    const spec = parseChartSpec(rawCode);
    if (spec) {
      return <ChartBlock spec={spec} />;
    }
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore clipboard error in restricted context */
    }
  };

  const handleDownloadSnippet = () => {
    const ext = SNIPPET_EXTENSIONS[language] ?? 'txt';
    const url = URL.createObjectURL(new Blob([rawCode], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bhaiai-snippet.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const previewDoc =
    language === 'svg'
      ? `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;">${rawCode}</body></html>`
      : rawCode;

  return (
    <div
      className="my-3 overflow-hidden rounded-[var(--dia-radius-card)] border"
      style={{
        borderColor: 'var(--dia-border)',
        background: 'var(--dia-bg-input)',
      }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-3.5 py-2 text-[11px]"
        style={{
          borderColor: 'var(--dia-border-subtle)',
          background: 'var(--dia-bg-surface)',
          fontFamily: 'var(--font-mono)',
          color: 'var(--dia-text-muted)',
        }}
      >
        <span className="uppercase tracking-wider">{language}</span>
        <div className="flex items-center gap-1">
          {isPreviewable && (
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              aria-pressed={previewOpen}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:bg-white/10"
              style={{ color: previewOpen ? 'var(--dia-accent)' : 'var(--dia-text-secondary)' }}
            >
              {previewOpen ? <Code2 size={12} /> : <Eye size={12} />}
              <span>{previewOpen ? 'Code' : 'Preview'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadSnippet}
            title={`Download .${SNIPPET_EXTENSIONS[language] ?? 'txt'}`}
            aria-label="Download code snippet"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-secondary)' }}
          >
            <Download size={12} />
            <span className="hidden sm:inline">Download</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] transition hover:opacity-100"
            style={{ color: copied ? 'var(--dia-accent)' : 'var(--dia-text-secondary)' }}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            <span>{copied ? 'Copied' : 'Copy code'}</span>
          </button>
        </div>
      </div>
      {isPreviewable && previewOpen ? (
        <iframe
          title="Sandboxed snippet preview"
          sandbox=""
          srcDoc={previewDoc}
          className="h-72 w-full border-0 bg-white"
        />
      ) : (
        <pre className="m-0 overflow-x-auto p-3.5 text-[13px] leading-relaxed">
          <code className={className} style={{ fontFamily: 'var(--font-mono)' }}>
            {children}
          </code>
        </pre>
      )}
    </div>
  );
};

function sanitizeMarkdownHref(href?: string): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('#')) return trimmed;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  const normalized = Array.from(trimmed)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code > 31 && code !== 127 && !/\s/.test(ch);
    })
    .join('');
  if (!/^(https?:|mailto:)/i.test(normalized)) {
    return null;
  }
  if (/^mailto:/i.test(normalized)) {
    return normalized;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export const MarkdownRenderer: React.FC<{ content: string }> = ({ content }) => {
  return (
    <div className="bhaiai-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          a({ href, children }) {
            const safeHref = sanitizeMarkdownHref(href);
            if (!safeHref) {
              return (
                <span
                  className="underline decoration-dotted opacity-80"
                  title="Blocked unsafe link protocol"
                >
                  {children}
                </span>
              );
            }
            const isExternal = /^https?:/i.test(safeHref);
            return (
              <a
                href={safeHref}
                target={isExternal ? '_blank' : undefined}
                rel={isExternal ? 'noopener noreferrer' : undefined}
              >
                {children}
              </a>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const isBlock =
              Boolean(className?.includes('language-')) ||
              extractText(children).includes('\n');
            if (isBlock) {
              return <CodeFence className={className}>{children}</CodeFence>;
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
