import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import type { BigIntStats } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { captureOpenCodeLocalCredentialFile } from './OpenCodeLocalCredentialFile.js'
import { deriveOpenCodePrivateAuthFingerprint, type OpenCodePrivateAuthKdf } from './OpenCodePrivateAuthFingerprint.js'

type ConfigSource = Readonly<{ path: string; fingerprint: string | null }>
export type OpenCodeLocalAuthorityDescriptor = Readonly<{
  version: 1; home: string; projectPath: string; configPath: string; providerId: string; reference: string
  kdf: OpenCodePrivateAuthKdf; selectedAuthIdentity: `known:${string}`; keyMetadataFingerprint: string; sources: readonly ConfigSource[]
}>
const unavailable = () => new Error('OpenCode selected local authority changed or is unavailable')
const statIdentity = (stat: BigIntStats) => [stat.dev, stat.ino, stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')

/** Keep public source paths and slow fingerprints only. Config bytes can include
 * unrelated secrets, so never place them or their fast hashes into a receipt. */
async function fingerprintConfigFile(file: string, kdf: OpenCodePrivateAuthKdf): Promise<string | null> {
  let bytes: Buffer | undefined, input: Buffer | undefined
  try {
    const source = await lstat(file, { bigint: true }).catch(error => {
      if (error && typeof error === 'object' && 'code' in error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null
      throw error
    })
    if (!source) return null
    const resolved = await realpath(file)
    const before = await lstat(resolved, { bigint: true })
    if (!before.isFile() || before.isSymbolicLink() || before.size > 1024n * 1024n) throw unavailable()
    const handle = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      if (statIdentity(await handle.stat({ bigint: true })) !== statIdentity(before)) throw unavailable()
      bytes = Buffer.alloc(Number(before.size))
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw unavailable()
        offset += bytesRead
      }
      if (statIdentity(await handle.stat({ bigint: true })) !== statIdentity(before)) throw unavailable()
      input = Buffer.concat([Buffer.from(JSON.stringify(['agent-teams.opencode.local-config/v1', file,
        resolved, statIdentity(source), statIdentity(before)]) + '\0'), bytes])
      const fingerprint = await deriveOpenCodePrivateAuthFingerprint(input, kdf)
      if (statIdentity(await handle.stat({ bigint: true })) !== statIdentity(before)
        || statIdentity(await lstat(resolved, { bigint: true })) !== statIdentity(before)
        || statIdentity(await lstat(file, { bigint: true })) !== statIdentity(source)
        || await realpath(file) !== resolved) throw unavailable()
      return fingerprint
    } finally { await handle.close() }
  } catch { throw unavailable() }
  finally { bytes?.fill(0); input?.fill(0) }
}

async function verifyKey(input: OpenCodeLocalAuthorityDescriptor): Promise<void> {
  const captured = await captureOpenCodeLocalCredentialFile(input)
  if (captured.salt !== input.kdf.salt || captured.fileMetadataFingerprint !== input.keyMetadataFingerprint) throw unavailable()
  await assertOpenCodeLocalAuthorityMatchesKey(input, await captured.readKey())
  await captured.assertCurrent()
}

/** Bind the value actually staged for native execution to the selected source. */
export async function assertOpenCodeLocalAuthorityMatchesKey(input: OpenCodeLocalAuthorityDescriptor, key: string): Promise<void> {
  validate(input)
  if (typeof key !== 'string' || key.length === 0 || key.length > 8192) throw unavailable()
  const bytes = Buffer.from(JSON.stringify(['agent-teams.opencode.local-key/v1', input.providerId, key]))
  try {
    if (`known:${await deriveOpenCodePrivateAuthFingerprint(bytes, input.kdf)}` !== input.selectedAuthIdentity) throw unavailable()
  } finally { bytes.fill(0) }
}

function validate(input: OpenCodeLocalAuthorityDescriptor): void {
  if (!input || input.version !== 1 || !isAbsolute(input.home) || !isAbsolute(input.projectPath) || !isAbsolute(input.configPath)
    || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(input.providerId)
    || !/^known:[a-f0-9]{64}$/.test(input.selectedAuthIdentity)
    || !/^[a-f0-9]{64}$/.test(input.keyMetadataFingerprint)
    || !input.kdf || input.kdf.version !== 1 || !/^[a-f0-9]{32}$/.test(input.kdf.salt)
    || !Array.isArray(input.sources) || input.sources.length < 1 || input.sources.length > 11
    || input.sources.some(source => !source || !isAbsolute(source.path)
      || source.fingerprint !== null && !/^[a-f0-9]{64}$/.test(source.fingerprint))
    || new Set(input.sources.map(source => source.path)).size !== input.sources.length
    || !input.sources.some(source => source.path === input.configPath && source.fingerprint !== null)
    || !['opencode.json', 'opencode.jsonc', '.opencode/opencode.json', '.opencode/opencode.jsonc']
      .every(name => input.sources.some(source => source.path === join(input.projectPath, name)))) throw unavailable()
}

export async function captureOpenCodeLocalAuthorityDescriptor(input: Omit<OpenCodeLocalAuthorityDescriptor, 'version' | 'sources'> & {
  configPaths: readonly string[]
}): Promise<OpenCodeLocalAuthorityDescriptor> {
  const sources: ConfigSource[] = []
  if (!Array.isArray(input.configPaths) || input.configPaths.length > 11) throw unavailable()
  for (const file of input.configPaths) sources.push({ path: file, fingerprint: await fingerprintConfigFile(file, input.kdf) })
  const descriptor: OpenCodeLocalAuthorityDescriptor = { version: 1, home: input.home, projectPath: input.projectPath, configPath: input.configPath,
    providerId: input.providerId, reference: input.reference, kdf: input.kdf,
    selectedAuthIdentity: input.selectedAuthIdentity, keyMetadataFingerprint: input.keyMetadataFingerprint, sources }
  await assertOpenCodeLocalAuthorityDescriptor(descriptor)
  return descriptor
}

export async function assertOpenCodeLocalAuthorityDescriptor(input: OpenCodeLocalAuthorityDescriptor): Promise<void> {
  try {
    validate(input)
    if (await realpath(input.projectPath) !== input.projectPath) throw unavailable()
    for (const source of input.sources) if (await fingerprintConfigFile(source.path, input.kdf) !== source.fingerprint) throw unavailable()
    await verifyKey(input)
  } catch { throw unavailable() }
}
