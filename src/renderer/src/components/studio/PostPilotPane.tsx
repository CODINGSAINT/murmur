import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Film,
  Hash,
  Image as ImageIcon,
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Users,
  XCircle
} from 'lucide-react'
import type {
  PostPilotAccount,
  PostPilotPost,
  PostPilotScheduleInput,
  PostPilotState,
  PostTargetStatus,
  SocialPlatform
} from '../../../../shared/types'
import { getApi } from '../../lib/api'
import { cn, formatClockTime } from '../../lib/utils'
import {
  baseName,
  FieldLabel,
  fromLocalDateTimeInput,
  INPUT_STYLE,
  PRIMARY_BTN_STYLE,
  SECONDARY_BTN_STYLE,
  StatusPill,
  StudioModal,
  toLocalDateTimeInput,
  type Tone
} from './StudioUi'

type TabId = 'calendar' | 'queue' | 'accounts' | 'times'

const PLATFORM_META: Record<
  SocialPlatform,
  { label: string; short: string; color: string; credHint: string }
> = {
  youtube: {
    label: 'YouTube',
    short: 'YT',
    color: '#EF4444',
    credHint: 'OAuth Refresh Token / Client ID'
  },
  instagram: {
    label: 'Instagram Reels',
    short: 'IG',
    color: '#EC4899',
    credHint: 'Graph API Access Token / IG Business ID'
  },
  x: {
    label: 'X (Twitter)',
    short: 'X',
    color: '#38BDF8',
    credHint: 'OAuth 2.0 Bearer / API Key & Secret'
  },
  linkedin: {
    label: 'LinkedIn',
    short: 'IN',
    color: '#3B82F6',
    credHint: 'OAuth Access Token / Member URN'
  },
  whatsapp: {
    label: 'WhatsApp Business',
    short: 'WA',
    color: '#22C55E',
    credHint: 'Cloud API Token / Phone Number ID'
  }
}

const PROFILE_COLORS = ['#7C8CF8', '#10A37F', '#D97757', '#EC4899', '#F59E0B', '#06B6D4']

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'America/Chicago',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney'
]

function aggregatePostStatus(post: PostPilotPost): PostTargetStatus {
  const statuses = post.targets.map((t) => t.status)
  if (statuses.length === 0) return 'scheduled'
  if (statuses.some((s) => s === 'posting')) return 'posting'
  if (statuses.some((s) => s === 'failed')) return 'failed'
  if (statuses.every((s) => s === 'published')) return 'published'
  if (statuses.every((s) => s === 'cancelled')) return 'cancelled'
  return 'scheduled'
}

function statusTone(status: PostTargetStatus): Tone {
  switch (status) {
    case 'published':
      return 'success'
    case 'posting':
      return 'warning'
    case 'failed':
      return 'danger'
    case 'scheduled':
      return 'accent'
    default:
      return 'neutral'
  }
}

function buildFiveWeekGrid(anchorDate: Date): Date[] {
  const firstOfMonth = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1)
  const startDay = firstOfMonth.getDay() // 0 = Sun
  const gridStart = new Date(firstOfMonth)
  gridStart.setDate(firstOfMonth.getDate() - startDay)
  return Array.from({ length: 35 }, (_, i) => {
    const d = new Date(gridStart)
    d.setDate(gridStart.getDate() + i)
    return d
  })
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function PostPilotPane(): React.JSX.Element {
  const [state, setState] = useState<PostPilotState | null>(null)
  const [selectedProfileId, setSelectedProfileId] = useState<string>('')
  const [tab, setTab] = useState<TabId>('calendar')
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => new Date())
  const [queueFilter, setQueueFilter] = useState<'all' | PostTargetStatus>('all')
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null)
  const [rescheduleValue, setRescheduleValue] = useState<string>('')
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  // Modals
  const [newProfileOpen, setNewProfileOpen] = useState(false)
  const [profileName, setProfileName] = useState('')
  const [profileColor, setProfileColor] = useState(PROFILE_COLORS[0])

  const [newPostOpen, setNewPostOpen] = useState(false)
  const [postTitle, setPostTitle] = useState('')
  const [postCaption, setPostCaption] = useState('')
  const [postVideo, setPostVideo] = useState('')
  const [postThumb, setPostThumb] = useState('')
  const [postSrt, setPostSrt] = useState('')
  const [postWhen, setPostWhen] = useState(() => toLocalDateTimeInput(Date.now() + 3_600_000))
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, boolean>>({})
  const [ytVisibility, setYtVisibility] = useState<'public' | 'unlisted' | 'private'>('public')
  const [ytShort, setYtShort] = useState(true)
  const [waRecipient, setWaRecipient] = useState('')

  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [accPlatform, setAccPlatform] = useState<SocialPlatform>('youtube')
  const [accHandle, setAccHandle] = useState('')
  const [accDisplay, setAccDisplay] = useState('')
  const [accToken, setAccToken] = useState('')
  const [accExtraId, setAccExtraId] = useState('')

  // Posting times draft
  const [tzDraft, setTzDraft] = useState('Asia/Kolkata')
  const [slotsDraft, setSlotsDraft] = useState<string[]>([])
  const [newSlotTime, setNewSlotTime] = useState('12:00')
  const [timesSaved, setTimesSaved] = useState(false)

  useEffect(() => {
    let active = true
    let unsub: (() => void) | undefined

    void (async () => {
      try {
        const api = await getApi()
        const initial = await api.ppGetState()
        if (!active) return
        setState(initial)
        setTzDraft(initial.settings.timezone)
        setSlotsDraft(initial.settings.dailySlots)
        if (initial.profiles.length > 0) {
          setSelectedProfileId(initial.profiles[0].id)
        }

        unsub = api.onEvent((evt) => {
          if (evt.type === 'postpilot.changed') {
            setState(evt.state)
          }
        })
      } catch (err) {
        if (!active) return
        setErrorBanner(err instanceof Error ? err.message : 'Failed to load PostPilot state')
      }
    })()

    return () => {
      active = false
      unsub?.()
    }
  }, [])

  const profiles = state?.profiles ?? []
  const activeProfileId =
    profiles.some((p) => p.id === selectedProfileId)
      ? selectedProfileId
      : (profiles[0]?.id ?? '')

  const profileAccounts = useMemo(
    () => (state?.accounts ?? []).filter((a) => a.profileId === activeProfileId),
    [state?.accounts, activeProfileId]
  )

  const profilePosts = useMemo(
    () =>
      (state?.posts ?? [])
        .filter((p) => p.profileId === activeProfileId)
        .sort((a, b) => a.publishAt - b.publishAt),
    [state?.posts, activeProfileId]
  )

  const filteredQueuePosts = useMemo(() => {
    if (queueFilter === 'all') return profilePosts
    return profilePosts.filter((p) => aggregatePostStatus(p) === queueFilter)
  }, [profilePosts, queueFilter])

  const selectedPost = useMemo(
    () => (state?.posts ?? []).find((p) => p.id === selectedPostId) ?? null,
    [state?.posts, selectedPostId]
  )

  useEffect(() => {
    if (selectedPost) {
      setRescheduleValue(toLocalDateTimeInput(selectedPost.publishAt))
    }
  }, [selectedPost?.id, selectedPost?.publishAt])

  const calendarDays = useMemo(() => buildFiveWeekGrid(calendarMonth), [calendarMonth])

  const postsByDay = useMemo(() => {
    const map = new Map<string, PostPilotPost[]>()
    for (const post of profilePosts) {
      const k = dayKey(new Date(post.publishAt))
      const list = map.get(k) ?? []
      list.push(post)
      map.set(k, list)
    }
    return map
  }, [profilePosts])

  const openNewPost = (): void => {
    setPostTitle('')
    setPostCaption('')
    setPostVideo('')
    setPostThumb('')
    setPostSrt('')
    setPostWhen(toLocalDateTimeInput(Date.now() + 3_600_000))
    const initialChecked: Record<string, boolean> = {}
    for (const acc of profileAccounts) {
      if (acc.connected) initialChecked[acc.id] = true
    }
    setSelectedAccounts(initialChecked)
    setYtVisibility('public')
    setYtShort(true)
    setWaRecipient('')
    setNewPostOpen(true)
  }

  const pickFileInto = async (
    setter: (val: string) => void,
    filters: { name: string; extensions: string[] }[]
  ): Promise<void> => {
    try {
      const api = await getApi()
      const picked = await api.pickFile(filters)
      if (picked) setter(picked)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'File picker failed')
    }
  }

  const handleCreateProfile = async (): Promise<void> => {
    if (!profileName.trim()) return
    setBusyAction('create-profile')
    try {
      const api = await getApi()
      const next = await api.ppSaveProfile({ name: profileName.trim(), color: profileColor })
      setState(next)
      const created = next.profiles[next.profiles.length - 1]
      if (created) setSelectedProfileId(created.id)
      setProfileName('')
      setNewProfileOpen(false)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to create profile')
    } finally {
      setBusyAction(null)
    }
  }

  const handleSchedulePost = async (): Promise<void> => {
    if (!activeProfileId || !postTitle.trim()) return
    const chosen = profileAccounts.filter((a) => selectedAccounts[a.id])
    if (chosen.length === 0) {
      setErrorBanner('Select at least one connected account to schedule a post.')
      return
    }
    setBusyAction('schedule-post')
    setErrorBanner(null)
    try {
      const input: PostPilotScheduleInput = {
        profileId: activeProfileId,
        title: postTitle.trim(),
        caption: postCaption.trim(),
        videoPath: postVideo || undefined,
        thumbnailPath: postThumb || undefined,
        srtPath: postSrt || undefined,
        publishAt: fromLocalDateTimeInput(postWhen),
        targets: chosen.map((acc) => ({
          accountId: acc.id,
          platform: acc.platform,
          options:
            acc.platform === 'youtube'
              ? { visibility: ytVisibility, isShort: ytShort }
              : acc.platform === 'whatsapp'
                ? { recipient: waRecipient.trim() || undefined }
                : undefined
        }))
      }
      const api = await getApi()
      await api.ppSchedulePost(input)
      const refreshed = await api.ppGetState()
      setState(refreshed)
      setNewPostOpen(false)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to schedule post')
    } finally {
      setBusyAction(null)
    }
  }

  const handlePostAction = async (
    postId: string,
    action: 'post-now' | 'cancel' | 'retry' | 'mark-published' | 'delete'
  ): Promise<void> => {
    setBusyAction(`${postId}:${action}`)
    setErrorBanner(null)
    try {
      const api = await getApi()
      const next = await api.ppPostAction(postId, action)
      setState(next)
      if (action === 'delete' && selectedPostId === postId) {
        setSelectedPostId(null)
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : `Action "${action}" failed`)
    } finally {
      setBusyAction(null)
    }
  }

  const handleReschedule = async (): Promise<void> => {
    if (!selectedPost) return
    setBusyAction('reschedule')
    try {
      const api = await getApi()
      const next = await api.ppUpdatePost(selectedPost.id, {
        publishAt: fromLocalDateTimeInput(rescheduleValue)
      })
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to reschedule post')
    } finally {
      setBusyAction(null)
    }
  }

  const handleSaveAccount = async (): Promise<void> => {
    if (!activeProfileId || !accHandle.trim()) return
    setBusyAction('save-account')
    try {
      const credentials: Record<string, string> = {}
      if (accToken.trim()) credentials.accessToken = accToken.trim()
      if (accExtraId.trim()) credentials.accountRef = accExtraId.trim()

      const api = await getApi()
      const next = await api.ppSaveAccount({
        profileId: activeProfileId,
        platform: accPlatform,
        handle: accHandle.trim(),
        displayName: accDisplay.trim() || accHandle.trim(),
        connected: true,
        credentials: Object.keys(credentials).length > 0 ? credentials : undefined
      })
      setState(next)
      setAccHandle('')
      setAccDisplay('')
      setAccToken('')
      setAccExtraId('')
      setAccountModalOpen(false)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to connect handle')
    } finally {
      setBusyAction(null)
    }
  }

  const handleDeleteAccount = async (id: string): Promise<void> => {
    setBusyAction(`del-acc:${id}`)
    try {
      const api = await getApi()
      const next = await api.ppDeleteAccount(id)
      setState(next)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete account')
    } finally {
      setBusyAction(null)
    }
  }

  const handleAddSlot = (): void => {
    if (!newSlotTime || slotsDraft.includes(newSlotTime)) return
    setSlotsDraft((prev) => [...prev, newSlotTime].sort())
  }

  const handleSaveTimes = async (): Promise<void> => {
    setBusyAction('save-times')
    try {
      const api = await getApi()
      const next = await api.ppUpdateSettings({
        timezone: tzDraft.trim() || 'Asia/Kolkata',
        dailySlots: slotsDraft
      })
      setState(next)
      setTimesSaved(true)
      window.setTimeout(() => setTimesSaved(false), 1800)
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save posting times')
    } finally {
      setBusyAction(null)
    }
  }

  const hasSelectedYoutube = profileAccounts.some(
    (a) => selectedAccounts[a.id] && a.platform === 'youtube'
  )
  const hasSelectedWhatsapp = profileAccounts.some(
    (a) => selectedAccounts[a.id] && a.platform === 'whatsapp'
  )

  const todayKey = dayKey(new Date())

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      {/* Header */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3 flex-wrap min-w-0">
          <div className="flex items-center gap-2.5">
            <div
              className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-default)'
              }}
            >
              <Send className="h-4 w-4" style={{ color: 'var(--text-primary)' }} />
            </div>
            <div>
              <h1 className="text-[16px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                PostPilot
              </h1>
              <p className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                Multi-brand social scheduler & publishing queue
              </p>
            </div>
          </div>

          {/* Profile Switcher Pill Bar */}
          <div
            className="flex items-center gap-1 rounded-full p-1 ml-1"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          >
            {profiles.map((prof) => {
              const active = prof.id === activeProfileId
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => setSelectedProfileId(prof.id)}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer"
                  style={
                    active
                      ? { background: 'var(--bg-elevated)', color: 'var(--text-primary)' }
                      : { color: 'var(--text-muted)' }
                  }
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ background: prof.color || '#7C8CF8' }}
                  />
                  {prof.name}
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => setNewProfileOpen(true)}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plus className="h-3 w-3" />
              New Profile
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={openNewPost}
          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-medium transition-opacity hover:opacity-90 cursor-pointer shrink-0"
          style={PRIMARY_BTN_STYLE}
        >
          <Plus className="h-3.5 w-3.5" />
          New Post
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div
        className="flex items-center justify-between gap-4 px-6 py-2.5 shrink-0"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="inline-flex items-center gap-1 rounded-xl p-1" style={{ background: 'var(--bg-surface)' }}>
          {(
            [
              { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
              { id: 'queue', label: `Queue (${profilePosts.length})`, icon: ListChecks },
              { id: 'accounts', label: `Accounts (${profileAccounts.length})`, icon: Users },
              { id: 'times', label: 'Posting Times', icon: Clock }
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer"
              style={
                tab === id
                  ? {
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      boxShadow: 'var(--shadow-sm)'
                    }
                  : { color: 'var(--text-muted)' }
              }
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="hidden sm:flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
          <Hash className="h-3.5 w-3.5" />
          <span>Published Memory: {state?.publishedHashes ?? 0} videos</span>
        </div>
      </div>

      {/* Error Banner */}
      {errorBanner && (
        <div className="px-6 pt-3 shrink-0">
          <div
            className="flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-[12.5px]"
            style={{
              background: 'var(--danger-soft)',
              color: 'var(--danger)',
              border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)'
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-[11px] underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto murmur-scroll px-6 py-5">
        {/* TAB 1: CALENDAR */}
        {tab === 'calendar' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                {calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setCalendarMonth((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                  }
                  className="rounded-lg p-1.5 cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                  aria-label="Previous month"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarMonth(new Date())}
                  className="rounded-lg px-2.5 py-1 text-[12px] font-medium cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCalendarMonth((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                  }
                  className="rounded-lg p-1.5 cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                  aria-label="Next month"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* 5-week Grid */}
            <div
              className="glass-surface rounded-2xl overflow-hidden"
              style={{ border: '1px solid var(--border-default)' }}
            >
              <div
                className="grid grid-cols-7 text-[11px] font-medium uppercase tracking-wider"
                style={{
                  borderBottom: '1px solid var(--border-subtle)',
                  color: 'var(--text-muted)',
                  background: 'var(--bg-elevated)'
                }}
              >
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="px-3 py-2 text-center">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {calendarDays.map((day, idx) => {
                  const key = dayKey(day)
                  const isCurrentMonth = day.getMonth() === calendarMonth.getMonth()
                  const isToday = key === todayKey
                  const dayPosts = postsByDay.get(key) ?? []

                  return (
                    <div
                      key={key}
                      className="min-h-[104px] p-2 flex flex-col gap-1.5"
                      style={{
                        borderRight: (idx + 1) % 7 !== 0 ? '1px solid var(--border-subtle)' : undefined,
                        borderBottom: idx < 28 ? '1px solid var(--border-subtle)' : undefined,
                        opacity: isCurrentMonth ? 1 : 0.45
                      }}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={cn(
                            'text-[11.5px] font-medium h-6 w-6 rounded-full flex items-center justify-center'
                          )}
                          style={
                            isToday
                              ? { background: 'var(--accent-strong)', color: 'var(--accent-fg)' }
                              : { color: 'var(--text-secondary)' }
                          }
                        >
                          {day.getDate()}
                        </span>
                        {dayPosts.length > 0 && (
                          <span className="text-[10px]" style={{ color: 'var(--text-faint)' }}>
                            {dayPosts.length}
                          </span>
                        )}
                      </div>

                      <div className="space-y-1 overflow-y-auto max-h-[72px] murmur-scroll">
                        {dayPosts.map((post) => {
                          const primaryPlatform = post.targets[0]?.platform ?? 'youtube'
                          const meta = PLATFORM_META[primaryPlatform]
                          const agg = aggregatePostStatus(post)
                          return (
                            <button
                              key={post.id}
                              type="button"
                              onClick={() => setSelectedPostId(post.id)}
                              className="w-full text-left rounded-md px-1.5 py-1 text-[11px] flex items-center gap-1.5 transition-opacity hover:opacity-90 cursor-pointer"
                              style={{
                                background: `color-mix(in srgb, ${meta.color} 15%, transparent)`,
                                border: `1px solid color-mix(in srgb, ${meta.color} 30%, transparent)`,
                                color: 'var(--text-primary)'
                              }}
                              title={`${post.title} (${agg})`}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full shrink-0"
                                style={{ background: meta.color }}
                              />
                              <span className="truncate font-medium flex-1">{post.title}</span>
                              <span className="text-[10px] shrink-0" style={{ color: 'var(--text-muted)' }}>
                                {formatClockTime(post.publishAt)}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: QUEUE */}
        {tab === 'queue' && (
          <div className="space-y-4">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(['all', 'scheduled', 'posting', 'published', 'failed', 'cancelled'] as const).map(
                (f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setQueueFilter(f)}
                    className="rounded-full px-3 py-1 text-[12px] font-medium capitalize transition-colors cursor-pointer"
                    style={
                      queueFilter === f
                        ? { background: 'var(--accent-strong)', color: 'var(--accent-fg)' }
                        : {
                            background: 'var(--bg-surface)',
                            color: 'var(--text-secondary)',
                            border: '1px solid var(--border-subtle)'
                          }
                    }
                  >
                    {f}
                  </button>
                )
              )}
            </div>

            {filteredQueuePosts.length === 0 ? (
              <div
                className="glass-surface rounded-2xl p-10 text-center space-y-2"
                style={{ border: '1px solid var(--border-subtle)' }}
              >
                <p className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  No posts in this view
                </p>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Click &ldquo;New Post&rdquo; to schedule a video across your connected handles.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredQueuePosts.map((post) => {
                  const status = aggregatePostStatus(post)
                  return (
                    <div
                      key={post.id}
                      className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      style={{ border: '1px solid var(--border-default)' }}
                    >
                      <div
                        className="min-w-0 flex-1 space-y-1.5 cursor-pointer"
                        onClick={() => setSelectedPostId(post.id)}
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-[14px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                            {post.title}
                          </h3>
                          <StatusPill tone={statusTone(status)} dot>
                            {status}
                          </StatusPill>
                        </div>

                        {post.caption && (
                          <p className="text-[12px] line-clamp-1" style={{ color: 'var(--text-secondary)' }}>
                            {post.caption}
                          </p>
                        )}

                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                          <span className="inline-flex items-center gap-1 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                            <Clock className="h-3 w-3" />
                            {new Date(post.publishAt).toLocaleString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </span>

                          {post.videoPath && (
                            <span
                              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px]"
                              style={{ background: 'var(--bg-code)', color: 'var(--text-secondary)' }}
                            >
                              <Film className="h-3 w-3" />
                              {baseName(post.videoPath)}
                            </span>
                          )}

                          {post.targets.map((t) => {
                            const meta = PLATFORM_META[t.platform]
                            return (
                              <span
                                key={`${post.id}-${t.accountId}`}
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                                style={{
                                  background: `color-mix(in srgb, ${meta.color} 14%, transparent)`,
                                  color: meta.color,
                                  border: `1px solid color-mix(in srgb, ${meta.color} 28%, transparent)`
                                }}
                              >
                                {meta.short} · {t.status}
                              </span>
                            )
                          })}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {status === 'scheduled' && (
                          <button
                            type="button"
                            onClick={() => void handlePostAction(post.id, 'post-now')}
                            disabled={busyAction === `${post.id}:post-now`}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer"
                            style={PRIMARY_BTN_STYLE}
                          >
                            <Send className="h-3 w-3" />
                            Post Now
                          </button>
                        )}
                        {status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => void handlePostAction(post.id, 'retry')}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer"
                            style={SECONDARY_BTN_STYLE}
                          >
                            <RefreshCw className="h-3 w-3" />
                            Retry
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedPostId(post.id)}
                          className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium cursor-pointer"
                          style={SECONDARY_BTN_STYLE}
                        >
                          Details
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePostAction(post.id, 'delete')}
                          className="rounded-lg p-1.5 cursor-pointer"
                          style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}
                          title="Delete post"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ACCOUNTS */}
        {tab === 'accounts' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Connected Handles
                </h2>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  YouTube, Instagram Reels, X, LinkedIn, and WhatsApp Business accounts for this profile.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
                style={PRIMARY_BTN_STYLE}
              >
                <Plus className="h-3.5 w-3.5" />
                Connect Handle
              </button>
            </div>

            {profileAccounts.length === 0 ? (
              <div
                className="glass-surface rounded-2xl p-10 text-center space-y-2"
                style={{ border: '1px solid var(--border-subtle)' }}
              >
                <p className="text-[13.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  No social handles connected yet
                </p>
                <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Connect YouTube, Instagram Reels, X, LinkedIn, or WhatsApp Business to start scheduling.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {profileAccounts.map((acc: PostPilotAccount) => {
                  const meta = PLATFORM_META[acc.platform]
                  return (
                    <div
                      key={acc.id}
                      className="glass-surface rounded-2xl p-4 flex flex-col gap-3"
                      style={{ border: '1px solid var(--border-default)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="h-9 w-9 rounded-xl flex items-center justify-center font-bold text-[12px] shrink-0"
                            style={{
                              background: `color-mix(in srgb, ${meta.color} 16%, transparent)`,
                              color: meta.color,
                              border: `1px solid color-mix(in srgb, ${meta.color} 32%, transparent)`
                            }}
                          >
                            {meta.short}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                              {acc.displayName || acc.handle}
                            </div>
                            <div className="text-[11.5px] truncate font-mono" style={{ color: 'var(--text-muted)' }}>
                              {acc.handle}
                            </div>
                          </div>
                        </div>
                        <StatusPill tone={acc.connected ? 'success' : 'danger'} dot>
                          {acc.connected ? 'Connected' : 'Error'}
                        </StatusPill>
                      </div>

                      <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{meta.label}</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAccount(acc.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] cursor-pointer"
                          style={{ color: 'var(--danger)', background: 'var(--danger-soft)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                          Remove
                        </button>
                      </div>

                      {acc.error && (
                        <div
                          className="rounded-lg px-2.5 py-1.5 text-[11px]"
                          style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                        >
                          {acc.error}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: POSTING TIMES */}
        {tab === 'times' && (
          <div className="max-w-2xl space-y-5">
            <div
              className="glass-elevated rounded-2xl p-5 space-y-5"
              style={{ border: '1px solid var(--border-default)' }}
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Daily Posting Slots & Timezone
                  </h2>
                  <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    Auto-scheduled episodes from Production Desk snap to these daily times.
                  </p>
                </div>
                <StatusPill tone="accent">
                  <Hash className="h-3 w-3" />
                  Published Memory: {state?.publishedHashes ?? 0}
                </StatusPill>
              </div>

              <div>
                <FieldLabel>Timezone</FieldLabel>
                <select
                  value={tzDraft}
                  onChange={(e) => setTzDraft(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-[13px]"
                  style={INPUT_STYLE}
                >
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                  {!COMMON_TIMEZONES.includes(tzDraft) && <option value={tzDraft}>{tzDraft}</option>}
                </select>
              </div>

              <div>
                <FieldLabel hint="24-hour format">Daily Slots</FieldLabel>
                <div className="flex flex-wrap gap-2 mb-3">
                  {slotsDraft.map((slot) => (
                    <span
                      key={slot}
                      className="inline-flex items-center gap-2 rounded-full px-3 py-1 font-mono text-[12px] font-medium"
                      style={{
                        background: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-default)'
                      }}
                    >
                      <Clock className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
                      {slot}
                      <button
                        type="button"
                        onClick={() => setSlotsDraft((prev) => prev.filter((s) => s !== slot))}
                        className="hover:opacity-80 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                        aria-label={`Remove ${slot}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {slotsDraft.length === 0 && (
                    <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                      No daily slots configured yet.
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="time"
                    value={newSlotTime}
                    onChange={(e) => setNewSlotTime(e.target.value)}
                    className="rounded-xl px-3 py-1.5 font-mono text-[12.5px]"
                    style={INPUT_STYLE}
                  />
                  <button
                    type="button"
                    onClick={handleAddSlot}
                    className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[12px] font-medium cursor-pointer"
                    style={SECONDARY_BTN_STYLE}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Slot
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                {timesSaved && (
                  <span className="text-[12px] font-medium" style={{ color: 'var(--success)' }}>
                    Saved
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveTimes()}
                  disabled={busyAction === 'save-times'}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer"
                  style={PRIMARY_BTN_STYLE}
                >
                  {busyAction === 'save-times' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Posting Times
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Post Detail Modal */}
      <StudioModal
        open={Boolean(selectedPost)}
        onClose={() => setSelectedPostId(null)}
        title={selectedPost?.title ?? 'Post Details'}
        subtitle={
          selectedPost
            ? `Scheduled for ${new Date(selectedPost.publishAt).toLocaleString()}`
            : undefined
        }
        footer={
          selectedPost ? (
            <div className="w-full flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => void handlePostAction(selectedPost.id, 'delete')}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-medium cursor-pointer"
                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handlePostAction(selectedPost.id, 'cancel')}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[12px] font-medium cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handlePostAction(selectedPost.id, 'retry')}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[12px] font-medium cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <button
                  type="button"
                  onClick={() => void handlePostAction(selectedPost.id, 'mark-published')}
                  className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-[12px] font-medium cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Mark Published
                </button>
                <button
                  type="button"
                  onClick={() => void handlePostAction(selectedPost.id, 'post-now')}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-medium cursor-pointer"
                  style={PRIMARY_BTN_STYLE}
                >
                  <Send className="h-3.5 w-3.5" />
                  Post Now
                </button>
              </div>
            </div>
          ) : null
        }
      >
        {selectedPost && (
          <div className="space-y-4">
            {selectedPost.caption && (
              <div
                className="rounded-xl p-3 text-[12.5px] whitespace-pre-wrap select-text"
                style={{ background: 'var(--bg-code)', color: 'var(--text-secondary)' }}
              >
                {selectedPost.caption}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              {selectedPost.videoPath && (
                <div
                  className="rounded-xl p-3 flex items-center gap-2"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                >
                  <Film className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate font-mono">{baseName(selectedPost.videoPath)}</span>
                </div>
              )}
              {selectedPost.srtPath && (
                <div
                  className="rounded-xl p-3 flex items-center gap-2"
                  style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                >
                  <FileText className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  <span className="truncate font-mono">{baseName(selectedPost.srtPath)}</span>
                </div>
              )}
            </div>

            <div>
              <FieldLabel>Reschedule Date & Time</FieldLabel>
              <div className="flex items-center gap-2">
                <input
                  type="datetime-local"
                  value={rescheduleValue}
                  onChange={(e) => setRescheduleValue(e.target.value)}
                  className="flex-1 rounded-xl px-3 py-2 text-[12.5px]"
                  style={INPUT_STYLE}
                />
                <button
                  type="button"
                  onClick={() => void handleReschedule()}
                  disabled={busyAction === 'reschedule'}
                  className="rounded-xl px-3.5 py-2 text-[12px] font-medium cursor-pointer"
                  style={SECONDARY_BTN_STYLE}
                >
                  Reschedule
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <FieldLabel>Target Platforms</FieldLabel>
              {selectedPost.targets.map((t) => {
                const meta = PLATFORM_META[t.platform]
                return (
                  <div
                    key={t.accountId}
                    className="rounded-xl px-3 py-2.5 flex items-center justify-between gap-2"
                    style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                        {meta.label}
                      </div>
                      {t.error && (
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--danger)' }}>
                          {t.error}
                        </div>
                      )}
                    </div>
                    <StatusPill tone={statusTone(t.status)} dot>
                      {t.status}
                    </StatusPill>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </StudioModal>

      {/* New Post Modal */}
      <StudioModal
        open={newPostOpen}
        onClose={() => setNewPostOpen(false)}
        title="Schedule New Post"
        subtitle="Attach media files, pick platforms, and schedule for publishing."
        maxWidth="max-w-2xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setNewPostOpen(false)}
              className="rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSchedulePost()}
              disabled={busyAction === 'schedule-post' || !postTitle.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={PRIMARY_BTN_STYLE}
            >
              {busyAction === 'schedule-post' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Schedule Post
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() =>
              void pickFileInto(setPostVideo, [{ name: 'Video', extensions: ['mp4', 'mov', 'webm'] }])
            }
            className="rounded-xl p-3 text-left transition-colors cursor-pointer space-y-1"
            style={{ background: 'var(--bg-input)', border: '1px dashed var(--border-strong)' }}
          >
            <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
              <Film className="h-3.5 w-3.5" />
              Video File
            </div>
            <div className="text-[11px] truncate font-mono" style={{ color: 'var(--text-muted)' }}>
              {postVideo ? baseName(postVideo) : '.mp4 / .mov / .webm'}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              void pickFileInto(setPostThumb, [
                { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }
              ])
            }
            className="rounded-xl p-3 text-left transition-colors cursor-pointer space-y-1"
            style={{ background: 'var(--bg-input)', border: '1px dashed var(--border-default)' }}
          >
            <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
              <ImageIcon className="h-3.5 w-3.5" />
              Thumbnail (Optional)
            </div>
            <div className="text-[11px] truncate font-mono" style={{ color: 'var(--text-muted)' }}>
              {postThumb ? baseName(postThumb) : '.png / .jpg / .webp'}
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              void pickFileInto(setPostSrt, [{ name: 'Subtitles', extensions: ['srt', 'vtt'] }])
            }
            className="rounded-xl p-3 text-left transition-colors cursor-pointer space-y-1"
            style={{ background: 'var(--bg-input)', border: '1px dashed var(--border-default)' }}
          >
            <div className="flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--text-primary)' }}>
              <FileText className="h-3.5 w-3.5" />
              Subtitles (Optional)
            </div>
            <div className="text-[11px] truncate font-mono" style={{ color: 'var(--text-muted)' }}>
              {postSrt ? baseName(postSrt) : '.srt / .vtt'}
            </div>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
          <div className="sm:col-span-7">
            <FieldLabel>Title</FieldLabel>
            <input
              type="text"
              value={postTitle}
              onChange={(e) => setPostTitle(e.target.value)}
              placeholder="Episode title or hook"
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            />
          </div>
          <div className="sm:col-span-5">
            <FieldLabel>Publish Date & Time</FieldLabel>
            <input
              type="datetime-local"
              value={postWhen}
              onChange={(e) => setPostWhen(e.target.value)}
              className="w-full rounded-xl px-3 py-2 text-[12.5px]"
              style={INPUT_STYLE}
            />
          </div>
        </div>

        <div>
          <FieldLabel>Caption / Description</FieldLabel>
          <textarea
            rows={3}
            value={postCaption}
            onChange={(e) => setPostCaption(e.target.value)}
            placeholder="Write your caption, hashtags, and links…"
            className="w-full rounded-xl px-3 py-2 text-[13px] resize-none"
            style={INPUT_STYLE}
          />
        </div>

        <div>
          <FieldLabel>Publish To</FieldLabel>
          {profileAccounts.length === 0 ? (
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              No handles connected under this profile. Connect one in the Accounts tab first.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {profileAccounts.map((acc) => {
                const meta = PLATFORM_META[acc.platform]
                const checked = Boolean(selectedAccounts[acc.id])
                return (
                  <label
                    key={acc.id}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 cursor-pointer"
                    style={{
                      background: checked ? 'var(--bg-elevated)' : 'var(--bg-input)',
                      border: `1px solid ${checked ? 'var(--border-strong)' : 'var(--border-subtle)'}`
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setSelectedAccounts((prev) => ({ ...prev, [acc.id]: e.target.checked }))
                      }
                    />
                    <span
                      className="text-[11px] font-bold px-1.5 py-0.5 rounded"
                      style={{
                        background: `color-mix(in srgb, ${meta.color} 18%, transparent)`,
                        color: meta.color
                      }}
                    >
                      {meta.short}
                    </span>
                    <span className="text-[12.5px] truncate" style={{ color: 'var(--text-primary)' }}>
                      {acc.displayName || acc.handle}
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        {hasSelectedYoutube && (
          <div
            className="rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          >
            <div>
              <FieldLabel>YouTube Visibility</FieldLabel>
              <select
                value={ytVisibility}
                onChange={(e) =>
                  setYtVisibility(e.target.value as 'public' | 'unlisted' | 'private')
                }
                className="w-full rounded-xl px-3 py-1.5 text-[12.5px]"
                style={INPUT_STYLE}
              >
                <option value="public">Public</option>
                <option value="unlisted">Unlisted</option>
                <option value="private">Private</option>
              </select>
            </div>
            <label
              className="flex items-center gap-2 text-[12.5px] self-end pb-1.5 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <input
                type="checkbox"
                checked={ytShort}
                onChange={(e) => setYtShort(e.target.checked)}
              />
              Publish as YouTube Short
            </label>
          </div>
        )}

        {hasSelectedWhatsapp && (
          <div
            className="rounded-xl p-3.5"
            style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
          >
            <FieldLabel hint="E.164 format, e.g. +919876543210">WhatsApp Recipient</FieldLabel>
            <input
              type="text"
              value={waRecipient}
              onChange={(e) => setWaRecipient(e.target.value)}
              placeholder="+919876543210"
              className="w-full rounded-xl px-3 py-1.5 font-mono text-[12.5px]"
              style={INPUT_STYLE}
            />
          </div>
        )}
      </StudioModal>

      {/* Connect Handle Modal */}
      <StudioModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        title="Connect Social Handle"
        subtitle="Add a publishing destination under the active brand profile."
        footer={
          <>
            <button
              type="button"
              onClick={() => setAccountModalOpen(false)}
              className="rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAccount()}
              disabled={busyAction === 'save-account' || !accHandle.trim()}
              className="rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={PRIMARY_BTN_STYLE}
            >
              Connect Handle
            </button>
          </>
        }
      >
        <div>
          <FieldLabel>Platform</FieldLabel>
          <select
            value={accPlatform}
            onChange={(e) => setAccPlatform(e.target.value as SocialPlatform)}
            className="w-full rounded-xl px-3 py-2 text-[13px]"
            style={INPUT_STYLE}
          >
            {(Object.keys(PLATFORM_META) as SocialPlatform[]).map((p) => (
              <option key={p} value={p}>
                {PLATFORM_META[p].label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <FieldLabel>Handle / Channel ID</FieldLabel>
            <input
              type="text"
              value={accHandle}
              onChange={(e) => setAccHandle(e.target.value)}
              placeholder="@themodelwire"
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            />
          </div>
          <div>
            <FieldLabel>Display Name</FieldLabel>
            <input
              type="text"
              value={accDisplay}
              onChange={(e) => setAccDisplay(e.target.value)}
              placeholder="The Model Wire"
              className="w-full rounded-xl px-3 py-2 text-[13px]"
              style={INPUT_STYLE}
            />
          </div>
        </div>

        <div>
          <FieldLabel hint={PLATFORM_META[accPlatform].credHint}>API / OAuth Token</FieldLabel>
          <input
            type="password"
            value={accToken}
            onChange={(e) => setAccToken(e.target.value)}
            placeholder="Paste OAuth token or API key"
            className="w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
            style={INPUT_STYLE}
          />
        </div>

        <div>
          <FieldLabel hint="Optional (Page ID, Phone Number ID, or URN)">Account Reference ID</FieldLabel>
          <input
            type="text"
            value={accExtraId}
            onChange={(e) => setAccExtraId(e.target.value)}
            placeholder="Optional identifier"
            className="w-full rounded-xl px-3 py-2 font-mono text-[12.5px]"
            style={INPUT_STYLE}
          />
        </div>
      </StudioModal>

      {/* New Profile Modal */}
      <StudioModal
        open={newProfileOpen}
        onClose={() => setNewProfileOpen(false)}
        title="New Brand Profile"
        subtitle="Keep accounts, schedules, and calendars separate per brand or channel."
        maxWidth="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setNewProfileOpen(false)}
              className="rounded-xl px-3.5 py-2 text-[12.5px] font-medium cursor-pointer"
              style={SECONDARY_BTN_STYLE}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleCreateProfile()}
              disabled={!profileName.trim()}
              className="rounded-xl px-4 py-2 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
              style={PRIMARY_BTN_STYLE}
            >
              Create Profile
            </button>
          </>
        }
      >
        <div>
          <FieldLabel>Profile Name</FieldLabel>
          <input
            type="text"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            placeholder="e.g. Midnight Incidents"
            className="w-full rounded-xl px-3 py-2 text-[13px]"
            style={INPUT_STYLE}
          />
        </div>
        <div>
          <FieldLabel>Badge Color</FieldLabel>
          <div className="flex items-center gap-2">
            {PROFILE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setProfileColor(c)}
                className="h-6 w-6 rounded-full cursor-pointer"
                style={{
                  background: c,
                  outline: profileColor === c ? '2px solid var(--text-primary)' : 'none',
                  outlineOffset: 2
                }}
              />
            ))}
          </div>
        </div>
      </StudioModal>
    </div>
  )
}
