import http from 'http'
import path from 'path'
import type {
  McpConnection,
  McpConnectionDraft,
  McpHubServerStatus,
  McpToolInfo,
  MurmurEvent
} from '../../shared/types'
import { executableExists, makeId, readJsonFile, writeJsonAtomic } from '../studio/fs-utils'

export type McpToolHandler = (args: Record<string, unknown>) => Promise<unknown> | unknown

interface RegisteredTool {
  name: string
  description: string
  handler: McpToolHandler
}

interface JsonRpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

interface JsonRpcResponse {
  jsonrpc: '2.0'
  id?: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export interface McpHubOptions {
  dataDir: string
  defaultPort?: number
  emit?: (event: MurmurEvent) => void
}

const DEFAULT_PORT = 8787
const HTTP_TIMEOUT_MS = 5000

function createSeedConnections(): McpConnection[] {
  const now = Date.now()
  return [
    {
      id: 'aiawaaz',
      name: 'AI Awaaz',
      preset: 'aiawaaz',
      description: 'AI voice synthesis & Hindi/English narration MCP',
      icon: '🎙️',
      color: '#10b981',
      transport: 'http',
      url: 'https://app.aiawaaz.io/mcp',
      headers: {},
      enabled: true,
      status: 'disconnected',
      tools: [],
      updatedAt: now
    },
    {
      id: 'canva',
      name: 'Canva',
      preset: 'canva',
      description: 'Canva design, slide & visual asset MCP',
      icon: '🎨',
      color: '#8b5cf6',
      transport: 'http',
      url: 'https://mcp.canva.com/mcp',
      headers: {},
      enabled: true,
      status: 'disconnected',
      tools: [],
      updatedAt: now
    }
  ]
}

function parseJsonOrSse(bodyText: string): JsonRpcResponse | null {
  const trimmed = bodyText.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed) as JsonRpcResponse
  } catch {
    // Parse SSE stream lines (`data: {...}`)
    const lines = trimmed.split(/\r?\n/)
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim()
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim()
        if (!payload || payload === '[DONE]') continue
        try {
          return JSON.parse(payload) as JsonRpcResponse
        } catch {
          // keep trying earlier data lines
        }
      }
    }
    return null
  }
}

export class McpHubService {
  private readonly connectionsPath: string
  private readonly emit?: (event: MurmurEvent) => void
  private connections: McpConnection[] = []
  private readonly tools = new Map<string, RegisteredTool>()
  private server: http.Server | null = null
  private serverRunning = false
  private serverPort: number

  constructor(opts: McpHubOptions) {
    this.connectionsPath = path.join(opts.dataDir, 'mcp-connections.json')
    this.serverPort = opts.defaultPort ?? DEFAULT_PORT
    this.emit = opts.emit
    this.loadConnections()
  }

  private loadConnections(): void {
    const loaded = readJsonFile<McpConnection[] | null>(this.connectionsPath, null)
    if (!Array.isArray(loaded) || loaded.length === 0) {
      this.connections = createSeedConnections()
      this.persistConnections()
    } else {
      this.connections = loaded
    }
  }

  private persistConnections(): void {
    writeJsonAtomic(this.connectionsPath, this.connections)
  }

  private emitChanged(): void {
    this.emit?.({
      type: 'mcp.changed',
      server: this.getServerStatus(),
      connections: this.getConnections()
    })
  }

  private getConnections(): McpConnection[] {
    return this.connections.map((c) => ({ ...c, tools: [...c.tools] }))
  }

  getConnection(id: string): McpConnection | undefined {
    return this.connections.find((c) => c.id === id)
  }

  getServerStatus(): McpHubServerStatus {
    const exposedTools: McpToolInfo[] = Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description
    }))
    return {
      running: this.serverRunning,
      port: this.serverPort,
      endpoint: `http://127.0.0.1:${this.serverPort}/mcp`,
      exposedTools
    }
  }

  getState(): { server: McpHubServerStatus; connections: McpConnection[] } {
    return {
      server: this.getServerStatus(),
      connections: this.getConnections()
    }
  }

  registerTool(name: string, description: string, handler: McpToolHandler): void {
    this.tools.set(name, { name, description, handler })
  }

  saveConnection(draft: McpConnectionDraft): McpConnection {
    const now = Date.now()
    const id = draft.id?.trim() || makeId('mcp')
    const idx = this.connections.findIndex((c) => c.id === id)
    const existing = idx >= 0 ? this.connections[idx] : undefined

    const next: McpConnection = {
      id,
      name: draft.name.trim() || 'MCP Server',
      preset: draft.preset ?? existing?.preset ?? 'custom',
      description: draft.description,
      icon: draft.icon || existing?.icon || '🔌',
      color: draft.color || existing?.color || '#3b82f6',
      transport: draft.transport,
      url: draft.url?.trim() || undefined,
      headers: draft.headers ? { ...draft.headers } : undefined,
      command: draft.command?.trim() || undefined,
      args: draft.args ? [...draft.args] : undefined,
      env: draft.env ? { ...draft.env } : undefined,
      enabled: draft.enabled,
      status: existing?.status ?? 'disconnected',
      lastError: existing?.lastError,
      tools: existing?.tools ?? [],
      updatedAt: now
    }

    if (idx >= 0) {
      this.connections[idx] = next
    } else {
      this.connections.push(next)
    }

    this.persistConnections()
    this.emitChanged()
    return { ...next, tools: [...next.tools] }
  }

  deleteConnection(id: string): void {
    const before = this.connections.length
    this.connections = this.connections.filter((c) => c.id !== id)
    if (this.connections.length !== before) {
      this.persistConnections()
      this.emitChanged()
    }
  }

  private async postJsonRpc(
    url: string,
    headers: Record<string, string> | undefined,
    payload: JsonRpcRequest,
    sessionId?: string
  ): Promise<{ ok: boolean; status: number; sessionId?: string; rpc: JsonRpcResponse | null; rawText: string }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS)
    try {
      const reqHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(headers || {})
      }
      if (sessionId) {
        reqHeaders['mcp-session-id'] = sessionId
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: reqHeaders,
        body: JSON.stringify(payload),
        signal: controller.signal
      })

      const rawText = await res.text()
      const nextSessionId = res.headers.get('mcp-session-id') || sessionId
      const rpc = parseJsonOrSse(rawText)
      return { ok: res.ok, status: res.status, sessionId: nextSessionId, rpc, rawText }
    } finally {
      clearTimeout(timer)
    }
  }

  async testConnection(id: string): Promise<McpConnection> {
    const idx = this.connections.findIndex((c) => c.id === id)
    if (idx < 0) {
      throw new Error(`MCP connection not found: ${id}`)
    }
    const conn = this.connections[idx]

    if (conn.transport === 'stdio') {
      const cmd = conn.command?.trim() || ''
      if (!cmd) {
        conn.status = 'error'
        conn.lastError = 'No stdio command configured.'
        conn.tools = []
      } else if (executableExists(cmd)) {
        conn.status = 'connected'
        conn.lastError = undefined
      } else {
        conn.status = 'error'
        conn.lastError = `Executable not found on PATH: ${cmd}`
        conn.tools = []
      }
      conn.updatedAt = Date.now()
      this.persistConnections()
      this.emitChanged()
      return { ...conn, tools: [...conn.tools] }
    }

    // HTTP transport
    const url = conn.url?.trim()
    if (!url) {
      conn.status = 'error'
      conn.lastError = 'No HTTP endpoint URL configured.'
      conn.tools = []
      conn.updatedAt = Date.now()
      this.persistConnections()
      this.emitChanged()
      return { ...conn, tools: [...conn.tools] }
    }

    try {
      const initRes = await this.postJsonRpc(url, conn.headers, {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'murmur', version: '2.0.0' }
        }
      })

      if (initRes.status === 401 || initRes.status === 403) {
        conn.status = 'error'
        conn.lastError = `Authentication required (HTTP ${initRes.status}). Add your Authorization header.`
        conn.tools = []
      } else if (initRes.ok) {
        let discoveredTools: McpToolInfo[] = []
        try {
          const listRes = await this.postJsonRpc(
            url,
            conn.headers,
            { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
            initRes.sessionId
          )
          const resultObj = listRes.rpc?.result as { tools?: Array<{ name?: string; description?: string }> } | undefined
          if (Array.isArray(resultObj?.tools)) {
            discoveredTools = resultObj.tools
              .filter((t) => typeof t?.name === 'string')
              .map((t) => ({ name: t.name as string, description: t.description }))
          }
        } catch {
          // initialize succeeded; tools/list optional
        }
        conn.status = 'connected'
        conn.lastError = undefined
        conn.tools = discoveredTools
      } else {
        // Fallback to basic HTTP reachability check
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS)
        try {
          const probe = await fetch(url, {
            method: 'GET',
            headers: conn.headers || {},
            signal: controller.signal
          })
          if (probe.status === 401 || probe.status === 403) {
            conn.status = 'error'
            conn.lastError = `Authentication required (HTTP ${probe.status}). Add your Authorization header.`
            conn.tools = []
          } else if (probe.status < 500) {
            conn.status = 'connected'
            conn.lastError = undefined
          } else {
            conn.status = 'error'
            conn.lastError = `Server returned HTTP ${probe.status}`
            conn.tools = []
          }
        } finally {
          clearTimeout(timer)
        }
      }
    } catch (err) {
      conn.status = 'error'
      conn.lastError = err instanceof Error ? err.message : String(err)
      conn.tools = []
    }

    conn.updatedAt = Date.now()
    this.persistConnections()
    this.emitChanged()
    return { ...conn, tools: [...conn.tools] }
  }

  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown> = {}
  ): Promise<unknown> {
    const conn = this.connections.find((c) => c.id === serverId)
    if (!conn) {
      throw new Error(`MCP connection "${serverId}" not found.`)
    }
    if (!conn.enabled) {
      throw new Error(`MCP connection "${conn.name}" is disabled.`)
    }
    if (conn.transport !== 'http' || !conn.url) {
      throw new Error(`MCP connection "${conn.name}" does not have an HTTP endpoint configured.`)
    }

    const res = await this.postJsonRpc(conn.url, conn.headers, {
      jsonrpc: '2.0',
      id: Date.now(),
      method: 'tools/call',
      params: { name: toolName, arguments: args }
    })

    if (!res.ok) {
      throw new Error(`MCP "${conn.name}" HTTP ${res.status}: ${res.rawText.slice(0, 200)}`)
    }
    if (res.rpc?.error) {
      throw new Error(`MCP "${conn.name}" error ${res.rpc.error.code}: ${res.rpc.error.message}`)
    }
    if (res.rpc && 'result' in res.rpc) {
      return res.rpc.result
    }
    return res.rawText
  }

  async startServer(preferredPort?: number): Promise<McpHubServerStatus> {
    const targetPort = preferredPort ?? this.serverPort
    if (this.serverRunning && this.server && (preferredPort === undefined || preferredPort === this.serverPort)) {
      return this.getServerStatus()
    }

    if (this.server) {
      await this.stopServer()
    }

    const server = http.createServer((req, res) => {
      void this.handleHttpRequest(req, res)
    })

    const boundPort = await this.listenWithFallback(server, targetPort)
    this.server = server
    this.serverPort = boundPort
    this.serverRunning = true
    this.emitChanged()
    return this.getServerStatus()
  }

  private listenWithFallback(server: http.Server, startPort: number): Promise<number> {
    return new Promise((resolve, reject) => {
      let attempt = 0
      const maxAttempts = startPort === 0 ? 1 : 20

      const tryListen = (port: number): void => {
        const onError = (err: NodeJS.ErrnoException): void => {
          server.off('listening', onListening)
          if (err.code === 'EADDRINUSE' && attempt < maxAttempts - 1) {
            attempt++
            tryListen(port + 1)
          } else {
            reject(err)
          }
        }
        const onListening = (): void => {
          server.off('error', onError)
          const addr = server.address()
          if (addr && typeof addr !== 'string') {
            resolve(addr.port)
          } else {
            resolve(port)
          }
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(port, '127.0.0.1')
      }

      tryListen(startPort)
    })
  }

  async stopServer(): Promise<void> {
    const srv = this.server
    this.server = null
    this.serverRunning = false
    if (srv) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve())
      })
    }
    this.emitChanged()
  }

  async toggleServer(enabled: boolean, port?: number): Promise<McpHubServerStatus> {
    if (enabled) {
      return this.startServer(port)
    }
    await this.stopServer()
    return this.getServerStatus()
  }

  async shutdown(): Promise<void> {
    const srv = this.server
    this.server = null
    this.serverRunning = false
    if (srv) {
      await new Promise<void>((resolve) => {
        srv.close(() => resolve())
      })
    }
  }

  private async handleHttpRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): Promise<void> {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, mcp-session-id')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    const urlPath = (req.url || '/').split('?')[0]

    if (req.method === 'GET' && urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          ok: true,
          name: 'murmur-mcp-hub',
          version: '2.0.0',
          port: this.serverPort,
          tools: this.tools.size
        })
      )
      return
    }

    if (req.method === 'POST' && urlPath === '/mcp') {
      const body = await this.readBody(req)
      let rpc: JsonRpcRequest
      try {
        rpc = JSON.parse(body) as JsonRpcRequest
      } catch {
        this.sendJsonRpc(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON' }
        })
        return
      }

      const id = rpc.id ?? null
      const method = rpc.method

      if (method === 'initialize') {
        this.sendJsonRpc(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'murmur-mcp-hub', version: '2.0.0' }
          }
        })
        return
      }

      if (method === 'notifications/initialized' || method === 'ping') {
        this.sendJsonRpc(res, 200, { jsonrpc: '2.0', id, result: {} })
        return
      }

      if (method === 'tools/list') {
        const list = Array.from(this.tools.values()).map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: {
            type: 'object',
            properties: {},
            additionalProperties: true
          }
        }))
        this.sendJsonRpc(res, 200, {
          jsonrpc: '2.0',
          id,
          result: { tools: list }
        })
        return
      }

      if (method === 'tools/call') {
        const params = (rpc.params || {}) as { name?: string; arguments?: Record<string, unknown> }
        const toolName = params.name
        if (!toolName || !this.tools.has(toolName)) {
          this.sendJsonRpc(res, 200, {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${String(toolName)}` }
          })
          return
        }

        const tool = this.tools.get(toolName)!
        try {
          const output = await tool.handler(params.arguments || {})
          const text = typeof output === 'string' ? output : JSON.stringify(output, null, 2)
          this.sendJsonRpc(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text }],
              ...(output && typeof output === 'object' ? { structuredContent: output } : {})
            }
          })
        } catch (err) {
          this.sendJsonRpc(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: err instanceof Error ? err.message : String(err)
                }
              ]
            }
          })
        }
        return
      }

      this.sendJsonRpc(res, 200, {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${String(method)}` }
      })
      return
    }

    res.writeHead(404, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Not found' }))
  }

  private readBody(req: http.IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', reject)
    })
  }

  private sendJsonRpc(res: http.ServerResponse, status: number, payload: JsonRpcResponse): void {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(payload))
  }
}
