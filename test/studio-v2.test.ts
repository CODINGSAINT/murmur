import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import type { MurmurEvent, ProductionScript } from '../src/shared/types'
import { McpHubService } from '../src/main/mcp/hub'
import {
  NarrationService,
  applyPronunciations,
  expandIndianRupees,
  parsePodcastScript
} from '../src/main/studio/narration/service'
import { PostPilotService } from '../src/main/studio/postpilot/service'
import { ProductionDeskService, generateSrt } from '../src/main/studio/production/service'

const tempDirs: string[] = []
const hubs: McpHubService[] = []
const postPilots: PostPilotService[] = []

function makeTempDir(prefix = 'murmur-v2-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  while (postPilots.length > 0) {
    postPilots.pop()!.shutdown()
  }
  while (hubs.length > 0) {
    await hubs.pop()!.shutdown()
  }
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('McpHubService', () => {
  it('seeds aiawaaz and canva presets and serves JSON-RPC tools/list and tools/call', async () => {
    const dataDir = makeTempDir('murmur-mcp-')
    const events: MurmurEvent[] = []
    const hub = new McpHubService({ dataDir, defaultPort: 0, emit: (e) => events.push(e) })
    hubs.push(hub)

    const initial = hub.getState()
    expect(initial.connections.map((c) => c.id)).toEqual(['aiawaaz', 'canva'])
    expect(fs.existsSync(path.join(dataDir, 'mcp-connections.json'))).toBe(true)

    hub.registerTool('echo_tool', 'Echoes input text', (args) => ({
      echoed: String(args.text || '')
    }))

    const status = await hub.startServer(0)
    expect(status.running).toBe(true)
    expect(status.port).toBeGreaterThan(0)

    // GET /health
    const healthRes = await fetch(`http://127.0.0.1:${status.port}/health`)
    expect(healthRes.status).toBe(200)
    const healthJson = (await healthRes.json()) as { ok: boolean; tools: number }
    expect(healthJson.ok).toBe(true)
    expect(healthJson.tools).toBe(1)

    // POST /mcp tools/list
    const listRes = await fetch(status.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} })
    })
    const listBody = (await listRes.json()) as {
      result: { tools: Array<{ name: string; description: string }> }
    }
    expect(listBody.result.tools.map((t) => t.name)).toContain('echo_tool')

    // POST /mcp tools/call
    const callRes = await fetch(status.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'echo_tool', arguments: { text: 'hello murmur' } }
      })
    })
    const callBody = (await callRes.json()) as {
      result: { structuredContent: { echoed: string } }
    }
    expect(callBody.result.structuredContent).toEqual({ echoed: 'hello murmur' })

    // Outbound testConnection + callTool against the embedded MCP server
    const saved = hub.saveConnection({
      id: 'self-loop',
      name: 'Self Loop',
      icon: '🔁',
      color: '#3b82f6',
      transport: 'http',
      url: status.endpoint,
      enabled: true
    })
    const tested = await hub.testConnection(saved.id)
    expect(tested.status).toBe('connected')
    expect(tested.tools.map((t) => t.name)).toContain('echo_tool')

    const toolRes = (await hub.callTool('self-loop', 'echo_tool', {
      text: 'roundtrip'
    })) as { structuredContent: { echoed: string } }
    expect(toolRes.structuredContent.echoed).toBe('roundtrip')
    expect(events.some((e) => e.type === 'mcp.changed')).toBe(true)
  })
})

describe('PostPilotService', () => {
  it('manages profiles, masks credentials, blocks duplicate SHA-256 videos, and marks published', () => {
    const baseDir = makeTempDir('murmur-pp-')
    const pp = new PostPilotService({ baseDir, schedulerIntervalMs: 0 })
    postPilots.push(pp)

    const st0 = pp.getState()
    expect(st0.profiles).toHaveLength(1)
    expect(st0.profiles[0].id).toBe('default')
    expect(() => pp.deleteProfile('default')).toThrow(/Cannot delete/i)

    // Create profile and account with secret credentials
    const st1 = pp.saveProfile({ id: 'brand-a', name: 'Brand A', color: '#f59e0b' })
    expect(st1.profiles).toHaveLength(2)

    const st2 = pp.saveAccount({
      id: 'yt-1',
      profileId: 'brand-a',
      platform: 'youtube',
      handle: '@modelwire',
      displayName: 'The Model Wire',
      credentials: { apiKey: 'super-secret-token' }
    })
    expect(st2.accounts[0].credentials?.apiKey).toBe('••••')

    pp.saveAccount({
      id: 'ig-1',
      profileId: 'brand-a',
      platform: 'instagram',
      handle: '@modelwire.ig',
      displayName: 'Model Wire IG'
    })

    // Create a fake video file to hash
    const videoFile = path.join(baseDir, 'clip.mp4')
    fs.writeFileSync(videoFile, Buffer.from('fake-mp4-binary-payload-12345'))

    const post = pp.schedulePost({
      profileId: 'brand-a',
      title: 'Episode 1',
      caption: 'Watch this!',
      videoPath: videoFile,
      publishAt: Date.now() + 60_000,
      targets: [{ accountId: 'yt-1', platform: 'youtube' }]
    })
    expect(post.videoHash).toBeTruthy()
    expect(post.targets[0].status).toBe('scheduled')

    // Mark published -> records SHA-256 hash in published-memory.json
    const afterPub = pp.postAction(post.id, 'mark-published')
    expect(afterPub.publishedHashes).toBe(1)
    expect(afterPub.posts[0].targets[0].status).toBe('published')

    // Re-scheduling the same video to the SAME account is blocked
    expect(() =>
      pp.schedulePost({
        profileId: 'brand-a',
        title: 'Episode 1 Duplicate',
        caption: 'Oops',
        videoPath: videoFile,
        publishAt: Date.now() + 120_000,
        targets: [{ accountId: 'yt-1', platform: 'youtube' }]
      })
    ).toThrow(/Duplicate video blocked/i)

    // Scheduling the same video to a DIFFERENT account succeeds
    const crossPost = pp.schedulePost({
      profileId: 'brand-a',
      title: 'Episode 1 IG',
      caption: 'Crosspost',
      videoPath: videoFile,
      publishAt: Date.now() - 1_000,
      targets: [{ accountId: 'ig-1', platform: 'instagram' }]
    })
    expect(crossPost.id).toBeTruthy()

    // Background due-post processor transitions due target
    const transitioned = pp.processDuePosts()
    expect(transitioned).toBe(1)
    expect(pp.getState().publishedHashes).toBe(2)
  })
})

describe('ProductionDeskService', () => {
  it('seeds channels, supports channel CRUD, generates valid SRT, and runs scripts cleanly', async () => {
    const baseDir = makeTempDir('murmur-prod-')
    const desk = new ProductionDeskService({ baseDir })

    const init = desk.getState()
    expect(init.channels.map((c) => c.name)).toEqual(['The Model Wire', 'Midnight Incidents'])

    // Channel CRUD
    desk.saveChannel({
      id: 'custom-ch',
      name: 'Custom Channel',
      preset: 'broadcast-16x9',
      autoSchedule: false,
      defaultVoice: 'Devika'
    })
    expect(desk.getState().channels).toHaveLength(3)
    desk.deleteChannel('custom-ch')
    expect(desk.getState().channels).toHaveLength(2)

    // SRT generation
    const srt = generateSrt([
      {
        id: 's1',
        say: 'Redis crashed at midnight in production.',
        headline: 'Redis Outage',
        visual: 'Dark server room'
      },
      {
        id: 's2',
        say: 'Here is how we fixed it in ten minutes.',
        headline: 'The Fix',
        visual: 'Terminal dashboard'
      }
    ])
    expect(srt).toContain('1\n00:00:00,000 --> ')
    expect(srt).toContain('Redis crashed at midnight in production.')
    expect(srt).toContain('2\n00:00:')

    // Submit script and verify job creation
    const script: ProductionScript = {
      id: 'ep-001',
      channelId: 'the-model-wire',
      title: 'GPU Shortage Explained',
      preset: 'broadcast-16x9',
      character: {
        name: 'Nikhil',
        description: 'Tech anchor',
        voice: 'Nikhil'
      },
      scenes: [
        {
          id: 'sc1',
          say: 'Welcome to The Model Wire.',
          headline: 'GPU Shortage',
          visual: 'Rack of GPUs'
        }
      ]
    }

    const job = desk.submitScript(script)
    expect(job.status).toBe('queued')
    expect(job.steps.script).toBe('done')

    // Folder scanning ingests new scripts and skips existing IDs
    const watchDir = makeTempDir('murmur-watch-')
    fs.writeFileSync(
      path.join(watchDir, 'ep-002.json'),
      JSON.stringify({ ...script, id: 'ep-002', title: 'Scanned Episode' }),
      'utf8'
    )
    desk.saveChannel({
      ...desk.getState().channels[0],
      scriptDir: watchDir
    })
    const scanned = desk.scanFolders()
    expect(scanned.jobs.some((j) => j.scriptId === 'ep-002')).toBe(true)
  })
})

describe('NarrationService', () => {
  it('applies pronunciation rules, expands Indian rupees, and parses podcast scripts', async () => {
    const baseDir = makeTempDir('murmur-nar-')
    const nar = new NarrationService({ baseDir })

    const state = nar.getState()
    expect(state.voices.map((v) => v.name)).toEqual(['Nikhil', 'Ryan', 'Devika', 'Rohan'])
    expect(state.pronunciations.some((p) => p.term === 'Redis')).toBe(true)

    // Pronunciation replacement (case-insensitive word boundaries)
    const pronounced = applyPronunciations(
      'We deployed Redis on Kubernetes, not RedisCluster.',
      state.pronunciations
    )
    expect(pronounced).toBe('We deployed red-iss on koo-ber-net-ees, not RedisCluster.')

    // Indian rupee expansion
    expect(expandIndianRupees('The course costs Rs 18,999 today.')).toBe(
      'The course costs eighteen thousand nine hundred ninety nine rupees today.'
    )
    expect(expandIndianRupees('Target revenue is ₹1,25,000 per month.')).toBe(
      'Target revenue is one lakh twenty five thousand rupees per month.'
    )

    // Podcast speaker parser
    const segments = parsePodcastScript(
      'Nikhil: Welcome back everyone!\nDevika: Today we break down Redis.\nAnd why it matters.'
    )
    expect(segments).toEqual([
      { speaker: 'Nikhil', text: 'Welcome back everyone!' },
      { speaker: 'Devika', text: 'Today we break down Redis. And why it matters.' }
    ])

    // Without AI Awaaz connected, generate returns a clean actionable error
    const job = await nar.generate({
      title: 'Test Clip',
      script: 'Redis costs ₹500',
      format: 'reels',
      engine: 'aiawaaz',
      voiceId: 'nikhil',
      expression: 0.6,
      pauseMs: 250
    })
    expect(job.status).toBe('error')
    expect(job.error).toMatch(/MCP Hub/i)
    expect(job.script).toBe('red-iss costs five hundred rupees')
  })
})
