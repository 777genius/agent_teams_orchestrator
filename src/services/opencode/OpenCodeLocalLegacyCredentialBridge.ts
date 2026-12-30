import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { assertOpenCodeLocalCredentialAncestry, assertOpenCodeLocalCredentialFileAcl, captureOpenCodeLocalCredentialFile } from './OpenCodeLocalCredentialFile.js'

const prefix = '{file:~/.config/opencode/agent-teams-credentials/'
const unavailable = () => new Error('OpenCode selected local credential bridge is unavailable or changed')
type Source = Readonly<{ reference: string; configPath: string; readKey(): Promise<string>; assertCurrent(): Promise<void> }>

function filename(source: Source): string | null {
  if (!source.reference.startsWith(prefix) || !source.reference.endsWith('}')) return null
  const name = source.reference.slice(prefix.length, -1)
  if (!/^[a-z0-9][a-z0-9._-]{0,190}\.key$/i.test(name)) throw unavailable()
  return name
}

/** Materialize only the selected old ~/ reference inside the private profile.
 * Never overwrite an existing leaf; every reuse compares it to the source. */
export async function prepareOpenCodeLocalLegacyCredentialBridge(home: string, providerId: string,
  source: Source, signal?: AbortSignal): Promise<void> {
  const name = filename(source)
  if (!name) return
  signal?.throwIfAborted()
  const key = await source.readKey()
  let directory = await realpath(home)
  const profileHome = directory
  for (const segment of ['.config', 'opencode', 'agent-teams-credentials']) {
    directory = join(directory, segment)
    await mkdir(directory, { mode: 0o700 }).catch(error => {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
    })
    const stat = await lstat(directory)
    if (!stat.isDirectory() || stat.isSymbolicLink() || process.platform !== 'win32'
      && (stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)) throw unavailable()
  }
  const file = join(directory, name)
  const initialAncestry = await assertOpenCodeLocalCredentialAncestry(directory)
  let created: { dev: number; ino: number } | undefined
  try {
    try {
      const handle = await open(file, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600)
      try {
        const stat = await handle.stat()
        created = { dev: stat.dev, ino: stat.ino }
        // On Windows creation inherits ACLs; inspect them before any secret is
        // written. A rejected new leaf remains empty and is cleaned below.
        if (process.platform !== 'win32') await assertOpenCodeLocalCredentialFileAcl(file)
        const currentAncestry = await assertOpenCodeLocalCredentialAncestry(directory, process.platform === 'win32' ? file : undefined)
        const current = await lstat(file)
        if (current.isSymbolicLink() || current.dev !== stat.dev || current.ino !== stat.ino
          || currentAncestry.length !== initialAncestry.length
          || currentAncestry.some((value, index) => value !== initialAncestry[index])) throw unavailable()
        await handle.writeFile(key, 'utf8')
        await handle.sync()
      } finally { await handle.close() }
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
    }
    signal?.throwIfAborted()
    if (await realpath(home) !== profileHome) throw unavailable()
    await assertOpenCodeLocalLegacyCredentialBridge(home, providerId, source)
  } catch (error) {
    if (created) {
      const current = await lstat(file).catch(() => null)
      if (current && !current.isSymbolicLink() && current.dev === created.dev && current.ino === created.ino) {
        await unlink(file).catch(() => undefined)
      }
    }
    if (signal?.aborted) signal.throwIfAborted()
    throw unavailable()
  }
}

/** A missing legacy copy can be repaired by profile preparation; existing copies remain fail-closed. */
export async function readOpenCodeLocalLegacyCredentialBridgeState(home: string, providerId: string,
  source: Source): Promise<'absent' | 'current'> {
  const name = filename(source)
  if (!name) return 'current'
  try {
    await lstat(join(home, '.config', 'opencode', 'agent-teams-credentials', name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return 'absent'
    throw unavailable()
  }
  await assertOpenCodeLocalLegacyCredentialBridge(home, providerId, source)
  return 'current'
}

export async function assertOpenCodeLocalLegacyCredentialBridge(home: string, providerId: string,
  source: Source): Promise<void> {
  if (!filename(source)) return
  try {
    const staged = await captureOpenCodeLocalCredentialFile({ home, providerId, configPath: source.configPath, reference: source.reference })
    const expected = await source.readKey()
    if (await staged.readKey() !== expected) throw unavailable()
    await source.assertCurrent()
    await staged.assertCurrent()
  } catch { throw unavailable() }
}
