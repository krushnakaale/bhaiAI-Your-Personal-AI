import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  Conversation,
  LiveModelItem,
  MessageNode,
  ProviderId,
  SettingsSectionId,
  TokenUsage,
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
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const chain: MessageNode[] = [];
  let cursor: MessageNode | undefined = conversation.nodes[targetNodeId];
  while (cursor) {
    chain.push(cursor);
    cursor = cursor.parentId ? conversation.nodes[cursor.parentId] : undefined;
  }
  chain.reverse();
  return chain
    .filter((n) => n.status !== 'error' && n.content.trim().length > 0)
    .map((n) => ({ role: n.role, content: n.content }));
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

function loadPersistedConversations(): Conversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CONVERSATIONS_STORAGE_KEY);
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
        providerId: 'gemini' as const,
        modelId: c.modelId || '',
        nodes: c.nodes!,
        rootIds: c.rootIds!,
        activeRootIndex: c.activeRootIndex ?? 0,
      }));
  } catch {
    return [];
  }
}

function savePersistedConversations(conversations: Conversation[]): void {
  if (typeof window === 'undefined') return;
  try {
    const nonTemporary = conversations.filter((c) => !c.temporary);
    window.localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify(nonTemporary));
  } catch {
    /* ignore storage quota failures */
  }
}

export type ActiveDrawer = null | 'search' | 'settings' | 'share' | 'info';

let activeAbortController: AbortController | null = null;
let activeRequestId: string | null = null;

interface AppState {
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

  setSidebarOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  openDrawer: (drawer: ActiveDrawer, settingsSection?: SettingsSectionId) => void;
  closeDrawer: () => void;
  clearChatError: () => void;

  syncSelectionWithAvailableModels: (models: LiveModelItem[], preferredDefaultModel?: string) => void;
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
    availableModels: LiveModelItem[];
    autoTitle?: boolean;
    temperature?: number;
    timeoutSec?: number;
    onUsageRecorded?: () => void;
  }) => Promise<void>;
  regenerateResponse: (params: {
    assistantNodeId: string;
    availableModels: LiveModelItem[];
    temperature?: number;
    timeoutSec?: number;
    onUsageRecorded?: () => void;
  }) => Promise<void>;
  editAndResend: (params: {
    userNodeId: string;
    newContent: string;
    availableModels: LiveModelItem[];
    temperature?: number;
    timeoutSec?: number;
    onUsageRecorded?: () => void;
  }) => Promise<void>;
  switchBranch: (nodeId: string, direction: -1 | 1) => void;
  stopGeneration: () => void;
}

const initialConversations = loadPersistedConversations();

export const useAppStore = create<AppState>((set, get) => {
  const updateNode = (
    conversationId: string,
    nodeId: string,
    updater: (node: MessageNode) => MessageNode,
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
      savePersistedConversations(updated);
      return { conversations: updated };
    });
  };

  const resolveSelectableModel = (
    models: LiveModelItem[],
    preferredId: string,
  ): LiveModelItem | null => {
    const selectable = models.filter((m) => m.available);
    if (selectable.length === 0) return null;
    return selectable.find((m) => m.id === preferredId) ?? selectable[0];
  };

  const runStreamIntoAssistantNode = async (params: {
    conversationId: string;
    assistantNodeId: string;
    providerId: ProviderId;
    modelId: string;
    contextMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
    temperature?: number;
    timeoutSec?: number;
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
          temperature: params.temperature,
          timeoutSec: params.timeoutSec,
        },
        {
          onNotice: ({ message, model_id }) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              noticeMessage: message,
              modelId: model_id ?? node.modelId,
            }));
          },
          onDelta: (delta) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              content: node.content + delta,
            }));
          },
          onDone: ({ finish_reason, model_id, usage }) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              modelId: model_id ?? node.modelId,
              status: finish_reason === 'cancelled' ? 'cancelled' : 'complete',
              usage: usage as TokenUsage | undefined,
            }));
            params.onUsageRecorded?.();
          },
          onError: (message) => {
            updateNode(params.conversationId, params.assistantNodeId, (node) => ({
              ...node,
              status: 'error',
              errorMessage: message,
            }));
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
    } finally {
      if (activeRequestId === reqId) {
        activeAbortController = null;
        activeRequestId = null;
        set({ isGenerating: false });
      }
    }
  };

  return {
    conversations: initialConversations,
    activeConversationId: null,
    draftTemporary: false,
    draftProviderId: 'gemini',
    draftModelId: '',

    sidebarOpen: true,
    mobileSidebarOpen: false,
    activeDrawer: null,
    settingsSection: 'general',
    isGenerating: false,
    chatError: null,

    setSidebarOpen: (open) => set({ sidebarOpen: open }),
    setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),

    openDrawer: (drawer, settingsSection) =>
      set((state) => ({
        activeDrawer: drawer,
        settingsSection: settingsSection ?? state.settingsSection,
      })),

    closeDrawer: () => set({ activeDrawer: null }),
    clearChatError: () => set({ chatError: null }),

    syncSelectionWithAvailableModels: (models, preferredDefaultModel) => {
      const selectable = models.filter((m) => m.available);
      if (selectable.length === 0) return;

      const state = get();
      const activeConv = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      const currentModelId = activeConv ? activeConv.modelId : state.draftModelId;
      const exists = selectable.some((m) => m.id === currentModelId);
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

    startNewChat: (options) =>
      set((state) => ({
        activeConversationId: null,
        draftTemporary: options?.temporary ?? false,
        draftProviderId: options?.providerId ?? state.draftProviderId,
        draftModelId: options?.modelId ?? state.draftModelId,
        mobileSidebarOpen: false,
        activeDrawer: null,
        chatError: null,
      })),

    selectConversation: (id) =>
      set((state) => {
        const target = state.conversations.find((c) => c.id === id);
        if (!target) return state;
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
        return { conversations: updated };
      }),

    togglePinConversation: (id) =>
      set((state) => {
        const updated = state.conversations.map((c) =>
          c.id === id ? { ...c, pinned: !c.pinned } : c,
        );
        savePersistedConversations(updated);
        return { conversations: updated };
      }),

    toggleArchiveConversation: (id) =>
      set((state) => {
        const updated = state.conversations.map((c) =>
          c.id === id ? { ...c, archived: !c.archived } : c,
        );
        savePersistedConversations(updated);
        return {
          conversations: updated,
          activeConversationId:
            state.activeConversationId === id ? null : state.activeConversationId,
        };
      }),

    deleteConversation: (id) =>
      set((state) => {
        const updated = state.conversations.filter((c) => c.id !== id);
        savePersistedConversations(updated);
        return {
          conversations: updated,
          activeConversationId:
            state.activeConversationId === id ? null : state.activeConversationId,
        };
      }),

    sendMessage: async ({
      content,
      availableModels,
      autoTitle = true,
      temperature,
      timeoutSec,
      onUsageRecorded,
    }) => {
      const trimmed = content.trim();
      if (!trimmed || get().isGenerating) return;

      const state = get();
      let conversation = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );

      const chosenModel = resolveSelectableModel(
        availableModels,
        conversation?.modelId ?? state.draftModelId,
      );

      if (!chosenModel) {
        set({
          chatError:
            'No Gemini model is ready. Add and verify your Google Gemini API key in Settings -> AI Models.',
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
          conversation.title = deriveConversationTitle(trimmed);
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
      set({
        conversations,
        activeConversationId: conversation.id,
        draftProviderId: chosenModel.provider_id,
        draftModelId: chosenModel.id,
        chatError: null,
      });

      const contextMessages = getContextMessagesBeforeNode(conversation, userNode.id);
      await runStreamIntoAssistantNode({
        conversationId: conversation.id,
        assistantNodeId: assistantNode.id,
        providerId: chosenModel.provider_id,
        modelId: chosenModel.id,
        contextMessages,
        temperature,
        timeoutSec,
        onUsageRecorded,
      });
    },

    regenerateResponse: async ({
      assistantNodeId,
      availableModels,
      temperature,
      timeoutSec,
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

      const chosenModel = resolveSelectableModel(availableModels, targetConv.modelId);
      if (!chosenModel) {
        set({
          chatError:
            'No Gemini model is ready to regenerate. Check Settings -> AI Models.',
        });
        return;
      }

      const conversation = structuredClone(targetConv);
      const newAssistantNode: MessageNode = {
        id: createId('msg'),
        parentId: parentUserNode.id,
        role: 'assistant',
        content: '',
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
        temperature,
        timeoutSec,
        onUsageRecorded,
      });
    },

    editAndResend: async ({
      userNodeId,
      newContent,
      availableModels,
      temperature,
      timeoutSec,
      onUsageRecorded,
    }) => {
      const trimmed = newContent.trim();
      if (!trimmed || get().isGenerating) return;

      const state = get();
      const targetConv = state.conversations.find(
        (c) => c.id === state.activeConversationId,
      );
      if (!targetConv || !targetConv.nodes[userNodeId]) return;

      const chosenModel = resolveSelectableModel(availableModels, targetConv.modelId);
      if (!chosenModel) {
        set({
          chatError: 'No Gemini model is ready to resend. Check Settings -> AI Models.',
        });
        return;
      }

      const conversation = structuredClone(targetConv);
      const original = conversation.nodes[userNodeId];

      const branchedUserNode: MessageNode = {
        id: createId('msg'),
        parentId: original.parentId,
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
        parentId: branchedUserNode.id,
        role: 'assistant',
        content: '',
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
        temperature,
        timeoutSec,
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
