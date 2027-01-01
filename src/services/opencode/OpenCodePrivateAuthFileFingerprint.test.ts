import { expect, test } from 'bun:test'
import { mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprintOpenCodePrivateAuthFile } from './OpenCodePrivateAuthFileFingerprint.js'

const kdf = { version: 1, salt: '0123456789abcdeffedcba9876543210' } as const

test('binds a private file to its exact bytes', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-private-auth-')))
  try {
    const file = join(root, 'auth.json')
    await writeFile(file, 'TEST-secret', { mode: 0o600 })
    const first = await fingerprintOpenCodePrivateAuthFile(file, kdf)
    expect(first).toBe('d4d09d94d7fe17c8ace54ac796ff044e722dec93491b3f57fe1323fe05ea0746')
    await writeFile(join(root, 'next'), 'TEST-secret', { mode: 0o600 })
    await rename(join(root, 'next'), file)
    expect(await fingerprintOpenCodePrivateAuthFile(file, kdf)).toBe(first)
    await writeFile(file, 'TEST-other', { mode: 0o600 })
    expect(await fingerprintOpenCodePrivateAuthFile(file, kdf)).not.toBe(first)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('refuses a symlink and private-file permission violations', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-private-auth-')))
  try {
    const file = join(root, 'auth.json'), link = join(root, 'link')
    await writeFile(file, 'TEST-secret', { mode: 0o644 })
    if (process.platform !== 'win32') await expect(fingerprintOpenCodePrivateAuthFile(file, kdf)).rejects.toThrow()
    if (process.platform !== 'win32') {
      await symlink(file, link)
      await expect(fingerprintOpenCodePrivateAuthFile(link, kdf)).rejects.toThrow()
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})
