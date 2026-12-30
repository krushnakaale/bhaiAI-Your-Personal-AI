import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  ProjectApplyResponse,
  ProjectFileDiff,
  ProjectFileProposal,
  ProjectItem,
  ProjectTemplate,
  ProjectTreeEntry,
} from '@/types/bhaiai';

const ACTIVE_PROJECT_KEY = 'bhaiai.activeProjectId.v1';

function getScopedProjectKey(scope: string): string {
  const safeScope = (scope || 'guest').trim() || 'guest';
  return `${ACTIVE_PROJECT_KEY}:${safeScope}`;
}

interface ProjectState {
  accountScope: string;
  projects: ProjectItem[];
  activeProjectId: string | null;
  workspaceOpen: boolean;
  tree: ProjectTreeEntry[];
  treeTruncated: boolean;
  selectedContextPaths: string[];
  viewedFilePath: string | null;
  viewedFileContent: string;
  loadingTree: boolean;
  projectError: string | null;

  pendingProposals: ProjectFileProposal[];
  previewDiffs: ProjectFileDiff[];
  diffModalOpen: boolean;
  applyingChanges: boolean;
  lastApplyResult: ProjectApplyResponse | null;

  setWorkspaceOpen: (open: boolean) => void;
  toggleWorkspace: () => void;
  clearProjectError: () => void;
  setProjectScope: (scope: string) => void;
  hydrateProjects: () => Promise<void>;
  selectProject: (projectId: string | null) => Promise<void>;
  createOrOpenProject: (payload: {
    name: string;
    root_path?: string;
    description?: string;
    starter_template?: ProjectTemplate;
  }) => Promise<ProjectItem>;
  unregisterProject: (projectId: string) => Promise<void>;
  refreshTree: () => Promise<void>;
  createFolder: (relPath: string) => Promise<boolean>;
  toggleContextFile: (path: string) => void;
  openFile: (path: string) => Promise<void>;
  openDiffPreview: (proposals: ProjectFileProposal[]) => Promise<void>;
  closeDiffModal: () => void;
  approveAndApply: () => Promise<ProjectApplyResponse | null>;
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  accountScope: 'guest',
  projects: [],
  activeProjectId:
    typeof window !== 'undefined'
      ? window.localStorage.getItem(getScopedProjectKey('guest'))
      : null,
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

  setWorkspaceOpen: (open) => set({ workspaceOpen: open }),
  toggleWorkspace: () => set((s) => ({ workspaceOpen: !s.workspaceOpen })),
  clearProjectError: () => set({ projectError: null }),

  setProjectScope: (scope) => {
    const safeScope = (scope || 'guest').trim() || 'guest';
    const nextActiveId =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(getScopedProjectKey(safeScope))
        : null;
    set({
      accountScope: safeScope,
      projects: [],
      activeProjectId: nextActiveId,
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
  },

  hydrateProjects: async () => {
    const requestedScope = get().accountScope;
    try {
      const res = await api.listProjects();
      if (get().accountScope !== requestedScope) {
        return;
      }
      const projects = Array.isArray(res.projects) ? res.projects : [];
      const storedId = get().activeProjectId;
      const validActive = projects.find((p) => p.id === storedId) ? storedId : null;
      if (!validActive && typeof window !== 'undefined') {
        window.localStorage.removeItem(getScopedProjectKey(requestedScope));
      }
      set({ projects, activeProjectId: validActive });
      if (validActive) {
        await get().refreshTree();
      }
    } catch {
      /* backend offline */
    }
  },

  selectProject: async (projectId) => {
    if (typeof window !== 'undefined') {
      const storageKey = getScopedProjectKey(get().accountScope);
      if (projectId) window.localStorage.setItem(storageKey, projectId);
      else window.localStorage.removeItem(storageKey);
    }
    set({
      activeProjectId: projectId,
      tree: [],
      selectedContextPaths: [],
      viewedFilePath: null,
      viewedFileContent: '',
      projectError: null,
      lastApplyResult: null,
    });
    if (projectId) {
      await get().refreshTree();
    }
  },

  createOrOpenProject: async (payload) => {
    set({ projectError: null });
    try {
      const created = await api.createProject({
        name: payload.name,
        root_path: payload.root_path,
        description: payload.description,
        starter_template: payload.starter_template ?? 'empty',
        create_if_missing: true,
      });
      set((state) => ({
        projects: [created, ...state.projects.filter((p) => p.id !== created.id)],
        workspaceOpen: true,
        projectError: null,
      }));
      await get().selectProject(created.id);
      return created;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not create project folder. Ensure backend is running.';
      set({ projectError: msg });
      throw err;
    }
  },

  unregisterProject: async (projectId) => {
    set({ projectError: null });
    try {
      await api.deleteProject(projectId);
      const wasActive = get().activeProjectId === projectId;
      set((state) => ({
        projects: state.projects.filter((p) => p.id !== projectId),
      }));
      if (wasActive) {
        await get().selectProject(null);
      }
    } catch (err) {
      set({
        projectError: err instanceof Error ? err.message : 'Could not remove project.',
      });
    }
  },

  createFolder: async (relPath) => {
    const projectId = get().activeProjectId;
    if (!projectId) return false;
    set({ projectError: null });
    try {
      await api.createProjectFolder(projectId, relPath.trim());
      await get().refreshTree();
      return true;
    } catch (err) {
      set({
        projectError: err instanceof Error ? err.message : 'Could not create folder.',
      });
      return false;
    }
  },

  refreshTree: async () => {
    const projectId = get().activeProjectId;
    if (!projectId) return;
    set({ loadingTree: true, projectError: null });
    try {
      const res = await api.getProjectTree(projectId);
      set({
        tree: res.entries,
        treeTruncated: res.truncated,
        loadingTree: false,
      });
    } catch (err) {
      set({
        loadingTree: false,
        projectError: err instanceof Error ? err.message : 'Unable to load project files.',
      });
    }
  },

  toggleContextFile: (path) =>
    set((state) => {
      const exists = state.selectedContextPaths.includes(path);
      return {
        selectedContextPaths: exists
          ? state.selectedContextPaths.filter((p) => p !== path)
          : [...state.selectedContextPaths.slice(-11), path],
      };
    }),

  openFile: async (path) => {
    const projectId = get().activeProjectId;
    if (!projectId) return;
    set({ projectError: null });
    try {
      const file = await api.readProjectFile(projectId, path);
      set({ viewedFilePath: file.path, viewedFileContent: file.content });
    } catch (err) {
      set({
        projectError: err instanceof Error ? err.message : 'Could not read project file.',
      });
    }
  },

  openDiffPreview: async (proposals) => {
    const projectId = get().activeProjectId;
    if (!projectId) {
      set({
        workspaceOpen: true,
        projectError: 'Select or create a Project Workspace first to preview and apply files.',
      });
      return;
    }
    set({ projectError: null });
    try {
      const preview = await api.previewProjectChanges(projectId, proposals);
      set({
        pendingProposals: proposals,
        previewDiffs: preview.results,
        diffModalOpen: true,
        lastApplyResult: null,
      });
    } catch (err) {
      set({
        workspaceOpen: true,
        projectError: err instanceof Error ? err.message : 'Failed to generate file diff preview.',
      });
    }
  },

  closeDiffModal: () =>
    set({
      diffModalOpen: false,
      pendingProposals: [],
      previewDiffs: [],
    }),

  approveAndApply: async () => {
    const { activeProjectId, pendingProposals, viewedFilePath } = get();
    if (!activeProjectId || pendingProposals.length === 0) return null;
    set({ applyingChanges: true, projectError: null });
    try {
      const result = await api.applyProjectChanges(activeProjectId, pendingProposals);
      set({
        applyingChanges: false,
        diffModalOpen: false,
        pendingProposals: [],
        previewDiffs: [],
        lastApplyResult: result,
      });
      await get().refreshTree();
      if (viewedFilePath && pendingProposals.some((p) => p.path === viewedFilePath)) {
        await get().openFile(viewedFilePath);
      }
      return result;
    } catch (err) {
      set({
        applyingChanges: false,
        projectError: err instanceof Error ? err.message : 'Failed to apply project changes.',
      });
      return null;
    }
  },
}));
