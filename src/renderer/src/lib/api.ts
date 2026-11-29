import type { MurmurApi } from '../../../shared/ipc'

let resolvedApi: MurmurApi | null = null
let loadingPromise: Promise<MurmurApi> | null = null
let mockFlag = false

export function isMockApi(): boolean {
  return mockFlag
}

export async function getApi(): Promise<MurmurApi> {
  if (resolvedApi) return resolvedApi
  if (typeof window !== 'undefined' && window.murmur) {
    resolvedApi = window.murmur
    mockFlag = false
    return resolvedApi
  }
  if (!loadingPromise) {
    loadingPromise = import('./mockApi').then((mod) => {
      resolvedApi = mod.createMockApi()
      mockFlag = true
      return resolvedApi
    })
  }
  return loadingPromise
}
