import { useState } from 'react'
import {
  Check,
  Copy,
  Power,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wifi,
  X
} from 'lucide-react'
import { useMurmurStore } from '../store/useMurmurStore'

export function RemoteControlDialog(): React.JSX.Element | null {
  const open = useMurmurStore((s) => s.remoteDialogOpen)
  const setOpen = useMurmurStore((s) => s.setRemoteDialogOpen)
  const status = useMurmurStore((s) => s.remoteStatus)
  const startRemote = useMurmurStore((s) => s.startRemote)
  const stopRemote = useMurmurStore((s) => s.stopRemote)
  const rotateRemoteQr = useMurmurStore((s) => s.rotateRemoteQr)
  const approveRemote = useMurmurStore((s) => s.approveRemote)
  const denyRemote = useMurmurStore((s) => s.denyRemote)
  const disconnectRemote = useMurmurStore((s) => s.disconnectRemote)

  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  if (!open) return null

  const running = Boolean(status?.running)
  const devices = status?.devices ?? []
  const pending = status?.pendingRequests ?? []

  const handleToggle = async (): Promise<void> => {
    setBusy(true)
    try {
      if (running) await stopRemote()
      else await startRemote()
    } finally {
      setBusy(false)
    }
  }

  const handleCopy = async (): Promise<void> => {
    if (!status?.url) return
    try {
      await navigator.clipboard.writeText(status.url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-[440px] overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
                Mobile Remote Control
              </h2>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Direct laptop ↔ phone over same Wi-Fi
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close Remote Control"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-5">
          {/* Enable / Disable Bar */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  running
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                    : 'bg-[var(--text-faint)]'
                }`}
              />
              <div>
                <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  {running ? 'Remote listening on LAN' : 'Remote is off'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {running
                    ? `${status?.protocol.toUpperCase()} · ${status?.host}:${status?.port}`
                    : 'Zero cloud servers · QR approval required'}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleToggle()}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-50 ${
                running
                  ? 'border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20'
                  : 'bg-[var(--accent)] text-white hover:opacity-90'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {running ? 'Stop' : 'Turn On'}
            </button>
          </div>

          {status?.error && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-300">
              {status.error}
            </div>
          )}

          {/* QR Code Area */}
          {running && (
            <div className="flex flex-col items-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-center">
              {status?.qrDataUrl ? (
                <div className="rounded-2xl bg-white p-2.5 shadow-sm">
                  <img
                    src={status.qrDataUrl}
                    alt="Scan to connect mobile to murmur"
                    className="h-48 w-48 select-none"
                  />
                </div>
              ) : (
                <div className="flex h-48 w-48 items-center justify-center rounded-2xl border border-dashed border-[var(--border-default)] text-[12px] text-[var(--text-muted)]">
                  QR preview unavailable
                </div>
              )}

              <div className="mt-3 flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>Pairing code:</span>
                <span className="rounded-md bg-[var(--bg-hover)] px-2 py-0.5 font-mono text-[13px] font-bold tracking-[0.18em] text-[var(--text-primary)]">
                  {status?.pairingCode}
                </span>
              </div>

              <p className="mt-2 max-w-[320px] text-[11px] leading-relaxed text-[var(--text-muted)]">
                Scan with your phone camera on the same Wi-Fi. If your browser shows a local
                certificate warning, tap <strong>Advanced → Proceed</strong> once to enable mic
                access.
              </p>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? 'Copied URL' : 'Copy Link'}
                </button>

                <button
                  type="button"
                  onClick={() => void rotateRemoteQr()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  New QR
                </button>
              </div>
            </div>
          )}

          {/* Pending Requests (also shown globally as popup) */}
          {pending.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                Waiting for your approval
              </div>
              {pending.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {req.deviceName}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {req.ip} · Code{' '}
                      <span className="font-mono font-bold text-[var(--text-primary)]">
                        {req.code}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void denyRemote(req.id)}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      Deny
                    </button>
                    <button
                      type="button"
                      onClick={() => void approveRemote(req.id)}
                      className="rounded-lg bg-emerald-500 px-2.5 py-1 text-[11.5px] font-semibold text-white hover:bg-emerald-600"
                    >
                      Approve
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Connected Devices */}
          {devices.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <span>Connected Phones ({devices.length})</span>
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="space-y-1.5">
                {devices.map((dev) => (
                  <div
                    key={dev.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                        {dev.deviceName}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">{dev.ip}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void disconnectRemote(dev.id)}
                      title="Disconnect device"
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-red-400 transition-colors hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Disconnect
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Floating global Approve / Deny popup whenever a phone scans the QR code,
 * even if the user already closed the Remote Control dialog.
 */
export function RemoteApprovalPopup(): React.JSX.Element | null {
  const dialogOpen = useMurmurStore((s) => s.remoteDialogOpen)
  const remoteStatus = useMurmurStore((s) => s.remoteStatus)
  const approveRemote = useMurmurStore((s) => s.approveRemote)
  const denyRemote = useMurmurStore((s) => s.denyRemote)
  const pending = remoteStatus?.pendingRequests ?? []

  if (dialogOpen || pending.length === 0) return null

  return (
    <div className="fixed right-4 bottom-4 z-[60] flex w-[340px] flex-col gap-2">
      {pending.map((req) => (
        <div
          key={req.id}
          className="rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg-elevated)] p-4 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Smartphone className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-semibold text-[var(--text-primary)]">
                Allow phone to connect?
              </div>
              <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                {req.deviceName} ({req.ip})
              </div>
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--text-muted)]">
                <span>Code:</span>
                <span className="font-mono text-[13px] font-bold tracking-[0.18em] text-[var(--text-primary)]">
                  {req.code}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void denyRemote(req.id)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              Deny
            </button>
            <button
              type="button"
              onClick={() => void approveRemote(req.id)}
              className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-600"
            >
              Approve
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
