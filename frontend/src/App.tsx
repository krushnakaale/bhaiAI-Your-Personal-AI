import { useEffect, useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { MessageList } from '@/components/chat/MessageList';
import { WelcomeScreen } from '@/components/chat/WelcomeScreen';
import { ChatComposer } from '@/components/composer/ChatComposer';
import { Sidebar } from '@/components/layout/Sidebar';
import { TopNav } from '@/components/layout/TopNav';
import { FeatureDrawers } from '@/components/modals/FeatureDrawers';
import { KrutixAuthModal } from '@/components/modals/KrutixAuthModal';
import { SettingsModal } from '@/components/modals/SettingsModal';
import { ProjectWorkspacePanel } from '@/components/workspace/ProjectWorkspacePanel';
import type { ProviderId } from '@/types/bhaiai';
import { getActiveMessagePath, useAppStore } from '@/state/useAppStore';
import { GUEST_LOGIN_PROMPT_DELAY_MS, useAuthStore } from '@/state/useAuthStore';
import { useProjectStore } from '@/state/useProjectStore';
import { applyDiaThemeToDocument, useSettingsStore } from '@/state/useSettingsStore';

export default function App() {
  const {
    settings,
    providersStatus,
    pollinationsStatus,
    usageStats,
    memories,
    checkingProviders,
    backendOnline,
    syncError,
    setSettingsScope,
    hydrate,
    refreshProviders,
    refreshUsage,
    resetUsage,
    clearLocalMemories,
    addMemory,
    updateMemory,
    deleteMemory,
    clearAllMemories,
    updateSettings,
    resetSettings,
  } = useSettingsStore();

  const {
    conversations,
    activeConversationId,
    draftTemporary,
    draftProviderId,
    draftModelId,
    sidebarOpen,
    mobileSidebarOpen,
    activeDrawer,
    settingsSection,
    isGenerating,
    chatError,
    composerDraftSeed,
    setSidebarOpen,
    setMobileSidebarOpen,
    openDrawer,
    closeDrawer,
    clearChatError,
    prefillComposer,
    syncSelectionWithAvailableModels,
    setAccountScope,
    hydrateConversations,
    syncWithUrl,
    clearAllConversations,
    startNewChat,
    selectConversation,
    setSelectedModel,
    toggleTemporaryDraft,
    renameConversation,
    togglePinConversation,
    toggleArchiveConversation,
    deleteConversation,
    sendMessage,
    regenerateResponse,
    editAndResend,
    switchBranch,
    stopGeneration,
  } = useAppStore();

  const {
    status: authStatus,
    authHydrated,
    redirectingIntent,
    callbackProcessing,
    authModalOpen,
    authModalIntent,
    guestPromptShown,
    authError,
    authNotice,
    openAuthModal,
    closeAuthModal,
    triggerGuestAuthPrompt,
    clearAuthMessages,
    hydrateAuth,
    beginKrutixAuth,
    completeKrutixCallback,
    logout,
    logoutAll,
  } = useAuthStore();

  const {
    projects,
    activeProjectId,
    workspaceOpen,
    selectedContextPaths,
    setProjectScope,
    hydrateProjects,
    toggleWorkspace,
    selectProject,
    openDiffPreview,
  } = useProjectStore();

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId],
  );

  const ownerScope = useMemo(
    () =>
      authHydrated
        ? authStatus.authenticated && authStatus.user
          ? `user:${authStatus.user.id}`
          : 'guest'
        : null,
    [authHydrated, authStatus.authenticated, authStatus.user],
  );

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      window.location.pathname === '/auth/krutix/callback'
    ) {
      const sp = new URLSearchParams(window.location.search);
      void completeKrutixCallback(sp);
    } else {
      void hydrateAuth();
    }
  }, [completeKrutixCallback, hydrateAuth]);

  useEffect(() => {
    if (!ownerScope) return;
    setSettingsScope(ownerScope);
    setAccountScope(ownerScope);
    setProjectScope(ownerScope);
    clearLocalMemories();
    void hydrate();
    void hydrateConversations();
    void hydrateProjects();
  }, [
    clearLocalMemories,
    hydrate,
    hydrateConversations,
    hydrateProjects,
    ownerScope,
    setAccountScope,
    setProjectScope,
    setSettingsScope,
  ]);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.location.pathname === '/auth/krutix/callback' ||
      !authHydrated ||
      authStatus.authenticated ||
      authStatus.user !== null ||
      callbackProcessing ||
      authModalOpen ||
      guestPromptShown
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      triggerGuestAuthPrompt();
    }, GUEST_LOGIN_PROMPT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [
    authHydrated,
    authModalOpen,
    authStatus.authenticated,
    authStatus.user,
    callbackProcessing,
    guestPromptShown,
    triggerGuestAuthPrompt,
  ]);

  useEffect(() => {
    window.addEventListener('popstate', syncWithUrl);
    return () => window.removeEventListener('popstate', syncWithUrl);
  }, [syncWithUrl]);

  useEffect(() => {
    syncSelectionWithAvailableModels(
      providersStatus.models,
      settings.ai_models.default_model,
    );
  }, [
    providersStatus.models,
    settings.ai_models.default_model,
    syncSelectionWithAvailableModels,
  ]);

  useEffect(() => {
    if (settings.appearance.theme_mode !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyDiaThemeToDocument(settings);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openDrawer('search');
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        openDrawer('library');
      } else if (mod && event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        startNewChat({
          temporary: settings.privacy_security.temporary_chat_default,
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

  const currentProviderId = activeConversation?.providerId ?? draftProviderId;
  const currentModelId = activeConversation?.modelId ?? draftModelId;

  const handleModelSelection = (providerId: ProviderId, modelId: string) => {
    setSelectedModel(providerId, modelId);
    void updateSettings({
      ai_models: { default_provider: providerId, default_model: modelId },
    });
  };

  const composerElement = (
    <ChatComposer
      providerId={currentProviderId}
      modelId={currentModelId}
      models={providersStatus.models}
      pollinationsStatus={pollinationsStatus}
      hasReadyProvider={providersStatus.has_ready_provider}
      checkingProviders={checkingProviders}
      sendWithEnter={settings.general.send_with_enter}
      voiceLanguage={settings.general.voice_language}
      responseStyle={settings.personalization.tone_style}
      isGenerating={isGenerating}
      composerDraftSeed={composerDraftSeed}
      activeProjectName={activeProject?.name ?? null}
      projectContextCount={selectedContextPaths.length}
      onClearProjectContext={() => void selectProject(null)}
      onChangeModel={handleModelSelection}
      onChangeVoiceLanguage={(lang) =>
        void updateSettings({ general: { voice_language: lang } })
      }
      onChangeResponseStyle={(tone) =>
        void updateSettings({ personalization: { tone_style: tone } })
      }
      onOpenAiSettings={() => openDrawer('settings', 'ai_models')}
      onSubmit={(content, attachments, options) =>
        void sendMessage({
          content,
          attachments,
          mode: options.mode,
          webSearch: options.webSearch,
          aspectRatio: options.aspectRatio,
          imageStyle: options.imageStyle,
          imageQuality: options.imageQuality,
          imageModel: options.imageModel,
          autoEnhance: options.autoEnhance,
          responseStyle: settings.personalization.tone_style,
          availableModels: providersStatus.models,
          autoTitle: settings.general.auto_generate_titles,
          temperature: settings.ai_models.temperature,
          timeoutSec: settings.ai_models.timeout_sec,
          projectId: activeProject?.id,
          contextFiles: selectedContextPaths,
          onUsageRecorded: () => void refreshUsage(),
          onRememberFact: async (fact) => {
            await addMemory({ content: fact, category: 'fact' });
          },
        })
      }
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

      {settings.appearance.background_grid && (
        <div className="dia-grid-pattern pointer-events-none absolute inset-0 opacity-60" />
      )}

      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        sidebarOpen={sidebarOpen}
        mobileSidebarOpen={mobileSidebarOpen}
        displayName={settings.personalization.display_name}
        preferredRole={settings.personalization.preferred_role}
        authUser={authStatus.user}
        onCollapseDesktop={() => setSidebarOpen(false)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onNewChat={() =>
          startNewChat({
            temporary: settings.privacy_security.temporary_chat_default,
          })
        }
        onSelectConversation={selectConversation}
        onRenameConversation={renameConversation}
        onTogglePin={togglePinConversation}
        onToggleArchive={toggleArchiveConversation}
        onDeleteConversation={deleteConversation}
        onOpenDrawer={(drawer, section) => openDrawer(drawer, section)}
        onOpenAuthModal={(intent) => {
          setMobileSidebarOpen(false);
          openAuthModal(intent);
        }}
        onToggleWorkspace={() => {
          setMobileSidebarOpen(false);
          toggleWorkspace();
        }}
        workspaceOpen={workspaceOpen}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <TopNav
          sidebarOpen={sidebarOpen}
          activeConversation={activeConversation}
          draftProviderId={draftProviderId}
          draftModelId={draftModelId}
          draftTemporary={draftTemporary}
          providersStatus={providersStatus}
          checkingProviders={checkingProviders}
          onExpandDesktopSidebar={() => setSidebarOpen(true)}
          onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
          onNewChat={() =>
            startNewChat({
              temporary: settings.privacy_security.temporary_chat_default,
            })
          }
          onSelectModel={handleModelSelection}
          onRefreshProviders={() => void refreshProviders()}
          onToggleTemporary={toggleTemporaryDraft}
          onOpenDrawer={(drawer, section) => openDrawer(drawer, section)}
          onRenameConversation={renameConversation}
          onTogglePin={togglePinConversation}
          onToggleArchive={toggleArchiveConversation}
          onDeleteConversation={deleteConversation}
          workspaceOpen={workspaceOpen}
          activeProjectName={activeProject?.name ?? null}
          onToggleWorkspace={toggleWorkspace}
        />

        {authNotice && !authModalOpen && (
          <div
            role="status"
            className="mx-auto mt-2 flex w-full max-w-[48rem] items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-emerald-400/25 bg-emerald-400/10 px-3.5 py-2 text-xs text-emerald-200"
          >
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={clearAuthMessages}
              className="cursor-pointer underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {chatError && (
          <div
            role="alert"
            className="mx-auto mt-2 flex w-full max-w-[48rem] items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200"
          >
            <span>{chatError}</span>
            <button
              type="button"
              onClick={clearChatError}
              className="cursor-pointer underline shrink-0"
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
              showTokenBadges={settings.general.show_token_badges}
              isGenerating={isGenerating}
              voiceLanguage={settings.general.voice_language}
              onSaveMemory={async (text, role) => {
                await addMemory({
                  content: text.slice(0, 1800),
                  category: role === 'user' ? 'preference' : 'fact',
                });
              }}
              onApplyProjectProposals={(proposals) => openDiffPreview(proposals)}
              onEditAndResend={(nodeId, newContent) =>
                void editAndResend({
                  userNodeId: nodeId,
                  newContent,
                  responseStyle: settings.personalization.tone_style,
                  availableModels: providersStatus.models,
                  temperature: settings.ai_models.temperature,
                  timeoutSec: settings.ai_models.timeout_sec,
                  projectId: activeProject?.id,
                  contextFiles: selectedContextPaths,
                  onUsageRecorded: () => void refreshUsage(),
                })
              }
              onSwitchBranch={switchBranch}
              onRegenerate={(nodeId) =>
                void regenerateResponse({
                  assistantNodeId: nodeId,
                  responseStyle: settings.personalization.tone_style,
                  availableModels: providersStatus.models,
                  temperature: settings.ai_models.temperature,
                  timeoutSec: settings.ai_models.timeout_sec,
                  projectId: activeProject?.id,
                  contextFiles: selectedContextPaths,
                  onUsageRecorded: () => void refreshUsage(),
                })
              }
              onTweakImagePrompt={({ prompt, style, aspectRatio, quality }) =>
                prefillComposer({
                  text: prompt,
                  mode: 'image',
                  style,
                  aspectRatio,
                  quality,
                })
              }
              onOpenAiSettings={() => openDrawer('settings', 'ai_models')}
            />
            <div className="shrink-0 px-4 pb-4 pt-1 sm:px-6">
              <div className="mx-auto w-full max-w-[48rem]">
                {composerElement}
                <p className="mt-2 text-center text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
                  bhaiAI v0.1.0 · Cloud responses powered by Gemini, Groq & OpenRouter.
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      <ProjectWorkspacePanel />

      {activeDrawer === 'settings' && (
        <SettingsModal
          initialSection={settingsSection}
          settings={settings}
          providersStatus={providersStatus}
          pollinationsStatus={pollinationsStatus}
          usageStats={usageStats}
          memories={memories}
          persistedChatCount={conversations.filter((c) => !c.temporary).length}
          backendOnline={backendOnline}
          syncError={syncError}
          authUser={authStatus.authenticated ? authStatus.user : null}
          onOpenAuthModal={(intent) => {
            closeDrawer();
            openAuthModal(intent);
          }}
          onLogout={() => void logout()}
          onLogoutAll={() => void logoutAll()}
          onClose={closeDrawer}
          onUpdate={updateSettings}
          onReset={resetSettings}
          onRefreshProviders={refreshProviders}
          onResetUsage={resetUsage}
          onClearChats={clearAllConversations}
          onAddMemory={addMemory}
          onUpdateMemory={updateMemory}
          onDeleteMemory={deleteMemory}
          onClearMemories={clearAllMemories}
        />
      )}

      {activeDrawer && activeDrawer !== 'settings' && (
        <FeatureDrawers
          drawer={activeDrawer}
          conversations={conversations}
          activeConversation={activeConversation}
          activeMessages={activeMessages}
          voiceLanguage={settings.general.voice_language}
          onClose={closeDrawer}
          onSelectConversation={selectConversation}
          onUnarchiveConversation={toggleArchiveConversation}
        />
      )}

      {authModalOpen && (
        <KrutixAuthModal
          initialIntent={authModalIntent}
          status={authStatus}
          redirectingIntent={redirectingIntent}
          authError={authError}
          authNotice={authNotice}
          onClose={closeAuthModal}
          onBeginAuth={beginKrutixAuth}
        />
      )}

      {callbackProcessing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Signing in with KRUTIX Tech"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
          style={{ background: 'var(--dia-backdrop-dim)' }}
        >
          <div className="dia-glass-modal flex flex-col items-center gap-3 rounded-[var(--dia-radius-modal)] px-6 py-5 text-center">
            <BrandLogo size={34} />
            <Loader2 size={20} className="animate-spin" style={{ color: 'var(--dia-accent)' }} />
            <p className="text-xs font-medium" style={{ color: 'var(--dia-text-primary)' }}>
              Completing KRUTIX Tech authentication…
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
