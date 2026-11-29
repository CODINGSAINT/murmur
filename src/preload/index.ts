import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, EVENT_CHANNEL, channelFor, type MurmurApi } from '../shared/ipc'
import type { MurmurEvent } from '../shared/types'

const api = Object.fromEntries(
  API_METHODS.map((method) => [method, (...args: unknown[]) => ipcRenderer.invoke(channelFor(method), ...args)])
) as unknown as MurmurApi

api.onEvent = (listener: (event: MurmurEvent) => void) => {
  const handler = (_: Electron.IpcRendererEvent, event: MurmurEvent): void => listener(event)
  ipcRenderer.on(EVENT_CHANNEL, handler)
  return () => ipcRenderer.removeListener(EVENT_CHANNEL, handler)
}

contextBridge.exposeInMainWorld('murmur', api)
