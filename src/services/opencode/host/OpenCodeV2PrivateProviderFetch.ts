import { executionAssert, executionRecord } from '../execution/OpenCodeV2ExecutionContracts.js'
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import path from 'node:path'
import type { BigIntStats } from 'node:fs'
import { assertOpenCodeV2PrivateAuthority } from './OpenCodeV2PrivateAuthority.js'
import { readOpenCodeV2SelectedAuth } from './OpenCodeV2ExecutionOAuth.js'
import type { SelectedExecutionProfile } from './OpenCodeV2ExecutionBinding.js'

type NativeFetch = typeof globalThis.fetch
type FinalFence = Readonly<{ check(): void; dispose(): void }>
type FenceOptions = Readonly<{
  baseURL: string
  key: string
  verify: (signal: AbortSignal) => Promise<void | FinalFence>
  signal: AbortSignal
}>

/** Process-local provider fence. Neither the key nor an input URL is logged or
 * serialized. A redirect cannot transfer the selected credential elsewhere. */
export function createOpenCodeV2PrivateProviderFetch(options: FenceOptions, original: NativeFetch): NativeFetch {
  const target = new URL(options.baseURL)
  executionAssert((target.protocol === 'http:' || target.protocol === 'https:') && !target.username && !target.password &&
    !target.search && !target.hash && options.key.length > 0, 'execution_selected_auth_unbound')
  const prefix = target.pathname.replace(/\/+$/, '')
  const wrapped = async (input: Parameters<NativeFetch>[0], init?: Parameters<NativeFetch>[1]): Promise<Response> => {
    const source = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input)
    const url = new URL(source)
    const selected = url.origin === target.origin && (!prefix || url.pathname === prefix || url.pathname.startsWith(prefix + '/'))
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    // The selected OpenAI-compatible adapter uses Bearer auth. Never permit the
    // captured credential to travel to a different origin or provider path.
    const carriesKey = ['authorization', 'x-api-key', 'api-key'].some(name => {
      const value = headers.get(name)
      return value === options.key || typeof value === 'string' && value.slice(0, 7).toLowerCase() === 'bearer ' &&
        value.slice(7) === options.key
    }) || [...url.searchParams.values()].some(value => value === options.key)
    executionAssert(selected || !carriesKey, 'execution_selected_auth_changed')
    if (!selected) return original(input, init)
    const requestSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
    const lifetime = AbortSignal.any([options.signal, ...(requestSignal ? [requestSignal] : [])])
    const verification = AbortSignal.any([lifetime, AbortSignal.timeout(30000)])
    const finalFence = await options.verify(verification)
    try {
      verification.throwIfAborted()
      if (finalFence) finalFence.check()
      // The source check and native invocation have no intervening async work.
      return original(input, { ...init, redirect: 'error', signal: lifetime })
    } finally { if (finalFence) finalFence.dispose() }
  }
  return Object.assign(wrapped, { preconnect: original.preconnect }) as NativeFetch
}

type PrivateProviderSnapshot = object
const privateProviderSnapshots = new WeakMap<PrivateProviderSnapshot, { metadata: string; contents: Buffer[] }>()
/** A slow secret-bound verification is bracketed by two synchronous private
 * observations. Short-lived byte buffers are never serialized or hashed. */
export function snapshotOpenCodeV2PrivateProviderMetadata(profile: SelectedExecutionProfile): PrivateProviderSnapshot {
  const source = profile.privateAuth?.source
  executionAssert(source && source.reference.startsWith('{file:') && source.reference.endsWith('}'), 'execution_selected_auth_changed')
  const raw = source.reference.slice(6, -1)
  const credential = raw.startsWith('~/') ? path.join(source.home, raw.slice(2)) : raw
  executionAssert(path.isAbsolute(credential), 'execution_selected_auth_changed')
  const files = [...source.sources.map(item => item.path), credential, path.join(profile.root, 'data', 'opencode', 'auth.json')]
  const entries = new Map<string, 'file' | 'directory'>()
  for (const file of files) {
    executionAssert(path.isAbsolute(file), 'execution_selected_auth_changed')
    entries.set(file, 'file')
    let parent = path.dirname(file)
    while (!entries.has(parent)) {
      entries.set(parent, 'directory')
      const next = path.dirname(parent)
      if (next === parent) break
      parent = next
    }
  }
  const identity = (stat: BigIntStats, directory: boolean) => directory
    ? [stat.dev, stat.ino, stat.mode, stat.uid].join(':')
    : [stat.dev, stat.ino, stat.mode, stat.uid, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
  const contents: Buffer[] = []
  try {
    const rows = [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([file, kind]) => {
      try {
        const direct = lstatSync(file, { bigint: true }), resolved = realpathSync(file)
        const actual = lstatSync(resolved, { bigint: true }), isDirectory = kind === 'directory'
        if (!isDirectory) {
          executionAssert(actual.isFile() && !actual.isSymbolicLink() && actual.size <= 1024n * 1024n, 'execution_selected_auth_changed')
          const fd = openSync(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
          try {
            executionAssert(identity(fstatSync(fd, { bigint: true }), false) === identity(actual, false), 'execution_selected_auth_changed')
            const bytes = Buffer.alloc(Number(actual.size)); contents.push(bytes)
            let offset = 0
            while (offset < bytes.length) {
              const count = readSync(fd, bytes, offset, bytes.length - offset, offset)
              executionAssert(count > 0, 'execution_selected_auth_changed'); offset += count
            }
            executionAssert(identity(fstatSync(fd, { bigint: true }), false) === identity(actual, false) &&
              identity(lstatSync(file, { bigint: true }), false) === identity(direct, false) &&
              realpathSync(file) === resolved && identity(lstatSync(resolved, { bigint: true }), false) === identity(actual, false),
            'execution_selected_auth_changed')
          } finally { closeSync(fd) }
        }
        return [file, kind, identity(direct, isDirectory), resolved, identity(actual, isDirectory)]
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT' || (error as NodeJS.ErrnoException)?.code === 'ENOTDIR') return [file, kind, null]
        throw new Error('execution_selected_auth_changed')
      }
    })
    const snapshot = Object.freeze({})
    privateProviderSnapshots.set(snapshot, { metadata: JSON.stringify(rows), contents })
    return snapshot
  } catch (error) { for (const bytes of contents) bytes.fill(0); throw error }
}

export function equalOpenCodeV2PrivateProviderSnapshots(a: PrivateProviderSnapshot, b: PrivateProviderSnapshot): boolean {
  const left = privateProviderSnapshots.get(a), right = privateProviderSnapshots.get(b)
  return !!left && !!right && left.metadata === right.metadata && left.contents.length === right.contents.length &&
    left.contents.every((bytes, index) => bytes.equals(right.contents[index]!))
}
export function disposeOpenCodeV2PrivateProviderSnapshot(snapshot: PrivateProviderSnapshot): void {
  const value = privateProviderSnapshots.get(snapshot)
  if (value) for (const bytes of value.contents) bytes.fill(0)
  privateProviderSnapshots.delete(snapshot)
}

/** Install before the official server graph loads in its dedicated child. Only
 * the qualified OpenAI-compatible adapter has this verified fetch contract. */
export function selectedOpenCodeV2PrivateProviderURL(profile: SelectedExecutionProfile): string {
  executionAssert(profile.privateAuth, 'execution_selected_auth_unbound')
  const config = executionRecord(JSON.parse(profile.config.content))
  const provider = executionRecord(executionRecord(config.providers)[profile.selection.model.providerID])
  executionAssert(provider.package === 'aisdk:@ai-sdk/openai-compatible', 'execution_selected_auth_unbound')
  const settings = executionRecord(provider.settings)
  executionAssert(typeof settings.baseURL === 'string' && Object.keys(settings).every(key => key === 'baseURL'), 'execution_selected_auth_unbound')
  if (provider.models !== undefined) {
    const model = executionRecord(provider.models)[profile.selection.model.id]
    if (model !== undefined) {
      const selected = executionRecord(model)
      executionAssert(selected.package === undefined || selected.package === provider.package, 'execution_selected_auth_unbound')
      if (selected.settings !== undefined) {
        const overrides = executionRecord(selected.settings)
        executionAssert(overrides.baseURL === undefined || overrides.baseURL === settings.baseURL, 'execution_selected_auth_unbound')
      }
    }
  }
  return settings.baseURL
}

export async function installOpenCodeV2PrivateProviderFetch(profile: SelectedExecutionProfile,
  signal: AbortSignal): Promise<void> {
  const baseURL = selectedOpenCodeV2PrivateProviderURL(profile)
  const deadline = Date.now() + 30000
  await assertOpenCodeV2PrivateAuthority(profile, deadline, signal)
  const selected = await readOpenCodeV2SelectedAuth(profile, deadline, signal)
  executionAssert(selected.credential.type === 'api', 'execution_selected_auth_unbound')
  await selected.check()
  const original = globalThis.fetch
  const wrapped = createOpenCodeV2PrivateProviderFetch({ baseURL,
    key: selected.credential.key, signal,
    verify: async requestSignal => {
      const before = snapshotOpenCodeV2PrivateProviderMetadata(profile)
      try { await assertOpenCodeV2PrivateAuthority(profile, Date.now() + 30000, requestSignal) }
      catch (error) { disposeOpenCodeV2PrivateProviderSnapshot(before); throw error }
      return { check() {
        const after = snapshotOpenCodeV2PrivateProviderMetadata(profile)
        try { executionAssert(equalOpenCodeV2PrivateProviderSnapshots(before, after), 'execution_selected_auth_changed') }
        finally { disposeOpenCodeV2PrivateProviderSnapshot(after) }
      }, dispose() { disposeOpenCodeV2PrivateProviderSnapshot(before) } }
    } }, original)
  // The execution child is dedicated to this immutable profile. Prevent later
  // imports or plugins from silently replacing the process-local fence.
  Object.defineProperty(globalThis, 'fetch', { value: wrapped, writable: false, configurable: false })
  executionAssert(globalThis.fetch === wrapped, 'execution_selected_auth_unbound')
}
