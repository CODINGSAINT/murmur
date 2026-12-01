import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { MobileRemoteServer, parseDeviceName } from '../src/main/remote/server'
import { encodeVoiceWav } from '../src/shared/voice'
import type { Agent, Conversation, Message, MurmurEvent } from '../src/shared/types'

const tempDirs: string[] = []
const servers: MobileRemoteServer[] = []

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-remote-test-'))
  tempDirs.push(dir)
  return dir
}

function createServer(opts: { useHttps?: boolean } = {}): {
  server: MobileRemoteServer
  events: MurmurEvent[]
  sentMessages: { conversationId: string; text: string }[]
} {
  const events: MurmurEvent[] = []
  const sentMessages: { conversationId: string; text: string }[] = []

  const agent: Agent = {
    id: 'ag_1',
    name: 'Claude',
    handle: 'claude',
    avatar: 'C',
    runtimeId: 'claude',
    color: '#D97757',
    tagline: 'Architect',
    createdAt: 1,
    updatedAt: 1
  }
  const conv: Conversation = {
    id: 'conv_1',
    kind: 'direct',
    title: 'Claude',
    agentIds: ['ag_1'],
    strategy: 'mention',
    unread: 0,
    createdAt: 1,
    updatedAt: 1
  }
  const messages: Message[] = [
    {
      id: 'msg_1',
      conversationId: 'conv_1',
      role: 'agent',
      agentId: 'ag_1',
      text: 'Hello from desktop!',
      tools: [],
      status: 'done',
      createdAt: 2
    }
  ]

  const server = new MobileRemoteServer({
    userDataDir: makeTempDir(),
    hostOverride: '127.0.0.1',
    preferredPort: 0,
    useHttps: opts.useHttps ?? false,
    listAgents: () => [agent],
    listConversations: () => [conv],
    listMessages: (id) => (id === 'conv_1' ? messages : []),
    getPresence: () => ({ ag_1: 'idle' }),
    getSettings: () => ({
      defaultWorkspace: '.',
      contextMessages: 20,
      timeoutMinutes: 10,
      theme: 'dark',
      flockIntensity: 0,
      sendOnEnter: true,
      onboarded: true,
      chatVoiceId: 'voice_1',
      chatReadReplies: false
    }),
    sendMessage: async (input) => {
      sentMessages.push({ conversationId: input.conversationId, text: input.text })
      const userMessage: Message = {
        id: 'msg_u',
        conversationId: input.conversationId,
        role: 'user',
        text: input.text,
        tools: [],
        status: 'done',
        createdAt: Date.now()
      }
      messages.push(userMessage)
      return { userMessage, agentMessages: [] }
    },
    cancelRun: async () => {},
    transcribeVoice: async (wav) => {
      expect(wav.byteLength).toBeGreaterThan(44)
      return { text: 'hello from mobile mic', language: 'en-US' }
    },
    speakReply: async (messageId) => ({
      audio: `data:audio/wav;base64,UklGRg==#${messageId}`,
      voiceName: 'Local Trained Voice'
    }),
    emit: (ev) => events.push(ev)
  })
  servers.push(server)
  return { server, events, sentMessages }
}

afterEach(async () => {
  while (servers.length > 0) {
    await servers.pop()?.stop()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('MobileRemoteServer (Direct LAN + QR Approval)', () => {
  it('parses friendly mobile device names from User-Agent', () => {
    expect(
      parseDeviceName(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      )
    ).toBe('iPhone · Safari')
    expect(
      parseDeviceName(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36'
      )
    ).toBe('Android · Chrome')
  })

  it('enforces QR token + desktop Approve/Deny before allowing chat, voice, and talkover', async () => {
    const { server, sentMessages } = createServer({ useHttps: false })
    const status = await server.start()

    expect(status.running).toBe(true)
    expect(status.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(status.pairingCode).toMatch(/^\d{4}$/)

    const baseUrl = `http://127.0.0.1:${status.port}`
    const pairToken = new URL(status.url).searchParams.get('pair')
    expect(pairToken).toBeTruthy()

    // 1. Unauthenticated bootstrap is rejected
    const unauth = await fetch(`${baseUrl}/api/bootstrap`)
    expect(unauth.status).toBe(401)

    // 2. Wrong QR token is rejected
    const badPair = await fetch(`${baseUrl}/api/pair/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairToken: 'wrong-token' })
    })
    expect(badPair.status).toBe(403)

    // 3. Valid QR scan creates a pending request awaiting desktop approval
    const pairRes = await fetch(`${baseUrl}/api/pair/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/125.0.0.0 Mobile'
      },
      body: JSON.stringify({ pairToken })
    })
    expect(pairRes.status).toBe(200)
    const pairData = (await pairRes.json()) as { requestId: string; code: string; status: string }
    expect(pairData.status).toBe('pending')
    expect(pairData.code).toBe(status.pairingCode)
    expect(server.getStatus().pendingRequests).toHaveLength(1)

    // 4. Desktop clicks Approve → phone receives sessionToken & QR rotates
    const afterApprove = await server.approveRequest(pairData.requestId)
    expect(afterApprove.pendingRequests).toHaveLength(0)
    expect(afterApprove.devices).toHaveLength(1)
    expect(new URL(afterApprove.url).searchParams.get('pair')).not.toBe(pairToken)

    const pollRes = await fetch(
      `${baseUrl}/api/pair/status?requestId=${encodeURIComponent(pairData.requestId)}`
    )
    const pollData = (await pollRes.json()) as {
      status: string
      sessionToken: string
      deviceId: string
    }
    expect(pollData.status).toBe('approved')
    expect(pollData.sessionToken).toBeTruthy()

    const authHeaders = { Authorization: `Bearer ${pollData.sessionToken}` }

    // 5. Authenticated mobile can bootstrap, send text, transcribe voice, and play talkover
    const bootRes = await fetch(`${baseUrl}/api/bootstrap`, { headers: authHeaders })
    expect(bootRes.status).toBe(200)
    const boot = (await bootRes.json()) as { conversations: Conversation[]; agents: Agent[] }
    expect(boot.conversations).toHaveLength(1)
    expect(boot.agents).toHaveLength(1)

    const sendRes = await fetch(`${baseUrl}/api/conversations/conv_1/messages`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Ship it from mobile!' })
    })
    expect(sendRes.status).toBe(200)
    expect(sentMessages).toEqual([{ conversationId: 'conv_1', text: 'Ship it from mobile!' }])

    const wav = encodeVoiceWav(new Float32Array(1600), 16000)
    const voiceRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(wav)
    })
    expect(voiceRes.status).toBe(200)
    expect(await voiceRes.json()).toEqual({ text: 'hello from mobile mic', language: 'en-US' })

    const speakRes = await fetch(`${baseUrl}/api/voice/speak/msg_1`, {
      method: 'POST',
      headers: authHeaders
    })
    expect(speakRes.status).toBe(200)
    const spoken = (await speakRes.json()) as { audio: string; voiceName: string }
    expect(spoken.voiceName).toBe('Local Trained Voice')

    // 6. Desktop disconnects phone → token immediately revoked
    server.disconnectDevice(pollData.deviceId)
    const revokedRes = await fetch(`${baseUrl}/api/bootstrap`, { headers: authHeaders })
    expect(revokedRes.status).toBe(401)
  })

  it('denies pairing cleanly when desktop clicks Deny', async () => {
    const { server } = createServer({ useHttps: false })
    const status = await server.start()
    const baseUrl = `http://127.0.0.1:${status.port}`
    const pairToken = new URL(status.url).searchParams.get('pair')

    const pairRes = await fetch(`${baseUrl}/api/pair/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pairToken })
    })
    const { requestId } = (await pairRes.json()) as { requestId: string }

    server.denyRequest(requestId)
    expect(server.getStatus().pendingRequests).toHaveLength(0)
    expect(server.getStatus().devices).toHaveLength(0)

    const pollRes = await fetch(
      `${baseUrl}/api/pair/status?requestId=${encodeURIComponent(requestId)}`
    )
    expect(await pollRes.json()).toEqual({ status: 'denied' })
  })

  it('starts with a local self-signed HTTPS certificate for mobile mic access', async () => {
    const { server } = createServer({ useHttps: true })
    const status = await server.start()
    expect(status.running).toBe(true)
    expect(status.protocol).toBe('https')
    expect(status.url.startsWith('https://127.0.0.1:')).toBe(true)
  })
})
