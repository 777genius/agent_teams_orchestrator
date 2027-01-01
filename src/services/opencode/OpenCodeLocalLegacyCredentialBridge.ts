import { constants } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, open, readdir, realpath, unlink } from 'node:fs/promises'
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

// A crash after link() but before unlink() leaves two names for the same
// complete inode. Remove only bridge-owned staging names bound to that inode;
// the normal capture below still rejects any remaining hard links or bad data.
async function retirePublishedStagingLinks(file: string, directory: string): Promise<void> {
  const target = await lstat(file, { bigint: true }).catch(error => {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw error
  })
  if (!target || !target.isFile() || target.isSymbolicLink() || target.nlink <= 1n) return
  for (const name of await readdir(directory)) {
    if (!/^\.agent-teams-stage-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(name)) continue
    const candidate = join(directory, name)
    const stat = await lstat(candidate, { bigint: true }).catch(() => null)
    if (stat && stat.isFile() && !stat.isSymbolicLink() && stat.dev === target.dev && stat.ino === target.ino) {
      await unlink(candidate).catch(error => {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
      })
    }
  }
}

async function removeOwnedStaging(file: string, identity: { dev: bigint; ino: bigint }): Promise<void> {
  const current = await lstat(file, { bigint: true }).catch(error => {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null
    throw error
  })
  if (!current) return
  if (!current.isFile() || current.isSymbolicLink() || current.dev !== identity.dev || current.ino !== identity.ino) throw unavailable()
  await unlink(file).catch(error => {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
  })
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
  const staging = join(directory, `.agent-teams-stage-${randomUUID()}`)
  const initialAncestry = await assertOpenCodeLocalCredentialAncestry(directory)
  let staged: { dev: bigint; ino: bigint } | undefined
  try {
    await retirePublishedStagingLinks(file, directory)
    try {
      const handle = await open(staging, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600)
      try {
        const stat = await handle.stat({ bigint: true })
        staged = { dev: stat.dev, ino: stat.ino }
        // On Windows creation inherits ACLs; inspect them before any secret is
        // written. A rejected new leaf remains empty and is cleaned below.
        if (process.platform !== 'win32') await assertOpenCodeLocalCredentialFileAcl(staging)
        const currentAncestry = await assertOpenCodeLocalCredentialAncestry(directory, process.platform === 'win32' ? staging : undefined)
        const current = await lstat(staging, { bigint: true })
        if (current.isSymbolicLink() || current.dev !== stat.dev || current.ino !== stat.ino
          || currentAncestry.length !== initialAncestry.length
          || currentAncestry.some((value, index) => value !== initialAncestry[index])) throw unavailable()
        await handle.writeFile(key, 'utf8')
        await handle.sync()
      } finally { await handle.close() }
      signal?.throwIfAborted()
      await link(staging, file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error
    }
    if (staged) {
      await removeOwnedStaging(staging, staged)
      staged = undefined
    }
    await retirePublishedStagingLinks(file, directory)
    signal?.throwIfAborted()
    if (await realpath(home) !== profileHome) throw unavailable()
    await assertOpenCodeLocalLegacyCredentialBridge(home, providerId, source)
  } catch (error) {
    if (signal?.aborted) signal.throwIfAborted()
    throw unavailable()
  } finally {
    if (staged) {
      await removeOwnedStaging(staging, staged).catch(() => undefined)
    }
  }
}

/** A missing legacy copy can be repaired by profile preparation; existing copies remain fail-closed. */
export async function readOpenCodeLocalLegacyCredentialBridgeState(home: string, providerId: string,
  source: Source): Promise<'absent' | 'current'> {
  const name = filename(source)
  if (!name) return 'current'
  const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
  const file = join(directory, name)
  try {
    await lstat(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return 'absent'
    throw unavailable()
  }
  await assertOpenCodeLocalCredentialAncestry(directory)
  await retirePublishedStagingLinks(file, directory)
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
