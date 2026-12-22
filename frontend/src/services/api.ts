import type {
  BhaiAISettings,
  DeepPartial,
  HealthResponse,
  ModelCatalogResponse,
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
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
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
  getModelCatalog: () =>
    requestJson<ModelCatalogResponse>('/models/catalog', { cache: 'no-store' }),
};
