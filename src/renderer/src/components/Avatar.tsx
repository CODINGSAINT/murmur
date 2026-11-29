import type { Agent, AgentPresence } from '../../../shared/types'
import { cn } from '../lib/utils'

interface AgentAvatarProps {
  agent?: Pick<Agent, 'name' | 'avatar' | 'color'>
  presence?: AgentPresence
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
  showStatusDot?: boolean
  glowRing?: boolean
}

const SIZE_MAP = {
  xs: { outer: 'h-6 w-6', text: 'text-[11px]', dot: 'h-2 w-2', ring: '1.5px' },
  sm: { outer: 'h-7 w-7', text: 'text-[12px]', dot: 'h-2 w-2', ring: '1.5px' },
  md: { outer: 'h-[38px] w-[38px]', text: 'text-[15px]', dot: 'h-2.5 w-2.5', ring: '2px' },
  lg: { outer: 'h-11 w-11', text: 'text-[18px]', dot: 'h-3 w-3', ring: '2px' }
}

export function AgentAvatar({
  agent,
  presence = 'idle',
  size = 'md',
  className,
  showStatusDot = false,
  glowRing = true
}: AgentAvatarProps): React.JSX.Element {
  const color = agent?.color ?? '#818cf8'
  const label = agent?.avatar || agent?.name?.slice(0, 2).toUpperCase() || '?'
  const dims = SIZE_MAP[size]
  const isBusy = presence === 'thinking' || presence === 'working'

  return (
    <div className={cn('relative inline-flex shrink-0 items-center justify-center', dims.outer, className)}>
      {/* Animated presence ring when thinking */}
      {presence === 'thinking' && (
        <span
          aria-hidden="true"
          className="presence-spin pointer-events-none absolute -inset-[3px] rounded-full"
          style={{
            background: `conic-gradient(from 0deg, transparent 0deg, ${color} 120deg, transparent 240deg, ${color}99 360deg)`,
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 1.5px))'
          }}
        />
      )}

      {/* Animated pulse ring when working */}
      {presence === 'working' && (
        <span
          aria-hidden="true"
          className="presence-pulse pointer-events-none absolute -inset-[3px] rounded-full"
          style={{
            border: `1.5px solid ${color}`,
            boxShadow: `0 0 14px ${color}70`
          }}
        />
      )}

      {presence === 'error' && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-[2px] rounded-full border-[1.5px] border-[var(--danger)]"
        />
      )}

      {/* Core avatar circle with glowing colored ring */}
      <div
        className={cn(
          'relative flex h-full w-full items-center justify-center rounded-full font-semibold select-none transition-shadow',
          dims.text
        )}
        style={{
          background: `radial-gradient(circle at 30% 25%, ${color}38, ${color}16 78%)`,
          border: `${dims.ring} solid ${isBusy ? color : `${color}cc`}`,
          boxShadow: glowRing ? `0 0 12px ${color}38, inset 0 0 8px ${color}20` : undefined,
          color: 'var(--text-primary)'
        }}
      >
        <span className="leading-none">{label}</span>
      </div>

      {showStatusDot && (
        <span
          className={cn(
            'absolute -right-0.5 -bottom-0.5 rounded-full border-[1.5px] border-[var(--bg-surface-solid)]',
            dims.dot
          )}
          style={{
            backgroundColor:
              presence === 'error'
                ? 'var(--danger)'
                : isBusy
                  ? color
                  : 'var(--text-faint)'
          }}
        />
      )}
    </div>
  )
}

export function StackedAvatars({
  agents,
  presence,
  max = 4,
  size = 'xs'
}: {
  agents: Agent[]
  presence: Record<string, AgentPresence>
  max?: number
  size?: 'xs' | 'sm'
}): React.JSX.Element {
  const shown = agents.slice(0, max)
  const extra = agents.length - shown.length

  return (
    <div className="flex items-center -space-x-1.5">
      {shown.map((a) => (
        <div key={a.id} className="rounded-full ring-2 ring-[var(--bg-surface-solid)]">
          <AgentAvatar agent={a} presence={presence[a.id]} size={size} glowRing={false} />
        </div>
      ))}
      {extra > 0 && (
        <div
          className={cn(
            'flex items-center justify-center rounded-full bg-[var(--bg-elevated-solid)] text-[10px] font-medium text-[var(--text-secondary)] ring-2 ring-[var(--bg-surface-solid)]',
            size === 'xs' ? 'h-6 w-6' : 'h-7 w-7'
          )}
        >
          +{extra}
        </div>
      )}
    </div>
  )
}
