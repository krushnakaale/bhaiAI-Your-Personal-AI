import { useEffect, useMemo, useState } from 'react';
import { MessageList } from '@/components/chat/MessageList';
import { WelcomeScreen } from '@/components/chat/WelcomeScreen';
import { ChatComposer } from '@/components/composer/ChatComposer';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopNav } from '@/components/layout/TopNav';
import { FeatureDrawers } from '@/components/modals/FeatureDrawers';
import { SettingsModal } from '@/components/modals/SettingsModal';
import { WorkspaceDrawer } from '@/components/workspace/WorkspaceDrawer';
import { getActiveMessagePath, useAppStore } from '@/state/useAppStore';
import { applyDiaThemeToDocument, useSettingsStore } from '@/state/useSettingsStore';

export default function App() {
  const {
    settings,
    catalog,
    backendOnline,
    syncError,
    hydrate,
    updateSettings,
    resetSettings,
  } = useSettingsStore();

  const {
    conversations,
    activeConversationId,
    draftTemporary,
    draftModelId,
    draftMode,
    draftProjectId,
    sidebarOpen,
    mobileSidebarOpen,
    workspaceOpen,
    workspaceWidthPx,
    activeDrawer,
    settingsSection,
    isGenerating,
    projects,
    setSidebarOpen,
    setMobileSidebarOpen,
    setWorkspaceOpen,
    setWorkspaceWidthPx,
    openDrawer,
    closeDrawer,
    startNewChat,
    selectConversation,
    setConversationModel,
    setConversationMode,
    toggleTemporaryDraft,
    renameConversation,
    togglePinConversation,
    toggleArchiveConversation,
    deleteConversation,
    submitPrompt,
    editMessageBranch,
    switchBranch,
    stopGeneration,
    createProject,
    selectProject,
    deleteProject,
  } = useAppStore();

  const [regenNotice, setRegenNotice] = useState<string | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Listen to OS system light/dark preference changes when theme_mode === 'system'
  useEffect(() => {
    if (settings.appearance.theme_mode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyDiaThemeToDocument(settings);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings]);

  // Global ChatGPT-style keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openDrawer('search');
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        startNewChat({
          temporary: settings.privacy_security.temporary_chat_default,
          modelId: settings.ai_models.default_model,
          mode: settings.ai_models.default_mode,
        });
      } else if (mod && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        setSidebarOpen(!sidebarOpen);
      } else if (event.key === 'Escape' && activeDrawer) {
        closeDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDrawer,
    closeDrawer,
    openDrawer,
    setSidebarOpen,
    settings.ai_models.default_mode,
    settings.ai_models.default_model,
    settings.privacy_security.temporary_chat_default,
    sidebarOpen,
    startNewChat,
  ]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const activeMessages = useMemo(
    () => getActiveMessagePath(activeConversation),
    [activeConversation],
  );

  const currentProjectId = activeConversation?.projectId ?? draftProjectId;
  const activeProject = useMemo(
    () => projects.find((p) => p.id === currentProjectId) ?? null,
    [projects, currentProjectId],
  );

  const libraryCount = useMemo(() => {
    let count = 0;
    for (const conv of conversations) {
      for (const node of Object.values(conv.nodes)) {
        count += node.attachments?.length ?? 0;
      }
    }
    return count;
  }, [conversations]);

  const currentModelId = activeConversation?.modelId ?? draftModelId;
  const currentMode = activeConversation?.mode ?? draftMode;

  const composerElement = (
    <ChatComposer
      mode={currentMode}
      modelId={currentModelId}
      models={catalog.models}
      sendWithEnter={settings.general.send_with_enter}
      isGenerating={isGenerating}
      onChangeMode={(mode) => {
        setConversationMode(mode);
        if (
          settings.developer_tools.workspace_auto_open &&
          (mode === 'developer' || mode === 'project')
        ) {
          setWorkspaceOpen(true);
        }
      }}
      onChangeModel={setConversationModel}
      onSubmit={(payload) => {
        setRegenNotice(null);
        submitPrompt({
          ...payload,
          autoTitle: settings.general.auto_generate_titles,
        });
      }}
      onStop={stopGeneration}
    />
  );

  return (
    <div
      className="dia-theme-transition relative flex h-dvh w-full overflow-hidden"
      style={{
        backgroundColor: 'var(--dia-bg-canvas)',
        backgroundImage: 'var(--dia-ambient-bg)',
        color: 'var(--dia-text-primary)',
      }}
    >
      {/* DIA Ambient Glowing Orbs */}
      {settings.appearance.ambient_glow && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="absolute -top-28 -left-24 h-[440px] w-[440px] rounded-full blur-[130px]"
            style={{ background: 'var(--dia-glow-orb-1)' }}
          />
          <div
            className="absolute -bottom-32 -right-24 h-[500px] w-[500px] rounded-full blur-[145px]"
            style={{ background: 'var(--dia-glow-orb-2)' }}
          />
          <div
            className="absolute top-[22%] right-[14%] h-[280px] w-[280px] rounded-full blur-[110px]"
            style={{ background: 'var(--dia-glow-orb-3)' }}
          />
        </div>
      )}

      {/* DIA 32px Architectural Grid Backdrop */}
      {settings.appearance.background_grid && (
        <div className="dia-grid-pattern pointer-events-none absolute inset-0 opacity-60" />
      )}

      {/* Left Sidebar */}
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        sidebarOpen={sidebarOpen}
        mobileSidebarOpen={mobileSidebarOpen}
        workspaceOpen={workspaceOpen}
        activeProjectName={activeProject?.name ?? null}
        libraryCount={libraryCount}
        displayName={settings.personalization.display_name}
        preferredRole={settings.personalization.preferred_role}
        onCollapseDesktop={() => setSidebarOpen(false)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={() =>
          startNewChat({
            temporary: settings.privacy_security.temporary_chat_default,
            modelId: settings.ai_models.default_model,
            mode: settings.ai_models.default_mode,
          })
        }
        onSelectConversation={selectConversation}
        onRenameConversation={renameConversation}
        onTogglePin={togglePinConversation}
        onToggleArchive={toggleArchiveConversation}
        onDeleteConversation={deleteConversation}
        onOpenDrawer={(drawer, section) => openDrawer(drawer, section)}
        onToggleWorkspace={() => setWorkspaceOpen(!workspaceOpen)}
      />

      {/* Main Conversation Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <TopNav
          sidebarOpen={sidebarOpen}
          workspaceOpen={workspaceOpen}
          activeConversation={activeConversation}
          draftModelId={draftModelId}
          draftTemporary={draftTemporary}
          models={catalog.models}
          onExpandDesktopSidebar={() => setSidebarOpen(true)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNewChat={() =>
            startNewChat({
              temporary: settings.privacy_security.temporary_chat_default,
              modelId: settings.ai_models.default_model,
              mode: settings.ai_models.default_mode,
            })
          }
          onSelectModel={setConversationModel}
          onToggleTemporary={toggleTemporaryDraft}
          onOpenDrawer={(drawer, section) => openDrawer(drawer, section)}
          onRenameConversation={renameConversation}
          onTogglePin={togglePinConversation}
          onToggleArchive={toggleArchiveConversation}
          onDeleteConversation={deleteConversation}
          onToggleWorkspace={() => setWorkspaceOpen(!workspaceOpen)}
        />

        {regenNotice && (
          <div
            role="status"
            className="mx-auto mt-2 flex w-full max-w-[48rem] items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border px-3.5 py-2 text-xs"
            style={{
              borderColor: 'var(--dia-accent-border)',
              background: 'var(--dia-accent-soft)',
              color: 'var(--dia-accent-text)',
            }}
          >
            <span>{regenNotice}</span>
            <button
              type="button"
              onClick={() => setRegenNotice(null)}
              className="cursor-pointer underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeMessages.length === 0 ? (
          <WelcomeScreen temporary={draftTemporary}>{composerElement}</WelcomeScreen>
        ) : (
          <>
            <MessageList
              conversation={activeConversation!}
              messages={activeMessages}
              onEditBranch={editMessageBranch}
              onSwitchBranch={switchBranch}
              onRegenerate={() =>
                setRegenNotice(
                  'Live response regeneration attaches to AI provider adapters in Phase 03.',
                )
              }
            />
            <div className="shrink-0 px-4 pb-4 pt-1 sm:px-6">
              <div className="mx-auto w-full max-w-[48rem]">
                {composerElement}
                <p
                  className="mt-2 text-center text-[11px]"
                  style={{ color: 'var(--dia-text-dim)' }}
                >
                  bhaiAI v0.1.0 · Verify generated code and approvals before execution.
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Collapsible On-Demand Developer Workspace */}
      {workspaceOpen && (
        <WorkspaceDrawer
          widthPx={workspaceWidthPx}
          activeProjectName={activeProject?.name ?? null}
          onResizeWidth={setWorkspaceWidthPx}
          onClose={() => setWorkspaceOpen(false)}
        />
      )}

      {/* Feature Modals & Settings */}
      {activeDrawer === 'settings' && (
        <SettingsModal
          initialSection={settingsSection}
          settings={settings}
          backendOnline={backendOnline}
          syncError={syncError}
          onClose={closeDrawer}
          onUpdate={updateSettings}
          onReset={resetSettings}
        />
      )}

      {activeDrawer && activeDrawer !== 'settings' && (
        <FeatureDrawers
          drawer={activeDrawer}
          conversations={conversations}
          activeConversation={activeConversation}
          activeMessages={activeMessages}
          projects={projects}
          activeProjectId={currentProjectId}
          onClose={closeDrawer}
          onSelectConversation={selectConversation}
          onUnarchiveConversation={toggleArchiveConversation}
          onCreateProject={createProject}
          onSelectProject={selectProject}
          onDeleteProject={deleteProject}
        />
      )}
    </div>
  );
}
