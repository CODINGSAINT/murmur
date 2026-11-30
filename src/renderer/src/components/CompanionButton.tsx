import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, Check, Loader2, X } from 'lucide-react'
import { MASCOTS } from '../../../shared/mascot'
import { getApi } from '../lib/api'
import { useMurmurStore } from '../store/useMurmurStore'
import { Mascot } from './Mascot'

export function CompanionButton(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState('Choose a companion below, or ask me to use your own GIF.')
  const [lastRequest, setLastRequest] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const mascot = useMurmurStore((s) => s.settings.mascot ?? 'muri')
  const presence = useMurmurStore((s) => s.presence)
  const active = Object.values(presence).some((p) => p === 'working' || p === 'thinking')
  useEffect(() => {
    if (!open) return
    const returnFocus = buttonRef.current
    inputRef.current?.focus()
    return () => returnFocus?.focus()
  }, [open])

  const ask = async (request: string): Promise<void> => {
    if (!request.trim() || busy) return
    setBusy(true)
    setLastRequest(request)
    try {
      const api = await getApi()
      const result = await api.customizeMascot(request)
      if (result.settings) useMurmurStore.setState({ settings: result.settings })
      setReply(
        result.handled
          ? result.message || 'Done.'
          : 'For a new look, ask “switch to Pip”, “switch to Fold”, or “use my own GIF as my mascot”. Your crew chats are ready for everything else.'
      )
      setText('')
    } catch {
      setReply('I couldn’t save that change. Please try again.')
    } finally {
      setBusy(false)
      inputRef.current?.focus()
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask murmur to customize your companion"
        title="Ask murmur · change my look"
        className="flex h-8 w-8 items-center justify-center rounded-xl hover:bg-[var(--bg-hover)]"
      >
        <Mascot size={30} active={active} />
      </button>
      {open &&
        createPortal(
          <div
            className="no-drag fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-5 backdrop-blur-sm"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget && !busy) setOpen(false)
            }}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="companion-title"
              className="glass-modal w-full max-w-md rounded-3xl border border-[var(--border-default)] p-6 shadow-2xl"
              onKeyDown={(event) => {
                if (event.key === 'Escape' && !busy) {
                  event.stopPropagation()
                  setOpen(false)
                }
                if (event.key === 'Tab') {
                  const controls = panelRef.current?.querySelectorAll<HTMLElement>(
                    'button:not(:disabled), input:not(:disabled)'
                  )
                  if (!controls?.length) return
                  const first = controls[0],
                    last = controls[controls.length - 1]
                  if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault()
                    last.focus()
                  } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault()
                    first.focus()
                  }
                }
              }}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <Mascot size={56} />
                  <div>
                    <h2 id="companion-title" className="text-lg font-semibold">
                      Ask murmur
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      A little presence. A lighter day.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close companion chat"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="my-5 grid grid-cols-3 gap-2" aria-label="Companion choices">
                {MASCOTS.map((choice) => (
                  <button
                    key={choice.id}
                    type="button"
                    disabled={busy}
                    onClick={() => ask(`murmur, use ${choice.name} as my mascot`)}
                    aria-pressed={mascot === choice.id}
                    aria-label={`Ask murmur to switch to ${choice.name}`}
                    className={`relative flex flex-col items-center rounded-2xl border py-3 transition-colors disabled:opacity-50 ${mascot === choice.id ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'}`}
                  >
                    <Mascot kind={choice.id} size={76} />
                    <span className="mt-1 text-sm font-medium">{choice.name}</span>
                    {mascot === choice.id && (
                      <Check size={13} className="absolute right-2 top-2 text-[var(--accent)]" />
                    )}
                  </button>
                ))}
              </div>
              <div className="space-y-3 text-sm">
                {lastRequest && (
                  <p className="ml-8 rounded-2xl bg-[var(--accent-soft)] px-3 py-2 text-[var(--text-primary)]">
                    {lastRequest}
                  </p>
                )}
                <p
                  role="status"
                  aria-live="polite"
                  className="rounded-2xl bg-[var(--bg-elevated)] px-3 py-3 leading-relaxed text-[var(--text-secondary)]"
                >
                  {busy ? 'One moment…' : reply}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => ask('murmur, use my own GIF as my mascot')}
                className="my-3 text-xs font-medium text-[var(--accent)] hover:underline disabled:opacity-50"
              >
                Ask to use my own GIF
              </button>
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  void ask(text)
                }}
                className="flex items-center gap-2 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-input)] p-2"
              >
                <input
                  ref={inputRef}
                  aria-label="Ask murmur to change your companion"
                  value={text}
                  maxLength={1000}
                  disabled={busy}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="murmur, switch to Fold…"
                  className="min-w-0 flex-1 bg-transparent px-2 py-1 text-sm outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !text.trim()}
                  aria-label="Send customization request"
                  className="rounded-xl bg-[var(--accent-strong)] p-2 text-[var(--accent-fg)] disabled:opacity-40"
                >
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={16} />}
                </button>
              </form>
              <p className="mt-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
                Your choice stays on this computer. GIFs up to 5 MB. You can also ask in any crew
                chat.
              </p>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
