import { constants } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import type { BigIntStats } from 'node:fs'
import { deriveOpenCodePrivateAuthFingerprint, type OpenCodePrivateAuthKdf } from './OpenCodePrivateAuthFingerprint.js'

const failure = () => new Error('OpenCode private auth file changed or is unavailable')
const identity = (stat: BigIntStats) => [stat.dev, stat.ino, stat.mode, stat.uid, stat.nlink,
  stat.size, stat.mtimeNs, stat.ctimeNs].join(':')

/** Fingerprint a single private auth file without publishing a fast digest of
 * its contents. Recheck the open file and its directory entry after the KDF. */
export async function fingerprintOpenCodePrivateAuthFile(file: string, kdf: OpenCodePrivateAuthKdf,
  signal?: AbortSignal): Promise<string> {
  let bytes: Buffer | undefined
  try {
    signal?.throwIfAborted()
    const before = await lstat(file, { bigint: true })
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size < 1n
      || before.size > 128n * 1024n || process.platform !== 'win32'
      && (before.uid !== BigInt(process.getuid!()) || (before.mode & 0o077n) !== 0n)
      || await realpath(file) !== file) throw failure()
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      if (identity(await handle.stat({ bigint: true })) !== identity(before)) throw failure()
      bytes = Buffer.alloc(Number(before.size))
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) throw failure()
        offset += bytesRead
      }
      if (identity(await handle.stat({ bigint: true })) !== identity(before)) throw failure()
      const fingerprint = await deriveOpenCodePrivateAuthFingerprint(bytes, kdf)
      signal?.throwIfAborted()
      if (identity(await handle.stat({ bigint: true })) !== identity(before)
        || identity(await lstat(file, { bigint: true })) !== identity(before) || await realpath(file) !== file) throw failure()
      return fingerprint
    } finally { await handle.close() }
  } catch {
    signal?.throwIfAborted()
    throw failure()
  }
  finally { bytes?.fill(0) }
}
