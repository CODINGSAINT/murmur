import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseMascotRequest } from '../src/shared/mascot'
import { customizeMascot, MAX_MASCOT_GIF_BYTES, readMascotGif } from '../src/main/mascot'
import { MurmurStore } from '../src/main/store'

const folders: string[] = []
const gifBytes = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
function fixture(): { store: MurmurStore; gif: string; dir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-mascot-'))
  folders.push(dir)
  const gif = path.join(dir, 'my companion.gif')
  fs.writeFileSync(gif, gifBytes)
  return { store: new MurmurStore(path.join(dir, 'data')), gif, dir }
}
afterEach(() => {
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true })
})

describe('explicit mascot requests', () => {
  it.each([
    ['Murmur, use Pip as my mascot', 'pip'],
    ['Murmur, switch to Fold', 'fold'],
    ['Please change my mascot to Muri.', 'muri'],
    ['Can you switch my companion to Fold?', 'fold'],
    ['/mascot pip', 'pip'],
    ['restore my mascot to default', 'muri']
  ])('recognizes %s', (request, mascot) => {
    expect(parseMascotRequest(request)).toEqual({ kind: 'select', mascot })
  })
  it.each([
    'Use pip to install dependencies',
    'Write a function to change my mascot to Pip',
    'Explain why I should switch to Fold',
    'Here is a note: Murmur, use Pip as my mascot',
    '"Murmur, use Pip as my mascot"',
    'Murmur, switch to Pip\nthen publish the video',
    'What is a GIF?',
    'use pip'
  ])('leaves regular conversation alone: %s', (request) => {
    expect(parseMascotRequest(request)).toBeNull()
  })
  it('accepts picker requests and quoted local GIF paths with spaces', () => {
    expect(parseMascotRequest('Murmur, use my own GIF as my mascot')).toEqual({
      kind: 'gif',
      filePath: undefined
    })
    expect(parseMascotRequest('/mascot gif from "C:\\Art\\my friend.gif"')).toEqual({
      kind: 'gif',
      filePath: 'C:\\Art\\my friend.gif'
    })
    expect(parseMascotRequest('Murmur, customize my mascot')).toEqual({ kind: 'help' })
  })
})

describe('mascot storage and GIF import', () => {
  it('defaults existing installations to Muri without losing their settings or crew', () => {
    const { store, dir } = fixture()
    store.updateSettings({ theme: 'light', defaultWorkspace: dir })
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'data/settings.json'), 'utf8'))
    delete saved.mascot
    fs.writeFileSync(path.join(dir, 'data/settings.json'), JSON.stringify(saved))
    const reloaded = new MurmurStore(path.join(dir, 'data'))
    expect(reloaded.getSettings()).toMatchObject({
      mascot: 'muri',
      theme: 'light',
      defaultWorkspace: dir
    })
  })
  it('saves preset changes across restarts without opening a file picker', async () => {
    const { store, dir } = fixture()
    const pick = vi.fn()
    const result = await customizeMascot('Murmur, switch to Pip', store, pick)
    expect(result.settings?.mascot).toBe('pip')
    expect(new MurmurStore(path.join(dir, 'data')).getSettings().mascot).toBe('pip')
    expect(pick).not.toHaveBeenCalled()
  })
  it('embeds local GIF bytes so deleting the source does not break the saved look', async () => {
    const { store, gif, dir } = fixture()
    const reply = await customizeMascot(
      'Murmur, use my own GIF as my mascot',
      store,
      async () => gif
    )
    fs.unlinkSync(gif)
    expect(reply.settings?.mascot).toBe('custom')
    expect(new MurmurStore(path.join(dir, 'data')).getSettings().mascotGif).toBe(
      `data:image/gif;base64,${gifBytes.toString('base64')}`
    )
  })
  it('keeps the current look on cancellation or invalid input', async () => {
    const { store, gif } = fixture()
    store.updateSettings({ mascot: 'fold' })
    const canceled = await customizeMascot('/mascot gif', store, async () => null)
    expect(canceled.message).toContain('No GIF selected')
    fs.writeFileSync(gif, 'not a gif')
    const rejected = await customizeMascot('/mascot gif', store, async () => gif)
    expect(rejected.handled).toBe(true)
    expect(rejected.settings).toBeUndefined()
    expect(store.getSettings().mascot).toBe('fold')
  })
  it('rejects remote paths, spoofed formats, oversized files and large canvases', () => {
    const { gif } = fixture()
    expect(() => readMascotGif('https://example.com/avatar.gif')).toThrow()
    expect(() => readMascotGif('relative.gif')).toThrow()
    fs.writeFileSync(gif, Buffer.alloc(50, 65))
    expect(() => readMascotGif(gif)).toThrow('valid GIF')
    fs.writeFileSync(gif, Buffer.alloc(MAX_MASCOT_GIF_BYTES + 1))
    expect(() => readMascotGif(gif)).toThrow('5 MB')
    const wide = Buffer.from(gifBytes)
    wide.writeUInt16LE(4096, 6)
    fs.writeFileSync(gif, wide)
    expect(() => readMascotGif(gif)).toThrow('2048')
  })
  it('does not change settings for unrelated chat', async () => {
    const { store } = fixture()
    const pick = vi.fn()
    expect(await customizeMascot('Use pip to install dependencies', store, pick)).toEqual({
      handled: false
    })
    expect(store.getSettings().mascot).toBe('muri')
    expect(pick).not.toHaveBeenCalled()
  })
})
