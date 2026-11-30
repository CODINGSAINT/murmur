import { useEffect, useState } from 'react'
import { ArrowRight, Check, Loader2, Sparkles } from 'lucide-react'
import { motion } from 'motion/react'
import { useMurmurStore } from '../store/useMurmurStore'
import { AgentAvatar } from './Avatar'
import { Mascot } from './Mascot'

export function OnboardingOverlay(): React.JSX.Element | null {
  const settings = useMurmurStore((s) => s.settings)
  const runtimes = useMurmurStore((s) => s.runtimes)
  const agents = useMurmurStore((s) => s.agents)
  const rescanRuntimes = useMurmurStore((s) => s.rescanRuntimes)
  const updateSettings = useMurmurStore((s) => s.updateSettings)

  const [step, setStep] = useState<'scanning' | 'ready'>('scanning')
  const [revealedCount, setRevealedCount] = useState(0)

  useEffect(() => {
    if (settings.onboarded) return
    setStep('scanning')
    setRevealedCount(0)

    let cancelled = false
    rescanRuntimes().then((found) => {
      if (cancelled) return
      found.forEach((_, idx) => {
        setTimeout(
          () => {
            if (!cancelled) setRevealedCount(idx + 1)
          },
          220 * (idx + 1)
        )
      })
      setTimeout(
        () => {
          if (!cancelled) setStep('ready')
        },
        220 * found.length + 350
      )
    })

    return () => {
      cancelled = true
    }
  }, [settings.onboarded, rescanRuntimes])

  if (settings.onboarded) return null

  const detectedCount = runtimes.filter((r) => r.status.detected).length

  return (
    <div className="fixed inset-0 z-40 flex flex-col items-center justify-end px-6 pb-12 sm:pb-16">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        className="w-full max-w-xl rounded-3xl border border-[var(--border-default)] glass-modal p-7 shadow-2xl"
      >
        <div className="mb-1 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)]">
          <Sparkles className="h-3 w-3" />
          <span>No API keys · Local CLI sessions</span>
        </div>

        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
          <span className="flex items-center gap-3">
            <Mascot size={60} /> Meet murmur & your crew
          </span>
        </h1>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          {step === 'scanning'
            ? 'Scanning your machine for installed agent CLIs…'
            : `Found ${detectedCount} ready CLI${detectedCount === 1 ? '' : 's'} and prepared ${agents.length} crew contacts.`}
        </p>

        {/* Animated CLI scan list */}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {runtimes.map((rt, idx) => {
            const visible = idx < revealedCount || step === 'ready'
            return (
              <motion.div
                key={rt.id}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: visible ? 1 : 0.25, scale: visible ? 1 : 0.98 }}
                transition={{ duration: 0.2 }}
                className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
              >
                <div className="flex items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: rt.color }}
                  />
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                    {rt.name}
                  </span>
                </div>
                {!visible ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--text-muted)]" />
                ) : rt.status.detected ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--success)]">
                    <Check className="h-3.5 w-3.5" />
                    <span className="font-mono">{rt.status.version || 'ready'}</span>
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">not found</span>
                )}
              </motion.div>
            )
          })}
        </div>

        {/* Seeded agents preview */}
        {step === 'ready' && agents.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-5 flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] pt-4"
          >
            <div className="flex items-center gap-2">
              {agents.slice(0, 5).map((a) => (
                <div key={a.id} title={`${a.name} (@${a.handle})`}>
                  <AgentAvatar agent={a} size="sm" />
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => updateSettings({ onboarded: true })}
              className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent-strong)] px-5 py-2.5 text-[13px] font-semibold text-[var(--accent-fg)] shadow-md transition-transform hover:scale-[1.02] hover:brightness-95"
            >
              <span>Start chatting</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </motion.div>
    </div>
  )
}
