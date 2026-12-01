import { Activity, Moon, PanelLeft, Settings, Smartphone, Sun } from 'lucide-react'
import { useMurmurStore } from '../store/useMurmurStore'
import { CompanionButton } from './CompanionButton'
import { isMockApi } from '../lib/api'
import { cn } from '../lib/utils'

interface TitleBarProps {
  resolvedTheme: 'dark' | 'light'
}

export function TitleBar({ resolvedTheme }: TitleBarProps): React.JSX.Element {
  const appInfo = useMurmurStore((s) => s.appInfo)
  const railCollapsed = useMurmurStore((s) => s.railCollapsed)
  const setRailCollapsed = useMurmurStore((s) => s.setRailCollapsed)
  const activityOpen = useMurmurStore((s) => s.activityOpen)
  const setActivityOpen = useMurmurStore((s) => s.setActivityOpen)
  const openSettings = useMurmurStore((s) => s.openSettings)
  const updateSettings = useMurmurStore((s) => s.updateSettings)
  const presence = useMurmurStore((s) => s.presence)
  const remoteStatus = useMurmurStore((s) => s.remoteStatus)
  const remoteDialogOpen = useMurmurStore((s) => s.remoteDialogOpen)
  const setRemoteDialogOpen = useMurmurStore((s) => s.setRemoteDialogOpen)

  const isMac = appInfo?.platform === 'darwin'
  const isWindowsOrLinux = !isMac
  const activeCount = Object.values(presence).filter(
    (p) => p === 'thinking' || p === 'working'
  ).length
  const remoteRunning = Boolean(remoteStatus?.running)
  const remoteDevices = remoteStatus?.devices.length ?? 0
  const remotePending = remoteStatus?.pendingRequests.length ?? 0

  const toggleTheme = (): void => {
    updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
  }

  return (
    <header
      className={cn(
        'drag-region relative z-20 flex h-9 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] glass-surface px-3',
        isMac && 'pl-[82px]',
        isWindowsOrLinux && 'pr-[140px]'
      )}
    >
      {/* Left controls */}
      <div className="no-drag flex items-center gap-2">
        <button
          type="button"
          onClick={() => setRailCollapsed(!railCollapsed)}
          title={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label="Toggle sidebar"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <div className="flex items-center gap-2">
          <CompanionButton />
          <span className="text-[12.5px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            murmur
          </span>
          {isMockApi() && (
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-muted)]">
              Preview
            </span>
          )}
          {activeCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
              {activeCount} running
            </span>
          )}
        </div>
      </div>

      {/* Subtle center drag pill */}
      <div className="pointer-events-none hidden h-1 w-9 rounded-full bg-[var(--border-default)] sm:block" />

      {/* Right actions */}
      <div className="no-drag flex items-center gap-1">
        <button
          type="button"
          onClick={() => setRemoteDialogOpen(!remoteDialogOpen)}
          title={
            remoteRunning
              ? `Mobile Remote ON (${remoteDevices} connected)`
              : 'Connect Mobile Remote (QR)'
          }
          aria-label="Mobile Remote Control"
          className={cn(
            'relative flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors',
            remoteDialogOpen || remoteRunning
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          )}
        >
          <Smartphone className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Remote</span>
          {remotePending > 0 ? (
            <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
          ) : remoteRunning ? (
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          ) : null}
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title={resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          aria-label="Toggle theme"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActivityOpen(!activityOpen)}
          title="Toggle Live Activity pane"
          aria-label="Toggle Live Activity pane"
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors',
            activityOpen
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          )}
        >
          <Activity className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Activity</span>
        </button>

        <button
          type="button"
          onClick={() => openSettings('general')}
          title="Settings (Ctrl+,)"
          aria-label="Open settings"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  )
}
