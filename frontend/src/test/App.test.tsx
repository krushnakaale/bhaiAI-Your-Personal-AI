import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import {
  DEFAULT_SETTINGS,
  EMPTY_PROVIDERS_STATUS,
  useSettingsStore,
} from '@/state/useSettingsStore';
import { useAppStore } from '@/state/useAppStore';
import type { ProvidersStatusResponse, UsageStatsResponse } from '@/types/bhaiai';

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
      configured: false,
      reachable: false,
      status: 'planned',
      message: 'Secondary cloud provider unlocks after Gemini chat verification.',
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
    let serverSettings = structuredClone(DEFAULT_SETTINGS);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/settings') && init?.method === 'PATCH') {
          const patch = JSON.parse(String(init.body));
          serverSettings = {
            ...serverSettings,
            ...patch,
            appearance: { ...serverSettings.appearance, ...(patch.appearance ?? {}) },
          };
          return new Response(JSON.stringify(serverSettings), { status: 200 });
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
        if (url.endsWith('/api/chat/stream')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            messages?: Array<{ role: string; content: string }>;
          };
          const lastUser = body.messages?.[body.messages.length - 1]?.content ?? '';
          return new Response(
            makeSseStream([
              {
                event: 'start',
                data: {
                  request_id: 'req_1',
                  provider_id: 'gemini',
                  model_id: 'gemini-2.5-flash',
                },
              },
              {
                event: 'delta',
                data: {
                  text: `Gemini reply to **${lastUser}**\n\n\`\`\`python\nprint("ok")\n\`\`\``,
                },
              },
              {
                event: 'done',
                data: {
                  finish_reason: 'stop',
                  usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
                },
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    act(() => {
      useSettingsStore.setState({
        settings: structuredClone(DEFAULT_SETTINGS),
        providersStatus: READY_GEMINI_STATUS,
        usageStats: EMPTY_USAGE,
        checkingProviders: false,
        backendOnline: true,
        syncError: null,
        loading: false,
      });
      useAppStore.setState({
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
      });
    });
  });

  it('shows Google Gemini setup prompt when unconfigured and removes Ollama completely', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/api/settings')) {
          return new Response(JSON.stringify(DEFAULT_SETTINGS), { status: 200 });
        }
        if (url.endsWith('/api/providers/status')) {
          return new Response(JSON.stringify(EMPTY_PROVIDERS_STATUS), { status: 200 });
        }
        if (url.endsWith('/api/usage')) {
          return new Response(JSON.stringify(EMPTY_USAGE), { status: 200 });
        }
        return new Response('{}', { status: 404 });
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
    expect(
      await screen.findByText(/Google Gemini API key required to start chatting/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: /Configure Gemini Key/i }));
    expect(screen.getByLabelText('Gemini API key')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Ollama/i)).not.toBeInTheDocument();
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
});
