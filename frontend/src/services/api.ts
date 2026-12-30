import type {
  BhaiAISettings,
  ChatAttachment,
  Conversation,
  DeepPartial,
  HealthResponse,
  ImageAspectRatio,
  ImageGenerateResponse,
  ImageQuality,
  ImageStylePreset,
  KrutixAuthStatusResponse,
  MemoriesListResponse,
  MemoryCategory,
  MemoryItem,
  PollinationsStatusResponse,
  ProjectApplyResponse,
  ProjectFileDiff,
  ProjectFileProposal,
  ProjectItem,
  ProjectTemplate,
  ProjectTreeEntry,
  ProviderId,
  ProvidersStatusResponse,
  TokenUsage,
  ToneStyle,
  UsageStatsResponse,
  VerifyProviderKeyResponse,
  WebSourceItem,
} from '@/types/bhaiai';

const BACKEND_ORIGIN = (
  (import.meta.env.VITE_API_BASE as string | undefined) || ''
).replace(/\/+$/, '');
const API_BASE = BACKEND_ORIGIN ? `${BACKEND_ORIGIN}/api` : '/api';

export function resolveBackendUrl(pathOrUrl: string): string {
  if (!pathOrUrl) return pathOrUrl;
  if (/^(https?:|data:|blob:)/i.test(pathOrUrl) || !BACKEND_ORIGIN) {
    return pathOrUrl;
  }
  return `${BACKEND_ORIGIN}${pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`}`;
}

function authHeaders(): Record<string, string> {
  const token =
    ((import.meta.env.VITE_ACCESS_TOKEN as string | undefined) || '').trim() ||
    (typeof window !== 'undefined' ? window.localStorage.getItem('bhaiai.access_token') || '' : '');
  return token ? { 'X-BhaiAI-Token': token } : {};
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: BACKEND_ORIGIN ? 'include' : 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const text = await response.text();
      if (text) {
        const parsed = JSON.parse(text) as { detail?: string };
        message = parsed.detail || text;
      }
    } catch {
      /* keep fallback status message */
    }
    throw new Error(message);
  }

  return (await response.json()) as T;
}

export interface StreamChatParams {
  requestId: string;
  providerId: ProviderId;
  modelId: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
    attachment_ids?: string[];
  }>;
  responseStyle?: ToneStyle;
  webSearch?: boolean;
  temperature?: number;
  timeoutSec?: number;
  projectId?: string;
  contextFiles?: string[];
}

export interface StreamChatCallbacks {
  onStart?: (info: { request_id: string; provider_id: string; model_id: string }) => void;
  onNotice?: (info: { message: string; model_id?: string }) => void;
  onSources?: (info: { queries?: string[]; sources?: WebSourceItem[] }) => void;
  onDelta: (text: string) => void;
  onDone: (info: { finish_reason?: string; model_id?: string; usage?: TokenUsage }) => void;
  onError: (message: string, code?: string) => void;
}

export const api = {
  health: () => requestJson<HealthResponse>('/health', { cache: 'no-store' }),
  getAuthSession: () =>
    requestJson<KrutixAuthStatusResponse>('/auth/session', { cache: 'no-store' }),
  getKrutixAuthorizeUrl: (
    intent: 'login' | 'register',
    redirectUri: string,
    state: string,
  ) =>
    requestJson<{ authorize_url: string; intent: 'login' | 'register'; state: string }>(
      `/auth/krutix/url?intent=${encodeURIComponent(intent)}&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`,
      { cache: 'no-store' },
    ),
  exchangeKrutixCallback: (code: string, redirectUri: string) =>
    requestJson<KrutixAuthStatusResponse>('/auth/krutix/callback', {
      method: 'POST',
      body: JSON.stringify({ code, redirect_uri: redirectUri }),
    }),
  logoutAuthSession: () =>
    requestJson<KrutixAuthStatusResponse>('/auth/logout', { method: 'POST' }),
  saveKrutixSecret: (clientSecret: string) =>
    requestJson<{
      ok: boolean;
      saved: boolean;
      sso_configured: boolean;
      message: string;
    }>('/auth/krutix/secret', {
      method: 'POST',
      body: JSON.stringify({ client_secret: clientSecret }),
    }),
  deleteKrutixSecret: () =>
    requestJson<{ removed: boolean; sso_configured: boolean }>('/auth/krutix/secret', {
      method: 'DELETE',
    }),
  getSettings: () => requestJson<BhaiAISettings>('/settings', { cache: 'no-store' }),
  patchSettings: (patch: DeepPartial<BhaiAISettings>) =>
    requestJson<BhaiAISettings>('/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  resetSettings: () =>
    requestJson<BhaiAISettings>('/settings/reset', {
      method: 'POST',
    }),

  getUsageStats: () => requestJson<UsageStatsResponse>('/usage', { cache: 'no-store' }),
  resetUsageStats: () =>
    requestJson<UsageStatsResponse>('/usage/reset', { method: 'POST' }),

  listConversations: () =>
    requestJson<{ conversations: Conversation[]; count: number }>('/conversations', {
      cache: 'no-store',
    }),
  syncConversations: (conversations: Conversation[]) =>
    requestJson<{ conversations: Conversation[]; count: number }>('/conversations/sync', {
      method: 'POST',
      body: JSON.stringify({ conversations }),
    }),
  saveConversation: (conversation: Conversation) =>
    requestJson<Conversation>(`/conversations/${encodeURIComponent(conversation.id)}`, {
      method: 'PUT',
      body: JSON.stringify(conversation),
    }),
  deleteConversation: (conversationId: string) =>
    requestJson<{ deleted: boolean }>(
      `/conversations/${encodeURIComponent(conversationId)}`,
      { method: 'DELETE' },
    ),
  clearAllConversations: () =>
    requestJson<{ deleted_count: number }>('/conversations', {
      method: 'DELETE',
    }),

  listMemories: (query = '') =>
    requestJson<MemoriesListResponse>(
      query.trim() ? `/memories?q=${encodeURIComponent(query.trim())}` : '/memories',
      { cache: 'no-store' },
    ),
  createMemory: (payload: {
    content: string;
    category?: MemoryCategory;
    pinned?: boolean;
  }) =>
    requestJson<MemoryItem>('/memories', {
      method: 'POST',
      body: JSON.stringify({
        content: payload.content,
        category: payload.category ?? 'fact',
        pinned: payload.pinned ?? false,
      }),
    }),
  updateMemory: (
    memoryId: string,
    payload: { content?: string; category?: MemoryCategory; pinned?: boolean },
  ) =>
    requestJson<MemoryItem>(`/memories/${encodeURIComponent(memoryId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteMemory: (memoryId: string) =>
    requestJson<{ deleted: boolean }>(`/memories/${encodeURIComponent(memoryId)}`, {
      method: 'DELETE',
    }),
  clearAllMemories: () =>
    requestJson<{ deleted_count: number }>('/memories', {
      method: 'DELETE',
    }),

  listProjects: () =>
    requestJson<{ projects: ProjectItem[]; count: number }>('/projects', {
      cache: 'no-store',
    }),
  createProject: (payload: {
    name: string;
    root_path?: string;
    description?: string;
    create_if_missing?: boolean;
    starter_template?: ProjectTemplate;
  }) =>
    requestJson<ProjectItem>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteProject: (projectId: string) =>
    requestJson<{ removed: boolean }>(`/projects/${encodeURIComponent(projectId)}`, {
      method: 'DELETE',
    }),
  getProjectTree: (projectId: string) =>
    requestJson<{ project: ProjectItem; entries: ProjectTreeEntry[]; truncated: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/tree`,
      { cache: 'no-store' },
    ),
  readProjectFile: (projectId: string, path: string) =>
    requestJson<{ path: string; content: string; size_bytes: number; truncated: boolean }>(
      `/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(path)}`,
      { cache: 'no-store' },
    ),
  previewProjectChanges: (projectId: string, changes: ProjectFileProposal[]) =>
    requestJson<{ results: ProjectFileDiff[] }>(
      `/projects/${encodeURIComponent(projectId)}/preview`,
      {
        method: 'POST',
        body: JSON.stringify({ changes }),
      },
    ),
  applyProjectChanges: (projectId: string, changes: ProjectFileProposal[]) =>
    requestJson<ProjectApplyResponse>(
      `/projects/${encodeURIComponent(projectId)}/apply`,
      {
        method: 'POST',
        body: JSON.stringify({ changes }),
      },
    ),
  createProjectFolder: (projectId: string, path: string) =>
    requestJson<{ ok: boolean; path: string }>(
      `/projects/${encodeURIComponent(projectId)}/folders`,
      {
        method: 'POST',
        body: JSON.stringify({ path }),
      },
    ),
  getProjectArchiveUrl: (projectId: string) =>
    resolveBackendUrl(`/api/projects/${encodeURIComponent(projectId)}/archive`),

  getProvidersStatus: () =>
    requestJson<ProvidersStatusResponse>('/providers/status', { cache: 'no-store' }),

  verifyProviderKey: (providerId: ProviderId, apiKey: string, save = true) =>
    requestJson<VerifyProviderKeyResponse>(`/providers/${providerId}/verify`, {
      method: 'POST',
      body: JSON.stringify({ api_key: apiKey, save }),
    }),

  testSavedProvider: (providerId: ProviderId) =>
    requestJson<VerifyProviderKeyResponse>(`/providers/${providerId}/test`, {
      method: 'POST',
    }),

  deleteProviderKey: (providerId: ProviderId) =>
    requestJson<{ removed: boolean }>(`/providers/${providerId}/key`, {
      method: 'DELETE',
    }),

  verifyGeminiKey: (apiKey: string, save = true) =>
    requestJson<VerifyProviderKeyResponse>('/providers/gemini/verify', {
      method: 'POST',
      body: JSON.stringify({ api_key: apiKey, save }),
    }),

  testSavedGemini: () =>
    requestJson<VerifyProviderKeyResponse>('/providers/gemini/test', {
      method: 'POST',
    }),

  deleteGeminiKey: () =>
    requestJson<{ removed: boolean }>('/providers/gemini/key', {
      method: 'DELETE',
    }),

  getPollinationsStatus: () =>
    requestJson<PollinationsStatusResponse>('/providers/pollinations/status', {
      cache: 'no-store',
    }),

  verifyPollinationsKey: (apiKey: string, save = true) =>
    requestJson<PollinationsStatusResponse>('/providers/pollinations/verify', {
      method: 'POST',
      body: JSON.stringify({ api_key: apiKey, save }),
    }),

  testSavedPollinations: () =>
    requestJson<PollinationsStatusResponse>('/providers/pollinations/test', {
      method: 'POST',
    }),

  deletePollinationsKey: () =>
    requestJson<{ removed: boolean }>('/providers/pollinations/key', {
      method: 'DELETE',
    }),

  uploadAttachment: async (file: Blob, filename?: string): Promise<ChatAttachment> => {
    const resolvedName =
      filename || (file instanceof File && file.name ? file.name : 'attachment');
    const response = await fetch(
      `${API_BASE}/uploads?filename=${encodeURIComponent(resolvedName)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          ...authHeaders(),
        },
        body: file,
      },
    );
    if (!response.ok) {
      let message = `Upload failed (HTTP ${response.status})`;
      try {
        const raw = await response.text();
        if (raw) {
          const parsed = JSON.parse(raw) as { detail?: string };
          message = parsed.detail || raw;
        }
      } catch {
        /* keep fallback message */
      }
      throw new Error(message);
    }
    return (await response.json()) as ChatAttachment;
  },

  deleteAttachment: (attachmentId: string) =>
    requestJson<{ deleted: boolean }>(`/uploads/${encodeURIComponent(attachmentId)}`, {
      method: 'DELETE',
    }),

  generateImage: (
    params: {
      requestId?: string;
      prompt: string;
      modelId?: string;
      imageModel?: string;
      aspectRatio?: ImageAspectRatio;
      style?: ImageStylePreset;
      quality?: ImageQuality;
      autoEnhance?: boolean;
      negativePrompt?: string;
      referenceAttachmentIds?: string[];
    },
    signal?: AbortSignal,
  ) =>
    requestJson<ImageGenerateResponse>('/images/generate', {
      method: 'POST',
      body: JSON.stringify({
        request_id: params.requestId,
        prompt: params.prompt,
        model_id: params.modelId,
        image_model: params.imageModel,
        aspect_ratio: params.aspectRatio ?? '1:1',
        style: params.style ?? 'realistic',
        quality: params.quality ?? 'standard',
        auto_enhance: params.autoEnhance ?? true,
        negative_prompt: params.negativePrompt ?? '',
        reference_attachment_ids: params.referenceAttachmentIds ?? [],
      }),
      signal,
    }),

  cancelChat: (requestId: string) =>
    requestJson<{ request_id: string; cancelled: boolean }>(
      `/chat/cancel/${encodeURIComponent(requestId)}`,
      { method: 'POST' },
    ),

  streamChat: async (
    params: StreamChatParams,
    callbacks: StreamChatCallbacks,
    signal: AbortSignal,
  ): Promise<void> => {
    const response = await fetch(`${API_BASE}/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({
        request_id: params.requestId,
        provider_id: params.providerId,
        model_id: params.modelId,
        messages: params.messages,
        response_style: params.responseStyle,
        web_search: Boolean(params.webSearch),
        temperature: params.temperature,
        timeout_sec: params.timeoutSec ?? 60,
        project_id: params.projectId,
        context_files: params.contextFiles ?? [],
      }),
      signal,
    });

    if (!response.ok || !response.body) {
      let errMsg = `AI request failed (HTTP ${response.status})`;
      try {
        const raw = await response.text();
        if (raw) {
          const parsed = JSON.parse(raw) as { detail?: string };
          errMsg = parsed.detail || raw;
        }
      } catch {
        /* ignore parse error */
      }
      callbacks.onError(errMsg, `HTTP_${response.status}`);
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;

    const processEventBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (dataLines.length === 0) return;

      let data: Record<string, unknown>;
      try {
        data = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      } catch {
        return;
      }

      if (eventName === 'start') {
        callbacks.onStart?.(
          data as { request_id: string; provider_id: string; model_id: string },
        );
      } else if (eventName === 'notice') {
        callbacks.onNotice?.({
          message: typeof data.message === 'string' ? data.message : '',
          model_id: typeof data.model_id === 'string' ? data.model_id : undefined,
        });
      } else if (eventName === 'sources') {
        callbacks.onSources?.({
          queries: Array.isArray(data.queries)
            ? data.queries.filter((q): q is string => typeof q === 'string')
            : undefined,
          sources: Array.isArray(data.sources)
            ? (data.sources as WebSourceItem[]).filter(
                (item) =>
                  Boolean(item) &&
                  typeof item.title === 'string' &&
                  typeof item.url === 'string',
              )
            : undefined,
        });
      } else if (eventName === 'delta') {
        const text = typeof data.text === 'string' ? data.text : '';
        if (text) callbacks.onDelta(text);
      } else if (eventName === 'error') {
        finished = true;
        callbacks.onError(
          typeof data.message === 'string' ? data.message : 'Streaming failed',
          typeof data.code === 'string' ? data.code : undefined,
        );
      } else if (eventName === 'done') {
        finished = true;
        callbacks.onDone({
          finish_reason:
            typeof data.finish_reason === 'string' ? data.finish_reason : 'stop',
          model_id: typeof data.model_id === 'string' ? data.model_id : undefined,
          usage: data.usage as TokenUsage | undefined,
        });
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() ?? '';
        for (const block of parts) {
          if (block.trim()) processEventBlock(block);
        }
      }
      if (buffer.trim()) {
        processEventBlock(buffer);
      }
      if (!finished) {
        callbacks.onDone({ finish_reason: 'eof' });
      }
    } finally {
      reader.releaseLock();
    }
  },
};
