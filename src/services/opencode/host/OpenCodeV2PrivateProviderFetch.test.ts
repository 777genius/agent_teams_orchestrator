import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOpenCodeV2PrivateProviderFetch, selectedOpenCodeV2PrivateProviderURL,
  snapshotOpenCodeV2PrivateProviderMetadata, equalOpenCodeV2PrivateProviderSnapshots,
  disposeOpenCodeV2PrivateProviderSnapshot } from './OpenCodeV2PrivateProviderFetch.js'
import type { SelectedExecutionProfile } from './OpenCodeV2ExecutionBinding.js'

test('selected provider requests are checked at fetch; unrelated traffic and redirects remain bounded', async () => {
  const events: string[] = [], controller = new AbortController()
  let current = true
  const original = Object.assign(async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    events.push(`fetch:${init?.redirect ?? 'default'}`); return Response.json({ ok: true })
  }, { preconnect: () => {} }) as typeof fetch
  const guarded = createOpenCodeV2PrivateProviderFetch({ baseURL: 'http://127.0.0.1:19001/v1', key: 'TEST-private-key',
    signal: controller.signal, verify: async () => { events.push('verify'); if (!current) throw new Error('TEST-revoked') } }, original)
  await guarded('http://127.0.0.1:19001/mcp', { method: 'POST' })
  expect(events).toEqual(['fetch:default'])
  await guarded('http://127.0.0.1:19001/v1/chat/completions', { method: 'POST',
    headers: { authorization: 'Bearer TEST-private-key' }, redirect: 'follow' })
  expect(events).toEqual(['fetch:default', 'verify', 'fetch:error'])
  current = false
  await expect(guarded('http://127.0.0.1:19001/v1/chat/completions', { method: 'POST' })).rejects.toThrow('TEST-revoked')
  expect(events).toEqual(['fetch:default', 'verify', 'fetch:error', 'verify'])
  await expect(guarded('http://127.0.0.1:19002/v1/chat/completions', {
    headers: { authorization: 'Bearer TEST-private-key' },
  })).rejects.toThrow('execution_selected_auth_changed')
  await expect(guarded(new Request('http://127.0.0.1:19001/v10/chat', {
    headers: { authorization: 'Bearer TEST-private-key' },
  }))).rejects.toThrow('execution_selected_auth_changed')
  await expect(guarded('http://127.0.0.1:19002/v1/chat', { headers: { 'x-api-key': 'TEST-private-key' } }))
    .rejects.toThrow('execution_selected_auth_changed')
  await expect(guarded('http://127.0.0.1:19002/v1/chat', { headers: { authorization: 'bearer TEST-private-key' } }))
    .rejects.toThrow('execution_selected_auth_changed')
  await expect(guarded('http://127.0.0.1:19002/v1/chat?key=TEST-private-key'))
    .rejects.toThrow('execution_selected_auth_changed')
  expect(events).toEqual(['fetch:default', 'verify', 'fetch:error', 'verify'])
})

test('the fetch fence accepts only the selected OpenAI-compatible package and endpoint', () => {
  const provider = { package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: 'http://127.0.0.1:19001/v1' },
    models: { model: {} } }
  const profile = (value: unknown) => ({ privateAuth: {}, selection: { model: { providerID: 'local-lab', id: 'model' } },
    config: { content: JSON.stringify({ providers: { 'local-lab': value } }) } }) as SelectedExecutionProfile
  expect(selectedOpenCodeV2PrivateProviderURL(profile(provider))).toBe('http://127.0.0.1:19001/v1')
  for (const changed of [
    { ...provider, package: 'aisdk:other' },
    { ...provider, settings: { ...provider.settings, apiKey: 'TEST-extra' } },
    { ...provider, models: { model: { package: 'aisdk:other' } } },
    { ...provider, models: { model: { settings: { baseURL: 'http://127.0.0.1:19002/v1' } } } },
  ]) expect(() => selectedOpenCodeV2PrivateProviderURL(profile(changed))).toThrow('execution_selected_auth_unbound')
})

test('cancellation during provider verification prevents the later native request', async () => {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const controller = new AbortController(); let calls = 0
  const original = Object.assign(async () => { calls++; return Response.json({}) }, { preconnect: () => {} }) as typeof fetch
  const guarded = createOpenCodeV2PrivateProviderFetch({ baseURL: 'http://127.0.0.1:19001/v1', key: 'TEST-private-key',
    signal: controller.signal, verify: async () => { entered.resolve(); await release.promise } }, original)
  const pending = guarded('http://127.0.0.1:19001/v1/chat/completions', { method: 'POST' })
  await entered.promise
  controller.abort(); release.resolve()
  await expect(pending).rejects.toThrow()
  expect(calls).toBe(0)
})

test('child shutdown still aborts an already invoked provider request', async () => {
  const controller = new AbortController(), entered = Promise.withResolvers<void>()
  const original = Object.assign(async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    entered.resolve()
    return await new Promise<Response>((_resolve, reject) => {
      init!.signal!.addEventListener('abort', () => reject(new Error('TEST-aborted')), { once: true })
    })
  }, { preconnect: () => {} }) as typeof fetch
  const guarded = createOpenCodeV2PrivateProviderFetch({ baseURL: 'http://127.0.0.1:19001/v1', key: 'TEST-private-key',
    signal: controller.signal, verify: async () => {} }, original)
  const pending = guarded('http://127.0.0.1:19001/v1/chat/completions', { method: 'POST' })
  await entered.promise
  controller.abort()
  await expect(pending).rejects.toThrow('TEST-aborted')
})

test('metadata fence detects replacement, creation and same-size changes without retaining contents', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-private-provider-metadata-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project'), authDir = join(root, 'data', 'opencode')
    await mkdir(home); await mkdir(project); await mkdir(authDir, { recursive: true })
    const config = join(project, 'opencode.json'), absent = join(project, 'opencode.jsonc')
    const key = join(home, 'TEST-key'), auth = join(authDir, 'auth.json')
    await writeFile(config, 'TEST-config-A'); await writeFile(key, 'TEST-secret-A'); await writeFile(auth, 'TEST-auth-A')
    const profile = { root, privateAuth: { source: { home, reference: `{file:${key}}`,
      sources: [{ path: config }, { path: absent }] } } } as unknown as SelectedExecutionProfile
    const first = snapshotOpenCodeV2PrivateProviderMetadata(profile)
    const differs = (before: object) => {
      const after = snapshotOpenCodeV2PrivateProviderMetadata(profile)
      try { return !equalOpenCodeV2PrivateProviderSnapshots(before, after) }
      finally { disposeOpenCodeV2PrivateProviderSnapshot(after) }
    }
    expect(JSON.stringify(first)).not.toContain('TEST-secret-A'); expect(JSON.stringify(first)).not.toContain('TEST-auth-A')
    await writeFile(absent, '{}'); expect(differs(first)).toBe(true)
    await rm(absent)
    const beforeContentChange = snapshotOpenCodeV2PrivateProviderMetadata(profile), metadata = await stat(config)
    await writeFile(config, 'TEST-config-B'); await utimes(config, metadata.atime, metadata.mtime)
    expect(differs(beforeContentChange)).toBe(true)
    const beforeReplacement = snapshotOpenCodeV2PrivateProviderMetadata(profile)
    await writeFile(key + '.next', 'TEST-secret-A'); await rename(key + '.next', key)
    expect(differs(beforeReplacement)).toBe(true)
    for (const value of [first, beforeContentChange, beforeReplacement]) disposeOpenCodeV2PrivateProviderSnapshot(value)
    expect(equalOpenCodeV2PrivateProviderSnapshots(first, first)).toBe(false)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('a metadata change during slow verification prevents the provider request', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-private-provider-fence-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project'), authDir = join(root, 'data', 'opencode')
    await mkdir(home); await mkdir(project); await mkdir(authDir, { recursive: true })
    const config = join(project, 'opencode.json'), key = join(home, 'TEST-key')
    await writeFile(config, '{}'); await writeFile(key, 'TEST-secret-A'); await writeFile(join(authDir, 'auth.json'), '{}')
    const profile = { root, privateAuth: { source: { home, reference: `{file:${key}}`, sources: [{ path: config }] } } } as unknown as SelectedExecutionProfile
    let calls = 0
    const original = Object.assign(async () => { calls++; return Response.json({}) }, { preconnect: () => {} }) as typeof fetch
    const guarded = createOpenCodeV2PrivateProviderFetch({ baseURL: 'http://127.0.0.1:19001/v1', key: 'TEST-secret-A',
      signal: new AbortController().signal, verify: async () => {
        const before = snapshotOpenCodeV2PrivateProviderMetadata(profile)
        await writeFile(key, 'TEST-secret-B')
        return { check() {
          const after = snapshotOpenCodeV2PrivateProviderMetadata(profile)
          try { if (!equalOpenCodeV2PrivateProviderSnapshots(before, after)) throw new Error('TEST-source-changed') }
          finally { disposeOpenCodeV2PrivateProviderSnapshot(after) }
        }, dispose() { disposeOpenCodeV2PrivateProviderSnapshot(before) } }
      } }, original)
    await expect(guarded('http://127.0.0.1:19001/v1/chat/completions', { method: 'POST' })).rejects.toThrow('TEST-source-changed')
    expect(calls).toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})
