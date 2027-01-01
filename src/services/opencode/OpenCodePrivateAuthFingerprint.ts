import { scrypt } from 'node:crypto'

/** Matches the existing Host secret-fingerprint KDF parameters. The salt is
 * public and must be a stable, per-file 128-bit identity; callers must never
 * replace it with a hash of secret material. */
export type OpenCodePrivateAuthKdf = Readonly<{ version: 1; salt: string }>

type Job = {
  bytes: Buffer
  salt: Buffer
  resolve(value: string): void
  reject(error: Error): void
}

const pending: Job[] = []
const MAX_BYTES = 8 * 1024 * 1024
let retainedBytes = 0
let active = false
const failure = () => new Error('OpenCode private auth fingerprint unavailable')

/** Bounded process-wide derivation; inputs remain owned until the crypto
 * callback settles, even when a caller no longer waits for the result. */
export function deriveOpenCodePrivateAuthFingerprint(input: Uint8Array,
  descriptor: OpenCodePrivateAuthKdf): Promise<string> {
  if (!(input instanceof Uint8Array) || input.byteLength < 1 || input.byteLength > 2 * 1024 * 1024
    || !descriptor || descriptor.version !== 1 || typeof descriptor.salt !== 'string' || !/^[a-f0-9]{32}$/.test(descriptor.salt)
    || active && pending.length >= 8 || retainedBytes + input.byteLength > MAX_BYTES) {
    return Promise.reject(failure())
  }
  const bytes = Buffer.from(input)
  const salt = Buffer.from(descriptor.salt, 'hex')
  retainedBytes += bytes.length
  return new Promise((resolve, reject) => {
    pending.push({ bytes, salt, resolve, reject })
    startNext()
  })
}

function startNext(): void {
  if (active) return
  const job = pending.shift()
  if (!job) return
  active = true
  let completed = false
  const complete = (error: Error | null, derived?: Buffer) => {
    if (completed) return
    completed = true
    try {
      if (error || !derived || derived.length !== 32) job.reject(failure())
      else job.resolve(derived.toString('hex'))
    } finally {
      job.bytes.fill(0)
      job.salt.fill(0)
      derived?.fill(0)
      retainedBytes -= job.bytes.length
      active = false
      startNext()
    }
  }
  try { scrypt(job.bytes, job.salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, complete) }
  catch { complete(failure()) }
}
