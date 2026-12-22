import type {
  BhaiAISettings,
  DeepPartial,
  HealthResponse,
  ProviderId,
  ProvidersStatusResponse,
  TokenUsage,
  UsageStatsResponse,
  VerifyGeminiKeyResponse,
} from '@/types/bhaiai';

const API_BASE = '/api';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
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
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  temperature?: number;
  timeoutSec?: number;
}

export interface StreamChatCallbacks {
  onStart?: (info: { request_id: string; provider_id: string; model_id: string }) => void;
  onNotice?: (info: { message: string; model_id?: string }) => void;
  onDelta: (text: string) => void;
  onDone: (info: { finish_reason?: string; model_id?: string; usage?: TokenUsage }) => void;
  onError: (message: string, code?: string) => void;
}

export const api = {
  health: () => requestJson<HealthResponse>('/health', { cache: 'no-store' }),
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

  getProvidersStatus: () =>
    requestJson<ProvidersStatusResponse>('/providers/status', { cache: 'no-store' }),

  verifyGeminiKey: (apiKey: string, save = true) =>
    requestJson<VerifyGeminiKeyResponse>('/providers/gemini/verify', {
      method: 'POST',
      body: JSON.stringify({ api_key: apiKey, save }),
    }),

  testSavedGemini: () =>
    requestJson<VerifyGeminiKeyResponse>('/providers/gemini/test', {
      method: 'POST',
    }),

  deleteGeminiKey: () =>
    requestJson<{ removed: boolean }>('/providers/gemini/key', {
      method: 'DELETE',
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        request_id: params.requestId,
        provider_id: params.providerId,
        model_id: params.modelId,
        messages: params.messages,
        temperature: params.temperature,
        timeout_sec: params.timeoutSec ?? 60,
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
