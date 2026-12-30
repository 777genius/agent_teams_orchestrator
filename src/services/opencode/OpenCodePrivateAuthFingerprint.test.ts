import { expect, test } from 'bun:test'
import { deriveOpenCodePrivateAuthFingerprint } from './OpenCodePrivateAuthFingerprint.js'

const descriptor = { version: 1, salt: '0123456789abcdeffedcba9876543210' } as const

test('private auth fingerprints bind bytes and salt without modifying caller input', async () => {
  const input = Buffer.from('TEST-secret')
  const first = await deriveOpenCodePrivateAuthFingerprint(input, descriptor)
  expect(first).toBe('d4d09d94d7fe17c8ace54ac796ff044e722dec93491b3f57fe1323fe05ea0746')
  expect(input.toString()).toBe('TEST-secret')
  expect(await deriveOpenCodePrivateAuthFingerprint(input, descriptor)).toBe(first)
  expect(await deriveOpenCodePrivateAuthFingerprint(Buffer.from('TEST-secreu'), descriptor)).not.toBe(first)
  expect(await deriveOpenCodePrivateAuthFingerprint(input, { ...descriptor, salt: '1023456789abcdeffedcba9876543210' })).not.toBe(first)
})

test('rejects malformed and oversized inputs without exposing them', async () => {
  for (const [bytes, kdf] of [
    [Buffer.alloc(0), descriptor],
    [Buffer.alloc(2 * 1024 * 1024 + 1), descriptor],
    [Buffer.from('TEST-secret'), { version: 1, salt: 'TEST-secret' }],
    [Buffer.from('TEST-secret'), { version: 2, salt: descriptor.salt }],
  ] as const) {
    await expect(deriveOpenCodePrivateAuthFingerprint(bytes, kdf as typeof descriptor)).rejects.toThrow(
      'OpenCode private auth fingerprint unavailable',
    )
  }
})

test('bounds concurrent derivations and recovers after the queue drains', async () => {
  const jobs = Array.from({ length: 10 }, () => deriveOpenCodePrivateAuthFingerprint(Buffer.from('TEST-secret'), descriptor))
  const results = await Promise.allSettled(jobs)
  expect(results.filter(value => value.status === 'fulfilled')).toHaveLength(9)
  expect(results.filter(value => value.status === 'rejected')).toHaveLength(1)
  expect(await deriveOpenCodePrivateAuthFingerprint(Buffer.from('TEST-secret'), descriptor))
    .toBe('d4d09d94d7fe17c8ace54ac796ff044e722dec93491b3f57fe1323fe05ea0746')
})
