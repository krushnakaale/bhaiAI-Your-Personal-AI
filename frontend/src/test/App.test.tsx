import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { DEFAULT_SETTINGS, EMPTY_PROVIDERS_STATUS, useSettingsStore } from '@/state/useSettingsStore';
import { getActiveMessagePath, detectImageGenerationIntent, useAppStore } from '@/state/useAppStore';
import { GUEST_LOGIN_PROMPT_DELAY_MS, useAuthStore } from '@/state/useAuthStore';
import { useProjectStore } from '@/state/useProjectStore';
import { api } from '@/services/api';
import type { KrutixAuthStatusResponse, ProvidersStatusResponse, UsageStatsResponse } from '@/types/bhaiai';

const READY_GEMINI_STATUS: ProvidersStatusResponse = {
  has_ready_provider: true,
  providers: [
    {
      id: 'gemini',
      name: 'Google Gemini',
      locality: 'cloud',
      configured: true,
      reachable: true,
      status: 'ready',
      message: 'Connected to Google Gemini (1 selectable model(s); 2 total discovered).',
      model_count: 1,
    },
    {
      id: 'groq',
      name: 'Groq API',
      locality: 'cloud',
      configured: true,
      reachable: true,
      status: 'ready',
      message: 'Connected to Groq API (1 selectable model(s); 1 total discovered).',
      model_count: 1,
    },
    {
      id: 'openrouter',
      name: 'OpenRouter API',
      locality: 'cloud',
      configured: false,
      reachable: false,
      status: 'not_configured',
      message: 'No OpenRouter API key configured.',
      model_count: 0,
    },
  ],
  models: [
    {
      id: 'gemini-2.5-flash',
      display_name: 'Gemini 2.5 Flash',
      provider_id: 'gemini',
      provider_name: 'Google Gemini',
      context_window: 1_048_576,
      is_free_tier: true,
      available: true,
      details: '1048k ctx · Free-tier eligible',
    },
    {
      id: 'llama-3.3-70b-versatile',
      display_name: 'Llama 3.3 70B Versatile',
      provider_id: 'groq',
      provider_name: 'Groq API',
      context_window: 131_072,
      is_free_tier: true,
      available: true,
      details: '131k ctx · Free-tier eligible',
    },
    {
      id: 'gemini-2.5-pro',
      display_name: 'Gemini 2.5 Pro',
      provider_id: 'gemini',
      provider_name: 'Google Gemini',
      context_window: 1_048_576,
      is_free_tier: false,
      available: false,
      details: '1048k ctx · Paid/Pro tier',
    },
  ],
};

const EMPTY_USAGE: UsageStatsResponse = {
  request_count: 0,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  monthly_limit: 2_000_000,
  by_model: [],
};

function makeSseStream(chunks: Array<{ event: string; data: unknown }>) {
  const encoder = new TextEncoder();
  const payload = chunks
    .map((c) => `event: ${c.event}\ndata: ${JSON.stringify(c.data)}\n\n`)
    .join('');
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
}

describe('bhaiAI Cloud AI (Google Gemini Primary)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
    let serverSettings = structuredClone(DEFAULT_SETTINGS);
    let serverAuthStatus: KrutixAuthStatusResponse = {
      authenticated: false,
      user: null,
      sso_configured: true,
    };
    let serverConversations: Array<{ id: string; updatedAt: string; [k: string]: unknown }> = [];
    const serverProjects: Array<{
      id: string;
      name: string;
      rootPath: string;
      description: string;
      exists: boolean;
      createdAt: string;
      updatedAt: string;
    }> = [];
    const serverProjectFiles = new Map<string, Record<string, string>>();
    let serverMemories: Array<{
      id: string;
      content: string;
      category: 'fact' | 'preference' | 'project' | 'workflow';
      pinned: boolean;
      createdAt: string;
      updatedAt: string;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/session')) {
          return new Response(JSON.stringify(serverAuthStatus), { status: 200 });
        }
        if (url.includes('/api/auth/krutix/url')) {
          const parsed = new URL(url, 'http://127.0.0.1');
          const intent = parsed.searchParams.get('intent') || 'login';
          const redirectUri = parsed.searchParams.get('redirect_uri') || '';
          const state = parsed.searchParams.get('state') || '';
          return new Response(
            JSON.stringify({
              authorize_url: `https://krutix-tech.vercel.app/sso/authorize?client_id=bhaiai-web&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}&intent=${intent}`,
              intent,
              state,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/auth/krutix/callback') && init?.method === 'POST') {
          serverAuthStatus = {
            ...serverAuthStatus,
            authenticated: true,
            user: {
              id: 'usr_krutix_123',
              name: 'Krushna KRUTIX',
              email: 'krushna@krutix-tech.example',
              email_verified: true,
              provider: 'google',
              joined_at: '2026-12-30T00:00:00.000Z',
              last_login_at: '2026-12-30T06:00:00.000Z',
            },
          };
          return new Response(JSON.stringify(serverAuthStatus), { status: 200 });
        }
        if (url.endsWith('/api/auth/logout') && init?.method === 'POST') {
          serverAuthStatus = { ...serverAuthStatus, authenticated: false, user: null };
          return new Response(JSON.stringify(serverAuthStatus), { status: 200 });
        }
        if (url.includes('/api/projects/') && url.endsWith('/folders') && init?.method === 'POST') {
          const pid = url.split('/api/projects/')[1].replace('/folders', '');
          const body = JSON.parse(String(init.body ?? '{}')) as { path: string };
          const files = { ...(serverProjectFiles.get(pid) ?? {}) };
          files[`__DIR__:${body.path}`] = '';
          serverProjectFiles.set(pid, files);
          return new Response(JSON.stringify({ ok: true, path: body.path }), { status: 200 });
        }
        if (url.includes('/api/projects/') && url.endsWith('/tree')) {
          const pid = url.split('/api/projects/')[1].replace('/tree', '');
          const proj = serverProjects.find((p) => p.id === pid);
          const files = serverProjectFiles.get(pid) ?? {};
          return new Response(
            JSON.stringify({
              project: proj,
              entries: Object.entries(files).map(([path, txt]) =>
                path.startsWith('__DIR__:')
                  ? {
                      path: path.slice(8),
                      name: path.slice(8).split('/').pop(),
                      kind: 'dir',
                      size_bytes: 0,
                    }
                  : {
                      path,
                      name: path.split('/').pop(),
                      kind: 'file',
                      size_bytes: txt.length,
                    },
              ),
              truncated: false,
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/projects/') && url.includes('/file?')) {
          const pid = url.split('/api/projects/')[1].split('/file')[0];
          const parsed = new URL(url, 'http://127.0.0.1');
          const filePath = parsed.searchParams.get('path') ?? '';
          const files = serverProjectFiles.get(pid) ?? {};
          return new Response(
            JSON.stringify({
              path: filePath,
              content: files[filePath] ?? '',
              size_bytes: (files[filePath] ?? '').length,
              truncated: false,
            }),
            { status: 200 },
          );
        }
        if (url.includes('/api/projects/') && url.endsWith('/preview') && init?.method === 'POST') {
          const pid = url.split('/api/projects/')[1].replace('/preview', '');
          const files = serverProjectFiles.get(pid) ?? {};
          const body = JSON.parse(String(init.body ?? '{}')) as {
            changes?: Array<{ path: string; content: string }>;
          };
          const results = (body.changes ?? []).map((ch) => ({
            path: ch.path,
            action: ch.path in files ? 'update' : 'create',
            diff: `--- a/${ch.path}\n+++ b/${ch.path}\n+${ch.content}`,
            size_bytes: ch.content.length,
          }));
          return new Response(JSON.stringify({ results }), { status: 200 });
        }
        if (url.includes('/api/projects/') && url.endsWith('/apply') && init?.method === 'POST') {
          const pid = url.split('/api/projects/')[1].replace('/apply', '');
          const files = { ...(serverProjectFiles.get(pid) ?? {}) };
          const body = JSON.parse(String(init.body ?? '{}')) as {
            changes?: Array<{ path: string; content: string }>;
          };
          const results = (body.changes ?? []).map((ch) => {
            const action = ch.path in files ? 'update' : 'create';
            files[ch.path] = ch.content;
            return {
              path: ch.path,
              action,
              diff: `+${ch.content}`,
              size_bytes: ch.content.length,
            };
          });
          serverProjectFiles.set(pid, files);
          return new Response(
            JSON.stringify({
              ok: true,
              applied_count: results.length,
              backup_dir: '.bhaiai-backups/test',
              results,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/projects') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}')) as {
            name: string;
            starter_template?: string;
          };
          const pid = `proj_${serverProjects.length + 1}`;
          const created = {
            id: pid,
            name: body.name,
            rootPath: `E:/tmp/${body.name}`,
            description: '',
            exists: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          serverProjects.unshift(created);
          serverProjectFiles.set(
            pid,
            body.starter_template === 'web-app'
              ? { 'index.html': '<h1>Initial</h1>\n', 'app.js': 'console.log(1);\n' }
              : {},
          );
          return new Response(JSON.stringify(created), { status: 200 });
        }
        if (url.endsWith('/api/projects')) {
          return new Response(
            JSON.stringify({ projects: serverProjects, count: serverProjects.length }),
            { status: 200 },
          );
        }
        if (url.includes('/api/memories/') && init?.method === 'PATCH') {
          const id = url.split('/api/memories/')[1];
          const patch = JSON.parse(String(init.body ?? '{}')) as {
            content?: string;
            category?: 'fact' | 'preference' | 'project' | 'workflow';
            pinned?: boolean;
          };
          serverMemories = serverMemories.map((m) =>
            m.id === id ? { ...m, ...patch, updatedAt: new Date().toISOString() } : m,
          );
          const updated = serverMemories.find((m) => m.id === id);
          return new Response(JSON.stringify(updated ?? {}), { status: updated ? 200 : 404 });
        }
        if (url.includes('/api/memories/') && init?.method === 'DELETE') {
          const id = url.split('/api/memories/')[1];
          serverMemories = serverMemories.filter((m) => m.id !== id);
          return new Response(JSON.stringify({ deleted: true }), { status: 200 });
        }
        if (url.endsWith('/api/memories') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}')) as {
            content: string;
            category?: 'fact' | 'preference' | 'project' | 'workflow';
            pinned?: boolean;
          };
          if (/AIza|password\s*=/.test(body.content)) {
            return new Response(
              JSON.stringify({ detail: 'Refusing to save sensitive credentials into Personal Memory.' }),
              { status: 400 },
            );
          }
          const created = {
            id: `mem_${serverMemories.length + 1}`,
            content: body.content.trim(),
            category: body.category ?? 'fact',
            pinned: Boolean(body.pinned),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          serverMemories.unshift(created);
          return new Response(JSON.stringify(created), { status: 200 });
        }
        if (url.endsWith('/api/memories') && init?.method === 'DELETE') {
          const deleted_count = serverMemories.length;
          serverMemories = [];
          return new Response(JSON.stringify({ deleted_count }), { status: 200 });
        }
        if (url.includes('/api/memories')) {
          return new Response(
            JSON.stringify({ memories: serverMemories, count: serverMemories.length }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/conversations/sync') && init?.method === 'POST') {
          const body = JSON.parse(String(init.body ?? '{}')) as {
            conversations?: Array<{ id: string; updatedAt: string; [k: string]: unknown }>;
          };
          for (const conv of body.conversations ?? []) {
            const idx = serverConversations.findIndex((c) => c.id === conv.id);
            if (idx === -1) serverConversations.push(conv);
            else if (conv.updatedAt >= serverConversations[idx].updatedAt) {
              serverConversations[idx] = conv;
            }
          }
          return new Response(
            JSON.stringify({ conversations: serverConversations, count: serverConversations.length }),
            { status: 200 },
          );
        }
        if (url.includes('/api/conversations/') && init?.method === 'PUT') {
          const conv = JSON.parse(String(init.body ?? '{}')) as {
            id: string;
            updatedAt: string;
            [k: string]: unknown;
          };
          const idx = serverConversations.findIndex((c) => c.id === conv.id);
          if (idx === -1) serverConversations.unshift(conv);
          else serverConversations[idx] = conv;
          return new Response(JSON.stringify(conv), { status: 200 });
        }
        if (url.includes('/api/conversations/') && init?.method === 'DELETE') {
          const targetId = url.split('/api/conversations/')[1];
          serverConversations = serverConversations.filter((c) => c.id !== targetId);
          return new Response(JSON.stringify({ deleted: true }), { status: 200 });
        }
        if (url.endsWith('/api/conversations') && init?.method === 'DELETE') {
          const deleted_count = serverConversations.length;
          serverConversations = [];
          return new Response(JSON.stringify({ deleted_count }), { status: 200 });
        }
        if (url.endsWith('/api/conversations')) {
          return new Response(
            JSON.stringify({ conversations: serverConversations, count: serverConversations.length }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/settings') && init?.method === 'PATCH') {
          const patch = JSON.parse(String(init.body));
          serverSettings = {
            ...serverSettings,
            ...patch,
            general: { ...serverSettings.general, ...(patch.general ?? {}) },
            ai_models: { ...serverSettings.ai_models, ...(patch.ai_models ?? {}) },
            memory: { ...serverSettings.memory, ...(patch.memory ?? {}) },
            personalization: {
              ...serverSettings.personalization,
              ...(patch.personalization ?? {}),
            },
            appearance: { ...serverSettings.appearance, ...(patch.appearance ?? {}) },
          };
          return new Response(JSON.stringify(serverSettings), { status: 200 });
        }
        if (url.includes('/api/uploads') && init?.method === 'POST') {
          const parsedUrl = new URL(url, 'http://127.0.0.1');
          const filename = parsedUrl.searchParams.get('filename') || 'photo.png';
          const isImage = /\.(png|jpe?g|webp|gif)$/i.test(filename);
          return new Response(
            JSON.stringify({
              id: isImage ? 'att_img1234567890' : 'att_txt1234567890',
              name: filename,
              mime_type: isImage ? 'image/png' : 'text/plain',
              size_bytes: 128,
              kind: isImage ? 'image' : 'text',
              url: `/api/uploads/${isImage ? 'att_img1234567890' : 'att_txt1234567890'}`,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(serverSettings), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(READY_GEMINI_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        if (url.endsWith('/api/images/generate') && init?.method === 'POST') {
          const req = JSON.parse(String(init.body ?? '{}')) as {
            prompt?: string;
            aspect_ratio?: string;
            style?: string;
            quality?: string;
          };
          return new Response(
            JSON.stringify({
              ok: true,
              provider_id: 'pollinations',
              model_id: 'pollinations-flux',
              caption: `Generated ${req.style ?? 'realistic'} image for: ${req.prompt ?? ''}`,
              enhanced_prompt: `Photorealistic 85mm DSLR photo of ${req.prompt ?? ''}, natural lighting`,
              style: req.style ?? 'realistic',
              dimensions: req.quality === 'hd' ? '1024x1024' : '512x512',
              notice: 'Generated via free Pollinations Cloud Image API.',
              attachments: [
                {
                  id: 'att_gen9876543210',
                  name: 'bhaiai-generated.jpg',
                  mime_type: 'image/jpeg',
                  size_bytes: 2048,
                  kind: 'image',
                  url: '/api/uploads/att_gen9876543210',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/chat/stream')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            provider_id?: string;
            model_id?: string;
            project_id?: string;
            web_search?: boolean;
            messages?: Array<{ role: string; content: string }>;
          };
          const pid = body.provider_id ?? 'gemini';
          const mid = body.model_id ?? 'gemini-2.5-flash';
          const lastUser = body.messages?.[body.messages.length - 1]?.content ?? '';
          const replyText = body.project_id
            ? `Updated file for project:\n\n\`\`\`html path="index.html"\n<h1>Project Built</h1>\n\`\`\``
            : `${pid === 'groq' ? 'Groq' : 'Gemini'} reply to **${lastUser}**\n\n\`\`\`python\nprint("ok")\n\`\`\``;
          const sseEvents: Array<{ event: string; data: unknown }> = [
            {
              event: 'start',
              data: {
                request_id: 'req_1',
                provider_id: pid,
                model_id: mid,
              },
            },
          ];
          if (body.web_search) {
            sseEvents.push({
              event: 'sources',
              data: {
                queries: ['bhaiai live web search'],
                sources: [
                  { title: 'FastAPI Docs', url: 'https://fastapi.tiangolo.com/' },
                  { title: 'React Docs', url: 'https://react.dev/' },
                ],
              },
            });
          }
          sseEvents.push(
            {
              event: 'delta',
              data: {
                text: replyText,
              },
            },
            {
              event: 'done',
              data: {
                finish_reason: 'stop',
                usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
              },
            },
          );
          return new Response(makeSseStream(sseEvents), {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    act(() => {
      useSettingsStore.setState({
        accountScope: 'guest',
        settings: structuredClone(DEFAULT_SETTINGS),
        providersStatus: READY_GEMINI_STATUS,
        usageStats: EMPTY_USAGE,
        memories: [],
        checkingProviders: false,
        backendOnline: true,
        syncError: null,
        loading: false,
      });
      useAppStore.setState({
        accountScope: 'guest',
        conversations: [],
        activeConversationId: null,
        draftTemporary: false,
        draftProviderId: 'gemini',
        draftModelId: 'gemini-2.5-flash',
        sidebarOpen: true,
        mobileSidebarOpen: false,
        activeDrawer: null,
        settingsSection: 'general',
        isGenerating: false,
        chatError: null,
        composerDraftSeed: null,
      });
      useProjectStore.setState({
        accountScope: 'guest',
        projects: [],
        activeProjectId: null,
        workspaceOpen: false,
        tree: [],
        treeTruncated: false,
        selectedContextPaths: [],
        viewedFilePath: null,
        viewedFileContent: '',
        loadingTree: false,
        projectError: null,
        pendingProposals: [],
        previewDiffs: [],
        diffModalOpen: false,
        applyingChanges: false,
        lastApplyResult: null,
      });
      useAuthStore.setState({
        status: {
          authenticated: false,
          user: null,
          sso_configured: true,
        },
        loading: false,
        authHydrated: false,
        redirectingIntent: null,
        callbackProcessing: false,
        authModalOpen: false,
        authModalIntent: 'login',
        guestPromptShown: false,
        authError: null,
        authNotice: null,
      });
    });
  });

  it('hides internal API key forms from end-users and shows KRUTIX Tech managed status when unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/auth/session')) {
          return new Response(
            JSON.stringify({ authenticated: false, user: null, sso_configured: true }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(EMPTY_PROVIDERS_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        if (url.endsWith('/api/providers/pollinations/status')) {
          return new Response(
            JSON.stringify({ configured: false, ok: false, saved: false, message: 'Standard', models: [] }),
            { status: 200 },
          );
        }
        if (url.includes('/api/memories')) {
          return new Response(JSON.stringify({ memories: [], count: 0 }), { status: 200 });
        }
        if (url.endsWith('/api/conversations') || url.endsWith('/api/projects')) {
          return new Response(JSON.stringify({ conversations: [], projects: [], count: 0 }), { status: 200 });
        }
        return new Response('{}', { status: 200 });
      }),
    );

    act(() => {
      useSettingsStore.setState({
        providersStatus: EMPTY_PROVIDERS_STATUS,
        checkingProviders: false,
      });
      useAppStore.setState({ draftModelId: '' });
    });

    render(<App />);
    await waitFor(() => {
      expect(useSettingsStore.getState().backendOnline).toBe(true);
      expect(useSettingsStore.getState().checkingProviders).toBe(false);
      expect(
        screen.getByText(/AI service is currently unavailable on this server\./i),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: /Model Status/i }));
    expect(screen.getByText('Cloud AI Service')).toBeInTheDocument();
    expect(screen.getByLabelText('Full model access')).toBeInTheDocument();
    expect(screen.queryByLabelText('Gemini API key')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Groq API key')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('OpenRouter API key')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Pollinations API key')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Ollama/i)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close settings' }));

    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open Profile and Settings' }));
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  });

  it('streams Gemini response, supports regenerate and edit-and-resend branching', async () => {
    const user = userEvent.setup();
    render(<App />);

    const input = screen.getByLabelText('Message bhaiAI');
    await user.type(input, 'Explain FastAPI');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText(/Gemini reply to/i)).toBeInTheDocument();
    expect(screen.getByText('18 tok')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Regenerate response' }));
    expect(await screen.findByText('2/2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit message' }));
    const editor = screen.getByLabelText('Edit message');
    await user.clear(editor);
    await user.type(editor, 'Explain async FastAPI');
    await user.click(screen.getByRole('button', { name: /Save & Resend/i }));

    expect(await screen.findAllByText('Explain async FastAPI')).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Copy response/i })).toBeInTheDocument();
  });

  it('supports image/file uploads and live voice search dictation', async () => {
    class MockSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = 'en-IN';
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onresult?.({
          resultIndex: 0,
          results: {
            length: 1,
            0: { isFinal: true, length: 1, 0: { transcript: 'Analyze this screenshot' } },
          },
        });
      }
      stop() {
        this.onend?.();
      }
      abort() {
        this.onend?.();
      }
    }

    Object.defineProperty(window, 'SpeechRecognition', {
      value: MockSpeechRecognition,
      configurable: true,
      writable: true,
    });

    const user = userEvent.setup();
    render(<App />);

    // Open + attach menu and upload an image
    await user.click(screen.getByRole('button', { name: 'Add photos and files' }));
    expect(screen.getByText('Add photos & images')).toBeInTheDocument();
    expect(screen.getByText('Upload files & documents')).toBeInTheDocument();

    const imageInput = screen.getByLabelText('Upload images') as HTMLInputElement;
    const pngFile = new File(['png-bytes'], 'ui-shot.png', { type: 'image/png' });
    await user.upload(imageInput, pngFile);
    expect(await screen.findByText('ui-shot.png')).toBeInTheDocument();

    // Speak prompt via Voice Input button
    await user.click(screen.getByRole('button', { name: 'Voice input & search' }));
    const composerInput = screen.getByLabelText('Message bhaiAI') as HTMLTextAreaElement;
    expect(composerInput.value).toBe('Analyze this screenshot');

    // Submit message with both image attachment and voice transcript
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/Gemini reply to/i)).toBeInTheDocument();
    expect(screen.getAllByText('Analyze this screenshot').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByAltText('ui-shot.png')).toBeInTheDocument();

    delete (window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('generates images from Create image mode and detects natural image prompts accurately', async () => {
    expect(detectImageGenerationIntent('Generate an image of a cyan sunset')).toBe(true);
    expect(detectImageGenerationIntent('draw a neon lion')).toBe(true);
    expect(detectImageGenerationIntent('mala sunset chi photo banvun de')).toBe(true);
    expect(detectImageGenerationIntent('How to write React image upload code')).toBe(false);
    expect(detectImageGenerationIntent('Create a React upload component')).toBe(false);
    expect(detectImageGenerationIntent('What is in this image', true)).toBe(false);

    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Add photos and files' }));
    await user.click(screen.getByRole('menuitem', { name: /Create image/i }));
    expect(screen.getByLabelText('Image aspect ratio')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Image style preset'), 'portrait');
    await user.selectOptions(screen.getByLabelText('Image resolution quality'), 'hd');

    const input = screen.getByLabelText('Message bhaiAI');
    await user.type(input, 'Neon futuristic Mumbai skyline');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(
      await screen.findByText(/Generated portrait image for: Neon futuristic Mumbai skyline/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/portrait · 1024x1024/i)).toBeInTheDocument();
    expect(screen.getByAltText('bhaiai-generated.jpg')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Download/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Prompt' }));
    expect(screen.getByText(/Photorealistic 85mm DSLR photo of Neon futuristic Mumbai skyline/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Regenerate response' }));
    expect(await screen.findByText('2/2')).toBeInTheDocument();
    expect(getActiveMessagePath(useAppStore.getState().conversations[0]).length).toBe(2);

    await user.click(screen.getByRole('button', { name: 'Tweak' }));
    expect((screen.getByLabelText('Message bhaiAI') as HTMLTextAreaElement).value).toBe(
      'Neon futuristic Mumbai skyline',
    );
  });

  it('switches Answer clarity style in the composer and forwards it cleanly', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Answer clarity style' }));
    await user.click(screen.getByRole('menuitem', { name: /Direct & Crisp/i }));
    expect(screen.getByRole('button', { name: 'Answer clarity style' })).toHaveTextContent(
      'Direct',
    );
    expect(useSettingsStore.getState().settings.personalization.tone_style).toBe('concise');
  });

  it('switches from Gemini to Groq within the same conversation seamlessly', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByTitle('Switch Cloud AI model'));
    await user.click(await screen.findByRole('button', { name: /Llama 3\.3 70B Versatile/i }));

    const input = screen.getByLabelText('Message bhaiAI');
    await user.type(input, 'Compare Python and Rust');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText(/Groq reply to/i, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(useAppStore.getState().conversations[0].providerId).toBe('groq');
    expect(useAppStore.getState().conversations[0].modelId).toBe('llama-3.3-70b-versatile');

    // Open Settings -> Data Management and verify SQLite chat count + two-step Clear All Chats
    await user.click(screen.getByRole('button', { name: 'Open Profile and Settings' }));
    await user.click(screen.getByRole('button', { name: 'Data Management' }));
    expect(screen.getByText(/1 conversation\(s\) currently stored/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Clear All Chats/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Clear/i }));
    expect(await screen.findByText(/0 conversation\(s\) currently stored/i)).toBeInTheDocument();
    expect(useAppStore.getState().conversations).toHaveLength(0);
  });

  it('supports Personal Memory (/remember, Settings CRUD) and Voice Read-Aloud TTS', async () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    class MockUtterance {
      text: string;
      lang = '';
      voice: unknown = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    Object.defineProperty(window, 'speechSynthesis', {
      value: { speak: speakMock, cancel: cancelMock, getVoices: () => [] },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: MockUtterance,
      configurable: true,
      writable: true,
    });

    const user = userEvent.setup();
    render(<App />);

    // 1) Save via /remember chat command cleanly
    const input = screen.getByLabelText('Message bhaiAI');
    await user.type(input, '/remember Prefer FastAPI and Tailwind v4');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/Saved to/i)).toBeInTheDocument();

    // 2) Trigger normal AI reply (composer remounts below active message list) and test Read-Aloud (TTS)
    await user.type(screen.getByLabelText('Message bhaiAI'), 'Summarize clean architecture');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/Gemini reply to/i, {}, { timeout: 4000 })).toBeInTheDocument();

    const listenButtons = screen.getAllByRole('button', { name: 'Read response aloud' });
    await user.click(listenButtons[listenButtons.length - 1]);
    expect(speakMock).toHaveBeenCalledTimes(1);

    // 3) Inspect and manage memories inside Settings -> Personal Memory
    await user.click(screen.getByRole('button', { name: 'Open Profile and Settings' }));
    await user.click(screen.getByRole('button', { name: 'Personal Memory' }));
    const settingsDialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(within(settingsDialog).getByText('Prefer FastAPI and Tailwind v4')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Add personal memory'), 'Uses Windows 11 laptop');
    await user.click(screen.getByRole('button', { name: /Save Memory/i }));
    expect(await within(settingsDialog).findByText('Uses Windows 11 laptop')).toBeInTheDocument();

    delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
    delete (window as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance;
  });

  it('opens Developer Project Workspace, pins file context, and previews/applies code diffs from AI chat', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Developer Workspace' }));
    expect(screen.getByRole('complementary', { name: 'Developer Project Workspace' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Project name'), 'demo-site');
    await user.selectOptions(screen.getByLabelText('Project starter template'), 'web-app');
    await user.click(screen.getByRole('button', { name: /Create \/ Open/i }));

    expect(await screen.findByLabelText('Include index.html in AI context')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /New Folder/i }));
    await user.type(screen.getByLabelText('New folder path'), 'src/components');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('src/components/')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Include index.html in AI context'));
    expect(screen.getByText(/Project: demo-site · 1 file\(s\) attached/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Message bhaiAI'), 'Upgrade landing heading');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByRole('button', { name: 'Review and apply 1 file changes' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Review and apply 1 file changes' }));
    expect(await screen.findByRole('dialog', { name: 'Review and Apply Project Changes' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Approve & Apply Changes/i }));

    expect(await screen.findByText(/Applied 1 file change\(s\)/i)).toBeInTheDocument();
  });

  it('assigns persistent /c/<id> URL per chat and reconnects to that exact chat on reload', async () => {
    const user = userEvent.setup();
    const view = render(<App />);

    await user.type(screen.getByLabelText('Message bhaiAI'), 'Persist my chat URL');
    await user.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText(/Gemini reply to/i)).toBeInTheDocument();

    const createdId = useAppStore.getState().activeConversationId!;
    expect(createdId).toMatch(/^conv_/);
    expect(window.location.pathname).toBe(`/c/${createdId}`);

    // Simulate full page refresh on the exact same /c/<id> URL with cleared in-memory active ID
    view.unmount();
    act(() => {
      useAppStore.setState({ conversations: [], activeConversationId: null });
    });

    render(<App />);
    const matches = await screen.findAllByText('Persist my chat URL');
    expect(matches.length).toBeGreaterThanOrEqual(2);
    expect(useAppStore.getState().activeConversationId).toBe(createdId);

    await user.click(screen.getByRole('button', { name: 'Conversation information' }));
    expect(screen.getByText(createdId)).toBeInTheDocument();
    expect(screen.getByText(`/c/${createdId}`)).toBeInTheDocument();
  });

  it('toggles Web Search grounding pill, sends web_search flag, and renders clickable source citations', async () => {
    const user = userEvent.setup();
    render(<App />);

    const searchBtn = screen.getByRole('button', { name: 'Toggle live Web Search' });
    expect(searchBtn).toHaveAttribute('aria-pressed', 'false');
    await user.click(searchBtn);
    expect(searchBtn).toHaveAttribute('aria-pressed', 'true');

    await user.type(screen.getByLabelText('Message bhaiAI'), 'What is latest FastAPI version?');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText(/Sources \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Searched: bhaiai live web search/i)).toBeInTheDocument();

    const fastapiLink = screen.getByRole('link', { name: /FastAPI Docs/i });
    expect(fastapiLink).toHaveAttribute('href', 'https://fastapi.tiangolo.com/');
    expect(fastapiLink).toHaveAttribute('target', '_blank');

    const reactLink = screen.getByRole('link', { name: /React Docs/i });
    expect(reactLink).toHaveAttribute('href', 'https://react.dev/');

    const fetchMock = vi.mocked(window.fetch);
    const streamCall = fetchMock.mock.calls.find(([reqUrl]) =>
      String(reqUrl).endsWith('/api/chat/stream'),
    );
    expect(streamCall).toBeDefined();
    const sentBody = JSON.parse(String(streamCall?.[1]?.body ?? '{}')) as { web_search?: boolean };
    expect(sentBody.web_search).toBe(true);
  });

  it('supports guest access with Sidebar KRUTIX-only Sign In / Register and completes SSO callback session', async () => {
    const assignSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      value: {
        ...originalLocation,
        origin: 'http://127.0.0.1:5173',
        pathname: '/',
        search: '',
        assign: assignSpy,
      },
      configurable: true,
      writable: true,
    });

    const user = userEvent.setup();
    const view = render(<App />);

    // Guest mode shows chat welcome screen plus Sign in / Register buttons in Sidebar (hides user profile)
    expect(screen.getByText('What can I help you build today?')).toBeInTheDocument();
    expect(screen.queryByText('Krushna Kale')).not.toBeInTheDocument();
    expect(screen.queryByText('Software Engineer')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Register' }));

    const dialog = screen.getByRole('dialog', { name: 'KRUTIX Tech Account Authentication' });
    expect(within(dialog).getByText(/Create your/i)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Configure secret/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/KRUTIX SSO client secret/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/KRUTIX_CLIENT_SECRET/i)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Create KRUTIX Tech Account & Sign In/i }));

    expect(assignSpy).toHaveBeenCalledTimes(1);
    const redirectedUrl = new URL(String(assignSpy.mock.calls[0][0]));
    expect(redirectedUrl.origin).toBe('https://krutix-tech.vercel.app');
    expect(redirectedUrl.pathname).toBe('/sso/authorize');
    expect(redirectedUrl.searchParams.get('client_id')).toBe('bhaiai-web');
    expect(redirectedUrl.searchParams.get('intent')).toBe('register');
    const generatedState = redirectedUrl.searchParams.get('state')!;
    expect(generatedState.length).toBeGreaterThan(8);

    // Simulate KRUTIX redirecting browser back to /auth/krutix/callback?code=...&state=...
    view.unmount();
    window.location.pathname = '/auth/krutix/callback';
    window.location.search = `?code=krutix_code_999&state=${encodeURIComponent(generatedState)}`;

    render(<App />);
    expect(await screen.findByText(/Signed in with KRUTIX Tech \(krushna@krutix-tech\.example\)/i)).toBeInTheDocument();
    expect(screen.getByText('Krushna KRUTIX')).toBeInTheDocument();
    expect(screen.getByText('krushna@krutix-tech.example')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open Profile and Settings' }));
    const settingsDialog = await screen.findByRole('dialog', { name: 'Settings' });
    await user.click(within(settingsDialog).getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText(/Signed out of KRUTIX Tech account/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.queryByText('Krushna KRUTIX')).not.toBeInTheDocument();

    Object.defineProperty(window, 'location', {
      value: originalLocation,
      configurable: true,
      writable: true,
    });
  });

  it('auto-opens KRUTIX Sign In popup after 2.5 minutes for guest users, and skips when logged in', async () => {
    vi.useFakeTimers();
    try {
      const view = render(<App />);

      // Flush initial /api/auth/session check (not logged in)
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(
        screen.queryByRole('dialog', { name: 'KRUTIX Tech Account Authentication' }),
      ).not.toBeInTheDocument();

      // Advance past 2.5 minute guest threshold -> login popup appears
      await act(async () => {
        await vi.advanceTimersByTimeAsync(GUEST_LOGIN_PROMPT_DELAY_MS + 100);
      });
      expect(
        screen.getByRole('dialog', { name: 'KRUTIX Tech Account Authentication' }),
      ).toBeInTheDocument();

      // Verify logged-in user does NOT see the popup after 2.5 minutes
      view.unmount();
      const baseFetch = vi.mocked(window.fetch).getMockImplementation()!;
      vi.mocked(window.fetch).mockImplementation(async (input, init) => {
        if (String(input).endsWith('/api/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              user: {
                id: 'usr_1',
                name: 'Krushna KRUTIX',
                email: 'krushna@krutix-tech.example',
                email_verified: true,
                provider: 'google',
                joined_at: '',
                last_login_at: '',
              },
              sso_configured: true,
            }),
            { status: 200 },
          );
        }
        return baseFetch(input, init);
      });

      act(() => {
        useAuthStore.setState({
          authHydrated: false,
          guestPromptShown: false,
          authModalOpen: false,
        });
      });

      render(<App />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(GUEST_LOGIN_PROMPT_DELAY_MS + 100);
      });
      expect(
        screen.queryByRole('dialog', { name: 'KRUTIX Tech Account Authentication' }),
      ).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps sidebar profile card clean without logout icon, places Sign out inside Settings profile section, and isolates chats per KRUTIX account', async () => {
    let activeUser: { id: string; name: string; email: string } | null = {
      id: 'usr_krushna',
      name: 'Krushna',
      email: 'krushna@krutix-tech.example',
    };

    const convsByOwner: Record<string, Array<Record<string, unknown>>> = {
      'user:usr_krushna': [
        {
          id: 'conv_krushna_secret',
          title: 'Krushna Secret Chat',
          createdAt: '2026-12-30T10:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
          pinned: false,
          archived: false,
          temporary: false,
          providerId: 'gemini',
          modelId: 'gemini-2.5-flash',
          rootIds: ['u1'],
          activeRootIndex: 0,
          nodes: {
            u1: {
              id: 'u1',
              role: 'user',
              content: 'My private Krushna prompt',
              createdAt: '2026-12-30T10:00:00.000Z',
              parentId: null,
              childrenIds: ['a1'],
              activeChildIndex: 0,
              status: 'complete',
            },
            a1: {
              id: 'a1',
              role: 'assistant',
              content: 'Private reply only for Krushna.',
              createdAt: '2026-12-30T10:00:01.000Z',
              parentId: 'u1',
              childrenIds: [],
              activeChildIndex: 0,
              status: 'complete',
            },
          },
        },
      ],
      guest: [],
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const owner = activeUser ? `user:${activeUser.id}` : 'guest';
        if (url.endsWith('/api/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: Boolean(activeUser),
              user: activeUser,
              sso_configured: true,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/auth/logout') && init?.method === 'POST') {
          activeUser = null;
          return new Response(
            JSON.stringify({
              authenticated: false,
              user: null,
              sso_configured: true,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/conversations/sync') && init?.method === 'POST') {
          return new Response(
            JSON.stringify({ conversations: convsByOwner[owner] ?? [], count: (convsByOwner[owner] ?? []).length }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/conversations')) {
          return new Response(
            JSON.stringify({ conversations: convsByOwner[owner] ?? [], count: (convsByOwner[owner] ?? []).length }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(READY_GEMINI_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        if (url.endsWith('/api/pollinations/status')) {
          return new Response(JSON.stringify({ configured: false, ok: false, saved: false, message: 'OK', models: [] }), { status: 200 });
        }
        if (url.includes('/api/memories')) {
          return new Response(JSON.stringify({ memories: [], count: 0 }), { status: 200 });
        }
        if (url.endsWith('/api/projects')) {
          return new Response(JSON.stringify({ projects: [], count: 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const user = userEvent.setup();
    render(<App />);

    // Krushna sees private conversation in sidebar
    expect(await screen.findByText('Krushna Secret Chat')).toBeInTheDocument();

    // Sidebar footer profile card has NO logout icon; clicking it opens Settings Profile & Security
    const profileBtn = screen.getByRole('button', { name: 'Open Profile and Settings' });
    expect(screen.queryByRole('button', { name: 'Sign out of KRUTIX account' })).not.toBeInTheDocument();
    expect(profileBtn.className).toContain('rounded-[var(--dia-radius-card)]');

    // Open Profile section inside Settings -> verify KRUTIX Profile & Security card + Sign out
    await user.click(profileBtn);
    const settingsDialog = await screen.findByRole('dialog', { name: 'Settings' });
    expect(within(settingsDialog).getByText('KRUTIX Verified')).toBeInTheDocument();
    expect(within(settingsDialog).getByText('krushna@krutix-tech.example')).toBeInTheDocument();

    // Click Sign out inside the Settings Profile section
    await user.click(within(settingsDialog).getByRole('button', { name: 'Sign out' }));

    // Krushna's private chat must vanish from UI after logout and guest localStorage remains empty
    await waitFor(() => {
      expect(screen.queryByText('Krushna Secret Chat')).not.toBeInTheDocument();
    });
    expect(window.localStorage.getItem('bhaiai.conversations.v1:user:usr_krushna')).toContain('Krushna Secret Chat');
    expect(window.localStorage.getItem('bhaiai.conversations.v1:guest')).toBe('[]');
    expect(window.localStorage.getItem('bhaiai.settings.cache.v2:user:usr_krushna')).toContain('"theme_mode"');
    expect(window.localStorage.getItem('bhaiai.settings.cache.v2:guest')).toContain('"theme_mode"');
  });

  it('includes credentials on uploadAttachment and streamChat fetch requests and drops dead operator helpers', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ id: 'att_1', name: 'note.txt', mime_type: 'text/plain', size_bytes: 2, kind: 'text', url: '/api/uploads/att_1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await api.uploadAttachment(new Blob(['ok'], { type: 'text/plain' }), 'note.txt');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, uploadInit] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(uploadInit.credentials).toBe('same-origin');

    const streamBody = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('event: done\ndata: {"finish_reason":"stop"}\n\n'));
        controller.close();
      },
    });
    fetchSpy.mockResolvedValueOnce(new Response(streamBody, { status: 200 }));
    await api.streamChat(
      {
        requestId: 'req_cred',
        providerId: 'gemini',
        modelId: 'gemini-3-flash-preview',
        messages: [{ role: 'user', content: 'hi' }],
      },
      { onDelta: () => {}, onDone: () => {}, onError: () => {} },
      new AbortController().signal,
    );
    const [, streamInit] = fetchSpy.mock.calls[1] as unknown as [string, RequestInit];
    expect(streamInit.credentials).toBe('same-origin');

    expect((api as Record<string, unknown>).saveKrutixSecret).toBeUndefined();
    expect((api as Record<string, unknown>).deleteProviderKey).toBeUndefined();
  });

  it('opens the Media & File Library from sidebar, filters AI images vs files, and respects user isolation', async () => {
    window.localStorage.setItem(
      'bhaiai.conversations.v1:user:usr_krushna',
      JSON.stringify([
        {
          id: 'conv_media_1',
          title: 'Design Studio Chat',
          createdAt: '2026-12-31T10:00:00.000Z',
          updatedAt: '2026-12-31T10:05:00.000Z',
          pinned: false,
          archived: false,
          temporary: false,
          providerId: 'gemini',
          modelId: 'gemini-3-flash-preview',
          rootIds: ['m1'],
          activeRootIndex: 0,
          nodes: {
            m1: {
              id: 'm1',
              parentId: null,
              role: 'user',
              content: 'Review spec PDF',
              createdAt: '2026-12-31T10:01:00.000Z',
              childrenIds: ['m2'],
              activeChildIndex: 0,
              attachments: [
                {
                  id: 'att_pdf_1',
                  name: 'architecture-spec.pdf',
                  mime_type: 'application/pdf',
                  size_bytes: 2048,
                  kind: 'pdf',
                  url: '/api/uploads/att_pdf_1',
                },
              ],
            },
            m2: {
              id: 'm2',
              parentId: 'm1',
              role: 'assistant',
              content: 'Generated wallpaper',
              createdAt: '2026-12-31T10:02:00.000Z',
              childrenIds: [],
              activeChildIndex: 0,
              generationMode: 'image',
              imagePrompt: 'Futuristic DIA neon skyline',
              imageStyle: 'photorealistic',
              imageDimensions: '1024x1024',
              attachments: [
                {
                  id: 'att_img_1',
                  name: 'skyline.png',
                  mime_type: 'image/png',
                  size_bytes: 4096,
                  kind: 'image',
                  url: '/api/uploads/att_img_1',
                },
              ],
            },
          },
        },
        {
          id: 'conv_archived_media',
          title: 'Archived Assets',
          createdAt: '2026-12-30T10:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
          pinned: false,
          archived: true,
          temporary: false,
          providerId: 'gemini',
          modelId: 'gemini-3-flash-preview',
          rootIds: ['ma1'],
          activeRootIndex: 0,
          nodes: {
            ma1: {
              id: 'ma1',
              parentId: null,
              role: 'user',
              content: 'Old upload',
              createdAt: '2026-12-30T10:00:00.000Z',
              childrenIds: [],
              activeChildIndex: 0,
              attachments: [
                {
                  id: 'att_old_1',
                  name: 'hidden-archived.txt',
                  mime_type: 'text/plain',
                  size_bytes: 120,
                  kind: 'text',
                  url: '/api/uploads/att_old_1',
                },
              ],
            },
          },
        },
      ]),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              user: {
                id: 'usr_krushna',
                name: 'Krushna',
                email: 'krushna@krutix-tech.example',
                emailVerified: true,
                joinedAt: '2026-12-29T17:00:00.000Z',
                provider: 'google',
              },
              sso_configured: true,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/conversations/sync') || url.endsWith('/api/conversations')) {
          const cached = JSON.parse(
            window.localStorage.getItem('bhaiai.conversations.v1:user:usr_krushna') ?? '[]',
          );
          return new Response(JSON.stringify({ conversations: cached, count: cached.length }), { status: 200 });
        }
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(READY_GEMINI_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        if (url.endsWith('/api/pollinations/status')) {
          return new Response(JSON.stringify({ configured: false, ok: false, saved: false, message: 'OK', models: [] }), { status: 200 });
        }
        if (url.includes('/api/memories') || url.endsWith('/api/projects')) {
          return new Response(JSON.stringify({ memories: [], projects: [], count: 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Design Studio Chat');
    await user.click(screen.getByRole('button', { name: /Library/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Media & File Library' });
    expect(within(dialog).getByText('All (2)')).toBeInTheDocument();
    expect(within(dialog).getByText('AI Images (1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Files & Uploads (1)')).toBeInTheDocument();
    expect(within(dialog).getByText('Futuristic DIA neon skyline')).toBeInTheDocument();
    expect(within(dialog).getByText('architecture-spec.pdf')).toBeInTheDocument();
    expect(within(dialog).queryByText('hidden-archived.txt')).not.toBeInTheDocument();

    // Filter to AI Images only
    await user.click(within(dialog).getByRole('button', { name: 'AI Images (1)' }));
    expect(within(dialog).getByText('Futuristic DIA neon skyline')).toBeInTheDocument();
    expect(within(dialog).queryByText('architecture-spec.pdf')).not.toBeInTheDocument();

    // Open preview lightbox & close it
    await user.click(within(dialog).getByAltText('Futuristic DIA neon skyline'));
    expect(within(dialog).getByRole('button', { name: 'Close image preview' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close image preview' }));

    // Jump straight back into the source conversation
    await user.click(within(dialog).getByRole('button', { name: 'Open chat' }));
    expect(screen.queryByRole('dialog', { name: 'Media & File Library' })).not.toBeInTheDocument();
    expect(await screen.findByText('Generated wallpaper')).toBeInTheDocument();
  });

  it('supports in-chat Find navigation, Search Chats Active/Archived tabs, HTML export, and word stats', async () => {
    window.localStorage.setItem(
      'bhaiai.conversations.v1:user:usr_krushna',
      JSON.stringify([
        {
          id: 'conv_active_find',
          title: 'Architecture Review',
          createdAt: '2026-12-31T10:00:00.000Z',
          updatedAt: '2026-12-31T10:05:00.000Z',
          pinned: false,
          archived: false,
          temporary: false,
          providerId: 'gemini',
          modelId: 'gemini-3-flash-preview',
          rootIds: ['n1'],
          activeRootIndex: 0,
          nodes: {
            n1: {
              id: 'n1',
              parentId: null,
              role: 'user',
              content: 'Explain FastAPI middleware pipeline',
              createdAt: '2026-12-31T10:01:00.000Z',
              childrenIds: ['n2'],
              activeChildIndex: 0,
            },
            n2: {
              id: 'n2',
              parentId: 'n1',
              role: 'assistant',
              content: 'FastAPI processes requests through ASGI middleware cleanly.',
              createdAt: '2026-12-31T10:02:00.000Z',
              childrenIds: [],
              activeChildIndex: 0,
            },
          },
        },
        {
          id: 'conv_arch_find',
          title: 'Archived Legacy Notes',
          createdAt: '2026-12-29T10:00:00.000Z',
          updatedAt: '2026-12-29T10:00:00.000Z',
          pinned: false,
          archived: true,
          temporary: false,
          providerId: 'gemini',
          modelId: 'gemini-3-flash-preview',
          rootIds: ['a1'],
          activeRootIndex: 0,
          nodes: {
            a1: {
              id: 'a1',
              parentId: null,
              role: 'user',
              content: 'Old milestone recap',
              createdAt: '2026-12-29T10:00:00.000Z',
              childrenIds: [],
              activeChildIndex: 0,
            },
          },
        },
      ]),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              user: {
                id: 'usr_krushna',
                name: 'Krushna',
                email: 'krushna@krutix-tech.example',
                emailVerified: true,
                joinedAt: '2026-12-29T17:00:00.000Z',
                provider: 'google',
              },
              sso_configured: true,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/conversations/sync') || url.endsWith('/api/conversations')) {
          const cached = JSON.parse(
            window.localStorage.getItem('bhaiai.conversations.v1:user:usr_krushna') ?? '[]',
          );
          return new Response(JSON.stringify({ conversations: cached, count: cached.length }), { status: 200 });
        }
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(READY_GEMINI_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        if (url.endsWith('/api/pollinations/status')) {
          return new Response(JSON.stringify({ configured: false, ok: false, saved: false, message: 'OK', models: [] }), { status: 200 });
        }
        if (url.includes('/api/memories') || url.endsWith('/api/projects')) {
          return new Response(JSON.stringify({ memories: [], projects: [], count: 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByText('Architecture Review'));

    // 1. In-Chat Find bar
    await user.click(screen.getByRole('button', { name: 'Find in conversation' }));
    const findInput = screen.getByRole('textbox', { name: 'Search current conversation' });
    await user.type(findInput, 'FastAPI');
    expect(screen.getByText('1/2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next match' }));
    expect(screen.getByText('2/2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close find bar' }));

    // 2. Export Conversation HTML report button
    await user.click(screen.getByRole('button', { name: 'Share conversation' }));
    const exportDialog = await screen.findByRole('dialog', { name: 'Export Conversation' });
    expect(within(exportDialog).getByRole('button', { name: /Download \.html/i })).toBeInTheDocument();
    await user.click(within(exportDialog).getByRole('button', { name: /Close Export Conversation/i }));

    // 3. Conversation Info word count & timestamps
    await user.click(screen.getByRole('button', { name: 'Conversation information' }));
    const infoDialog = await screen.findByRole('dialog', { name: 'Conversation Information' });
    expect(within(infoDialog).getByText('Words (Active Path)')).toBeInTheDocument();
    await user.click(within(infoDialog).getByRole('button', { name: /Close Conversation Information/i }));

    // 4. Search Chats Active / Archived tabs + Restore
    await user.click(screen.getByRole('button', { name: /Search Chats/i }));
    const searchDialog = await screen.findByRole('dialog', { name: 'Search Chats' });
    expect(within(searchDialog).getByRole('button', { name: 'Active (1)' })).toBeInTheDocument();
    expect(within(searchDialog).getByRole('button', { name: 'Archived (1)' })).toBeInTheDocument();
    await user.click(within(searchDialog).getByRole('button', { name: 'Archived (1)' }));
    expect(within(searchDialog).getByText('Archived Legacy Notes')).toBeInTheDocument();
    await user.click(within(searchDialog).getByRole('button', { name: /Restore/i }));
    expect(within(searchDialog).getByRole('button', { name: 'Active (2)' })).toBeInTheDocument();
  });

  it('displays active sessions in Settings Profile & Security and supports revoking other or all devices', async () => {
    let activeUser: {
      id: string;
      name: string;
      email: string;
      email_verified: boolean;
      provider: string;
      joined_at: string;
      last_login_at: string;
    } | null = {
      id: 'usr_krushna',
      name: 'Krushna',
      email: 'krushna@krutix-tech.example',
      email_verified: true,
      provider: 'google',
      joined_at: '2026-12-29T17:00:00.000Z',
      last_login_at: '2027-01-02T09:00:00.000Z',
    };
    let sessions = [
      {
        session_id: 'sess_cur1',
        created_at: '2027-01-02T09:00:00.000Z',
        expires_at: '2027-01-16T09:00:00.000Z',
        current: true,
      },
      {
        session_id: 'sess_oth2',
        created_at: '2027-01-01T12:00:00.000Z',
        expires_at: '2027-01-15T12:00:00.000Z',
        current: false,
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/session')) {
          return new Response(
            JSON.stringify({
              authenticated: Boolean(activeUser),
              user: activeUser,
              sso_configured: true,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/auth/sessions')) {
          return new Response(
            JSON.stringify({ active_count: sessions.length, sessions }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/auth/sessions/revoke-others') && init?.method === 'POST') {
          const before = sessions.length;
          sessions = sessions.filter((s) => s.current);
          return new Response(
            JSON.stringify({
              active_count: sessions.length,
              revoked_count: before - sessions.length,
              sessions,
            }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/auth/logout-all') && init?.method === 'POST') {
          activeUser = null;
          sessions = [];
          return new Response(
            JSON.stringify({ authenticated: false, user: null, sso_configured: true }),
            { status: 200 },
          );
        }
        if (url.endsWith('/api/conversations/sync') || url.endsWith('/api/conversations')) {
          return new Response(JSON.stringify({ conversations: [], count: 0 }), { status: 200 });
        }
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(READY_GEMINI_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        if (url.endsWith('/api/pollinations/status')) {
          return new Response(JSON.stringify({ configured: false, ok: false, saved: false, message: 'OK', models: [] }), { status: 200 });
        }
        if (url.includes('/api/memories') || url.endsWith('/api/projects')) {
          return new Response(JSON.stringify({ memories: [], projects: [], count: 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      }),
    );

    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('krushna@krutix-tech.example');
    const profileBtn = screen.getByRole('button', { name: 'Open Profile and Settings' });
    await user.click(profileBtn);
    const settingsDialog = await screen.findByRole('dialog', { name: 'Settings' });

    expect(await within(settingsDialog).findByText('Active Sessions (2)')).toBeInTheDocument();
    await user.click(within(settingsDialog).getByRole('button', { name: 'Sign out other devices' }));
    expect(await within(settingsDialog).findByText('Active Sessions (1)')).toBeInTheDocument();
    expect(within(settingsDialog).getByText(/Signed out 1 other device session/i)).toBeInTheDocument();

    await user.click(within(settingsDialog).getByRole('button', { name: 'Sign out all devices' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument();
    });
    expect(await screen.findByRole('button', { name: /Sign in/i })).toBeInTheDocument();
  });
});
