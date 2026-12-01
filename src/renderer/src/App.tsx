import { useEffect, useRef, useState } from 'react'
import { useMurmurStore } from './store/useMurmurStore'
import { MurmurationCanvas } from './components/MurmurationCanvas'
import { TitleBar } from './components/TitleBar'
import { CrewRail } from './components/CrewRail'
import { ChatPane } from './components/ChatPane'
import { BrainPane } from './components/BrainPane'
import { ActivityPane } from './components/ActivityPane'
import { CommandPalette } from './components/CommandPalette'
import { AgentStudioDialog } from './components/AgentStudioDialog'
import { NewGroupDialog } from './components/NewGroupDialog'
import { SettingsDialog } from './components/SettingsDialog'
import { RemoteApprovalPopup, RemoteControlDialog } from './components/RemoteControlDialog'
import { OnboardingOverlay } from './components/OnboardingOverlay'
import { McpHubPane } from './components/studio/McpHubPane'
import { PostPilotPane } from './components/studio/PostPilotPane'
import { ProductionDeskPane } from './components/studio/ProductionDeskPane'
import { NarrationStudioPane } from './components/studio/NarrationStudioPane'

function useResolvedTheme(): 'dark' | 'light' {
  const mode = useMurmurStore((s) => s.settings.theme)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true
  )

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!mq) return
    const onChange = (e: MediaQueryListEvent): void => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const resolved: 'dark' | 'light' =
    mode === 'system' ? (systemDark ? 'dark' : 'light') : mode

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', resolved)
  }, [resolved])

  return resolved
}

export default function App(): React.JSX.Element {
  const init = useMurmurStore((s) => s.init)
  const loading = useMurmurStore((s) => s.loading)
  const agents = useMurmurStore((s) => s.agents)
  const presence = useMurmurStore((s) => s.presence)
  const settings = useMurmurStore((s) => s.settings)
  const activeView = useMurmurStore((s) => s.activeView)
  const activeConversationId = useMurmurStore((s) => s.activeConversationId)
  const activeMessagesCount = useMurmurStore((s) =>
    s.activeConversationId ? (s.messagesByConv[s.activeConversationId]?.length ?? 0) : 0
  )
  const railCollapsed = useMurmurStore((s) => s.railCollapsed)
  const setRailWidth = useMurmurStore((s) => s.setRailWidth)
  const activityOpen = useMurmurStore((s) => s.activityOpen)
  const setActivityWidth = useMurmurStore((s) => s.setActivityWidth)
  const openSettings = useMurmurStore((s) => s.openSettings)

  const resolvedTheme = useResolvedTheme()

  useEffect(() => {
    init()
  }, [init])

  // Global keyboard shortcuts (Ctrl/Cmd + , for settings, Escape to close dialogs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        openSettings('general')
      } else if (e.key === 'Escape') {
        const s = useMurmurStore.getState()
        if (s.remoteDialogOpen) s.setRemoteDialogOpen(false)
        else if (s.settingsOpen) s.closeSettings()
        else if (s.agentStudio.open) s.closeAgentStudio()
        else if (s.newGroupOpen) s.setNewGroupOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openSettings])

  // Drag resize handlers for left rail and right activity pane
  const draggingRef = useRef<'rail' | 'activity' | null>(null)
  useEffect(() => {
    const onMove = (e: MouseEvent): void => {
      if (draggingRef.current === 'rail') {
        setRailWidth(e.clientX)
      } else if (draggingRef.current === 'activity') {
        setActivityWidth(window.innerWidth - e.clientX)
      }
    }
    const onUp = (): void => {
      if (draggingRef.current) {
        draggingRef.current = null
        document.body.style.cursor = ''
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [setRailWidth, setActivityWidth])

  // Only show ambient murmuration on Onboarding or empty chat state — never behind active chat text
  const isHeroFlock =
    !settings.onboarded ||
    (activeView.kind === 'chat' && (!activeConversationId || activeMessagesCount === 0))

  const renderCenterPane = (): React.JSX.Element => {
    switch (activeView.kind) {
      case 'postpilot':
        return <PostPilotPane />
      case 'production':
        return <ProductionDeskPane />
      case 'narration':
        return <NarrationStudioPane />
      case 'mcp':
        return <McpHubPane />
      case 'brain':
        return <BrainPane resolvedTheme={resolvedTheme} />
      default:
        return <ChatPane resolvedTheme={resolvedTheme} />
    }
  }

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Subtle Murmuration Canvas (Onboarding / Empty state only) */}
      <MurmurationCanvas
        agents={agents}
        presence={presence}
        intensity={settings.flockIntensity}
        hero={isHeroFlock}
        theme={resolvedTheme}
      />

      {/* Frameless Title Bar */}
      <TitleBar resolvedTheme={resolvedTheme} />

      {/* Main 3-Pane Workspace */}
      {loading ? (
        <div className="relative z-10 flex flex-1 items-center justify-center">
          <div className="space-y-3 text-center">
            <div className="skeleton-shimmer mx-auto h-3 w-36 rounded-full" />
            <div className="skeleton-shimmer mx-auto h-2.5 w-24 rounded-full" />
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
          <CrewRail />

          {/* Left resize handle */}
          {!railCollapsed && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              onMouseDown={() => {
                draggingRef.current = 'rail'
                document.body.style.cursor = 'col-resize'
              }}
              className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent)]/40"
            />
          )}

          {renderCenterPane()}

          {/* Right resize handle (only when in chat view and activity open) */}
          {activeView.kind === 'chat' && activityOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize Live Activity pane"
              onMouseDown={() => {
                draggingRef.current = 'activity'
                document.body.style.cursor = 'col-resize'
              }}
              className="w-1 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--accent)]/40"
            />
          )}

          {activeView.kind === 'chat' && <ActivityPane />}
        </div>
      )}

      {/* Overlays & Modals */}
      <OnboardingOverlay />
      <CommandPalette resolvedTheme={resolvedTheme} />
      <AgentStudioDialog />
      <NewGroupDialog />
      <SettingsDialog />
      <RemoteControlDialog />
      <RemoteApprovalPopup />
    </div>
  )
}
