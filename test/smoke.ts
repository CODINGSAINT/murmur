import fs from 'fs'
import os from 'os'
import path from 'path'
import type { MurmurEvent } from '../src/shared/types'
import { MurmurOrchestrator } from '../src/main/engine'
import { RuntimeRegistry } from '../src/main/runtimes'
import { MurmurStore } from '../src/main/store'

async function main(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-smoke-'))
  console.log(`[smoke] Using temp dir: ${tmpDir}`)

  try {
    const store = new MurmurStore(path.join(tmpDir, 'data'))
    const runtimes = new RuntimeRegistry(tmpDir)
    const detected = await runtimes.scan()

    console.log('[smoke] Detected runtimes:')
    for (const r of detected) {
      console.log(
        `  - ${r.id}: ${r.status.detected ? `YES (${r.status.executablePath}${r.status.version ? ` | ${r.status.version}` : ''})` : 'no'}`
      )
    }

    // Prefer antigravity (agy) or codex
    const targetRuntime =
      detected.find((r) => r.id === 'antigravity' && r.status.detected) ??
      detected.find((r) => r.id === 'codex' && r.status.detected)

    if (!targetRuntime) {
      throw new Error('Neither antigravity (agy) nor codex was detected on this machine.')
    }

    console.log(`[smoke] Selected runtime: ${targetRuntime.id} (${targetRuntime.status.executablePath})`)

    const streamedDeltas: string[] = []
    const events: MurmurEvent[] = []

    const orchestrator = new MurmurOrchestrator({
      store,
      runtimes,
      emit: (ev) => {
        events.push(ev)
        if (ev.type === 'message.delta' && ev.text) {
          streamedDeltas.push(ev.text)
        }
      }
    })

    const agent = store.createAgent({
      name: 'SmokeAgent',
      handle: 'smoke',
      avatar: '✦',
      color: targetRuntime.color,
      runtimeId: targetRuntime.id,
      permission: targetRuntime.defaultPermission,
      workspace: tmpDir
    })

    const conv = store.createConversation({
      title: 'Smoke Test',
      kind: 'direct',
      agentIds: [agent.id],
      strategy: 'mention',
      workspace: tmpDir
    })

    console.log('[smoke] Sending prompt: "Reply with exactly: MURMUR_OK"')
    const { agentMessages } = await orchestrator.sendMessage({
      conversationId: conv.id,
      text: 'Reply with exactly: MURMUR_OK'
    })

    if (agentMessages.length !== 1) {
      throw new Error(`Expected 1 agent message, got ${agentMessages.length}`)
    }

    const finalMsg = await orchestrator.waitForMessage(agentMessages[0].id)
    orchestrator.dispose()
    store.flushAll()

    console.log(`[smoke] Final status: ${finalMsg?.status}`)
    console.log(`[smoke] Streamed delta chunks: ${streamedDeltas.length}`)
    console.log(`[smoke] Final text: ${JSON.stringify(finalMsg?.text?.trim())}`)
    if (finalMsg?.usage) {
      console.log(`[smoke] Usage: ${JSON.stringify(finalMsg.usage)}`)
    }
    if (finalMsg?.error) {
      console.log(`[smoke] Error: ${JSON.stringify(finalMsg.error)}`)
    }

    if (!finalMsg || finalMsg.status !== 'done') {
      throw new Error(`Smoke test failed: expected status 'done', got '${finalMsg?.status}'`)
    }
    if (streamedDeltas.length === 0) {
      throw new Error('Smoke test failed: no streamed text delta events were emitted')
    }
    if (!finalMsg.text.includes('MURMUR_OK')) {
      throw new Error(`Smoke test failed: expected 'MURMUR_OK' in response, got: ${finalMsg.text}`)
    }

    console.log('[smoke] PASS ✓')
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {
      // Ignore transient Windows handle lock on temp cwd
    }
  }
}

main().catch((err) => {
  console.error('[smoke] FAIL:', err)
  process.exit(1)
})
