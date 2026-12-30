import { openCodeV2EngineVersion } from '../compatibility/OpenCodeV2Registry.js'
import { OPEN_CODE_NATIVE_EXECUTABLE_MAX_BYTES } from '../compatibility/OpenCodeNativeFileLimits.js'
import { openCodeV2Dialect } from '../compatibility/OpenCodeV2Registry.js'
import { collectOpenCodeV2GraphFiles, resolveOpenCodeV2ReceiptPackageRoot } from '../host/OpenCodeV2GraphFiles.js'
export { resolveOpenCodeV2ReceiptPackageRoot } from '../host/OpenCodeV2GraphFiles.js'
import type { OpenCodeV2DeliveryBinding } from '../host/OpenCodeV2DeliveryManifest.js'
import { openCodeBunVersion } from '../../../constants/openCodeBunVersion.js'
import path from 'node:path'
import { resolveOpenCodeV2ExecutionDelivery } from '../host/OpenCodeV2ExecutionDelivery.js'
import { assertExecutionPlatformAvailable } from '../host/OpenCodeV2ExecutionPlatform.js'
import { validateExecutionNative } from '../host/OpenCodeV2ExecutionBinding.js'
import { createHash } from 'node:crypto'
import { open, readFile, realpath, lstat } from 'node:fs/promises'
import { executionHash, executionAssert, executionRecord } from '../execution/OpenCodeV2ExecutionContracts.js'
import type { ExecutionMcpConfig } from '../transport/OpenCodeV2ExecutionClientFactory.js'
import type { ValidatedExecutionNative } from '../host/OpenCodeV2ExecutionBinding.js'

type PeExecutableFailure = 'native_selection_changed' | 'controller_runtime_invalid'

/** Qualify a native PE executable from a bounded, stable byte snapshot; no emulation fallback. */
async function inspectOpenCodeV2WindowsPeExecutable(file: string, expectedName: string,
  failure: PeExecutableFailure, signal?: AbortSignal): Promise<Readonly<{ path: string; sha256: string }>> {
  signal?.throwIfAborted()
  const invalid = failure === 'controller_runtime_invalid' ? 'controller_runtime_pe_invalid' : failure
  const architecture = failure === 'controller_runtime_invalid' ? 'controller_runtime_architecture_invalid' : failure
  const expectedMachine = process.arch === 'x64' ? 0x8664 : process.arch === 'arm64' ? 0xaa64 : null
  executionAssert(expectedMachine !== null, architecture)
  executionAssert(path.isAbsolute(file) && path.basename(file) === expectedName && await realpath(file) === file, invalid)
  const leaf = await lstat(file)
  executionAssert(leaf.isFile() && !leaf.isSymbolicLink(), invalid)
  const handle = await open(file, 'r')
  try {
    const before = await handle.stat()
    executionAssert(before.dev === leaf.dev && before.ino === leaf.ino && before.isFile() &&
      before.size > 0 && before.size <= (failure === 'native_selection_changed'
        ? OPEN_CODE_NATIVE_EXECUTABLE_MAX_BYTES : 256 * 1024 * 1024), invalid)
    const captured = Buffer.alloc(Math.min(before.size, 1024 * 1024))
    const chunk = Buffer.alloc(64 * 1024), hash = createHash('sha256')
    for (let offset = 0; offset < before.size;) {
      signal?.throwIfAborted()
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, before.size - offset), offset)
      executionAssert(bytesRead > 0, invalid)
      if (offset < captured.length)
        chunk.copy(captured, offset, 0, Math.min(bytesRead, captured.length - offset))
      hash.update(chunk.subarray(0, bytesRead)); offset += bytesRead
    }
    const after = await handle.stat(), current = await lstat(file)
    executionAssert(await realpath(file) === file && current.isFile() && !current.isSymbolicLink() &&
      before.dev === after.dev && before.ino === after.ino && before.size === after.size &&
      before.mtimeMs === after.mtimeMs && after.dev === current.dev && after.ino === current.ino &&
      after.size === current.size && after.mtimeMs === current.mtimeMs, invalid)

    executionAssert(captured.length >= 0x40 && captured.readUInt16LE(0) === 0x5a4d, invalid)
    const peOffset = captured.readUInt32LE(0x3c)
    executionAssert(peOffset >= 0x40 && peOffset <= captured.length - 24, invalid)
    executionAssert(captured.readUInt32LE(peOffset) === 0x00004550, invalid)
    const coff = peOffset + 4, machine = captured.readUInt16LE(coff), sections = captured.readUInt16LE(coff + 2)
    const optionalSize = captured.readUInt16LE(coff + 16), characteristics = captured.readUInt16LE(coff + 18)
    executionAssert(sections > 0 && sections <= 96 && optionalSize >= 112 && optionalSize <= 1024, invalid)
    const optional = coff + 20, sectionTableEnd = optional + optionalSize + sections * 40
    executionAssert(sectionTableEnd <= captured.length && sectionTableEnd <= before.size, invalid)
    executionAssert(captured.readUInt16LE(optional) === 0x20b, invalid)
    executionAssert((characteristics & 0x0002) !== 0 && (characteristics & 0x2000) === 0, invalid)
    executionAssert(machine === expectedMachine, architecture)
    return Object.freeze({ path: file, sha256: hash.digest('hex') })
  } finally {
    await handle.close()
  }
}

/** Read-only installed graph receipt; no server import, CLI execution, or output file. */
export async function createOpenCodeV2ExecutionReceipt(_sourceRoot: string, identity: import('../compatibility/OpenCodeNativeIdentity.js').OpenCodeV2NativeIdentity, controller?: ExecutionMcpConfig, binding?: OpenCodeV2DeliveryBinding, signal?: AbortSignal): Promise<ValidatedExecutionNative> {
signal?.throwIfAborted()
assertExecutionPlatformAvailable()
executionAssert(process.versions.bun === openCodeBunVersion() && identity.generation === 'v2', 'source_bun_required')
const cli = await realpath(identity.executablePath), bun = await realpath(process.execPath), pin = openCodeV2EngineVersion(identity)
const sha = async (file: string) => createHash('sha256').update(await readFile(file, { signal })).digest('hex')
const cliSha256 = process.platform === 'win32'
  ? (await inspectOpenCodeV2WindowsPeExecutable(cli, 'opencode.exe', 'native_selection_changed', signal)).sha256
  : await sha(cli)
executionAssert(cliSha256 === identity.executableSha256, 'native_selection_changed')
const delivery = await resolveOpenCodeV2ExecutionDelivery(import.meta.url, 'execution', binding)
// Legacy callers supply a source root; delivery is derived from this module, never that hint.
const resolutionRoot = delivery.runtimeMode === 'source' ? path.join(delivery.root, 'src/services/opencode/host') : delivery.root
// Candidate construction is not verification: the acquiring owner and its
// child still independently hash every row before any official runtime import.
const { files, visit } = await collectOpenCodeV2GraphFiles(pin, resolutionRoot, delivery.binding, signal,
  delivery.runtimeMode === 'packaged' ? 'expected' : 'actual')
if (controller?.type === 'local') {
  executionAssert(controller.command.length >= 2 && path.isAbsolute(controller.command[0]!), 'controller_runtime_missing')
  const runtime = await realpath(controller.command[0]!)
  executionAssert(runtime === controller.command[0] && (await lstat(runtime)).isFile(), 'controller_runtime_invalid')
  let runtimeFiles: readonly Readonly<{ path: string; sha256: string }>[]
  if (process.platform === 'win32')
    runtimeFiles = [await inspectOpenCodeV2WindowsPeExecutable(runtime, 'node.exe', 'controller_runtime_invalid', signal)]
  else {
    const magic = (await readFile(runtime, { signal })).subarray(0, 4).toString('hex')
    executionAssert(process.platform === 'linux' ? magic === '7f454c46' :
      ['cffaedfe', 'cefaedfe', 'feedfacf', 'feedface', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca'].includes(magic), 'controller_runtime_invalid')
    runtimeFiles = process.platform === 'darwin'
      ? (await resolveOpenCodeV2DarwinControllerRuntimeClosure(runtime, signal)).files
      : [{ path: runtime, sha256: await sha(runtime) }]
  }
  for (const row of runtimeFiles) {
    const previous = files.find(file => file.path === row.path)
    executionAssert(!previous || previous.sha256 === row.sha256, 'controller_runtime_changed')
    if (!previous) files.push(row)
  }
  let entries = 0
  for (const argument of controller.command.slice(1)) {
    if (argument.startsWith('-')) continue
    executionAssert(path.isAbsolute(argument), 'controller_entry_not_absolute')
    const entry = await realpath(argument)
    executionAssert(entry === argument && (await lstat(entry)).isFile(), 'controller_entry_invalid')
    await visit(await resolveOpenCodeV2ReceiptPackageRoot(entry)); entries++
  }
  executionAssert(entries > 0, 'controller_entry_missing')
}
type OptionalTaskNodeAdmission = Readonly<{
  taskNode: Readonly<{ path: string; sha256: string }>
  rows: readonly Readonly<{ path: string; sha256: string }>[]
}>
async function qualifyOptionalTaskNode(): Promise<OptionalTaskNodeAdmission | undefined> {
  let selected: string | null
  try { selected = Bun.which('node') } catch (error) {
    if (isOptionalNodeFileUnavailableFailure(error)) return undefined
    throw error
  }
  if (!selected) return undefined
  let runtime: string
  try { runtime = await realpath(selected) } catch (error) {
    if (isOptionalNodeFileUnavailableFailure(error)) return undefined
    throw error
  }
  try {
    const closure = await resolveOpenCodeV2DarwinControllerRuntimeClosure(runtime, signal)
    const node = closure.files.find(row => row.path === runtime)
    executionAssert(node, 'controller_runtime_dependency_missing')
    executionAssert(node.sha256 === await sha(runtime), 'controller_runtime_changed')
    return Object.freeze({
      taskNode: Object.freeze({ path: runtime, sha256: node.sha256 }),
      rows: closure.files,
    })
  } catch (error) {
    if (isOptionalNodeClosureFailure(error)) return undefined
    throw error
  }
}
let taskNode: Readonly<{ path: string; sha256: string }> | undefined
if (process.platform === 'darwin') {
  const optional = await qualifyOptionalTaskNode()
  if (optional) {
    const merged = new Map<string, Readonly<{ path: string; sha256: string }>>()
    for (const row of files) {
      const previous = merged.get(row.path)
      executionAssert(!previous || previous.sha256 === row.sha256, 'controller_runtime_changed')
      merged.set(row.path, row)
    }
    const additions: Readonly<{ path: string; sha256: string }>[] = []
    for (const row of optional.rows) {
      const previous = merged.get(row.path)
      executionAssert(!previous || previous.sha256 === row.sha256, 'controller_runtime_changed')
      if (!previous) { merged.set(row.path, row); additions.push(row) }
    }
    const node = merged.get(optional.taskNode.path)
    executionAssert(node && node.sha256 === optional.taskNode.sha256, 'controller_runtime_changed')
    files.push(...additions)
    taskNode = optional.taskNode
  }
}
files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
executionAssert(new Set(files.map(row => row.path)).size === files.length)
const native = { generation: 'v2', version: identity.version, engineVersion: pin, dialect: openCodeV2Dialect(pin), runtimeMode: delivery.runtimeMode, executablePath: cli,
  executableSha256: cliSha256, packageName: identity.packageName, ...(identity.origin ? { origin: identity.origin } : {}), entrySha256: delivery.entrySha256,
  bun: { path: bun, sha256: await sha(bun) }, graph: { sha256: executionHash(files), files, ...(delivery.binding ? { delivery: delivery.binding } : {}) },
  ...(taskNode ? { taskNode } : {}) } satisfies ValidatedExecutionNative
executionAssert(native.executableSha256 === identity.executableSha256 && native.packageName === identity.packageName, 'native_selection_changed')
await validateExecutionNative(native, signal)
signal?.throwIfAborted()
return native
}

export type DarwinControllerRuntimeClosure = Readonly<{
  files: readonly Readonly<{ path: string; sha256: string }>[]
  aliases: readonly Readonly<{ source: string; target: string }>[]
}>

const OPTIONAL_NODE_FILE_UNAVAILABLE_CODES = new Set(['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'ELOOP'])
const OPTIONAL_NODE_CLOSURE_FAILURES = new Set([
  'controller_runtime_invalid',
  'controller_runtime_architecture_invalid',
  'controller_runtime_dependency_budget',
  'controller_runtime_dependency_missing',
  'controller_runtime_dependency_unknown',
  'controller_runtime_macho_invalid',
  'controller_runtime_changed',
])

function isOptionalNodeAbortOrDeadlineFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  return ('name' in error && (error.name === 'AbortError' || error.name === 'OpenCodeRuntimeDeadlineError'))
    || ('kind' in error && error.kind === 'timeout')
}
function isOptionalNodeFileUnavailableFailure(error: unknown): boolean {
  if (isOptionalNodeAbortOrDeadlineFailure(error)) return false
  if (!error || typeof error !== 'object') return false
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined
  return Boolean(code && OPTIONAL_NODE_FILE_UNAVAILABLE_CODES.has(code))
}
function isOptionalNodeClosureFailure(error: unknown): boolean {
  if (isOptionalNodeAbortOrDeadlineFailure(error)) return false
  return isOptionalNodeFileUnavailableFailure(error)
    || (Boolean(error) && typeof error === 'object' && error instanceof Error
      && OPTIONAL_NODE_CLOSURE_FAILURES.has(error.message))
}

/** Bind the selected Mach-O runtime's load commands and their exact file aliases.
 * System shared-cache images retain the existing Darwin system-policy scope. */
export async function resolveOpenCodeV2DarwinControllerRuntimeClosure(runtime: string, signal?: AbortSignal): Promise<DarwinControllerRuntimeClosure> {
  signal?.throwIfAborted()
  executionAssert(process.platform === 'darwin' && path.isAbsolute(runtime) && await realpath(runtime) === runtime,
    'controller_runtime_invalid')
  const files = new Map<string, Readonly<{ path: string; sha256: string }>>()
  const aliases = new Map<string, Readonly<{ source: string; target: string }>>()
  const cpu = process.arch === 'arm64' ? 0x0100000c : process.arch === 'x64' ? 0x01000007 : 0
  executionAssert(cpu !== 0, 'controller_runtime_architecture_invalid')
  let totalBytes = 0
  const system = (file: string) => file.startsWith('/usr/lib/') || file.startsWith('/System/Library/')
  const expand = (name: string, image: string): string => {
    if (name === '@loader_path' || name.startsWith('@loader_path/')) return path.resolve(path.dirname(image), name.slice(13))
    if (name === '@executable_path' || name.startsWith('@executable_path/')) return path.resolve(path.dirname(runtime), name.slice(17))
    executionAssert(path.isAbsolute(name), 'controller_runtime_dependency_unknown')
    return path.normalize(name)
  }
  const commands = (bytes: Buffer): { dependencies: string[]; rpaths: string[] } => {
    executionAssert(bytes.length >= 28, 'controller_runtime_macho_invalid')
    let image = bytes
    const fatMagic = bytes.subarray(0, 4).toString('hex')
    if (['cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca'].includes(fatMagic)) {
      const little = fatMagic === 'bebafeca' || fatMagic === 'bfbafeca', wide = fatMagic === 'cafebabf' || fatMagic === 'bfbafeca'
      const number = (offset: number) => little ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset)
      const count = number(4), stride = wide ? 32 : 20
      executionAssert(count > 0 && count <= 64 && 8 + count * stride <= bytes.length, 'controller_runtime_macho_invalid')
      let selected: Buffer | undefined
      for (let index = 0; index < count; index++) {
        const at = 8 + index * stride
        if (number(at) !== cpu) continue
        const integer = (offset: number) => wide
          ? Number(little ? bytes.readBigUInt64LE(offset) : bytes.readBigUInt64BE(offset)) : number(offset)
        const offset = integer(at + 8), size = integer(at + (wide ? 16 : 12))
        executionAssert(!selected && Number.isSafeInteger(offset) && Number.isSafeInteger(size) &&
          offset >= 8 + count * stride && size >= 28 && offset + size <= bytes.length, 'controller_runtime_macho_invalid')
        selected = bytes.subarray(offset, offset + size)
      }
      executionAssert(selected, 'controller_runtime_architecture_invalid'); image = selected
    }
    const magic = image.subarray(0, 4).toString('hex'), little = magic === 'cffaedfe' || magic === 'cefaedfe'
    executionAssert(little || magic === 'feedfacf' || magic === 'feedface', 'controller_runtime_macho_invalid')
    const number = (offset: number) => little ? image.readUInt32LE(offset) : image.readUInt32BE(offset)
    const header = magic === 'cffaedfe' || magic === 'feedfacf' ? 32 : 28
    executionAssert(image.length >= header && number(4) === cpu, 'controller_runtime_architecture_invalid')
    const count = number(16), commandBytes = number(20), end = header + commandBytes
    executionAssert(count <= 4096 && commandBytes <= 8 * 1024 * 1024 && end <= image.length, 'controller_runtime_macho_invalid')
    const dependencies: string[] = [], rpaths: string[] = []
    let at = header
    for (let index = 0; index < count; index++) {
      executionAssert(at + 8 <= end, 'controller_runtime_macho_invalid')
      const kind = number(at), size = number(at + 4)
      executionAssert(size >= 8 && size % 4 === 0 && at + size <= end, 'controller_runtime_macho_invalid')
      const dylib = [0x0c, 0x80000018, 0x8000001f, 0x20, 0x80000023].includes(kind)
      if (dylib || kind === 0x8000001c) {
        const minimum = dylib ? 24 : 12
        executionAssert(size >= minimum, 'controller_runtime_macho_invalid')
        const offset = number(at + 8), nul = image.indexOf(0, at + offset)
        executionAssert(offset >= minimum && offset < size && nul >= at + offset && nul < at + size,
          'controller_runtime_macho_invalid')
        const name = new TextDecoder('utf-8', { fatal: true }).decode(image.subarray(at + offset, nul))
        executionAssert(name.length > 0, 'controller_runtime_macho_invalid')
        ;(dylib ? dependencies : rpaths).push(name)
      }
      at += size
    }
    executionAssert(at === end, 'controller_runtime_macho_invalid')
    return { dependencies, rpaths }
  }
  async function visit(target: string, inheritedRpaths: readonly string[]): Promise<void> {
    signal?.throwIfAborted()
    const source = await realpath(target)
    if (source !== target) aliases.set(target, Object.freeze({ source, target }))
    if (files.has(source)) return
    const stat = await lstat(source)
    executionAssert(stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= 256 * 1024 * 1024 && files.size < 256,
      'controller_runtime_dependency_budget')
    totalBytes += stat.size
    executionAssert(totalBytes <= 512 * 1024 * 1024, 'controller_runtime_dependency_budget')
    const bytes = await readFile(source, { signal }), parsed = commands(bytes)
    files.set(source, Object.freeze({ path: source, sha256: createHash('sha256').update(bytes).digest('hex') }))
    const rpaths = [...new Set([...parsed.rpaths.map(name => expand(name, target)), ...inheritedRpaths])]
    for (const name of parsed.dependencies) {
      const candidates = name.startsWith('@rpath/') ? rpaths.map(root => path.resolve(root, name.slice(7))) : [expand(name, target)]
      let selected: string | undefined
      for (const candidate of candidates) {
        if (system(candidate)) { selected = candidate; break }
        try { await realpath(candidate); selected = candidate; break }
        catch (error) { if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') throw error }
      }
      executionAssert(selected, 'controller_runtime_dependency_missing')
      if (!system(selected)) await visit(selected, rpaths)
    }
  }
  await visit(runtime, [])
  for (const alias of aliases.values()) executionAssert(await realpath(alias.target) === alias.source, 'controller_runtime_changed')
  const byPath = (a: { path: string }, b: { path: string }) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0
  return Object.freeze({ files: Object.freeze([...files.values()].sort(byPath)),
    aliases: Object.freeze([...aliases.values()].sort((a, b) => byPath({ path: a.target }, { path: b.target }))) })
}
