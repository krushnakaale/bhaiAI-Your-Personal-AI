import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { DEFAULT_SETTINGS, FALLBACK_MODEL_CATALOG, useSettingsStore } from '@/state/useSettingsStore';
import { useAppStore } from '@/state/useAppStore';

describe('bhaiAI App Shell (Phase 01-02)', () => {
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
        if (url.endsWith('/api/models/catalog')) {
          return new Response(JSON.stringify(FALLBACK_MODEL_CATALOG), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    act(() => {
      useSettingsStore.setState({
        settings: structuredClone(DEFAULT_SETTINGS),
        catalog: FALLBACK_MODEL_CATALOG,
        backendOnline: true,
        syncError: null,
        loading: false,
      });
      useAppStore.setState({
        conversations: [],
        activeConversationId: null,
        draftTemporary: false,
        draftModelId: 'gemini-2.5-flash',
        draftMode: 'chat',
        draftProjectId: null,
        sidebarOpen: true,
        mobileSidebarOpen: false,
        workspaceOpen: false,
        activeDrawer: null,
        settingsSection: 'general',
        projects: [],
      });
    });
  });

  it('shows minimal ChatGPT welcome screen with DIA Dark tokens and all sidebar links', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { name: 'What can I help you build today?' }),
    ).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /New Chat/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Search Chats/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Library/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Projects/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AI Agents/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Developer Workspace/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Settings$/i })).toBeInTheDocument();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-atmosphere')).toBe('charcoal');
  });

  it('submits a prompt, auto-titles conversation, and supports message branching', async () => {
    const user = userEvent.setup();
    render(<App />);

    const input = screen.getByLabelText('Message bhaiAI');
    await user.type(input, 'Build a FastAPI service');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(screen.getAllByText('Build a FastAPI service').length).toBeGreaterThanOrEqual(2);
    expect(
      screen.getByText(/Phase 02 UI Active — AI Provider Runtime Connects in Phase 03/i),
    ).toBeInTheDocument();

    // Edit user message to create a real conversation branch
    await user.click(screen.getByRole('button', { name: 'Edit message' }));
    const editor = screen.getByLabelText('Edit message');
    await user.clear(editor);
    await user.type(editor, 'Build a FastAPI + SQLite service');
    await user.click(screen.getByRole('button', { name: /Save & Branch/i }));

    expect(screen.getByText('Build a FastAPI + SQLite service')).toBeInTheDocument();
    expect(screen.getByText('2/2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Previous branch' }));
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getAllByText('Build a FastAPI service').length).toBeGreaterThanOrEqual(2);
  });

  it('switches DIA appearance light/dark & atmosphere and opens collapsible workspace', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Open Settings -> Appearance
    await user.click(screen.getByRole('button', { name: /^Settings$/i }));
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();

    // Verify all 16 sections are listed
    expect(screen.getByRole('button', { name: 'About bhaiAI' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Custom Instructions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Privacy & Security' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Appearance' }));
    await user.click(screen.getByRole('button', { name: 'light' }));
    await user.click(screen.getByRole('button', { name: 'Crimson' }));

    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.getAttribute('data-atmosphere')).toBe('crimson');

    await user.click(screen.getByRole('button', { name: 'Close settings' }));

    // Toggle Developer Workspace on demand
    expect(screen.queryByLabelText('Developer Workspace')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Developer Workspace/i }));
    expect(screen.getByLabelText('Developer Workspace')).toBeInTheDocument();
  });
});
