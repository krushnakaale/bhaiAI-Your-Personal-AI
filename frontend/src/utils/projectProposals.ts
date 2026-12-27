import type { ProjectFileProposal } from '@/types/bhaiai';

const FENCE_RE = /```([^\r\n]*)\r?\n([\s\S]*?)```/g;

function sanitizeProposalPath(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^['"`]|['"`]$/g, '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('://')) return null;
  if (cleaned.length > 260) return null;
  const base = cleaned.split('/').pop()?.toLowerCase() ?? '';
  if (!base) return null;
  if (
    !base.includes('.') &&
    !['dockerfile', 'makefile', 'readme', 'license'].includes(base)
  ) {
    return null;
  }
  return cleaned;
}

export function extractCodeFileProposals(markdown: string): ProjectFileProposal[] {
  const byPath = new Map<string, string>();
  FENCE_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = FENCE_RE.exec(markdown)) !== null) {
    const info = match[1] ?? '';
    let body = match[2] ?? '';
    let candidatePath: string | null = null;

    // 1) Explicit fence attribute: ```ts path="src/App.tsx" or file="app/main.py"
    const attrMatch = /(?:path|file|filename)=["']?([^"'\s]+)["']?/i.exec(info);
    if (attrMatch?.[1]) {
      candidatePath = sanitizeProposalPath(attrMatch[1]);
    }

    // 2) Colon syntax: ```python:app/main.py
    if (!candidatePath) {
      const colonMatch = /^[a-z0-9_+-]+:([^\s]+)$/i.exec(info.trim());
      if (colonMatch?.[1]) {
        candidatePath = sanitizeProposalPath(colonMatch[1]);
      }
    }

    // 3) First-line path comment inside block (e.g. `// src/foo.ts` or `# app/main.py` or `<!-- index.html -->`)
    if (!candidatePath) {
      const firstNewline = body.search(/\r?\n/);
      if (firstNewline > 0) {
        const firstLine = body.slice(0, firstNewline).trim();
        const commentMatch =
          /^(?:\/\/|#|\/\*|<!--)\s*(?:file:\s*)?([^\s*<>]+)\s*(?:\*\/|-->)?$/i.exec(
            firstLine,
          );
        if (commentMatch?.[1]) {
          const parsed = sanitizeProposalPath(commentMatch[1]);
          if (parsed) {
            candidatePath = parsed;
            body = body.slice(firstNewline).replace(/^\r?\n/, '');
          }
        }
      }
    }

    if (candidatePath) {
      byPath.set(candidatePath, body);
    }
  }

  return Array.from(byPath.entries()).map(([path, content]) => ({ path, content }));
}
