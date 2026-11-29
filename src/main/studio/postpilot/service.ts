import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type {
  MurmurEvent,
  PostPilotAccount,
  PostPilotPost,
  PostPilotProfile,
  PostPilotScheduleInput,
  PostPilotSettings,
  PostPilotState,
  SocialPlatform
} from '../../../shared/types'
import type { McpHubService } from '../../mcp/hub'
import { ensureDir, makeId, readJsonFile, writeJsonAtomic } from '../fs-utils'

interface PersistedPostPilotState {
  profiles: PostPilotProfile[]
  accounts: PostPilotAccount[]
  posts: PostPilotPost[]
  settings: PostPilotSettings
}

interface PublishedMemoryRecord {
  accountId: string
  videoHash: string
  postId: string
  title: string
  publishedAt: number
}

interface PersistedPublishedMemory {
  entries: Record<string, PublishedMemoryRecord>
}

export interface PostPilotServiceOptions {
  baseDir: string
  emit?: (event: MurmurEvent) => void
  schedulerIntervalMs?: number
}

const DEFAULT_PROFILE_ID = 'default'
const SECRET_MASK = '••••'

function defaultSettings(): PostPilotSettings {
  let tz = 'Asia/Kolkata'
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'
  } catch {
    tz = 'Asia/Kolkata'
  }
  return {
    timezone: tz,
    dailySlots: ['09:00', '19:00']
  }
}

function defaultState(): PersistedPostPilotState {
  return {
    profiles: [
      {
        id: DEFAULT_PROFILE_ID,
        name: 'Default',
        color: '#10b981',
        createdAt: Date.now()
      }
    ],
    accounts: [],
    posts: [],
    settings: defaultSettings()
  }
}

export function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256')
  const buf = fs.readFileSync(filePath)
  hash.update(buf)
  return hash.digest('hex')
}

function maskCredentials(creds?: Record<string, string>): Record<string, string> | undefined {
  if (!creds) return undefined
  const masked: Record<string, string> = {}
  for (const [k, v] of Object.entries(creds)) {
    masked[k] = v ? SECRET_MASK : ''
  }
  return masked
}

function memoryKey(accountId: string, videoHash: string): string {
  return `${accountId}:${videoHash}`
}

export class PostPilotService {
  private readonly statePath: string
  private readonly memoryPath: string
  private readonly emit?: (event: MurmurEvent) => void
  private state: PersistedPostPilotState
  private memory: PersistedPublishedMemory
  private timer: NodeJS.Timeout | null = null

  constructor(opts: PostPilotServiceOptions) {
    ensureDir(opts.baseDir)
    this.statePath = path.join(opts.baseDir, 'state.json')
    this.memoryPath = path.join(opts.baseDir, 'published-memory.json')
    this.emit = opts.emit

    const loaded = readJsonFile<PersistedPostPilotState | null>(this.statePath, null)
    if (!loaded || !Array.isArray(loaded.profiles) || loaded.profiles.length === 0) {
      this.state = defaultState()
      this.persistState()
    } else {
      this.state = {
        profiles: loaded.profiles,
        accounts: Array.isArray(loaded.accounts) ? loaded.accounts : [],
        posts: Array.isArray(loaded.posts) ? loaded.posts : [],
        settings: loaded.settings || defaultSettings()
      }
      if (!this.state.profiles.some((p) => p.id === DEFAULT_PROFILE_ID)) {
        this.state.profiles.unshift({
          id: DEFAULT_PROFILE_ID,
          name: 'Default',
          color: '#10b981',
          createdAt: Date.now()
        })
        this.persistState()
      }
    }

    const loadedMem = readJsonFile<PersistedPublishedMemory | null>(this.memoryPath, null)
    this.memory =
      loadedMem && loadedMem.entries && typeof loadedMem.entries === 'object'
        ? loadedMem
        : { entries: {} }

    const intervalMs = opts.schedulerIntervalMs ?? 60_000
    if (intervalMs > 0) {
      this.timer = setInterval(() => {
        this.processDuePosts()
      }, intervalMs)
      this.timer.unref?.()
    }
  }

  private persistState(): void {
    writeJsonAtomic(this.statePath, this.state)
  }

  private persistMemory(): void {
    writeJsonAtomic(this.memoryPath, this.memory)
  }

  private emitChanged(): void {
    this.emit?.({
      type: 'postpilot.changed',
      state: this.getState()
    })
  }

  getState(): PostPilotState {
    return {
      profiles: this.state.profiles.map((p) => ({ ...p })),
      accounts: this.state.accounts.map((a) => ({
        ...a,
        credentials: maskCredentials(a.credentials)
      })),
      posts: this.state.posts
        .map((p) => ({
          ...p,
          targets: p.targets.map((t) => ({ ...t, options: t.options ? { ...t.options } : undefined }))
        }))
        .sort((a, b) => b.publishAt - a.publishAt),
      settings: {
        timezone: this.state.settings.timezone,
        dailySlots: [...this.state.settings.dailySlots]
      },
      publishedHashes: Object.keys(this.memory.entries).length
    }
  }

  saveProfile(profile: Partial<PostPilotProfile> & { name: string }): PostPilotState {
    const name = profile.name.trim()
    if (!name) throw new Error('Profile name is required.')

    const id = profile.id?.trim() || makeId('prof')
    const idx = this.state.profiles.findIndex((p) => p.id === id)
    if (idx >= 0) {
      this.state.profiles[idx] = {
        ...this.state.profiles[idx],
        name,
        color: profile.color || this.state.profiles[idx].color
      }
    } else {
      this.state.profiles.push({
        id,
        name,
        color: profile.color || '#6366f1',
        createdAt: Date.now()
      })
    }

    this.persistState()
    this.emitChanged()
    return this.getState()
  }

  deleteProfile(id: string): PostPilotState {
    if (id === DEFAULT_PROFILE_ID) {
      throw new Error('Cannot delete the Default profile.')
    }
    const before = this.state.profiles.length
    this.state.profiles = this.state.profiles.filter((p) => p.id !== id)
    if (this.state.profiles.length !== before) {
      this.state.accounts = this.state.accounts.filter((a) => a.profileId !== id)
      this.state.posts = this.state.posts.filter((p) => p.profileId !== id)
      this.persistState()
      this.emitChanged()
    }
    return this.getState()
  }

  saveAccount(
    account: Partial<PostPilotAccount> & {
      profileId: string
      platform: SocialPlatform
      handle: string
    }
  ): PostPilotState {
    const handle = account.handle.trim()
    if (!handle) throw new Error('Account handle is required.')

    const id = account.id?.trim() || makeId('acc')
    const idx = this.state.accounts.findIndex((a) => a.id === id)
    const existing = idx >= 0 ? this.state.accounts[idx] : undefined

    // Preserve existing secrets when masked placeholders come back from UI
    let mergedCreds: Record<string, string> | undefined = existing?.credentials
      ? { ...existing.credentials }
      : undefined
    if (account.credentials) {
      mergedCreds = mergedCreds || {}
      for (const [k, v] of Object.entries(account.credentials)) {
        if (v === SECRET_MASK && existing?.credentials?.[k] !== undefined) {
          mergedCreds[k] = existing.credentials[k]
        } else {
          mergedCreds[k] = v
        }
      }
    }

    const next: PostPilotAccount = {
      id,
      profileId: account.profileId || DEFAULT_PROFILE_ID,
      platform: account.platform,
      handle,
      displayName: account.displayName?.trim() || handle,
      connected: account.connected ?? existing?.connected ?? true,
      credentials: mergedCreds,
      lastCheckedAt: account.lastCheckedAt ?? Date.now(),
      error: account.error
    }

    if (idx >= 0) {
      this.state.accounts[idx] = next
    } else {
      this.state.accounts.push(next)
    }

    this.persistState()
    this.emitChanged()
    return this.getState()
  }

  deleteAccount(id: string): PostPilotState {
    const before = this.state.accounts.length
    this.state.accounts = this.state.accounts.filter((a) => a.id !== id)
    if (this.state.accounts.length !== before) {
      this.persistState()
      this.emitChanged()
    }
    return this.getState()
  }

  schedulePost(input: PostPilotScheduleInput): PostPilotPost {
    const title = input.title.trim()
    if (!title) throw new Error('Post title is required.')
    if (!Array.isArray(input.targets) || input.targets.length === 0) {
      throw new Error('At least one target account is required.')
    }

    let videoHash: string | undefined
    if (input.videoPath && fs.existsSync(input.videoPath)) {
      videoHash = computeFileSha256(input.videoPath)
      for (const target of input.targets) {
        const key = memoryKey(target.accountId, videoHash)
        const prev = this.memory.entries[key]
        if (prev) {
          throw new Error(
            `Duplicate video blocked: this file (SHA-256 ${videoHash.slice(0, 12)}) was already published to account "${target.accountId}" ("${prev.title}").`
          )
        }
      }
    }

    const now = Date.now()
    const post: PostPilotPost = {
      id: makeId('post'),
      profileId: input.profileId || DEFAULT_PROFILE_ID,
      title,
      caption: input.caption ?? '',
      videoPath: input.videoPath,
      videoHash,
      thumbnailPath: input.thumbnailPath,
      srtPath: input.srtPath,
      publishAt: input.publishAt || now,
      targets: input.targets.map((t) => ({
        accountId: t.accountId,
        platform: t.platform,
        status: 'scheduled',
        options: t.options ? { ...t.options } : undefined
      })),
      createdAt: now,
      updatedAt: now
    }

    this.state.posts.unshift(post)
    this.persistState()
    this.emitChanged()
    return { ...post, targets: post.targets.map((t) => ({ ...t })) }
  }

  updatePost(
    id: string,
    patch: Partial<Pick<PostPilotPost, 'title' | 'caption' | 'publishAt'>>
  ): PostPilotState {
    const post = this.state.posts.find((p) => p.id === id)
    if (!post) throw new Error(`Post not found: ${id}`)

    if (patch.title !== undefined) post.title = patch.title.trim() || post.title
    if (patch.caption !== undefined) post.caption = patch.caption
    if (patch.publishAt !== undefined) post.publishAt = patch.publishAt
    post.updatedAt = Date.now()

    this.persistState()
    this.emitChanged()
    return this.getState()
  }

  postAction(
    id: string,
    action: 'post-now' | 'cancel' | 'retry' | 'mark-published' | 'delete'
  ): PostPilotState {
    const idx = this.state.posts.findIndex((p) => p.id === id)
    if (idx < 0) throw new Error(`Post not found: ${id}`)

    if (action === 'delete') {
      this.state.posts.splice(idx, 1)
      this.persistState()
      this.emitChanged()
      return this.getState()
    }

    const post = this.state.posts[idx]
    const now = Date.now()
    let memoryDirty = false

    if (action === 'cancel') {
      for (const target of post.targets) {
        if (target.status === 'scheduled' || target.status === 'posting' || target.status === 'failed') {
          target.status = 'cancelled'
        }
      }
    } else if (action === 'retry') {
      for (const target of post.targets) {
        if (target.status === 'failed' || target.status === 'cancelled') {
          target.status = 'scheduled'
          target.error = undefined
        }
      }
    } else if (action === 'mark-published' || action === 'post-now') {
      if (action === 'post-now') {
        post.publishAt = now
      }
      for (const target of post.targets) {
        if (target.status !== 'published') {
          target.status = 'published'
          target.publishedAt = now
          target.error = undefined
          if (post.videoHash) {
            this.recordPublishedHash(target.accountId, post.videoHash, post.id, post.title, now)
            memoryDirty = true
          }
        }
      }
    }

    post.updatedAt = now
    if (memoryDirty) this.persistMemory()
    this.persistState()
    this.emitChanged()
    return this.getState()
  }

  updateSettings(patch: Partial<PostPilotSettings>): PostPilotState {
    if (patch.timezone !== undefined && patch.timezone.trim()) {
      this.state.settings.timezone = patch.timezone.trim()
    }
    if (Array.isArray(patch.dailySlots)) {
      this.state.settings.dailySlots = patch.dailySlots.map((s) => s.trim()).filter(Boolean)
    }
    this.persistState()
    this.emitChanged()
    return this.getState()
  }

  processDuePosts(now = Date.now()): number {
    let transitioned = 0
    let memoryDirty = false

    for (const post of this.state.posts) {
      if (post.publishAt > now) continue
      let postChanged = false
      for (const target of post.targets) {
        if (target.status === 'scheduled') {
          target.status = 'published'
          target.publishedAt = now
          target.error = undefined
          postChanged = true
          transitioned++
          if (post.videoHash) {
            this.recordPublishedHash(target.accountId, post.videoHash, post.id, post.title, now)
            memoryDirty = true
          }
        }
      }
      if (postChanged) {
        post.updatedAt = now
      }
    }

    if (transitioned > 0) {
      if (memoryDirty) this.persistMemory()
      this.persistState()
      this.emitChanged()
    }

    return transitioned
  }

  private recordPublishedHash(
    accountId: string,
    videoHash: string,
    postId: string,
    title: string,
    publishedAt: number
  ): void {
    this.memory.entries[memoryKey(accountId, videoHash)] = {
      accountId,
      videoHash,
      postId,
      title,
      publishedAt
    }
  }

  registerMcpTools(hub: McpHubService): void {
    hub.registerTool(
      'postpilot_status',
      'Return PostPilot summary counts (profiles, accounts, scheduled/published/failed posts, settings).',
      () => {
        const st = this.getState()
        const counts = { scheduled: 0, posting: 0, published: 0, failed: 0, cancelled: 0 }
        for (const p of st.posts) {
          for (const t of p.targets) {
            counts[t.status] = (counts[t.status] || 0) + 1
          }
        }
        return {
          profiles: st.profiles.length,
          accounts: st.accounts.length,
          posts: st.posts.length,
          targetCounts: counts,
          publishedHashes: st.publishedHashes,
          settings: st.settings
        }
      }
    )

    hub.registerTool(
      'postpilot_list_queue',
      'List scheduled and published posts in PostPilot (optional filter: profileId, status).',
      (args) => {
        const st = this.getState()
        const profileId = typeof args.profileId === 'string' ? args.profileId : undefined
        const status = typeof args.status === 'string' ? args.status : undefined
        return st.posts.filter((p) => {
          if (profileId && p.profileId !== profileId) return false
          if (status && !p.targets.some((t) => t.status === status)) return false
          return true
        })
      }
    )

    hub.registerTool(
      'postpilot_schedule',
      'Schedule a new social post in PostPilot with duplicate SHA-256 protection.',
      (args) => {
        const input = args as unknown as PostPilotScheduleInput
        return this.schedulePost({
          profileId: input.profileId || DEFAULT_PROFILE_ID,
          title: String(input.title || ''),
          caption: String(input.caption || ''),
          videoPath: input.videoPath,
          thumbnailPath: input.thumbnailPath,
          srtPath: input.srtPath,
          publishAt: typeof input.publishAt === 'number' ? input.publishAt : Date.now(),
          targets: Array.isArray(input.targets) ? input.targets : []
        })
      }
    )
  }

  shutdown(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
