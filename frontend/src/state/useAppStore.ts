import { create } from 'zustand';
import type {
  AttachmentItem,
  Conversation,
  IntelligenceMode,
  MessageNode,
  ProjectWorkspace,
  SettingsSectionId,
} from '@/types/bhaiai';

const CONVERSATIONS_STORAGE_KEY = 'bhaiai.conversations.v1';
const PROJECTS_STORAGE_KEY = 'bhaiai.projects.v1';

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
  modelId: string;
  mode: IntelligenceMode;
  temporary?: boolean;
  projectId?: string | null;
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
    projectId: params.projectId ?? null,
    modelId: params.modelId,
    mode: params.mode,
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
    const parsed = JSON.parse(raw) as Conversation[];
    return Array.isArray(parsed) ? parsed.filter((c) => !c.temporary) : [];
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

function loadPersistedProjects(): ProjectWorkspace[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ProjectWorkspace[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePersistedProjects(projects: ProjectWorkspace[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
  } catch {
    /* ignore */
  }
}

export type ActiveDrawer =
  | null
  | 'search'
  | 'library'
  | 'projects'
  | 'agents'
  | 'settings'
  | 'share'
  | 'info';

interface AppState {
  conversations: Conversation[];
  activeConversationId: string | null;
  draftTemporary: boolean;
  draftModelId: string;
  draftMode: IntelligenceMode;
  draftProjectId: string | null;

  sidebarOpen: boolean;
  mobileSidebarOpen: boolean;
  workspaceOpen: boolean;
  workspaceWidthPx: number;
  activeDrawer: ActiveDrawer;
  settingsSection: SettingsSectionId;
  isGenerating: boolean;
  projects: ProjectWorkspace[];

  // Actions
  setSidebarOpen: (open: boolean) => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setWorkspaceOpen: (open: boolean) => void;
  setWorkspaceWidthPx: (width: number) => void;
  openDrawer: (drawer: ActiveDrawer, settingsSection?: SettingsSectionId) => void;
  closeDrawer: () => void;

  startNewChat: (options?: {
    temporary?: boolean;
    modelId?: string;
    mode?: IntelligenceMode;
    projectId?: string | null;
  }) => void;
  selectConversation: (id: string) => void;
  setConversationModel: (modelId: string) => void;
  setConversationMode: (mode: IntelligenceMode) => void;
  toggleTemporaryDraft: () => void;

  renameConversation: (id: string, title: string) => void;
  togglePinConversation: (id: string) => void;
  toggleArchiveConversation: (id: string) => void;
  deleteConversation: (id: string) => void;

  submitPrompt: (params: {
    content: string;
    attachments: AttachmentItem[];
    contextPaths: string[];
    autoTitle?: boolean;
  }) => void;
  editMessageBranch: (nodeId: string, newContent: string) => void;
  switchBranch: (nodeId: string, direction: -1 | 1) => void;
  stopGeneration: () => void;

  createProject: (name: string, path: string, description: string) => void;
  selectProject: (id: string | null) => void;
  deleteProject: (id: string) => void;
}

const initialConversations = loadPersistedConversations();
const initialProjects = loadPersistedProjects();

export const useAppStore = create<AppState>((set, get) => ({
  conversations: initialConversations,
  activeConversationId: null,
  draftTemporary: false,
  draftModelId: 'gemini-2.5-flash',
  draftMode: 'chat',
  draftProjectId: null,

  sidebarOpen: true,
  mobileSidebarOpen: false,
  workspaceOpen: false,
  workspaceWidthPx: 460,
  activeDrawer: null,
  settingsSection: 'general',
  isGenerating: false,
  projects: initialProjects,

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  setMobileSidebarOpen: (open) => set({ mobileSidebarOpen: open }),
  setWorkspaceOpen: (open) => set({ workspaceOpen: open }),
  setWorkspaceWidthPx: (width) =>
    set({ workspaceWidthPx: Math.max(320, Math.min(820, width)) }),

  openDrawer: (drawer, settingsSection) =>
    set((state) => ({
      activeDrawer: drawer,
      settingsSection: settingsSection ?? state.settingsSection,
    })),

  closeDrawer: () => set({ activeDrawer: null }),

  startNewChat: (options) =>
    set((state) => ({
      activeConversationId: null,
      draftTemporary: options?.temporary ?? false,
      draftModelId: options?.modelId ?? state.draftModelId,
      draftMode: options?.mode ?? state.draftMode,
      draftProjectId:
        options?.projectId !== undefined ? options.projectId : state.draftProjectId,
      mobileSidebarOpen: false,
      activeDrawer: null,
    })),

  selectConversation: (id) =>
    set((state) => {
      const target = state.conversations.find((c) => c.id === id);
      if (!target) return state;
      return {
        activeConversationId: target.id,
        draftModelId: target.modelId,
        draftMode: target.mode,
        draftTemporary: target.temporary,
        draftProjectId: target.projectId,
        mobileSidebarOpen: false,
      };
    }),

  setConversationModel: (modelId) =>
    set((state) => {
      if (!state.activeConversationId) {
        return { draftModelId: modelId };
      }
      const updated = state.conversations.map((c) =>
        c.id === state.activeConversationId
          ? { ...c, modelId, updatedAt: nowIso() }
          : c,
      );
      savePersistedConversations(updated);
      return { conversations: updated, draftModelId: modelId };
    }),

  setConversationMode: (mode) =>
    set((state) => {
      if (!state.activeConversationId) {
        return { draftMode: mode };
      }
      const updated = state.conversations.map((c) =>
        c.id === state.activeConversationId
          ? { ...c, mode, updatedAt: nowIso() }
          : c,
      );
      savePersistedConversations(updated);
      return { conversations: updated, draftMode: mode };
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
      const nextActive =
        state.activeConversationId === id ? null : state.activeConversationId;
      return { conversations: updated, activeConversationId: nextActive };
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

  submitPrompt: ({ content, attachments, contextPaths, autoTitle = true }) => {
    const trimmed = content.trim();
    if (!trimmed && attachments.length === 0) return;

    const state = get();
    let conversation = state.conversations.find(
      (c) => c.id === state.activeConversationId,
    );
    let conversations = [...state.conversations];

    if (!conversation) {
      conversation = makeConversation({
        modelId: state.draftModelId,
        mode: state.draftMode,
        temporary: state.draftTemporary,
        projectId: state.draftProjectId,
      });
      if (autoTitle && trimmed && !conversation.temporary) {
        conversation.title = deriveConversationTitle(trimmed);
      }
      conversations = [conversation, ...conversations];
    } else {
      conversation = structuredClone(conversation);
      conversations = conversations.map((c) =>
        c.id === conversation!.id ? conversation! : c,
      );
    }

    const activePath = getActiveMessagePath(conversation);
    const parentNode = activePath[activePath.length - 1] ?? null;
    const timestamp = nowIso();

    const userNode: MessageNode = {
      id: createId('msg'),
      parentId: parentNode ? parentNode.id : null,
      role: 'user',
      content: trimmed || `Attached ${attachments.length} item(s).`,
      createdAt: timestamp,
      modelId: conversation.modelId,
      mode: conversation.mode,
      attachments: attachments.length ? attachments : undefined,
      contextPaths: contextPaths.length ? contextPaths : undefined,
      childrenIds: [],
      activeChildIndex: 0,
    };

    const noticeNode: MessageNode = {
      id: createId('msg'),
      parentId: userNode.id,
      role: 'assistant',
      content: [
        `**Phase 02 UI Active — AI Provider Runtime Connects in Phase 03**`,
        '',
        `Your message was recorded in the active ${conversation.temporary ? 'temporary ' : ''}conversation tree without generating a simulated AI reply.`,
        '',
        '| Active Setting | Current Value | Phase Readiness |',
        '|---|---|---|',
        `| Mode | \`${conversation.mode}\` | UI & prompt routing ready |`,
        `| Model | \`${conversation.modelId}\` | Provider adapter connects in Phase 03 |`,
        `| Attachments | ${attachments.length} item(s) | Preview & Library ready |`,
        `| Context Paths | ${contextPaths.length} item(s) | Workspace binds in Phase 05 |`,
      ].join('\n'),
      createdAt: nowIso(),
      modelId: conversation.modelId,
      mode: conversation.mode,
      childrenIds: [],
      activeChildIndex: 0,
    };

    userNode.childrenIds.push(noticeNode.id);
    conversation.nodes[userNode.id] = userNode;
    conversation.nodes[noticeNode.id] = noticeNode;

    if (parentNode) {
      const parentRef = conversation.nodes[parentNode.id];
      parentRef.childrenIds.push(userNode.id);
      parentRef.activeChildIndex = parentRef.childrenIds.length - 1;
    } else {
      conversation.rootIds.push(userNode.id);
      conversation.activeRootIndex = conversation.rootIds.length - 1;
    }

    if (
      autoTitle &&
      conversation.title === 'New Chat' &&
      !conversation.temporary &&
      trimmed
    ) {
      conversation.title = deriveConversationTitle(trimmed);
    }
    conversation.updatedAt = nowIso();

    savePersistedConversations(conversations);
    set({
      conversations,
      activeConversationId: conversation.id,
    });
  },

  editMessageBranch: (nodeId, newContent) => {
    const trimmed = newContent.trim();
    if (!trimmed) return;

    const state = get();
    const targetConv = state.conversations.find(
      (c) => c.id === state.activeConversationId,
    );
    if (!targetConv || !targetConv.nodes[nodeId]) return;

    const conversation = structuredClone(targetConv);
    const original = conversation.nodes[nodeId];

    const branchedUserNode: MessageNode = {
      id: createId('msg'),
      parentId: original.parentId,
      role: original.role,
      content: trimmed,
      createdAt: nowIso(),
      modelId: conversation.modelId,
      mode: conversation.mode,
      attachments: original.attachments,
      contextPaths: original.contextPaths,
      childrenIds: [],
      activeChildIndex: 0,
    };

    const noticeNode: MessageNode = {
      id: createId('msg'),
      parentId: branchedUserNode.id,
      role: 'assistant',
      content:
        'Branched edit saved in the conversation tree. Live regeneration against AI providers activates in Phase 03.',
      createdAt: nowIso(),
      modelId: conversation.modelId,
      mode: conversation.mode,
      childrenIds: [],
      activeChildIndex: 0,
    };

    branchedUserNode.childrenIds.push(noticeNode.id);
    conversation.nodes[branchedUserNode.id] = branchedUserNode;
    conversation.nodes[noticeNode.id] = noticeNode;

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
    set({ conversations: updated });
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
      const nextIndex = Math.max(
        0,
        Math.min(parent.childrenIds.length - 1, parent.activeChildIndex + direction),
      );
      parent.activeChildIndex = nextIndex;
    } else {
      const nextIndex = Math.max(
        0,
        Math.min(conversation.rootIds.length - 1, conversation.activeRootIndex + direction),
      );
      conversation.activeRootIndex = nextIndex;
    }

    const updated = state.conversations.map((c) =>
      c.id === conversation.id ? conversation : c,
    );
    savePersistedConversations(updated);
    set({ conversations: updated });
  },

  stopGeneration: () => set({ isGenerating: false }),

  createProject: (name, path, description) => {
    const cleanName = name.trim();
    if (!cleanName) return;
    const item: ProjectWorkspace = {
      id: createId('proj'),
      name: cleanName,
      path: path.trim() || `e:\\bhaiAI\\projects\\${cleanName.toLowerCase().replace(/\s+/g, '-')}`,
      description: description.trim(),
      createdAt: nowIso(),
    };
    const next = [item, ...get().projects];
    savePersistedProjects(next);
    set({ projects: next, draftProjectId: item.id });
  },

  selectProject: (id) =>
    set((state) => {
      if (!state.activeConversationId) return { draftProjectId: id };
      const updated = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, projectId: id } : c,
      );
      savePersistedConversations(updated);
      return { conversations: updated, draftProjectId: id };
    }),

  deleteProject: (id) => {
    const next = get().projects.filter((p) => p.id !== id);
    savePersistedProjects(next);
    set((state) => ({
      projects: next,
      draftProjectId: state.draftProjectId === id ? null : state.draftProjectId,
    }));
  },
}));
