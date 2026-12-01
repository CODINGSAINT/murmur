import crypto from 'crypto'
import fs from 'fs'
import http, { type IncomingMessage, type ServerResponse } from 'http'
import https from 'https'
import os from 'os'
import path from 'path'
import QRCode from 'qrcode'
import { generate as generateSelfSigned } from 'selfsigned'
import type {
  Agent,
  AgentPresence,
  Conversation,
  Message,
  MurmurEvent,
  RemoteConnectedDevice,
  RemoteControlStatus,
  RemotePendingRequest,
  Settings
} from '../../shared/types'
import type { SendMessageInput } from '../../shared/ipc'
import { renderMobileRemoteHtml } from './mobileHtml'

interface PendingInternal extends RemotePendingRequest {
  status: 'pending' | 'approved' | 'denied'
  sessionToken?: string
  deviceId?: string
}

interface DeviceInternal extends RemoteConnectedDevice {
  token: string
}

interface CachedCert {
  host: string
  createdAt: number
  key: string
  cert: string
}

export interface MobileRemoteDeps {
  userDataDir: string
  listAgents: () => Agent[]
  listConversations: () => Conversation[]
  listMessages: (conversationId: string) => Message[]
  getPresence: () => Record<string, AgentPresence>
  getSettings: () => Settings
  sendMessage: (
    input: SendMessageInput
  ) => Promise<{ userMessage: Message; agentMessages: Message[] }>
  cancelRun: (messageId: string) => Promise<void>
  transcribeVoice: (wav: Uint8Array) => Promise<{ text: string; language: string }>
  speakReply: (messageId: string) => Promise<{ audio: string; voiceName: string }>
  emit: (event: MurmurEvent) => void
  /** Optional overrides for testing. */
  useHttps?: boolean
  preferredPort?: number
  hostOverride?: string
}

const PAIR_REQUEST_TTL_MS = 2 * 60_000
const MAX_JSON_BYTES = 512 * 1024
const MAX_WAV_BYTES = 44 + 16000 * 60 * 2 + 1024
const VIRTUAL_IFACE_RE =
  /(vethernet|wsl|docker|virtualbox|vmware|hyper-v|tailscale|zerotier|hamachi|loopback|npcap)/i

export function detectLanIp(): string {
  const nets = os.networkInterfaces()
  const preferred: string[] = []
  const fallback: string[] = []

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue
    const isVirtual = VIRTUAL_IFACE_RE.test(name)
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue
      if (addr.address.startsWith('169.254.')) continue
      const isPrivate =
        addr.address.startsWith('192.168.') ||
        addr.address.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[0-1])\./.test(addr.address)
      if (!isVirtual && isPrivate) {
        preferred.push(addr.address)
      } else {
        fallback.push(addr.address)
      }
    }
  }

  return preferred[0] || fallback[0] || '127.0.0.1'
}

export function parseDeviceName(userAgent: string): string {
  const ua = userAgent || ''
  let osLabel = 'Mobile Device'
  if (/iPhone/i.test(ua)) osLabel = 'iPhone'
  else if (/iPad/i.test(ua)) osLabel = 'iPad'
  else if (/Android/i.test(ua)) osLabel = 'Android'
  else if (/Windows/i.test(ua)) osLabel = 'Windows'
  else if (/Macintosh|Mac OS/i.test(ua)) osLabel = 'Mac'
  else if (/Linux/i.test(ua)) osLabel = 'Linux'

  let browser = ''
  if (/CriOS|Chrome/i.test(ua) && !/Edg/i.test(ua)) browser = 'Chrome'
  else if (/Safari/i.test(ua) && !/Chrome|CriOS/i.test(ua)) browser = 'Safari'
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox'
  else if (/Edg/i.test(ua)) browser = 'Edge'

  return browser ? `${osLabel} · ${browser}` : osLabel
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function randomCode(): string {
  return String(crypto.randomInt(1000, 10000))
}

function normalizeRemoteIp(raw: string | undefined): string {
  if (!raw) return 'unknown'
  return raw.replace(/^::ffff:/, '')
}

async function loadOrCreateTlsCert(
  userDataDir: string,
  host: string
): Promise<{ key: string; cert: string }> {
  const certPath = path.join(userDataDir, 'remote-tls.json')
  try {
    if (fs.existsSync(certPath)) {
      const parsed = JSON.parse(fs.readFileSync(certPath, 'utf8')) as CachedCert
      const ageDays = (Date.now() - parsed.createdAt) / (24 * 60 * 60 * 1000)
      if (parsed.host === host && parsed.key && parsed.cert && ageDays < 300) {
        return { key: parsed.key, cert: parsed.cert }
      }
    }
  } catch {
    // Regenerate on corrupt cache
  }

  const altNames: { type: 2 | 7; value?: string; ip?: string }[] = [
    { type: 7, ip: '127.0.0.1' },
    { type: 2, value: 'localhost' }
  ]
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host !== '127.0.0.1') {
    altNames.unshift({ type: 7, ip: host })
  } else if (host && host !== 'localhost') {
    altNames.unshift({ type: 2, value: host })
  }

  const generated = await generateSelfSigned([{ name: 'commonName', value: `murmur (${host})` }], {
    keySize: 2048,
    algorithm: 'sha256',
    extensions: [
      {
        name: 'basicConstraints',
        cA: false
      },
      {
        name: 'keyUsage',
        digitalSignature: true,
        keyEncipherment: true
      },
      {
        name: 'extKeyUsage',
        serverAuth: true
      },
      {
        name: 'subjectAltName',
        altNames
      }
    ]
  })

  const payload: CachedCert = {
    host,
    createdAt: Date.now(),
    key: generated.private,
    cert: generated.cert
  }
  try {
    fs.mkdirSync(userDataDir, { recursive: true })
    fs.writeFileSync(certPath, JSON.stringify(payload), { mode: 0o600 })
  } catch {
    // Non-fatal if cache cannot be written
  }

  return { key: generated.private, cert: generated.cert }
}

async function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        req.destroy()
        reject(new Error('Payload too large.'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  })
  res.end(payload)
}

const FORWARDED_EVENTS = new Set<MurmurEvent['type']>([
  'conversation.upserted',
  'conversation.deleted',
  'message.upserted',
  'message.delta',
  'message.tool',
  'agent.presence',
  'agents.changed',
  'settings.changed'
])

export class MobileRemoteServer {
  private server: http.Server | https.Server | null = null
  private protocol: 'https' | 'http' = 'https'
  private host = ''
  private port = 0
  private pairToken = ''
  private pairingCode = ''
  private qrDataUrl = ''
  private lastError: string | undefined

  private pending = new Map<string, PendingInternal>()
  private devices = new Map<string, DeviceInternal>()
  private tokenToDeviceId = new Map<string, string>()
  private sseClients = new Map<string, Set<ServerResponse>>()
  private cleanupTimer: ReturnType<typeof setInterval> | null = null
  private mobileHtml = renderMobileRemoteHtml()

  constructor(private readonly deps: MobileRemoteDeps) {}

  getStatus(): RemoteControlStatus {
    this.pruneExpiredPending()
    const running = Boolean(this.server && this.port > 0)
    return {
      running,
      protocol: this.protocol,
      host: this.host,
      port: this.port,
      url: running ? this.buildPairUrl() : '',
      qrDataUrl: running ? this.qrDataUrl : '',
      pairingCode: running ? this.pairingCode : '',
      pendingRequests: Array.from(this.pending.values())
        .filter((r) => r.status === 'pending')
        .map(({ id, deviceName, userAgent, ip, code, requestedAt }) => ({
          id,
          deviceName,
          userAgent,
          ip,
          code,
          requestedAt
        })),
      devices: Array.from(this.devices.values()).map(
        ({ id, deviceName, ip, connectedAt, lastSeenAt }) => ({
          id,
          deviceName,
          ip,
          connectedAt,
          lastSeenAt
        })
      ),
      error: this.lastError
    }
  }

  private buildPairUrl(): string {
    return `${this.protocol}://${this.host}:${this.port}/?pair=${this.pairToken}`
  }

  private async refreshQr(): Promise<void> {
    if (!this.server || !this.port) {
      this.qrDataUrl = ''
      return
    }
    this.qrDataUrl = await QRCode.toDataURL(this.buildPairUrl(), {
      margin: 2,
      width: 280,
      color: {
        dark: '#0b0c10',
        light: '#ffffff'
      }
    })
  }

  private emitStatus(): void {
    this.deps.emit({ type: 'remote.changed', status: this.getStatus() })
  }

  async start(): Promise<RemoteControlStatus> {
    if (this.server) return this.getStatus()

    this.lastError = undefined
    this.host = this.deps.hostOverride || detectLanIp()
    this.pairToken = crypto.randomBytes(18).toString('hex')
    this.pairingCode = randomCode()

    const wantHttps = this.deps.useHttps !== false
    let server: http.Server | https.Server

    if (wantHttps) {
      try {
        const creds = await loadOrCreateTlsCert(this.deps.userDataDir, this.host)
        this.protocol = 'https'
        server = https.createServer({ key: creds.key, cert: creds.cert }, (req, res) => {
          void this.handleRequest(req, res)
        })
      } catch (err) {
        this.protocol = 'http'
        this.lastError = err instanceof Error ? err.message : 'TLS init failed; using HTTP.'
        server = http.createServer((req, res) => {
          void this.handleRequest(req, res)
        })
      }
    } else {
      this.protocol = 'http'
      server = http.createServer((req, res) => {
        void this.handleRequest(req, res)
      })
    }

    const listenOn = (port: number): Promise<number> =>
      new Promise((resolve, reject) => {
        const onError = (err: NodeJS.ErrnoException): void => {
          server.removeListener('listening', onListening)
          reject(err)
        }
        const onListening = (): void => {
          server.removeListener('error', onError)
          const addr = server.address()
          resolve(typeof addr === 'object' && addr ? addr.port : port)
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, '0.0.0.0')
      })

    try {
      const preferred = this.deps.preferredPort ?? 47821
      try {
        this.port = await listenOn(preferred)
      } catch {
        this.port = await listenOn(0)
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : 'Failed to start remote server.'
      this.emitStatus()
      return this.getStatus()
    }

    this.server = server
    await this.refreshQr()

    this.cleanupTimer = setInterval(() => {
      if (this.pruneExpiredPending()) {
        this.emitStatus()
      }
    }, 15_000)

    this.emitStatus()
    return this.getStatus()
  }

  async stop(): Promise<RemoteControlStatus> {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
      this.cleanupTimer = null
    }

    for (const clients of this.sseClients.values()) {
      for (const res of clients) {
        try {
          res.write(`event: disconnected\ndata: ${JSON.stringify({ reason: 'stopped' })}\n\n`)
          res.end()
        } catch {
          // Ignore already-closed sockets
        }
      }
    }
    this.sseClients.clear()
    this.pending.clear()
    this.devices.clear()
    this.tokenToDeviceId.clear()

    const srv = this.server
    this.server = null
    this.port = 0
    this.pairToken = ''
    this.pairingCode = ''
    this.qrDataUrl = ''

    if (srv) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve())
      })
    }

    this.emitStatus()
    return this.getStatus()
  }

  async rotateQr(): Promise<RemoteControlStatus> {
    if (!this.server) return this.getStatus()
    this.pairToken = crypto.randomBytes(18).toString('hex')
    this.pairingCode = randomCode()
    await this.refreshQr()
    this.emitStatus()
    return this.getStatus()
  }

  async approveRequest(requestId: string): Promise<RemoteControlStatus> {
    const req = this.pending.get(requestId)
    if (!req || req.status !== 'pending') return this.getStatus()

    const deviceId = `dev_${crypto.randomBytes(6).toString('hex')}`
    const token = crypto.randomBytes(32).toString('hex')
    const now = Date.now()

    req.status = 'approved'
    req.sessionToken = token
    req.deviceId = deviceId

    this.devices.set(deviceId, {
      id: deviceId,
      deviceName: req.deviceName,
      ip: req.ip,
      connectedAt: now,
      lastSeenAt: now,
      token
    })
    this.tokenToDeviceId.set(token, deviceId)

    // Rotate QR token after approval so the scanned URL cannot be reused
    this.pairToken = crypto.randomBytes(18).toString('hex')
    this.pairingCode = randomCode()
    await this.refreshQr()

    this.emitStatus()
    return this.getStatus()
  }

  denyRequest(requestId: string): RemoteControlStatus {
    const req = this.pending.get(requestId)
    if (!req || req.status !== 'pending') return this.getStatus()
    req.status = 'denied'
    this.emitStatus()
    return this.getStatus()
  }

  disconnectDevice(deviceId: string): RemoteControlStatus {
    const dev = this.devices.get(deviceId)
    if (!dev) return this.getStatus()

    this.devices.delete(deviceId)
    this.tokenToDeviceId.delete(dev.token)

    const clients = this.sseClients.get(deviceId)
    if (clients) {
      for (const res of clients) {
        try {
          res.write(`event: disconnected\ndata: ${JSON.stringify({ reason: 'revoked' })}\n\n`)
          res.end()
        } catch {
          // Ignore closed response
        }
      }
      this.sseClients.delete(deviceId)
    }

    this.emitStatus()
    return this.getStatus()
  }

  pushEvent(event: MurmurEvent): void {
    if (!this.server || this.sseClients.size === 0) return
    if (!FORWARDED_EVENTS.has(event.type)) return
    const payload = `data: ${JSON.stringify(event)}\n\n`
    for (const clients of this.sseClients.values()) {
      for (const res of clients) {
        try {
          res.write(payload)
        } catch {
          // Cleaned up on close
        }
      }
    }
  }

  private pruneExpiredPending(): boolean {
    const now = Date.now()
    let changed = false
    for (const [id, req] of this.pending.entries()) {
      if (now - req.requestedAt > PAIR_REQUEST_TTL_MS) {
        this.pending.delete(id)
        if (req.status === 'pending') changed = true
      }
    }
    return changed
  }

  private authenticate(req: IncomingMessage, url: URL): DeviceInternal | null {
    const authHeader = req.headers.authorization || ''
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
    const queryToken = url.searchParams.get('token') || ''
    const candidate = bearer || queryToken
    if (!candidate) return null

    const deviceId = this.tokenToDeviceId.get(candidate)
    if (!deviceId) return null
    const device = this.devices.get(deviceId)
    if (!device || !timingSafeEqualStr(device.token, candidate)) return null
    device.lastSeenAt = Date.now()
    return device
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method || 'GET'
    const url = new URL(req.url || '/', `${this.protocol}://${req.headers.host || 'localhost'}`)
    const pathname = url.pathname

    try {
      // ── Mobile Web App ──
      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store'
        })
        res.end(this.mobileHtml)
        return
      }

      // ── Pairing Request (Phone scanned QR → awaits Desktop Approve/Deny) ──
      if (method === 'POST' && pathname === '/api/pair/request') {
        const raw = await readBody(req, MAX_JSON_BYTES)
        const body = JSON.parse(raw.toString('utf8') || '{}') as {
          pairToken?: string
          deviceName?: string
        }
        const providedToken = String(body.pairToken || '')
        if (
          !providedToken ||
          !this.pairToken ||
          !timingSafeEqualStr(providedToken, this.pairToken)
        ) {
          sendJson(res, 403, { error: 'QR code expired. Scan the latest QR code on your laptop.' })
          return
        }

        const userAgent = String(req.headers['user-agent'] || '')
        const deviceName =
          String(body.deviceName || '')
            .trim()
            .slice(0, 60) || parseDeviceName(userAgent)
        const ip = normalizeRemoteIp(req.socket.remoteAddress)
        const requestId = `req_${crypto.randomBytes(8).toString('hex')}`

        const entry: PendingInternal = {
          id: requestId,
          deviceName,
          userAgent,
          ip,
          code: this.pairingCode,
          requestedAt: Date.now(),
          status: 'pending'
        }
        this.pending.set(requestId, entry)
        this.emitStatus()

        sendJson(res, 200, {
          requestId,
          code: entry.code,
          status: 'pending'
        })
        return
      }

      // ── Pairing Poll (Phone checks whether laptop clicked Approve/Deny) ──
      if (method === 'GET' && pathname === '/api/pair/status') {
        const requestId = url.searchParams.get('requestId') || ''
        const entry = this.pending.get(requestId)
        if (!entry) {
          sendJson(res, 404, { status: 'expired' })
          return
        }
        if (entry.status === 'approved' && entry.sessionToken) {
          const payload = {
            status: 'approved',
            sessionToken: entry.sessionToken,
            deviceId: entry.deviceId
          }
          // Consume approved entry once handed off
          this.pending.delete(requestId)
          sendJson(res, 200, payload)
          return
        }
        if (entry.status === 'denied') {
          this.pending.delete(requestId)
          sendJson(res, 200, { status: 'denied' })
          return
        }
        sendJson(res, 200, { status: 'pending', code: entry.code })
        return
      }

      // ── All remaining /api/* endpoints require an approved session token ──
      const device = this.authenticate(req, url)
      if (!device) {
        sendJson(res, 401, { error: 'Not paired or session revoked.' })
        return
      }

      if (method === 'GET' && pathname === '/api/bootstrap') {
        const settings = this.deps.getSettings()
        sendJson(res, 200, {
          device: { id: device.id, deviceName: device.deviceName },
          agents: this.deps.listAgents(),
          conversations: this.deps.listConversations(),
          presence: this.deps.getPresence(),
          voice: {
            configured: Boolean(settings.chatVoiceId),
            autoSpeak: Boolean(settings.chatReadReplies)
          }
        })
        return
      }

      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive'
        })
        res.write(`event: ready\ndata: ${JSON.stringify({ deviceId: device.id })}\n\n`)

        let set = this.sseClients.get(device.id)
        if (!set) {
          set = new Set()
          this.sseClients.set(device.id, set)
        }
        set.add(res)

        const keepAlive = setInterval(() => {
          try {
            res.write(': ping\n\n')
          } catch {
            clearInterval(keepAlive)
          }
        }, 20_000)

        req.on('close', () => {
          clearInterval(keepAlive)
          const active = this.sseClients.get(device.id)
          if (active) {
            active.delete(res)
            if (active.size === 0) this.sseClients.delete(device.id)
          }
        })
        return
      }

      // GET /api/conversations/:id/messages
      const convMsgsMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/)
      if (convMsgsMatch) {
        const conversationId = decodeURIComponent(convMsgsMatch[1])
        if (method === 'GET') {
          sendJson(res, 200, { messages: this.deps.listMessages(conversationId) })
          return
        }
        if (method === 'POST') {
          const raw = await readBody(req, MAX_JSON_BYTES)
          const body = JSON.parse(raw.toString('utf8') || '{}') as {
            text?: string
            targetAgentIds?: string[]
          }
          const text = String(body.text || '').trim()
          if (!text) {
            sendJson(res, 400, { error: 'Message text is required.' })
            return
          }
          const result = await this.deps.sendMessage({
            conversationId,
            text,
            targetAgentIds: Array.isArray(body.targetAgentIds) ? body.targetAgentIds : undefined
          })
          sendJson(res, 200, result)
          return
        }
      }

      // POST /api/runs/:messageId/cancel
      const cancelMatch = pathname.match(/^\/api\/runs\/([^/]+)\/cancel$/)
      if (method === 'POST' && cancelMatch) {
        await this.deps.cancelRun(decodeURIComponent(cancelMatch[1]))
        sendJson(res, 200, { ok: true })
        return
      }

      // POST /api/voice/transcribe
      if (method === 'POST' && pathname === '/api/voice/transcribe') {
        const wav = await readBody(req, MAX_WAV_BYTES)
        const result = await this.deps.transcribeVoice(new Uint8Array(wav))
        sendJson(res, 200, result)
        return
      }

      // POST /api/voice/speak/:messageId
      const speakMatch = pathname.match(/^\/api\/voice\/speak\/([^/]+)$/)
      if (method === 'POST' && speakMatch) {
        const result = await this.deps.speakReply(decodeURIComponent(speakMatch[1]))
        sendJson(res, 200, result)
        return
      }

      // POST /api/disconnect (self-disconnect from mobile)
      if (method === 'POST' && pathname === '/api/disconnect') {
        this.disconnectDevice(device.id)
        sendJson(res, 200, { ok: true })
        return
      }

      sendJson(res, 404, { error: 'Not found' })
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' })
    }
  }
}
