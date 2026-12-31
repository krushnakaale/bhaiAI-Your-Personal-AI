import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  ChatAttachment,
  ComposerMode,
  Conversation,
  ImageAspectRatio,
  ImageQuality,
  ImageStylePreset,
  LiveModelItem,
  MessageNode,
  ProviderId,
  SettingsSectionId,
  TokenUsage,
  ToneStyle,
} from '@/types/bhaiai';

const CONVERSATIONS_STORAGE_KEY = 'bhaiai.conversations.v1';

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function deriveConversationTitle(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Chat';
  if (cleaned.length <= 46) return cleaned;
  return `${cleaned.slice(0, 44).trimEnd()}…`;
}

export function detectImageGenerationIntent(prompt: string, hasAttachments = false): boolean {
  const trimmed = prompt.trim();
  if (!trimmed || hasAttachments) return false;
  if (
    /\b(code|html|css|svg|react|python|javascript|typescript|script|component|function|tag|tutorial|how to|explain|why|api|endpoint|upload|analyze|describe|summarize|what is in)\b/i.test(
      trimmed,
    )
  ) {
    return false;
  }

  const imageNoun =
    /\b(image|img|images|imgs|picture|pic|photo|photos|artwork|illustration|wallpaper|logo|poster|icon|portrait|avatar|banner|thumbnail|chitra|tasveer)\b|फोटो|चित्र/i;
  const creationVerb =
    /\b(generate|create|draw|make|render|design|paint|sketch|produce|want|need|show|give|banav|banvo|banvun|banao|kadh|kadhun|pahije|havi|hava)\b/i;

  if (imageNoun.test(trimmed) && creationVerb.test(trimmed)) {
    return true;
  }

  return /^(?:please\s+)?(?:draw|sketch|paint)\s+(?:me\s+)?(?:a|an)\s+[a-z0-9]/i.test(trimmed);
}

export function getActiveMessagePath(conversation: Conversation | null): MessageNode[] {
  if (!conversation || conversation.rootIds.length === 0) return [];
  const path: MessageNode[] = [];
  const rootId =
    conversation.rootIds[conversation.activeRootIndex] ?? conversation.rootIds[0];
  let current: MessageNode | undefined = conversation.nodes[rootId];

  while (current) {
    path.push(current);
    if (!current.childrenIds.length) break;
    const childId: string =
      current.childrenIds[current.activeChildIndex] ?? current.childrenIds[0];
    current = conversation.nodes[childId];
  }

  return path;
}

export function getContextMessagesBeforeNode(
  conversation: Conversation,
  targetNodeId: string,
): Array<{ role: 'user' | 'assistant'; content: string; attachment_ids?: string[] }> {
  const chain: MessageNode[] = [];
  let cursor: MessageNode | undefined = conversation.nodes[targetNodeId];
  while (cursor) {
    chain.push(cursor);
    cursor = cursor.parentId ? conversation.nodes[cursor.parentId] : undefined;
  }
  chain.reverse();
  return chain
    .filter(
      (n) =>
        n.status !== 'error' &&
        (n.content.trim().length > 0 || (n.attachments?.length ?? 0) > 0),
    )
    .map((n) => ({
      role: n.role,
      content: n.content,
      attachment_ids:
        n.attachments && n.attachments.length > 0
          ? n.attachments.map((att) => att.id)
          : undefined,
    }));
}

export function getBranchSiblingInfo(
  conversation: Conversation,
  nodeId: string,
): { index: number; total: number } | null {
  const node = conversation.nodes[nodeId];
  if (!node) return null;
  const siblings = node.parentId
    ? conversation.nodes[node.parentId]?.childrenIds ?? []
    : conversation.rootIds;
  if (siblings.length <= 1) return null;
  const idx = siblings.indexOf(nodeId);
  return { index: idx === -1 ? 0 : idx, total: siblings.length };
}

function makeConversation(params: {
  providerId: ProviderId;
  modelId: string;
  temporary?: boolean;
}): Conversation {
  const timestamp = nowIso();
  return {
    id: createId('conv'),
    title: params.temporary ? 'Temporary Chat' : 'New Chat',
    createdAt: timestamp,
    updatedAt: timestamp,
    pinned: false,
    archived: false,
    temporary: Boolean(params.temporary),
    providerId: params.providerId,
    modelId: params.modelId,
    nodes: {},
    rootIds: [],
    activeRootIndex: 0,
  };
}

function getScopedConversationsKey(scope = 'guest'): string {
  const safe = (scope || 'guest').trim() || 'guest';
  return `${CONVERSATIONS_STORAGE_KEY}:${safe}`;
}

function loadPersistedConversations(scope = 'guest'): Conversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getScopedConversationsKey(scope));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<Conversation>>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => !c.temporary && c.id && c.nodes && c.rootIds)
      .map((c) => ({
        id: c.id!,
        title: c.title || 'New Chat',
        createdAt: c.createdAt || nowIso(),
        updatedAt: c.updatedAt || nowIso(),
        pinned: Boolean(c.pinned),
        archived: Boolean(c.archived),
        temporary: false,
        providerId:
          c.providerId === 'groq' || c.providerId === 'openrouter'
            ? c.providerId
            : ('gemini' as const),
        modelId: c.modelId || '',
        nodes: c.nodes!,
        rootIds: c.rootIds!,
        activeRootIndex: c.activeRootIndex ?? 0,
      }));
  } catch {
    return [];
  }
}

function savePersistedConversations(
  conversations: Conversation[],
  scopeOverride?: string,
): void {
  if (typeof window === 'undefined') return;
  try {
    const scope = scopeOverride ?? useAppStore.getState().accountScope;
    const nonTemporary = conversations.filter((c) => !c.temporary);
    window.localStorage.setItem(
      getScopedConversationsKey(scope),
      JSON.stringify(nonTemporary),
    );
  } catch {
    /* ignore storage quota failures */
  }
}

export function getChatIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const pathMatch = /^\/c\/([a-zA-Z0-9_-]+)/.exec(window.location.pathname);
  if (pathMatch?.[1]) return pathMatch[1];
  const params = new URLSearchParams(window.location.search);
  const qp = params.get('chat')?.trim();
  return qp || null;
}

function syncChatUrl(
  conversationId: string | null,
  temporary = false,
  replace = false,
): void {
  if (typeof window === 'undefined' || !window.history) return;
  const targetPath =
    conversationId && !temporary ? `/c/${encodeURIComponent(conversationId)}` : '/';
  if (window.location.pathname === targetPath && !window.location.search) return;
  if (replace) {
    window.history.replaceState(null, '', targetPath);
  } else {
    window.history.pushState(null, '', targetPath);
  }
}

export type ActiveDrawer = null | 'search' | 'library' | 'settings' | 'share' | 'info';

let activeAbortController: AbortController | null = null;
let activeRequestId: string | null = null;

export interface ComposerDraftSeed {
  text: string;
  mode: ComposerMode;
  style?: ImageStylePreset;
  aspectRatio?: ImageAspectRatio;
  quality?: ImageQuality;
  seq: number;
}

interface AppState {
  accountScope: string;
  conversations: Conversation[];
  activeConversationId: string | null;
  draftTemporary: boolean;
  draftProviderId: ProviderId;
  draftModelId: string;

  sidebarOpen: boolean;
  mobileSidebarOpen: boolean;
  activeDrawer: ActiveDrawer;
  settingsSection: SettingsSectionId;
  isGenerating: boolean;
  chatError: string | null;
  composerDraftSeed: ComposerDraftSeed | null;

  setSidebarOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  openDrawer: (drawer: ActiveDrawer, settingsSection?: SettingsSectionId) => void;
  closeDrawer: () => void;
  clearChatError: () => void;
  prefillComposer: (seed: Omit<ComposerDraftSeed, 'seq'>) => void;

  syncSelectionWithAvailableModels: (models: LiveModelItem[], preferredDefaultModel?: string) => void;
  setAccountScope: (scope: string) => void;
  hydrateConversations: () => Promise<void>;
  syncWithUrl: () => void;
  clearAllConversations: () => Promise<void>;
  startNewChat: (options?: {
    temporary?: boolean;
    providerId?: ProviderId;
    modelId?: string;
  }) => void;
  selectConversation: (id: string) => void;
  setSelectedModel: (providerId: ProviderId, modelId: string) => void;
  toggleTemporaryDraft: () => void;

  renameConversation: (id: string, title: string) => void;
  togglePinConversation: (id: string) => void;
  toggleArchiveConversation: (id: string) => void;
  deleteConversation: (id: string) => void;

  sendMessage: (params: {
    content: string;
    attachments?: ChatAttachment[];
    mode?: ComposerMode;
    webSearch?: boolean;
    aspectRatio?: ImageAspectRatio;
    imageStyle?: ImageStylePreset;
    imageQuality?: ImageQuality;
    imageModel?: string;
    autoEnhance?: boolean;
    responseStyle?: ToneStyle;
    availableModels: LiveModelItem[];
    autoTitle?: boolean;
    temperature?: number;
    timeoutSec?: number;
    projectId?: string;
    contextFiles?: string[];
    onUsageRecorded?: () => void;
    onRememberFact?: (fact: string) => Promise<void>;
  }) => Promise<void>;
  regenerateResponse: (params: {
    assistantNodeId: string;
    responseStyle?: ToneStyle;
    availableModels: LiveModelItem[];
    temperature?: number;
    timeoutSec?: number;
    projectId?: string;
    contextFiles?: string[];
    onUsageRecorded?: () => void;
    onRememberFact?: (fact: string) => Promise<void>;
  }) => Promise<void>;
  editAndResend: (params: {
    userNodeId: string;
    newContent: string;
    responseStyle?: ToneStyle;
    availableModels: LiveModelItem[];
    temperature?: number;
    timeoutSec?: number;
    projectId?: string;
    contextFiles?: string[];
    onUsageRecorded?: () => void;
    onRememberFact?: (fact: string) => Promise<void>;
  }) => Promise<void>;
  switchBranch: (nodeId: string, direction: -1 | 1) => void;
  stopGeneration: () => void;
}

const initialConversations = loadPersistedConversations('guest');
const initialUrlChatId = getChatIdFromUrl();
const initialActiveConv = initialUrlChatId
  ? initialConversations.find((c) => c.id === initialUrlChatId) ?? null
  : null;

export const useAppStore = create<AppState>((set, get) => {
  const updateNode = (
    conversationId: string,
    nodeId: string,
    updater: (node: MessageNode) => MessageNode,
    persist = true,
  ) => {
    set((state) => {
      const updated = state.conversations.map((conv) => {
        if (conv.id !== conversationId || !conv.nodes[nodeId]) return conv;
        const nextNodes = {
          ...conv.nodes,
          [nodeId]: updater(conv.nodes[nodeId]),
        };
        return { ...conv, nodes: nextNodes, updatedAt: nowIso() };
      });
      if (persist) {
        savePersistedConversations(updated);
      }
      return { conversations: updated };
    });
  };

  const resolveSelectableModel = (
    models: LiveModelItem[],
    preferredId: string,
    preferredProviderId?: ProviderId,
  ): LiveModelItem | null => {
    const selectable = models.filter((m) => m.available);
    if (selectable.length === 0) return null;
    if (preferredProviderId) {
      const exact = selectable.find(
        (m) => m.id === preferredId && m.provider_id === preferredProviderId,
      );
      if (exact) return exact;
    }
    return selectable.find((m) => m.id === preferredId) ?? selectable[0];
  };

  const syncConversationToBackend = (conv: Conversation | undefined | null) => {
    if (!conv || conv.temporary) return;
    void api.saveConversation(conv).catch(() => {});
  };

  const runStreamIntoAssistantNode = async (params: {
    conversationId: string;
    assistantNodeId: string;
    providerId: ProviderId;
    modelId: string;
    contextMessages: Array<{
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
    onUsageRecorded?: () => void;
  }) => {
    activeAbortController?.abort();
    const controller = new AbortController();
    const reqId = createId('req');
    activeAbortController = controller;
    activeRequestId = reqId;

    set({ isGenerating: true, chatError: null });

    try {
      await api.streamChat(
        {
          requestId: reqId,
          providerId: params.providerId,
          modelId: params.modelId,
          messages: params.contextMessages,
          responseStyle: params.responseStyle,
          webSearch: params.webSearch,
          temperature: params.temperature,
          timeoutSec: params.timeoutSec,
          projectId: params.projectId,
          contextFiles: params.contextFiles,
        },
        {
          onNotice: ({ message, model_id }) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              noticeMessage: message,
              modelId: model_id ?? node.modelId,
            }));
            if (model_id) {
              set((state) => {
                const updated = state.conversations.map((c) =>
                  c.id === params.conversationId ? { ...c, modelId: model_id } : c,
                );
                savePersistedConversations(updated);
                return { conversations: updated, draftModelId: model_id };
              });
            }
          },
          onSources: ({ queries, sources }) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              webSearch: true,
              webSearchQueries: queries ?? node.webSearchQueries,
              sources: sources ?? node.sources,
            }));
          },
          onDelta: (delta) => {
            updateNode(
              params.conversationId,
              params.assistantNodeId,
              (node) => ({
                ...node,
                content: node.content + delta,
              }),
              false,
            );
          },
          onDone: ({ finish_reason, model_id, usage }) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              modelId: model_id ?? node.modelId,
              status: finish_reason === 'cancelled' ? 'cancelled' : 'complete',
              usage: usage as TokenUsage | undefined,
            }));
            syncConversationToBackend(
              get().conversations.find((c) => c.id === params.conversationId),
            );
            params.onUsageRecorded?.();
          },
          onError: (message) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              status: 'error',
              errorMessage: message,
            }));
            syncConversationToBackend(
              get().conversations.find((c) => c.id === params.conversationId),
            );
            set({ chatError: message });
          },
        },
        controller.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateNode(params.conversationId, params.assistantNodeId, (node) => ({
          ...node,
          status: 'cancelled',
        }));
      } else {
        const message =
          err instanceof Error ? err.message : 'Unable to reach AI backend.';
        updateNode(params.conversationId, params.assistantNodeId, (node) => ({
          ...node,
          status: 'error',
          errorMessage: message,
        }));
        set({ chatError: message });
      }
      syncConversationToBackend(
        get().conversations.find((c) => c.id === params.conversationId),
      );
    } finally {
      if (activeRequestId === reqId) {
        activeAbortController = null;
        activeRequestId = null;
        set({ isGenerating: false });
      }
    }
  };

  const runImageGenerationIntoAssistantNode = async (params: {
    conversationId: string;
    assistantNodeId: string;
    prompt: string;
    modelId?: string;
    imageModel?: string;
    aspectRatio?: ImageAspectRatio;
    style?: ImageStylePreset;
    quality?: ImageQuality;
    autoEnhance?: boolean;
    referenceAttachmentIds?: string[];
    onUsageRecorded?: () => void;
  }) => {
    activeAbortController?.abort();
    const controller = new AbortController();
    const reqId = createId('img');
    activeAbortController = controller;
    activeRequestId = reqId;

    set({ isGenerating: true, chatError: null });

    try {
      const result = await api.generateImage(
        {
          requestId: reqId,
          prompt: params.prompt,
          modelId: params.modelId,
          imageModel: params.imageModel,
          aspectRatio: params.aspectRatio ?? '1:1',
          style: params.style ?? 'realistic',
          quality: params.quality ?? 'standard',
          autoEnhance: params.autoEnhance ?? true,
          referenceAttachmentIds: params.referenceAttachmentIds,
        },
        controller.signal,
      );

      updateNode(params.conversationId, params.assistantNodeId, (node) => ({
        ...node,
        modelId: result.model_id,
        content: result.caption,
        enhancedPrompt: result.enhanced_prompt ?? undefined,
        imageStyle: result.style ?? params.style,
        imageDimensions: result.dimensions ?? undefined,
        noticeMessage: result.notice ?? undefined,
        attachments: result.attachments,
        status: 'complete',
        usage: result.usage ?? undefined,
      }));
      syncConversationToBackend(
        get().conversations.find((c) => c.id === params.conversationId),
      );
      params.onUsageRecorded?.();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateNode(params.conversationId, params.assistantNodeId, (node) => ({
          ...node,
          status: 'cancelled',
        }));
      } else {
        const message =
          err instanceof Error ? err.message : 'Image generation failed.';
        updateNode(params.conversationId, params.assistantNodeId, (node) => ({
          ...node,
          status: 'error',
          errorMessage: message,
        }));
        set({ chatError: message });
      }
      syncConversationToBackend(
        get().conversations.find((c) => c.id === params.conversationId),
      );
    } finally {
      if (activeRequestId === reqId) {
        activeAbortController = null;
        activeRequestId = null;
        set({ isGenerating: false });
      }
    }
  };

  return {
    accountScope: 'guest',
    conversations: initialConversations,
    activeConversationId: initialActiveConv?.id ?? null,
    draftTemporary: false,
    draftProviderId: initialActiveConv?.providerId ?? 'gemini',
    draftModelId: initialActiveConv?.modelId ?? '',

    sidebarOpen: true,
    mobileSidebarOpen: false,
    activeDrawer: null,
    settingsSection: 'general',
    isGenerating: false,
    chatError: null,
    composerDraftSeed: null,

    setSidebarOpen: (open) => set({ sidebarOpen: open }),
    setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

    openDrawer: (drawer, settingsSection) =>
      set((state) => ({
        activeDrawer: drawer,
        settingsSection: settingsSection ?? state.settingsSection,
      })),

    closeDrawer: () => set({ activeDrawer: null }),
    clearChatError: () => set({ chatError: null }),
    prefillComposer: (seed) =>
      set({ composerDraftSeed: { ...seed, seq: Date.now() } }),

    setAccountScope: (scope) => {
      const safeScope = (scope || 'guest').trim() || 'guest';
      if (activeRequestId) {
        void api.cancelChat(activeRequestId).catch(() => {});
      }
      activeAbortController?.abort();
      activeAbortController = null;
      activeRequestId = null;

      const scopedConversations = loadPersistedConversations(safeScope);
      const urlChatId = getChatIdFromUrl();
      const matched = urlChatId
        ? scopedConversations.find((c) => c.id === urlChatId) ?? null
        : null;

      set({
        accountScope: safeScope,
        conversations: scopedConversations,
        activeConversationId: matched?.id ?? null,
        draftProviderId: matched?.providerId ?? 'gemini',
        draftModelId: matched?.modelId ?? '',
        draftTemporary: matched?.temporary ?? false,
        activeDrawer: null,
        mobileSidebarOpen: false,
        isGenerating: false,
        chatError: null,
      });
    },

    hydrateConversations: async () => {
      const requestedScope = get().accountScope;
      try {
        const localNonTemp = get().conversations.filter((c) => !c.temporary);
        const res =
          localNonTemp.length > 0
            ? await api.syncConversations(localNonTemp)
            : await api.listConversations();
        if (get().accountScope !== requestedScope) {
          return;
        }
        const backendItems = Array.isArray(res.conversations) ? res.conversations : [];
        const tempChats = get().conversations.filter((c) => c.temporary);
        const merged = [...tempChats, ...backendItems];
        savePersistedConversations(backendItems, requestedScope);

        const urlChatId = getChatIdFromUrl();
        const currentActive = get().activeConversationId;
        const matched = urlChatId
          ? merged.find((c) => c.id === urlChatId) ?? null
          : currentActive
            ? merged.find((c) => c.id === currentActive) ?? null
            : null;

        if (matched) {
          set({
            conversations: merged,
            activeConversationId: matched.id,
            draftProviderId: matched.providerId,
            draftModelId: matched.modelId,
            draftTemporary: matched.temporary,
          });
        } else {
          if (urlChatId) {
            syncChatUrl(null, false, true);
          }
          set({ conversations: merged, activeConversationId: null });
        }
      } catch {
        /* retain cached localStorage conversations when backend is offline */
      }
    },

    syncWithUrl: () =>
      set((state) => {
        const urlChatId = getChatIdFromUrl();
        if (!urlChatId) {
          return { activeConversationId: null, activeDrawer: null, chatError: null };
        }
        const matched = state.conversations.find((c) => c.id === urlChatId);
        if (!matched) {
          return state;
        }
        return {
          activeConversationId: matched.id,
          draftProviderId: matched.providerId,
          draftModelId: matched.modelId,
          draftTemporary: matched.temporary,
          mobileSidebarOpen: false,
          chatError: null,
        };
      }),

    clearAllConversations: async () => {
      await api.clearAllConversations().catch(() => {});
      savePersistedConversations([]);
      syncChatUrl(null, false, true);
      set({ conversations: [], activeConversationId: null });
    },

    syncSelectionWithAvailableModels: (models, preferredDefaultModel) => {
      const selectable = models.filter((m) => m.available);
      if (selectable.length === 0) return;

      const state = get();
      const activeConv = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      const currentModelId = activeConv ? activeConv.modelId : state.draftModelId;
      const currentProviderId = activeConv ? activeConv.providerId : state.draftProviderId;
      const isLegacyFallbackNeeded =
        !activeConv && currentModelId === 'gemini-2.5-flash' && Boolean(preferredDefaultModel && preferredDefaultModel !== 'gemini-2.5-flash');
      const exists =
        selectable.some(
          (m) => m.id === currentModelId && m.provider_id === currentProviderId,
        ) && !isLegacyFallbackNeeded;
      if (!exists) {
        const chosen =
          selectable.find((m) => m.id === preferredDefaultModel) ?? selectable[0];
        if (activeConv) {
          const updated = state.conversations.map((c) =>
            c.id === activeConv.id
              ? { ...c, providerId: chosen.provider_id, modelId: chosen.id }
              : c,
          );
          savePersistedConversations(updated);
          set({
            conversations: updated,
            draftProviderId: chosen.provider_id,
            draftModelId: chosen.id,
          });
        } else {
          set({
            draftProviderId: chosen.provider_id,
            draftModelId: chosen.id,
          });
        }
      }
    },

    startNewChat: (options) => {
      syncChatUrl(null);
      set((state) => ({
        activeConversationId: null,
        draftTemporary: options?.temporary ?? false,
        draftProviderId: options?.providerId ?? state.draftProviderId,
        draftModelId: options?.modelId ?? state.draftModelId,
        mobileSidebarOpen: false,
        activeDrawer: null,
        chatError: null,
      }));
    },

    selectConversation: (id) =>
      set((state) => {
        const target = state.conversations.find((c) => c.id === id);
        if (!target) return state;
        syncChatUrl(target.id, target.temporary);
        return {
          activeConversationId: target.id,
          draftProviderId: target.providerId,
          draftModelId: target.modelId,
          draftTemporary: target.temporary,
          mobileSidebarOpen: false,
          chatError: null,
        };
      }),

    setSelectedModel: (providerId, modelId) =>
      set((state) => {
        if (!state.activeConversationId) {
          return { draftProviderId: providerId, draftModelId: modelId };
        }
        const updated = state.conversations.map((c) =>
          c.id === state.activeConversationId
            ? { ...c, providerId, modelId, updatedAt: nowIso() }
            : c,
        );
        savePersistedConversations(updated);
        syncConversationToBackend(
          updated.find((c) => c.id === state.activeConversationId),
        );
        return {
          conversations: updated,
          draftProviderId: providerId,
          draftModelId: modelId,
        };
      }),

    toggleTemporaryDraft: () =>
      set((state) => {
        if (!state.activeConversationId) {
          return { draftTemporary: !state.draftTemporary };
        }
        syncChatUrl(null);
        return {
          activeConversationId: null,
          draftTemporary: !state.draftTemporary,
        };
      }),

    renameConversation: (id, title) =>
      set((state) => {
        const clean = title.trim();
        if (!clean) return state;
        const updated = state.conversations.map((c) =>
          c.id === id ? { ...c, title: clean, updatedAt: nowIso() } : c,
        );
        savePersistedConversations(updated);
        syncConversationToBackend(updated.find((c) => c.id === id));
        return { conversations: updated };
      }),

    togglePinConversation: (id) =>
      set((state) => {
        const updated = state.conversations.map((c) =>
          c.id === id ? { ...c, pinned: !c.pinned } : c,
        );
        savePersistedConversations(updated);
        syncConversationToBackend(updated.find((c) => c.id === id));
        return { conversations: updated };
      }),

    toggleArchiveConversation: (id) =>
      set((state) => {
        const updated = state.conversations.map((c) =>
          c.id === id ? { ...c, archived: !c.archived } : c,
        );
        savePersistedConversations(updated);
        syncConversationToBackend(updated.find((c) => c.id === id));
        if (state.activeConversationId === id) {
          syncChatUrl(null, false, true);
        }
        return {
          conversations: updated,
          activeConversationId:
            state.activeConversationId === id ? null : state.activeConversationId,
        };
      }),

    deleteConversation: (id) => {
      void api.deleteConversation(id).catch(() => {});
      set((state) => {
        const updated = state.conversations.filter((c) => c.id !== id);
        savePersistedConversations(updated);
        if (state.activeConversationId === id) {
          syncChatUrl(null, false, true);
        }
        return {
          conversations: updated,
          activeConversationId:
            state.activeConversationId === id ? null : state.activeConversationId,
        };
      });
    },

    sendMessage: async ({
      content,
      attachments = [],
      mode = 'chat',
      webSearch = false,
      aspectRatio = '1:1',
      imageStyle = 'realistic',
      imageQuality = 'standard',
      imageModel,
      autoEnhance = true,
      responseStyle,
      availableModels,
      autoTitle = true,
      temperature,
      timeoutSec,
      projectId,
      contextFiles,
      onUsageRecorded,
      onRememberFact,
    }) => {
      const trimmed = content.trim();
      if ((!trimmed && attachments.length === 0) || get().isGenerating) return;

      const rememberMatch =
        attachments.length === 0 ? trimmed.match(/^\/remember\s+(.+)$/is) : null;
      const isRememberCommand = Boolean(rememberMatch && onRememberFact);

      const isImageGeneration =
        !isRememberCommand &&
        (mode === 'image' || detectImageGenerationIntent(trimmed, attachments.length > 0));

      const state = get();
      let conversation = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );

      const chosenModel =
        resolveSelectableModel(
          availableModels,
          conversation?.modelId ?? state.draftModelId,
          conversation?.providerId ?? state.draftProviderId,
        ) ??
        (isImageGeneration || isRememberCommand
          ? {
              id:
                conversation?.modelId ||
                state.draftModelId ||
                (isRememberCommand ? 'personal-memory' : 'gemini-3.1-flash-lite-image'),
              display_name: isRememberCommand ? 'Personal Memory' : 'Image Generator',
              provider_id: 'gemini' as const,
              provider_name: 'Google Gemini',
              is_free_tier: true,
              available: true,
              details: isRememberCommand ? 'Personal Memory' : 'Image Generation',
            }
          : null);

      if (!chosenModel) {
        set({
          chatError:
            'No Cloud AI model is ready. Add a Gemini, Groq, or OpenRouter API key in Settings -> AI Models.',
        });
        return;
      }

      let conversations = [...state.conversations];
      if (!conversation) {
        conversation = makeConversation({
          providerId: chosenModel.provider_id,
          modelId: chosenModel.id,
          temporary: state.draftTemporary,
        });
        if (autoTitle && !conversation.temporary) {
          const titleSeed =
            trimmed ||
            (attachments.length === 1
              ? attachments[0].name
              : `${attachments.length} uploaded files`);
          conversation.title = deriveConversationTitle(titleSeed);
        }
        conversations = [conversation, ...conversations];
      } else {
        conversation = structuredClone(conversation);
        conversation.providerId = chosenModel.provider_id;
        conversation.modelId = chosenModel.id;
        conversations = conversations.map((c) =>
          c.id === conversation!.id ? conversation! : c,
        );
      }

      const activePath = getActiveMessagePath(conversation);
      const parentNode = activePath[activePath.length - 1] ?? null;

      if (isRememberCommand && rememberMatch && onRememberFact) {
        const factText = rememberMatch[1].trim();
        const userNode: MessageNode = {
          id: createId('msg'),
          parentId: parentNode ? parentNode.id : null,
          role: 'user',
          content: trimmed,
          createdAt: nowIso(),
          providerId: chosenModel.provider_id,
          modelId: chosenModel.id,
          status: 'complete',
          childrenIds: [],
          activeChildIndex: 0,
        };
        const assistantNode: MessageNode = {
          id: createId('msg'),
          parentId: userNode.id,
          role: 'assistant',
          content: '',
          createdAt: nowIso(),
          providerId: chosenModel.provider_id,
          modelId: 'personal-memory',
          status: 'streaming',
          childrenIds: [],
          activeChildIndex: 0,
        };
        userNode.childrenIds.push(assistantNode.id);
        conversation.nodes[userNode.id] = userNode;
        conversation.nodes[assistantNode.id] = assistantNode;
        if (parentNode) {
          const parentRef = conversation.nodes[parentNode.id];
          parentRef.childrenIds.push(userNode.id);
          parentRef.activeChildIndex = parentRef.childrenIds.length - 1;
        } else {
          conversation.rootIds.push(userNode.id);
          conversation.activeRootIndex = conversation.rootIds.length - 1;
        }
        conversation.updatedAt = nowIso();
        savePersistedConversations(conversations);
        syncChatUrl(conversation.id, conversation.temporary);
        set({
          conversations,
          activeConversationId: conversation.id,
          chatError: null,
        });

        try {
          await onRememberFact(factText);
          updateNode(conversation.id, assistantNode.id, (node) => ({
            ...node,
            status: 'complete',
            content: `Saved to **Personal Memory** (*Settings → Personal Memory*):\n\n> ${factText}`,
          }));
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to save memory.';
          updateNode(conversation.id, assistantNode.id, (node) => ({
            ...node,
            status: 'error',
            errorMessage: message,
          }));
          set({ chatError: message });
        }
        syncConversationToBackend(
          get().conversations.find((c) => c.id === conversation!.id),
        );
        return;
      }

      const userNode: MessageNode = {
        id: createId('msg'),
        parentId: parentNode ? parentNode.id : null,
        role: 'user',
        content: trimmed,
        attachments: attachments.length > 0 ? attachments : undefined,
        generationMode: isImageGeneration ? 'image' : 'chat',
        webSearch: !isImageGeneration && Boolean(webSearch),
        imagePrompt: isImageGeneration ? trimmed : undefined,
        imageAspectRatio: isImageGeneration ? aspectRatio : undefined,
        imageStyle: isImageGeneration ? imageStyle : undefined,
        imageQuality: isImageGeneration ? imageQuality : undefined,
        imageModel: isImageGeneration ? imageModel : undefined,
        imageEnhance: isImageGeneration ? autoEnhance : undefined,
        createdAt: nowIso(),
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        status: 'complete',
        childrenIds: [],
        activeChildIndex: 0,
      };

      const assistantNode: MessageNode = {
        id: createId('msg'),
        parentId: userNode.id,
        role: 'assistant',
        content: '',
        generationMode: isImageGeneration ? 'image' : 'chat',
        webSearch: !isImageGeneration && Boolean(webSearch),
        imagePrompt: isImageGeneration ? trimmed : undefined,
        imageAspectRatio: isImageGeneration ? aspectRatio : undefined,
        imageStyle: isImageGeneration ? imageStyle : undefined,
        imageQuality: isImageGeneration ? imageQuality : undefined,
        imageModel: isImageGeneration ? imageModel : undefined,
        imageEnhance: isImageGeneration ? autoEnhance : undefined,
        createdAt: nowIso(),
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        status: 'streaming',
        childrenIds: [],
        activeChildIndex: 0,
      };

      userNode.childrenIds.push(assistantNode.id);
      conversation.nodes[userNode.id] = userNode;
      conversation.nodes[assistantNode.id] = assistantNode;

      if (parentNode) {
        const parentRef = conversation.nodes[parentNode.id];
        parentRef.childrenIds.push(userNode.id);
        parentRef.activeChildIndex = parentRef.childrenIds.length - 1;
      } else {
        conversation.rootIds.push(userNode.id);
        conversation.activeRootIndex = conversation.rootIds.length - 1;
      }

      conversation.updatedAt = nowIso();
      savePersistedConversations(conversations);
      syncChatUrl(conversation.id, conversation.temporary);
      set({
        conversations,
        activeConversationId: conversation.id,
        draftProviderId: chosenModel.provider_id,
        draftModelId: chosenModel.id,
        chatError: null,
      });

      if (isImageGeneration) {
        const refIds = attachments
          .filter((att) => att.kind === 'image')
          .map((att) => att.id);
        await runImageGenerationIntoAssistantNode({
          conversationId: conversation.id,
          assistantNodeId: assistantNode.id,
          prompt: trimmed || 'Creative visual artwork',
          modelId: chosenModel.id,
          imageModel,
          aspectRatio,
          style: imageStyle,
          quality: imageQuality,
          autoEnhance,
          referenceAttachmentIds: refIds,
          onUsageRecorded,
        });
        return;
      }

      const contextMessages = getContextMessagesBeforeNode(conversation, userNode.id);
      await runStreamIntoAssistantNode({
        conversationId: conversation.id,
        assistantNodeId: assistantNode.id,
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        contextMessages,
        responseStyle,
        webSearch: Boolean(webSearch),
        temperature,
        timeoutSec,
        projectId,
        contextFiles,
        onUsageRecorded,
      });
    },

    regenerateResponse: async ({
      assistantNodeId,
      responseStyle,
      availableModels,
      temperature,
      timeoutSec,
      projectId,
      contextFiles,
      onUsageRecorded,
    }) => {
      if (get().isGenerating) return;
      const state = get();
      const targetConv = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      if (!targetConv) return;

      const assistantNode = targetConv.nodes[assistantNodeId];
      if (!assistantNode || !assistantNode.parentId) return;
      const parentUserNode = targetConv.nodes[assistantNode.parentId];
      if (!parentUserNode) return;

      const isImageRegen =
        assistantNode.generationMode === 'image' || parentUserNode.generationMode === 'image';

      const chosenModel =
        resolveSelectableModel(availableModels, targetConv.modelId, targetConv.providerId) ??
        (isImageRegen
          ? {
              id: targetConv.modelId || 'gemini-3.1-flash-lite-image',
              display_name: 'Image Generator',
              provider_id: 'gemini' as const,
              provider_name: 'Google Gemini',
              is_free_tier: true,
              available: true,
              details: 'Image Generation',
            }
          : null);
      if (!chosenModel) {
        set({
          chatError:
            'No Cloud AI model is ready to regenerate. Check Settings -> AI Models.',
        });
        return;
      }

      const isWebSearchRegen = Boolean(
        !isImageRegen && (parentUserNode.webSearch ?? assistantNode.webSearch),
      );
      const conversation = structuredClone(targetConv);
      const newAssistantNode: MessageNode = {
        id: createId('msg'),
        parentId: parentUserNode.id,
        role: 'assistant',
        content: '',
        generationMode: isImageRegen ? 'image' : 'chat',
        webSearch: isWebSearchRegen,
        imagePrompt: parentUserNode.imagePrompt ?? assistantNode.imagePrompt,
        imageAspectRatio: parentUserNode.imageAspectRatio ?? assistantNode.imageAspectRatio,
        imageStyle: parentUserNode.imageStyle ?? assistantNode.imageStyle,
        imageQuality: parentUserNode.imageQuality ?? assistantNode.imageQuality,
        imageModel: parentUserNode.imageModel ?? assistantNode.imageModel,
        imageEnhance: parentUserNode.imageEnhance ?? assistantNode.imageEnhance,
        createdAt: nowIso(),
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        status: 'streaming',
        childrenIds: [],
        activeChildIndex: 0,
      };

      conversation.nodes[newAssistantNode.id] = newAssistantNode;
      conversation.nodes[parentUserNode.id].childrenIds.push(newAssistantNode.id);
      conversation.nodes[parentUserNode.id].activeChildIndex =
        conversation.nodes[parentUserNode.id].childrenIds.length - 1;
      conversation.updatedAt = nowIso();

      const updated = state.conversations.map((c) =>
        c.id === conversation.id ? conversation : c,
      );
      savePersistedConversations(updated);
      set({ conversations: updated, chatError: null });

      if (isImageRegen) {
        const refIds = (parentUserNode.attachments ?? [])
          .filter((att) => att.kind === 'image')
          .map((att) => att.id);
        await runImageGenerationIntoAssistantNode({
          conversationId: conversation.id,
          assistantNodeId: newAssistantNode.id,
          prompt: parentUserNode.imagePrompt || parentUserNode.content || 'Creative artwork',
          modelId: chosenModel.id,
          imageModel: parentUserNode.imageModel ?? assistantNode.imageModel,
          aspectRatio: parentUserNode.imageAspectRatio ?? assistantNode.imageAspectRatio ?? '1:1',
          style: parentUserNode.imageStyle ?? assistantNode.imageStyle ?? 'realistic',
          quality: parentUserNode.imageQuality ?? assistantNode.imageQuality ?? 'standard',
          autoEnhance: parentUserNode.imageEnhance ?? assistantNode.imageEnhance ?? true,
          referenceAttachmentIds: refIds,
          onUsageRecorded,
        });
        return;
      }

      const contextMessages = getContextMessagesBeforeNode(
        conversation,
        parentUserNode.id,
      );
      await runStreamIntoAssistantNode({
        conversationId: conversation.id,
        assistantNodeId: newAssistantNode.id,
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        contextMessages,
        responseStyle,
        webSearch: isWebSearchRegen,
        temperature,
        timeoutSec,
        projectId,
        contextFiles,
        onUsageRecorded,
      });
    },

    editAndResend: async ({
      userNodeId,
      newContent,
      responseStyle,
      availableModels,
      temperature,
      timeoutSec,
      projectId,
      contextFiles,
      onUsageRecorded,
    }) => {
      const trimmed = newContent.trim();
      if (get().isGenerating) return;

      const state = get();
      const targetConv = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      if (!targetConv || !targetConv.nodes[userNodeId]) return;

      const existingOriginal = targetConv.nodes[userNodeId];
      if (!trimmed && !(existingOriginal.attachments?.length ?? 0)) return;

      const isImageGen =
        existingOriginal.generationMode === 'image' ||
        detectImageGenerationIntent(trimmed, Boolean(existingOriginal.attachments?.length));

      const chosenModel =
        resolveSelectableModel(availableModels, targetConv.modelId, targetConv.providerId) ??
        (isImageGen
          ? {
              id: targetConv.modelId || 'gemini-3.1-flash-lite-image',
              display_name: 'Image Generator',
              provider_id: 'gemini' as const,
              provider_name: 'Google Gemini',
              is_free_tier: true,
              available: true,
              details: 'Image Generation',
            }
          : null);
      if (!chosenModel) {
        set({
          chatError: 'No Cloud AI model is ready to resend. Check Settings -> AI Models.',
        });
        return;
      }

      const conversation = structuredClone(targetConv);
      const original = conversation.nodes[userNodeId];

      const isWebSearchEdit = Boolean(!isImageGen && existingOriginal.webSearch);
      const branchedUserNode: MessageNode = {
        id: createId('msg'),
        parentId: original.parentId,
        role: 'user',
        content: trimmed,
        attachments: original.attachments,
        generationMode: isImageGen ? 'image' : 'chat',
        webSearch: isWebSearchEdit,
        imagePrompt: isImageGen ? trimmed : undefined,
        imageAspectRatio: original.imageAspectRatio,
        imageStyle: original.imageStyle,
        imageQuality: original.imageQuality,
        imageModel: original.imageModel,
        imageEnhance: original.imageEnhance,
        createdAt: nowIso(),
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        status: 'complete',
        childrenIds: [],
        activeChildIndex: 0,
      };

      const assistantNode: MessageNode = {
        id: createId('msg'),
        parentId: branchedUserNode.id,
        role: 'assistant',
        content: '',
        generationMode: isImageGen ? 'image' : 'chat',
        webSearch: isWebSearchEdit,
        imagePrompt: isImageGen ? trimmed : undefined,
        imageAspectRatio: original.imageAspectRatio,
        imageStyle: original.imageStyle,
        imageQuality: original.imageQuality,
        imageModel: original.imageModel,
        imageEnhance: original.imageEnhance,
        createdAt: nowIso(),
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        status: 'streaming',
        childrenIds: [],
        activeChildIndex: 0,
      };

      branchedUserNode.childrenIds.push(assistantNode.id);
      conversation.nodes[branchedUserNode.id] = branchedUserNode;
      conversation.nodes[assistantNode.id] = assistantNode;

      if (original.parentId) {
        const parent = conversation.nodes[original.parentId];
        parent.childrenIds.push(branchedUserNode.id);
        parent.activeChildIndex = parent.childrenIds.length - 1;
      } else {
        conversation.rootIds.push(branchedUserNode.id);
        conversation.activeRootIndex = conversation.rootIds.length - 1;
      }

      conversation.updatedAt = nowIso();
      const updated = state.conversations.map((c) =>
        c.id === conversation.id ? conversation : c,
      );
      savePersistedConversations(updated);
      set({ conversations: updated, chatError: null });

      if (isImageGen) {
        const refIds = (original.attachments ?? [])
          .filter((att) => att.kind === 'image')
          .map((att) => att.id);
        await runImageGenerationIntoAssistantNode({
          conversationId: conversation.id,
          assistantNodeId: assistantNode.id,
          prompt: trimmed || 'Creative visual artwork',
          modelId: chosenModel.id,
          imageModel: original.imageModel,
          aspectRatio: original.imageAspectRatio ?? '1:1',
          style: original.imageStyle ?? 'realistic',
          quality: original.imageQuality ?? 'standard',
          autoEnhance: original.imageEnhance ?? true,
          referenceAttachmentIds: refIds,
          onUsageRecorded,
        });
        return;
      }

      const contextMessages = getContextMessagesBeforeNode(
        conversation,
        branchedUserNode.id,
      );
      await runStreamIntoAssistantNode({
        conversationId: conversation.id,
        assistantNodeId: assistantNode.id,
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        contextMessages,
        responseStyle,
        webSearch: isWebSearchEdit,
        temperature,
        timeoutSec,
        projectId,
        contextFiles,
        onUsageRecorded,
      });
    },

    switchBranch: (nodeId, direction) => {
      const state = get();
      const targetConv = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      if (!targetConv || !targetConv.nodes[nodeId]) return;

      const conversation = structuredClone(targetConv);
      const node = conversation.nodes[nodeId];

      if (node.parentId) {
        const parent = conversation.nodes[node.parentId];
        parent.activeChildIndex = Math.max(
          0,
          Math.min(parent.childrenIds.length - 1, parent.activeChildIndex + direction),
        );
      } else {
        conversation.activeRootIndex = Math.max(
          0,
          Math.min(
            conversation.rootIds.length - 1,
            conversation.activeRootIndex + direction,
          ),
        );
      }

      const updated = state.conversations.map((c) =>
        c.id === conversation.id ? conversation : c,
      );
      savePersistedConversations(updated);
      syncConversationToBackend(conversation);
      set({ conversations: updated });
    },

    stopGeneration: () => {
      if (activeRequestId) {
        void api.cancelChat(activeRequestId).catch(() => {});
      }
      activeAbortController?.abort();
    },
  };
});
