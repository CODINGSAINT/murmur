import type { MurmurApi } from '../shared/ipc'

declare global {
  interface Window {
    murmur: MurmurApi
  }
}

export {}
