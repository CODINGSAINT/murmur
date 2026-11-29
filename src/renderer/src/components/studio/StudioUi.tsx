import React, { useEffect, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import { cn } from '../../lib/utils'

/** Convert a local filesystem path (Windows or POSIX) into a safe file:// URL for HTML5 media tags. */
export function toFileUrl(filePath?: string): string | undefined {
  if (!filePath) return undefined
  if (/^(file|https?|blob|data):/i.test(filePath)) return filePath
  const normalized = filePath.replace(/\\/g, '/')
  if (/^[a-zA-Z]:\//.test(normalized)) {
    return `file:///${encodeURI(normalized)}`
  }
  return `file://${encodeURI(normalized.startsWith('/') ? normalized : `/${normalized}`)}`
}

export function baseName(filePath?: string): string {
  if (!filePath) return ''
  const parts = filePath.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? filePath
}

export function toLocalDateTimeInput(epochMs: number): string {
  const d = new Date(epochMs)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function fromLocalDateTimeInput(value: string): number {
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? Date.now() + 3_600_000 : parsed
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'accent'

const TONE_COLOR: Record<Tone, string> = {
  neutral: 'var(--text-secondary)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  accent: 'var(--accent)'
}

export function StatusPill({
  tone = 'neutral',
  dot = false,
  pulse = false,
  className,
  children
}: {
  tone?: Tone
  dot?: boolean
  pulse?: boolean
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  const color = TONE_COLOR[tone]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-tight',
        className
      )}
      style={{
        color,
        background:
          tone === 'neutral'
            ? 'var(--bg-hover)'
            : `color-mix(in srgb, ${color} 13%, transparent)`,
        border: `1px solid ${
          tone === 'neutral'
            ? 'var(--border-subtle)'
            : `color-mix(in srgb, ${color} 28%, transparent)`
        }`
      }}
    >
      {dot && (
        <span
          className={cn('h-1.5 w-1.5 rounded-full shrink-0', pulse && 'presence-pulse')}
          style={{ background: color }}
        />
      )}
      {children}
    </span>
  )
}

export function CopyButton({
  text,
  label,
  className
}: {
  text: string
  label?: string
  className?: string
}): React.JSX.Element {
  const [copied, setCopied] = useState(false)

  const handleCopy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer',
        className
      )}
      style={{
        background: copied
          ? 'color-mix(in srgb, var(--success) 15%, transparent)'
          : 'var(--bg-hover)',
        color: copied ? 'var(--success)' : 'var(--text-secondary)',
        border: '1px solid var(--border-subtle)'
      }}
      title={copied ? 'Copied' : 'Copy to clipboard'}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {label ? <span>{copied ? 'Copied' : label}</span> : null}
    </button>
  )
}

export function StudioModal({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = 'max-w-xl',
  footer,
  children
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  maxWidth?: string
  footer?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element | null {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0, 0, 0, 0.45)', backdropFilter: 'blur(6px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={cn(
          'glass-modal w-full rounded-2xl flex flex-col max-h-[86vh] overflow-hidden',
          maxWidth
        )}
        style={{
          border: '1px solid var(--border-default)',
          boxShadow: 'var(--shadow-lg)'
        }}
      >
        <div
          className="flex items-start justify-between gap-4 px-5 py-4 shrink-0"
          style={{ borderBottom: '1px solid var(--border-subtle)' }}
        >
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              {title}
            </h2>
            {subtitle && (
              <p className="text-[12px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 transition-colors cursor-pointer"
            style={{ color: 'var(--text-muted)', background: 'var(--bg-hover)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto murmur-scroll space-y-4">{children}</div>

        {footer && (
          <div
            className="flex items-center justify-end gap-2.5 px-5 py-3.5 shrink-0"
            style={{
              borderTop: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)'
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export function FieldLabel({
  children,
  hint
}: {
  children: React.ReactNode
  hint?: string
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <label className="text-[11.5px] font-medium" style={{ color: 'var(--text-secondary)' }}>
        {children}
      </label>
      {hint && (
        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {hint}
        </span>
      )}
    </div>
  )
}

export const INPUT_STYLE: React.CSSProperties = {
  background: 'var(--bg-input)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-default)'
}

export const PRIMARY_BTN_STYLE: React.CSSProperties = {
  background: 'var(--accent-strong)',
  color: 'var(--accent-fg)'
}

export const SECONDARY_BTN_STYLE: React.CSSProperties = {
  background: 'var(--bg-hover)',
  color: 'var(--text-primary)',
  border: '1px solid var(--border-default)'
}
