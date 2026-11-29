import { useEffect } from 'react'
import { Command } from 'cmdk'
import {
  Activity,
  Brain,
  CalendarClock,
  Clapperboard,
  MessageSquare,
  Mic,
  Moon,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Users
} from 'lucide-react'
import { useMurmurStore } from '../store/useMurmurStore'
import { AgentAvatar } from './Avatar'

interface CommandPaletteProps {
  resolvedTheme: 'dark' | 'light'
}

export function CommandPalette({ resolvedTheme }: CommandPaletteProps): React.JSX.Element | null {
  const open = useMurmurStore((s) => s.commandPaletteOpen)
  const setOpen = useMurmurStore((s) => s.setCommandPaletteOpen)
  const conversations = useMurmurStore((s) => s.conversations)
  const agents = useMurmurStore((s) => s.agents)
  const presence = useMurmurStore((s) => s.presence)
  const activityOpen = useMurmurStore((s) => s.activityOpen)

  const selectConversation = useMurmurStore((s) => s.selectConversation)
  const setActiveView = useMurmurStore((s) => s.setActiveView)
  const openOrCreateDirectChat = useMurmurStore((s) => s.openOrCreateDirectChat)
  const setNewGroupOpen = useMurmurStore((s) => s.setNewGroupOpen)
  const openAgentStudio = useMurmurStore((s) => s.openAgentStudio)
  const openSettings = useMurmurStore((s) => s.openSettings)
  const setActivityOpen = useMurmurStore((s) => s.setActivityOpen)
  const updateSettings = useMurmurStore((s) => s.updateSettings)
  const rescanRuntimes = useMurmurStore((s) => s.rescanRuntimes)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(!open)
      } else if (e.key === 'Escape' && open) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, setOpen])

  if (!open) return null

  const run = (fn: () => void): void => {
    setOpen(false)
    fn()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-[14vh] backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false)
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-default)] glass-modal shadow-2xl">
        <Command label="Command Palette">
          <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
            <Search className="h-4 w-4 text-[var(--text-muted)]" />
            <Command.Input
              autoFocus
              placeholder="Jump to chat, studio module, or action…"
              className="w-full bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <kbd className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
              ESC
            </kbd>
          </div>

          <Command.List className="murmur-scroll max-h-[360px] overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              No matching commands or chats.
            </Command.Empty>

            <Command.Group heading="Chats">
              {conversations.map((conv) => (
                <Command.Item
                  key={conv.id}
                  value={`chat ${conv.title} ${conv.kind}`}
                  onSelect={() => run(() => selectConversation(conv.id))}
                >
                  <MessageSquare className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  <span className="flex-1 truncate font-medium">{conv.title}</span>
                  <span className="text-[11px] capitalize text-[var(--text-muted)]">
                    {conv.kind === 'group' ? conv.strategy : 'direct'}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Crew">
              {agents.map((agent) => (
                <Command.Item
                  key={agent.id}
                  value={`agent ${agent.name} @${agent.handle} ${agent.runtimeId}`}
                  onSelect={() => run(() => openOrCreateDirectChat(agent.id))}
                >
                  <AgentAvatar agent={agent} presence={presence[agent.id]} size="xs" glowRing={false} />
                  <span className="font-medium">{agent.name}</span>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    @{agent.handle}
                  </span>
                  <span className="ml-auto truncate text-[11px] text-[var(--text-muted)]">
                    {agent.tagline}
                  </span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Studio">
              <Command.Item
                value="postpilot social scheduler calendar youtube instagram linkedin"
                onSelect={() => run(() => setActiveView({ kind: 'postpilot' }))}
              >
                <CalendarClock className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>PostPilot</span>
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">Social Scheduler</span>
              </Command.Item>
              <Command.Item
                value="production desk video pipeline ffmpeg shorts"
                onSelect={() => run(() => setActiveView({ kind: 'production' }))}
              >
                <Clapperboard className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Production Desk</span>
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">Video Pipeline</span>
              </Command.Item>
              <Command.Item
                value="narration studio voice tts audio aiawaaz"
                onSelect={() => run(() => setActiveView({ kind: 'narration' }))}
              >
                <Mic className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Narration Studio</span>
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">Voice Studio</span>
              </Command.Item>
              <Command.Item
                value="mcp hub server tools connections canva aiawaaz"
                onSelect={() => run(() => setActiveView({ kind: 'mcp' }))}
              >
                <Plug className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>MCP Hub</span>
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">Connections & Server</span>
              </Command.Item>
              <Command.Item
                value="shared brain vault memory notes agents policy"
                onSelect={() => run(() => setActiveView({ kind: 'brain' }))}
              >
                <Brain className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Shared Brain</span>
                <span className="ml-auto text-[11px] text-[var(--text-muted)]">Vault</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Actions">
              <Command.Item value="new group council relay" onSelect={() => run(() => setNewGroupOpen(true))}>
                <Users className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>New group chat (Council / Relay / Mention)</span>
              </Command.Item>
              <Command.Item value="new agent studio create" onSelect={() => run(() => openAgentStudio())}>
                <Plus className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Create new agent in Agent Studio</span>
              </Command.Item>
              <Command.Item
                value="toggle theme dark light"
                onSelect={() =>
                  run(() => updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' }))
                }
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5 text-[var(--warning)]" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-[var(--accent)]" />
                )}
                <span>Switch to {resolvedTheme === 'dark' ? 'light' : 'dark'} theme</span>
              </Command.Item>
              <Command.Item
                value="toggle activity logs pane"
                onSelect={() => run(() => setActivityOpen(!activityOpen))}
              >
                <Activity className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>{activityOpen ? 'Hide' : 'Show'} Live Activity pane</span>
              </Command.Item>
              <Command.Item value="rescan clis runtimes" onSelect={() => run(() => rescanRuntimes())}>
                <RefreshCw className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Rescan installed agent CLIs</span>
              </Command.Item>
              <Command.Item value="settings preferences" onSelect={() => run(() => openSettings('general'))}>
                <Settings className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Open Settings</span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </div>
    </div>
  )
}
