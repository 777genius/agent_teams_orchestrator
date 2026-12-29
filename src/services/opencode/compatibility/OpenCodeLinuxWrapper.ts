import { open, realpath } from 'node:fs/promises'
import path from 'node:path'

/** Resolve a transparent Linux shell exec wrapper to its target; other inputs stay unchanged.
 * The platform defaults to the current process. Shell code is never interpreted or executed. */
export async function resolveOpenCodeLinuxWrapper(
  selected: string, platform: NodeJS.Platform = process.platform,
): Promise<string> {
  if (platform !== 'linux') return selected
  const handle = await open(selected, 'r').catch(() => { throw new Error('identity_mismatch') })
  try {
    const before = await handle.stat()
    if (!before.isFile() || before.size > 4096) return selected
    const bytes = Buffer.alloc(before.size + 1)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    const after = await handle.stat()
    if (bytesRead !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs ||
        after.ino !== before.ino || after.dev !== before.dev) throw new Error('identity_mismatch')
    const text = bytes.subarray(0, bytesRead).toString('utf8')
    const match = /^#![ \t]*\/bin\/(?:sh|bash)[ \t]*\r?\n[ \t]*exec[ \t]+(?:"(\/[a-zA-Z0-9_./+@-]+)"|(\/[a-zA-Z0-9_./+@-]+))[ \t]+"\$@"[ \t]*(?:\r?\n)?$/.exec(text)
    const target = match?.[1] ?? match?.[2]
    if (!target || path.basename(target) !== 'opencode') return selected
    let resolved: string
    try { resolved = await realpath(target) } catch { throw new Error('identity_mismatch') }
    if (resolved === selected) throw new Error('identity_mismatch')
    return resolved
  } catch {
    throw new Error('identity_mismatch')
  } finally { await handle.close() }
}
