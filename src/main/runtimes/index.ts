import type { RuntimeDefinition, RuntimeInfo } from '../../shared/types'
import { BUILTIN_RUNTIMES } from './builtin'
import { loadCustomRuntimes, removeCustomRuntime, upsertCustomRuntime } from './custom'
import { detectAllRuntimes } from './resolver'

export * from './builtin'
export * from './custom'
export * from './resolver'

export class RuntimeRegistry {
  private cached: RuntimeInfo[] = []

  constructor(private readonly userDataDir: string) {}

  getDefinitions(): RuntimeDefinition[] {
    const custom = loadCustomRuntimes(this.userDataDir)
    const map = new Map<string, RuntimeDefinition>()
    for (const def of BUILTIN_RUNTIMES) {
      map.set(def.id, def)
    }
    for (const def of custom) {
      map.set(def.id, def)
    }
    return Array.from(map.values())
  }

  async scan(): Promise<RuntimeInfo[]> {
    const defs = this.getDefinitions()
    this.cached = await detectAllRuntimes(defs)
    return this.cached
  }

  list(): RuntimeInfo[] {
    return this.cached
  }

  getById(id: string): RuntimeInfo | undefined {
    return this.cached.find((r) => r.id === id)
  }

  async saveCustom(def: RuntimeDefinition): Promise<RuntimeInfo[]> {
    upsertCustomRuntime(this.userDataDir, def)
    return this.scan()
  }

  async deleteCustom(id: string): Promise<RuntimeInfo[]> {
    removeCustomRuntime(this.userDataDir, id)
    return this.scan()
  }
}
