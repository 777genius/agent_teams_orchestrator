import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fingerprintOpenCodePrivateAuthFile } from '../OpenCodePrivateAuthFileFingerprint.js'
import { readOpenCodeV2SelectedAuth } from './OpenCodeV2ExecutionOAuth.js'
import type { SelectedExecutionProfile } from './OpenCodeV2ExecutionBinding.js'
import { assertOpenCodeV2PrivateAuthority, isOpenCodeV2PrivateAuthorityFailure } from './OpenCodeV2PrivateAuthority.js'

test('native V2 reads only a private KDF-bound selected key and rejects a changed store', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-v2-private-auth-')))
  try {
    const dir = join(root, 'data', 'opencode'), file = join(dir, 'auth.json')
    await mkdir(dir, { recursive: true })
    await writeFile(file, JSON.stringify({ 'local-lab': { type: 'api', key: 'TEST-key' } }), { mode: 0o600 })
    const kdf = { version: 1, salt: '0123456789abcdeffedcba9876543210' } as const
    const fingerprint = await fingerprintOpenCodePrivateAuthFile(file, kdf)
    const profile = { root, selection: { model: { providerID: 'local-lab' } },
      privateAuth: { kdf, fingerprint } } as unknown as SelectedExecutionProfile
    const selected = await readOpenCodeV2SelectedAuth(profile)
    expect(selected.credential).toEqual({ type: 'api', key: 'TEST-key' })
    expect(JSON.stringify(profile)).not.toContain('TEST-key')
    await expect(readOpenCodeV2SelectedAuth({ ...profile, authSha256: 'a'.repeat(64) })).rejects.toThrow()
    await writeFile(file, JSON.stringify({ 'local-lab': { type: 'api', key: 'TEST-rotated' } }), { mode: 0o600 })
    await expect(selected.check()).rejects.toThrow()
    await expect(readOpenCodeV2SelectedAuth(profile)).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('only an original private authority failure is classified; cancellation and timeout stay distinct', async () => {
  const profile = { privateAuth: { source: {} }, selection: { model: { providerID: 'test' } } } as unknown as SelectedExecutionProfile
  const failure = await assertOpenCodeV2PrivateAuthority(profile, Date.now() + 5000).catch(error => error)
  expect(failure).toMatchObject({ message: 'execution_selected_auth_changed' })
  expect(isOpenCodeV2PrivateAuthorityFailure(failure)).toBe(true)
  expect(isOpenCodeV2PrivateAuthorityFailure(new Error('execution_selected_auth_changed'))).toBe(false)
  const aborted = new AbortController(), reason = new Error('TEST-cancelled')
  aborted.abort(reason)
  expect(await assertOpenCodeV2PrivateAuthority(profile, Date.now() + 5000, aborted.signal).catch(error => error)).toBe(reason)
  const timeout = await assertOpenCodeV2PrivateAuthority(profile, Date.now() - 1).catch(error => error)
  expect(timeout).toMatchObject({ message: 'execution_timeout' })
  expect(isOpenCodeV2PrivateAuthorityFailure(timeout)).toBe(false)
})
