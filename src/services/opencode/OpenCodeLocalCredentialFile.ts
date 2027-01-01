import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { BigIntStats } from 'node:fs'
import { assertPrivateWindowsAclAsync, assertSafeDarwinMcpAclAsync, assertWindowsCredentialPathAclsAsync, assertWindowsMcpAncestryAsync } from './OpenCodePrivateMcpAcl.js'

const PREFIX = '{file:~/.config/opencode/agent-teams-credentials/'
const MAX_BYTES = 32 * 1024
const failure = () => new Error('OpenCode selected local credential is unavailable or changed')
const directoryIdentity = (stat: BigIntStats) => [stat.dev, stat.ino, stat.mode, stat.uid].join(':')

/** Check the whole path, including named ACLs, before publishing or reading a key. */
export async function assertOpenCodeLocalCredentialAncestry(directory: string, windowsFile?: string): Promise<readonly string[]> {
  const paths = [directory]
  while (dirname(paths[paths.length - 1]!) !== paths[paths.length - 1]) paths.push(dirname(paths[paths.length - 1]!))
  const identities: string[] = []
  const stats: BigIntStats[] = []
  for (const ancestor of paths) {
    const stat = await lstat(ancestor, { bigint: true })
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure()
    stats.push(stat)
    identities.push(directoryIdentity(stat))
  }
  if (process.platform !== 'win32') {
    const owner = BigInt(process.getuid!())
    const privateBarrier = (stat: BigIntStats) => stat.uid === owner && (stat.mode & 0o077n) === 0n
    for (const [index, stat] of stats.entries()) {
      const stickySystemAncestor = index > 0 && stat.uid === 0n && (stat.mode & 0o1000n) !== 0n
      const unsafe = stat.uid !== owner && stat.uid !== 0n || (stat.mode & 0o022n) !== 0n && !stickySystemAncestor
      // A private ancestor blocks another principal from reaching a writable
      // descendant. The descendant itself cannot protect against replacement.
      if (unsafe && !stats.slice(index + 1).some(privateBarrier)) throw failure()
    }
  }
  if (process.platform === 'win32') {
    if (windowsFile) await assertWindowsCredentialPathAclsAsync(paths, windowsFile)
    else await assertWindowsMcpAncestryAsync(paths)
  }
  else if (process.platform === 'darwin') {
    for (const [index, ancestor] of paths.entries()) {
      const stat = stats[index]!
      const privateBarrier = stat.uid === BigInt(process.getuid!()) && (stat.mode & 0o077n) === 0n
      await assertSafeDarwinMcpAclAsync(ancestor, index === 0 || privateBarrier)
    }
  }
  for (const [index, ancestor] of paths.entries()) {
    if (directoryIdentity(await lstat(ancestor, { bigint: true })) !== identities[index]) throw failure()
  }
  return identities
}

export async function assertOpenCodeLocalCredentialFileAcl(file: string): Promise<void> {
  if (process.platform === 'win32') await assertPrivateWindowsAclAsync(file)
  else if (process.platform === 'darwin') await assertSafeDarwinMcpAclAsync(file, true)
}

/** Capture the Desktop-owned credential leaf. The caller must separately bind and
 * revalidate the selected effective configuration and its source before use. */
export async function captureOpenCodeLocalCredentialFile(input: {
  home: string
  configPath: string
  providerId: string
  reference: string
}): Promise<{ fileMetadataFingerprint: string; salt: string; readKey(): Promise<string>; assertCurrent(): Promise<void> }> {
  if (typeof input.home !== 'string' || typeof input.configPath !== 'string'
    || typeof input.providerId !== 'string' || typeof input.reference !== 'string'
    || !isAbsolute(input.home) || !isAbsolute(input.configPath)
    || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(input.providerId)
    || /^gateway-[a-z0-9_-]+-[a-f0-9]{12}$/.test(input.providerId)
    || !input.reference.startsWith('{file:') || !input.reference.endsWith('}')) throw failure()
  const home = await realpath(input.home).catch(() => { throw failure() })
  const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
  const rawPath = input.reference.slice(6, -1)
  const name = input.reference.startsWith(PREFIX)
    ? input.reference.slice(PREFIX.length, -1)
    : isAbsolute(rawPath) && rawPath === join(directory, basename(rawPath)) ? basename(rawPath) : ''
  const scope = createHash('sha256').update(resolve(input.configPath)).digest('hex').slice(0, 16)
  const expectedPrefix = `${input.providerId}-${scope}-`
  const suffix = name.startsWith(expectedPrefix) ? name.slice(expectedPrefix.length) : ''
  const legacyFilename = name === `${input.providerId}-${scope}.key`
  if (!legacyFilename && !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.key$/i.test(suffix)) throw failure()

  const identity = (stat: BigIntStats) =>
    [stat.dev, stat.ino, stat.mode, stat.uid, stat.nlink, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
  const observe = async () => {
    try {
      let directory = home
      const directories: string[] = []
      for (const segment of ['.config', 'opencode', 'agent-teams-credentials']) {
        directory = join(directory, segment)
        const stat = await lstat(directory, { bigint: true })
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure()
        if (segment === 'agent-teams-credentials' && process.platform !== 'win32'
          && (stat.uid !== BigInt(process.getuid!()) || (stat.mode & 0o077n) !== 0n)) throw failure()
        directories.push(directoryIdentity(stat))
      }
      const file = join(directory, name)
      // Bind the leaf identity before and after the batched Windows ACL read.
      const beforeAcl = process.platform === 'win32' ? await lstat(file, { bigint: true }) : undefined
      const ancestorIdentities = await assertOpenCodeLocalCredentialAncestry(directory, beforeAcl ? file : undefined)
      const before = await lstat(file, { bigint: true })
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size < 1n || before.size > BigInt(MAX_BYTES)
        || process.platform !== 'win32' && (before.uid !== BigInt(process.getuid!()) || (before.mode & 0o077n) !== 0n)
        || beforeAcl && identity(beforeAcl) !== identity(before)) throw failure()
      if (process.platform !== 'win32') await assertOpenCodeLocalCredentialFileAcl(file)
      const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
      try {
        const opened = await handle.stat({ bigint: true })
        if (identity(opened) !== identity(before)) throw failure()
        const buffer = Buffer.alloc(MAX_BYTES + 1)
        let length = 0
        while (length < buffer.length) {
          const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length)
          if (!bytesRead) break
          length += bytesRead
        }
        const bytes = buffer.subarray(0, length)
        const after = await handle.stat({ bigint: true })
        const current = await lstat(file, { bigint: true })
        if (BigInt(bytes.length) !== before.size || identity(after) !== identity(before) || identity(current) !== identity(before)) throw failure()
        if (process.platform !== 'win32') await assertOpenCodeLocalCredentialFileAcl(file)
        const currentAncestors = await assertOpenCodeLocalCredentialAncestry(directory, process.platform === 'win32' ? file : undefined)
        if (identity(await handle.stat({ bigint: true })) !== identity(before)
          || identity(await lstat(file, { bigint: true })) !== identity(before)) throw failure()
        if (currentAncestors.length !== ancestorIdentities.length
          || currentAncestors.some((value, index) => value !== ancestorIdentities[index])) throw failure()
        for (const index of [0, 1, 2]) {
          const currentDirectory = join(home, ...['.config', 'opencode', 'agent-teams-credentials'].slice(0, index + 1))
          if (directoryIdentity(await lstat(currentDirectory, { bigint: true })) !== directories[index]) throw failure()
        }
        return { bytes, fileIdentity: identity(before), directories }
      } finally { await handle.close() }
    } catch { throw failure() }
  }
  const original = await observe()
  // This identifies observed metadata only; it is not a content commitment or
  // authorization. Callers must also revalidate bytes using this same capture.
  const fileMetadataFingerprint = createHash('sha256').update(JSON.stringify([
    'agent-teams.opencode.local-credential-file/v1', resolve(input.configPath), input.providerId,
    input.reference, original.fileIdentity, original.directories,
  ])).digest('hex')
  let key: string
  try { key = new TextDecoder('utf-8', { fatal: true }).decode(original.bytes) } catch { throw failure() }
  if (!key || key !== key.trim() || key.length > 8192 || /[\0\r\n]/.test(key)) throw failure()
  let lost = false
  const assertCurrent = async () => {
    if (lost) throw failure()
    try {
      const current = await observe()
      if (lost || current.fileIdentity !== original.fileIdentity || current.directories.some((value, index) => value !== original.directories[index])
        || !current.bytes.equals(original.bytes)) throw failure()
    } catch { lost = true; throw failure() }
  }
  // Pre-rotation Desktop versions used a scoped filename without a random UUID.
  // Derive a stable per-file salt from public file identity, never key bytes.
  const salt = legacyFilename
    ? createHash('sha256').update(JSON.stringify(['agent-teams.opencode.legacy-file-salt/v1', fileMetadataFingerprint])).digest('hex').slice(0, 32)
    : suffix.slice(0, -4).replaceAll('-', '').toLowerCase()
  return { fileMetadataFingerprint, salt,
    async readKey() { await assertCurrent(); return key }, assertCurrent }
}
