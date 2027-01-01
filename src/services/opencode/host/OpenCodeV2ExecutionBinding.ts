import { openCodeV2EngineVersion } from '../compatibility/OpenCodeV2Registry.js'
import type { OpenCodeV2Pin } from '../compatibility/OpenCodeV2Registry.js'
import path from 'node:path'
import { readExecutionPlatformBirth } from './OpenCodeV2ExecutionPlatform.js'
import filesystem, { lstat, open, readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { hashOpenCodeFile, hashOpenCodeNativeExecutable, readOpenCodePackageManifest, readOpenCodeNativePackageMetadata, type OpenCodeV2NativeIdentity } from '../compatibility/OpenCodeNativeIdentity.js'
import { assertExecutionSelectedModel, executionAssert, executionHash, executionRecord,
  type ExecutionSelectedModel, type ExecutionBirth } from '../execution/OpenCodeV2ExecutionContracts.js'
import { verifyOpenCodeV2ServerGraph } from './OpenCodeV2ServerGraph.js'
import type { OpenCodePrivateAuthKdf } from '../OpenCodePrivateAuthFingerprint.js'
import type { OpenCodeLocalAuthorityDescriptor } from '../OpenCodeLocalAuthorityDescriptor.js'
import { resolveOpenCodeV2Delivery, verifyOpenCodeV2DeliveryFile, assertOpenCodeV2DeliveryFileRow,
  type OpenCodeV2DeliveryBinding } from './OpenCodeV2DeliveryManifest.js'

export type ExecutionGraph = Readonly<{ sha256: string; files: readonly Readonly<{ path: string; sha256: string }>[]; delivery?: OpenCodeV2DeliveryBinding }>
export type ExecutionSelection = Readonly<{
  agent: string; model: ExecutionSelectedModel
  permissions: readonly Readonly<{ action: string; resource: string; effect: 'allow' | 'deny' | 'ask' }>[]
}>
export type ValidatedExecutionNative = OpenCodeV2NativeIdentity & Readonly<{
  runtimeMode: 'source' | 'packaged'; entrySha256: string
  bun: Readonly<{ path: string; sha256: string }>; graph: ExecutionGraph
  taskNode?: Readonly<{ path: string; sha256: string }>
}>
/** The profile owner supplies this immutable epoch; acquisition never discovers HOME or copies auth. */
export type SelectedExecutionProfile = Readonly<{
  epoch: string; root: string; directory: string; databasePath: string
  env: Readonly<Record<string, string>>; envSha256: string
  config: Readonly<{ directory: string; content: string; sha256: string }>
  authSha256?: string; privateAuth?: Readonly<{ fingerprint: string; kdf: OpenCodePrivateAuthKdf; source: OpenCodeLocalAuthorityDescriptor }>
  models?: Readonly<{ path: string; sha256: string }>; selection: ExecutionSelection
}>

export type CatalogExecutionProfile = Omit<SelectedExecutionProfile, 'selection'> & Readonly<{ selection: Readonly<{ purpose: 'catalog' }> }>
export type OwnedNativeProfile = SelectedExecutionProfile | CatalogExecutionProfile

export async function canonicalExecutionDirectory(directory: string): Promise<void> {
  executionAssert(path.isAbsolute(directory) && await filesystem.realpath(directory) === directory, 'execution_identity_mismatch')
  const info = await lstat(directory)
  executionAssert(info.isDirectory() && !info.isSymbolicLink(), 'execution_identity_mismatch')
}
/** POSIX keeps a profile private by owner and mode bits. Windows has no cheap owner check (its
 * profiles inherit the user's ACL), so a canonical profile directory must at least stay off
 * network shares and device namespaces; reparse points already fail canonicalExecutionDirectory. */
export async function assertExecutionProfilePrivate(directory: string): Promise<void> {
  const info = await lstat(directory)
  executionAssert(process.platform === 'win32' ? !/^[\\/]{2}/.test(directory)
    : info.uid === process.getuid?.() && (info.mode & 0o077) === 0, 'execution_profile_not_private')
}
const inside = (root: string, file: string) => file.startsWith(root + path.sep)
export const executionProfileGuards = ['environment_hash', 'config_hash', 'home_mapping', 'path_containment',
  'database_type', 'models_type', 'models_hash', 'process_cwd', 'process_pwd', 'process_environment'] as const
export function assertExecutionProfile(value: unknown, profileGuard: typeof executionProfileGuards[number]): asserts value {
  if (!value) throw Object.assign(new Error('execution_profile_changed'), { profileGuard })
}
export async function validateExecutionProfile(profile: OwnedNativeProfile): Promise<void> {
  executionAssert(profile.epoch.length > 0)
  if ('purpose' in profile.selection) executionAssert(profile.selection.purpose === 'catalog')
  else { executionAssert(profile.selection.agent.length > 0); assertExecutionSelectedModel(profile.selection.model) }
  await canonicalExecutionDirectory(profile.root)
  await canonicalExecutionDirectory(profile.directory)
  await assertExecutionProfilePrivate(profile.root)
  assertExecutionProfile(executionHash(profile.env) === profile.envSha256, 'environment_hash')
  executionAssert(Object.entries(profile.env).every(([key, value]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && typeof value === 'string' && !value.includes('\0')))
  executionAssert(!Object.keys(profile.env).some(key => /^(?:NODE_OPTIONS|NODE_PATH|BUN_.*|LD_.*|DYLD_.*|BASH_ENV|ENV|ZDOTDIR|SHELLOPTS)$/i.test(key)), 'execution_environment_injection')
  assertExecutionProfile(createHash('sha256').update(profile.config.content).digest('hex') === profile.config.sha256, 'config_hash')
  executionRecord(JSON.parse(profile.config.content))
  for (const [key, relative] of Object.entries({ HOME: 'home', USERPROFILE: 'home', XDG_CONFIG_HOME: 'config',
    XDG_DATA_HOME: 'data', XDG_CACHE_HOME: 'cache', XDG_STATE_HOME: 'state', TMPDIR: 'tmp', TMP: 'tmp', TEMP: 'tmp',
    APPDATA: 'appdata', LOCALAPPDATA: 'localappdata' })) {
    assertExecutionProfile(profile.env[key] === path.join(profile.root, relative), 'home_mapping')
    await canonicalExecutionDirectory(profile.env[key]!)
    await assertExecutionProfilePrivate(profile.env[key]!)
  }
  assertExecutionProfile(inside(profile.root, profile.config.directory) && inside(profile.root, profile.databasePath), 'path_containment')
  await canonicalExecutionDirectory(profile.config.directory)
  await canonicalExecutionDirectory(path.dirname(profile.databasePath))
  for (const directory of [profile.config.directory, path.dirname(profile.databasePath)]) {
    await assertExecutionProfilePrivate(directory)
  }
  const db = await lstat(profile.databasePath).catch(error => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return null
  })
  assertExecutionProfile(!db || (db.isFile() && !db.isSymbolicLink()), 'database_type')
  if (profile.models) {
    executionAssert(inside(profile.root, profile.models.path) && await filesystem.realpath(profile.models.path) === profile.models.path)
    assertExecutionProfile(await lstat(profile.models.path).then(info => info.isFile() && !info.isSymbolicLink()), 'models_type')
    assertExecutionProfile(await hashOpenCodeFile(profile.models.path) === profile.models.sha256, 'models_hash')
  }
}

/** Receipt covers the owner's reviewed graph, including generated client and server dependencies. */
export type ExecutionGraphFailure = Readonly<{ index: number; total: number; readPhase: 'realpath' | 'hash'; pathSha256: string; contentSha256: string }>
const originalGraphFailures = new WeakMap<Error, ExecutionGraphFailure>()
export function readExecutionGraphFailure(error: unknown): ExecutionGraphFailure | undefined {
  return error instanceof Error ? originalGraphFailures.get(error) : undefined
}
export type ExecutionGraphProgress = Readonly<{ phase: 'hash' | 'closure'; completed: number; total: number }>
/** Sorted rows bound to the receipt digest; the digest alone never identifies a graph. */
function admittedExecutionGraphRows(receipt: ExecutionGraph) {
  executionAssert(receipt.files.length > 0 && receipt.files.length <= 65_536)
  const rows = [...receipt.files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  executionAssert(new Set(rows.map(row => row.path)).size === rows.length && executionHash(rows) === receipt.sha256, 'execution_graph_changed')
  return rows
}
/** Owner-side complete graph check for one run cohort. */
export type ExecutionGraphValidation = (pin: OpenCodeV2Pin, receipt: ExecutionGraph, signal?: AbortSignal) => Promise<void>
/** Members of one run prepare concurrently and carry the same official graph.
 * A caller joins only an in-flight validation of its own byte-identical rows
 * (recomputed from its receipt) and pin. The entry is dropped when that
 * validation settles, so a later caller reads every file again. A joined
 * owner check may start before this caller reached its graph phase; the
 * decisive pre-import check stays each child's own independent validation.
 * The shared read is cancelled only when every joined caller has cancelled,
 * and that last caller waits for its claimed reads and keeps their failure. */
export function createExecutionGraphValidationCohort(): ExecutionGraphValidation {
  type Shared = { work: Promise<unknown>; controller: AbortController; callers: number }
  const running = new Map<string, Shared>()
  return async (pin, receipt, signal) => {
    signal?.throwIfAborted()
    admittedExecutionGraphRows(receipt)
    const key = `${pin}\0${receipt.sha256}\0${receipt.delivery?.root ?? ''}\0${receipt.delivery?.manifestSha256 ?? ''}`
    let shared = running.get(key)
    if (!shared) {
      const controller = new AbortController()
      const created: Shared = { work: validateExecutionGraph(pin, receipt, undefined, controller.signal), controller, callers: 0 }
      const forget = () => { if (running.get(key) === created) running.delete(key) }
      created.work.then(forget, forget)
      running.set(key, created)
      shared = created
    }
    const joined = shared
    joined.callers++
    let left = false
    const leave = () => {
      if (left) return false
      left = true
      return --joined.callers === 0
    }
    if (!signal) {
      try { await joined.work } finally { leave() }
      return
    }
    await new Promise<void>((resolve, reject) => {
      let cancelled = false
      const cancel = () => {
        cancelled = true
        if (!leave()) { reject(signal.reason); return }
        // Last interested caller: stop new claims and join already claimed reads.
        if (running.get(key) === joined) running.delete(key)
        joined.controller.abort(signal.reason)
        joined.work.then(() => reject(signal.reason),
          error => reject(error === joined.controller.signal.reason ? signal.reason : error))
      }
      signal.addEventListener('abort', cancel, { once: true })
      joined.work.then(() => {
        if (cancelled) return
        signal.removeEventListener('abort', cancel); leave(); resolve()
      }, error => {
        if (cancelled) return
        signal.removeEventListener('abort', cancel); leave(); reject(error)
      })
    })
  }
}
export async function validateExecutionGraph(pin: OpenCodeV2Pin, receipt: ExecutionGraph,
  progress?: (value: ExecutionGraphProgress) => void, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const rows = admittedExecutionGraphRows(receipt)
  const delivery = receipt.delivery ? await resolveOpenCodeV2Delivery(receipt.delivery) : undefined
  const rowHashes = new Map(rows.map(row => [row.path, row.sha256]))
  progress?.({ phase: 'hash', completed: 0, total: rows.length })
  // Official graphs contain tens of thousands of independent files. Bound
  // concurrent reads instead of serializing each filesystem round trip.
  let next = 0, completed = 0, failed = false
  let failure: unknown
  const worker = async () => {
    try {
      while (!failed) {
        signal?.throwIfAborted()
        const index = next++
        const row = rows[index]
        if (!row) return
        let readPhase: 'realpath' | 'hash' = 'realpath'
        try {
        executionAssert(/^[a-f0-9]{64}$/.test(row.sha256) && path.isAbsolute(row.path) && await filesystem.realpath(row.path) === row.path)
        signal?.throwIfAborted()
        readPhase = 'hash'
        executionAssert(await hashOpenCodeFile(row.path, signal) === row.sha256, 'execution_graph_changed')
        if (delivery && row.path.startsWith(delivery.binding.root + path.sep)) await verifyOpenCodeV2DeliveryFile(delivery, row.path, row.sha256)
        signal?.throwIfAborted()
        } catch (error) {
          if (error instanceof Error && typeof row.path === 'string' && !originalGraphFailures.has(error)) originalGraphFailures.set(error, Object.freeze({ index, total: rows.length, readPhase,
            pathSha256: createHash('sha256').update(row.path).digest('hex'), contentSha256: /^[a-f0-9]{64}$/.test(row.sha256) ? row.sha256 : '0'.repeat(64) }))
          throw error
        }
        completed++
        if (completed % 16 === 0 || completed === rows.length) progress?.({ phase: 'hash', completed, total: rows.length })
      }
    } catch (error) {
      if (!failed) { failed = true; failure = error }
      throw error
    }
  }
  // A failed row stops new claims; join every already claimed read before reject.
  await Promise.allSettled(Array.from({ length: Math.min(16, rows.length) }, worker))
  if (failed) throw failure
  signal?.throwIfAborted()
  progress?.({ phase: 'closure', completed: rows.length, total: rows.length })
  signal?.throwIfAborted()
  const graph = await verifyOpenCodeV2ServerGraph(pin, receipt.delivery)
  signal?.throwIfAborted()
  executionAssert(rows.some(row => row.path === graph.modulePath && row.sha256 === graph.moduleSha256) &&
    rows.some(row => row.path === graph.effectPath), 'execution_graph_incomplete')
  const listed = new Set(rows.map(row => row.path)), visited = new Set<string>()
  const locate = async (name: string, from: string): Promise<string> => {
    executionAssert(/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(name), 'execution_graph_incomplete')
    for (let directory = from; ; directory = path.dirname(directory)) {
      signal?.throwIfAborted()
      const candidate = path.join(directory, 'node_modules', name)
      try { return await filesystem.realpath(candidate) } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      executionAssert(path.dirname(directory) !== directory, 'execution_graph_dependency_missing')
    }
  }
  const packageRoot = async (entry: string): Promise<string> => {
    for (let directory = path.dirname(entry); ; directory = path.dirname(directory)) {
      signal?.throwIfAborted()
      try { await lstat(path.join(directory, 'package.json')); return directory } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
      executionAssert(path.dirname(directory) !== directory, 'execution_graph_incomplete')
    }
  }
  const visit = async (root: string, expectedName: string): Promise<void> => {
    signal?.throwIfAborted()
    const metadata = executionRecord(await readOpenCodePackageManifest(path.join(root, 'package.json')))
    executionAssert(metadata.name === expectedName && typeof metadata.version === 'string', 'execution_graph_changed')
    if (visited.has(root)) return
    executionAssert(visited.size < 1000, 'execution_graph_incomplete'); visited.add(root)
    if (/^@opencode\//.test(metadata.name)) executionAssert(metadata.version === pin, 'execution_graph_changed')
    if (metadata.name === 'effect' || metadata.name === '@effect/platform-node' || metadata.name === '@effect/platform-node-shared') executionAssert(metadata.version === graph.effectVersion, 'execution_graph_changed')
    const walk = async (directory: string): Promise<void> => {
      signal?.throwIfAborted()
      for (const item of await readdir(directory, { withFileTypes: true })) {
        signal?.throwIfAborted()
        if (item.name === 'node_modules') continue
        const file = path.join(directory, item.name)
        executionAssert(!item.isSymbolicLink(), 'execution_graph_incomplete')
        if (item.isDirectory()) await walk(file)
        else {
          executionAssert(item.isFile() && listed.has(file), 'execution_graph_incomplete')
          if (delivery) assertOpenCodeV2DeliveryFileRow(delivery, file, rowHashes.get(file)!)
        }
      }
    }
    await walk(root)
    const dependencies = metadata.dependencies === undefined ? {} : metadata.dependencies as Record<string, unknown>
    executionAssert(dependencies !== null && typeof dependencies === 'object' && !Array.isArray(dependencies))
    for (const name of Object.keys(dependencies)) await visit(await locate(name, root), dependencyPackageName(name, dependencies[name]))
    const optional = metadata.optionalDependencies === undefined ? {} : metadata.optionalDependencies as Record<string, unknown>
    executionAssert(optional !== null && typeof optional === 'object' && !Array.isArray(optional))
    for (const name of Object.keys(optional)) {
      let resolved: string
      try { resolved = await locate(name, root) } catch (error) {
        if (!(error instanceof Error) || error.message !== 'execution_graph_dependency_missing') throw error
        continue
      }
      await visit(resolved, dependencyPackageName(name, optional[name]))
    }
  }
  signal?.throwIfAborted()
  await visit(await packageRoot(graph.modulePath), '@opencode/server')
  await visit(await packageRoot(graph.effectPath), 'effect')
  await visit(await packageRoot(graph.clientPath), '@opencode/client')
  return graph
}

/** npm aliases keep the dependency lookup key but declare another package name.
 * The installed target still passes the same pin and complete byte checks. */
function dependencyPackageName(name: string, specification: unknown): string {
  executionAssert(typeof specification === 'string', 'execution_graph_changed')
  if (!specification.startsWith('npm:')) return name
  const alias = /^npm:((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)(?:@[^\s]+)?$/.exec(specification)
  executionAssert(alias, 'execution_graph_changed')
  return alias[1]!
}

export async function validateExecutionNative(native: ValidatedExecutionNative, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  openCodeV2EngineVersion(native)
  executionAssert(await filesystem.realpath(native.executablePath) === native.executablePath && /^opencode(?:\.exe)?$/.test(path.basename(native.executablePath)), 'execution_identity_mismatch')
  const raw = await readOpenCodeNativePackageMetadata(native.executablePath)
  if (native.origin === 'standalone') {
    executionAssert(native.packageName === null && raw === undefined, 'execution_identity_mismatch')
  } else {
    executionAssert(native.origin === undefined || native.origin === 'npm', 'execution_identity_mismatch')
    const metadata = executionRecord(raw)
    const platform = process.platform === 'win32' ? 'windows' : process.platform
    executionAssert(typeof native.packageName === 'string' && metadata.name === native.packageName && metadata.version === native.version &&
      native.packageName.startsWith(`@opencode/cli-${platform}-${process.arch}`), 'execution_identity_mismatch')
  }
  executionAssert(await hashOpenCodeNativeExecutable(native.executablePath, signal) === native.executableSha256, 'execution_identity_mismatch')
  signal?.throwIfAborted()
  const handle = await open(native.executablePath, 'r')
  try {
    const header = Buffer.alloc(4); await handle.read(header, 0, 4, 0)
    const magic = header.toString('hex')
    executionAssert(process.platform === 'linux' ? magic === '7f454c46' : process.platform === 'win32' ? magic.startsWith('4d5a') :
      ['cffaedfe', 'cefaedfe', 'feedfacf', 'feedface', 'cafebabe', 'bebafeca'].includes(magic), 'execution_identity_mismatch')
  } finally { await handle.close() }
}

export type { ExecutionBirth } from '../execution/OpenCodeV2ExecutionContracts.js'
/** Linux start ticks with the boot ID; elsewhere the OS process creation time in UTC milliseconds. */
export async function readExecutionBirth(pid: number): Promise<ExecutionBirth | null> {
  return readExecutionPlatformBirth(pid)
}
