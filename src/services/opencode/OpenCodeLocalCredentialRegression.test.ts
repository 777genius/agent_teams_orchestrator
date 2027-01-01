import { expect, test } from 'bun:test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, unlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OpenCodeProfileManager, buildManagedConfigFingerprint, captureOpenCodeSelectedLocalAuthority, materializeOpenCodeSelectedScopeAuth, materializeOpenCodeV2CatalogScope, resolveOpenCodeProfileScope, resolveOpenCodeV2CatalogProfileScope } from './OpenCodeProfileManager.js'
import { assertOpenCodeLocalAuthorityDescriptor } from './OpenCodeLocalAuthorityDescriptor.js'
import { refreshSelectedProfileAuthority } from './OpenCodeSelectedProfileAuthority.js'
import { effectiveAgentsFixture } from './OpenCodeEffectiveAgents.test-support.js'
import { createOpenCodeV2PreparedMember } from './bridge/OpenCodeV2LaunchPlan.js'
import { assertOpenCodeV2PrivateAuthority } from './host/OpenCodeV2PrivateAuthority.js'
import { OpenCodeV2ExecutionFetch, executionWasNotSubmitted } from './transport/OpenCodeV2ExecutionFetch.js'

test('selected local credential rotation changes the scoped profile without revealing the key', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-issue1316-scope-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await mkdir(project)
    const configPath = join(project, 'opencode.json')
    const hash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const file = join(directory, `local-lab-${hash}-${randomUUID()}.key`)
    await writeFile(file, 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(configPath, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'http://127.0.0.1:19131/v1', apiKey: `{file:${file}}` }, models: { model: {} } } } }))
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    const resolve = () => resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    const first = await resolve()
    await writeFile(join(directory, 'unrelated.key'), 'TEST-other', { mode: 0o600 })
    expect((await resolve()).scopeToken).toBe(first.scopeToken)
    const originalStat = await stat(file)
    await writeFile(file, 'TEST-ELSE-key', { mode: 0o600 })
    await utimes(file, originalStat.atime, originalStat.mtime)
    const rotated = await resolve()
    expect(rotated.scopeToken).not.toBe(first.scopeToken)
    expect(rotated.selectedAuthIdentity).not.toBe(first.selectedAuthIdentity)
    expect(JSON.stringify([first, rotated])).not.toContain('TEST-ONLY-key')
    expect(JSON.stringify([first, rotated])).not.toContain('TEST-ELSE-key')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('a rotated app-owned key is fenced at native prompt transport', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-issue1316-transport-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(project)
    const config = join(project, 'opencode.json')
    const hash = createHash('sha256').update(config).digest('hex').slice(0, 16)
    const keyPath = join(directory, `local-lab-${hash}-${randomUUID()}.key`)
    await writeFile(keyPath, 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(config, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'http://127.0.0.1:19131/v1', apiKey: `{file:${keyPath}}` }, models: { model: {} } } } }))
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    const profiles = join(root, 'profiles'); await mkdir(profiles)
    const prepared = await createOpenCodeV2PreparedMember({ project, scope, model: { providerID: 'local-lab', id: 'model' },
      controller: { type: 'remote', url: 'http://127.0.0.1:19132/mcp', oauth: false } } as never,
    { version: '2.1.4', generation: 'v2', dialect: 'v2-2.1.4' } as never, profiles,
    { teamId: 'TEST-team', runId: 'TEST-run', memberId: 'worker' })
    const deadline = Date.now() + 45000
    await assertOpenCodeV2PrivateAuthority(prepared.profile, deadline)
    const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    let nativeCalls = 0
    const endpoint = 'http://127.0.0.1:1'
    const wire = new OpenCodeV2ExecutionFetch(endpoint, '2.1.4', project, 'TEST-password', { deadline,
      beforePromptSubmission: async signal => { entered.resolve(); await release.promise
        await assertOpenCodeV2PrivateAuthority(prepared.profile, deadline, signal) } },
    async () => { nativeCalls++; return Response.json({}) })
    try {
      const pending = wire.fetch(`${endpoint}/api/session/ses_TEST/prompt`, { method: 'POST',
        body: JSON.stringify({ id: 'msg_TEST', text: 'test input', delivery: 'queue', resume: true }) })
      await entered.promise
      await writeFile(keyPath, 'TEST-ROTATED-key', { mode: 0o600 })
      release.resolve()
      const refusal = await pending.catch(error => error)
      expect(executionWasNotSubmitted(refusal)).toBe(true)
      expect(nativeCalls).toBe(0)
      expect(String(refusal)).not.toContain('TEST-ONLY-key')
      expect(String(refusal)).not.toContain('TEST-ROTATED-key')
    } finally { release.resolve(); await wire.dispose() }
  } finally { await rm(root, { recursive: true, force: true }) }
}, 60000)

test.each(['absolute', 'legacy', 'legacy-scope', 'nested-absolute'] as const)('V2 uses the selected local provider key saved in an %s app credential file', async spelling => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-issue1316-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await mkdir(project, { recursive: true })
    const config = spelling === 'nested-absolute' ? join(project, '.opencode', 'opencode.json') : join(project, 'opencode.json')
    if (spelling === 'nested-absolute') await mkdir(join(project, '.opencode'))
    const scopeHash = createHash('sha256').update(config).digest('hex').slice(0, 16)
    const filename = spelling === 'legacy-scope' ? `local-lab-${scopeHash}.key` : `local-lab-${scopeHash}-${randomUUID()}.key`
    await writeFile(join(directory, filename), 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(config, JSON.stringify({ provider: { 'local-lab': {
      npm: '@ai-sdk/openai-compatible', options: { baseURL: 'http://127.0.0.1:19131/v1',
        apiKey: spelling === 'absolute' || spelling === 'nested-absolute' ? `{file:${join(directory, filename)}}`
          : `{file:~/.config/opencode/agent-teams-credentials/${filename}}` }, models: { model: {} },
    } } }))
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'), CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    await mkdir(join(env.XDG_DATA_HOME, 'opencode'), { recursive: true })
    await writeFile(join(env.XDG_DATA_HOME, 'opencode', 'auth.json'), JSON.stringify({
      'local-lab': { type: 'api', key: 'TEST-UNRELATED-auth-key' },
    }), { mode: 0o600 })
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    await writeFile(join(env.XDG_DATA_HOME, 'opencode', 'auth.json'), '{broken-json')
    expect(await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })).toEqual(scope)
    const authPath = join(root, 'profile', 'auth.json')
    await mkdir(join(root, 'profile'))
    const materialized = await materializeOpenCodeSelectedScopeAuth(scope, project, authPath, 'model', undefined, undefined, true)
    expect(materialized.privateAuthKdf?.version).toBe(1)
    const auth = JSON.parse(await readFile(authPath, 'utf8'))
    expect(auth['local-lab']).toEqual({ type: 'api', key: 'TEST-ONLY-key' })
    expect(JSON.stringify(scope)).not.toContain('TEST-ONLY-key')
    const catalogScope = await resolveOpenCodeV2CatalogProfileScope({ projectPath: project, providerId: 'local-lab', env })
    const catalogPath = join(root, 'profile', 'catalog-auth.json')
    const catalog = await materializeOpenCodeV2CatalogScope(catalogScope, project, catalogPath, { includeSelectedApiKey: true })
    expect(catalog.provider.baseURL).toBe('http://127.0.0.1:19131/v1')
    expect(catalog.provider.models).toHaveProperty('model')
    expect(JSON.parse(await readFile(catalogPath, 'utf8'))).toEqual({})
    expect(JSON.stringify(catalog)).not.toContain('TEST-ONLY-key')
    expect(JSON.stringify(catalog)).not.toContain('TEST-UNRELATED-auth-key')
    const descriptor = await captureOpenCodeSelectedLocalAuthority(scope, project, 'model')
    expect(JSON.stringify(descriptor)).not.toContain('TEST-ONLY-key')
    await assertOpenCodeLocalAuthorityDescriptor(descriptor)
    if (spelling === 'absolute') {
      const profiles = join(root, 'profiles'); await mkdir(profiles)
      const native = { version: '2.1.4', generation: 'v2', dialect: 'v2-2.1.4' }
      const prepared = await createOpenCodeV2PreparedMember({ project, scope, model: { providerID: 'local-lab', id: 'model' },
        controller: { type: 'remote', url: 'http://127.0.0.1:19132/mcp', oauth: false } } as never,
      native as never, profiles, { teamId: 'TEST-team', runId: 'TEST-run', memberId: 'worker' })
      expect(prepared.profile.privateAuth).toBeDefined()
      expect(String(prepared.profile.privateAuth?.source.selectedAuthIdentity)).toBe(scope.selectedAuthIdentity)
      expect(JSON.stringify(prepared)).not.toContain('TEST-ONLY-key')
      await assertOpenCodeLocalAuthorityDescriptor(prepared.profile.privateAuth!.source)
      await assertOpenCodeV2PrivateAuthority(prepared.profile, Date.now() + 15000)
      const unchanged = await readFile(config, 'utf8')
      await writeFile(config, unchanged.replace('19131', '19132'))
      await expect(assertOpenCodeV2PrivateAuthority(prepared.profile, Date.now() + 15000)).rejects.toThrow()
      await writeFile(config, unchanged)
    }
    const originalConfig = await readFile(config, 'utf8')
    await writeFile(config, originalConfig.replace('19131', '19132'))
    await expect(assertOpenCodeLocalAuthorityDescriptor(descriptor)).rejects.toThrow()
    await expect(materializeOpenCodeSelectedScopeAuth(scope, project, join(root, 'profile', 'changed-config.json'), 'model', undefined, undefined, true)).rejects.toThrow()
    await writeFile(config, originalConfig)
    await writeFile(join(directory, filename), 'TEST-ROTATED-key', { mode: 0o600 })
    await expect(materializeOpenCodeSelectedScopeAuth(scope, project, join(root, 'profile', 'second-auth.json'), 'model', undefined, undefined, true)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test.skipIf(process.platform === 'win32')('global Desktop credential remains bound through a home alias', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-global-alias-')))
  try {
    const home = join(root, 'home'), alias = join(root, 'alias'), project = join(root, 'project')
    const configDir = join(home, '.config', 'opencode'), keys = join(configDir, 'agent-teams-credentials')
    await mkdir(keys, { recursive: true, mode: 0o700 }); await mkdir(project); await symlink(home, alias)
    const config = join(configDir, 'opencode.json')
    const hash = createHash('sha256').update(config).digest('hex').slice(0, 16)
    const key = join(keys, `local-lab-${hash}-${randomUUID()}.key`)
    await writeFile(key, 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(config, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'http://127.0.0.1:19131/v1', apiKey: `{file:${key}}` }, models: { model: {} } } } }))
    const env = { HOME: alias, USERPROFILE: alias, XDG_CONFIG_HOME: join(alias, '.config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    expect(scope.selectedAuthIdentity.startsWith('known:')).toBe(true)
    await assertOpenCodeLocalAuthorityDescriptor(await captureOpenCodeSelectedLocalAuthority(scope, project, 'model'))
  } finally { await rm(root, { recursive: true, force: true }) }
}, 60000)

test.skipIf(process.platform === 'win32')('project file authority rejects a config redirected outside the project', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-redirected-project-config-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project'), foreign = join(root, 'foreign')
    const keys = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(keys, { recursive: true, mode: 0o700 }); await mkdir(project); await mkdir(foreign)
    const config = join(foreign, 'opencode.json')
    const hash = createHash('sha256').update(config).digest('hex').slice(0, 16)
    const key = join(keys, `local-lab-${hash}-${randomUUID()}.key`)
    await writeFile(key, 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(config, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'http://127.0.0.1:19131/v1', apiKey: `{file:${key}}` }, models: { model: {} } } } }))
    await symlink(config, join(project, 'opencode.json'))
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(root, 'data'),
      XDG_CACHE_HOME: join(root, 'cache'), CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    await expect(resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })).rejects.toThrow('OpenCode selected project configuration is redirected')
  } finally { await rm(root, { recursive: true, force: true }) }
}, 60000)

test.skipIf(process.platform !== 'win32')('global Desktop credential uses USERPROFILE when HOME differs on Windows', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-global-split-home-')))
  try {
    const home = join(root, 'profile'), otherHome = join(root, 'other'), project = join(root, 'project')
    const configDir = join(home, '.config', 'opencode'), keys = join(configDir, 'agent-teams-credentials')
    await mkdir(keys, { recursive: true, mode: 0o700 }); await mkdir(otherHome); await mkdir(project)
    const config = join(configDir, 'opencode.json')
    const hash = createHash('sha256').update(config).digest('hex').slice(0, 16)
    const key = join(keys, `local-lab-${hash}-${randomUUID()}.key`)
    await writeFile(key, 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(config, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'http://127.0.0.1:19131/v1', apiKey: `{file:${key}}` }, models: { model: {} } } } }))
    const env = { HOME: otherHome, USERPROFILE: home, XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    expect(scope.selectedAuthIdentity.startsWith('known:')).toBe(true)
    await assertOpenCodeLocalAuthorityDescriptor(await captureOpenCodeSelectedLocalAuthority(scope, project, 'model'))
  } finally { await rm(root, { recursive: true, force: true }) }
}, 60000)

test.each(['absolute', 'legacy'] as const)('V1 accepts the selected %s file key only when the native provider matches it', async spelling => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-issue1316-v1-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 })
    await mkdir(project)
    const configPath = join(project, 'opencode.json')
    const scopeHash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const filename = `local-lab-${scopeHash}-${randomUUID()}.key`
    await writeFile(join(directory, filename), 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(configPath, JSON.stringify({ provider: { 'local-lab': {
      npm: '@ai-sdk/openai-compatible', options: { baseURL: 'http://127.0.0.1:19131/v1',
        apiKey: spelling === 'absolute' ? `{file:${join(directory, filename)}}`
          : `{file:~/.config/opencode/agent-teams-credentials/${filename}}` }, models: { model: {} },
    } } }))
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    await mkdir(join(env.XDG_DATA_HOME, 'opencode'), { recursive: true })
    await writeFile(join(env.XDG_DATA_HOME, 'opencode', 'auth.json'), JSON.stringify({
      'local-lab': { type: 'api', key: 'TEST-OTHER-auth-key' },
    }), { mode: 0o600 })
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    const profile = structuredClone(await new OpenCodeProfileManager().prepareProfile(project, { profileScope: scope }))
    if (spelling === 'legacy') {
      expect(await readFile(join(profile.homePath, '.config', 'opencode', 'agent-teams-credentials', filename), 'utf8')).toBe('TEST-ONLY-key')
    }
    expect(scope.selectedAuthIdentity).toMatch(/^known:[a-f0-9]{64}$/)
    expect(profile.selectedManagedAuthIdentity).toBe(scope.selectedAuthIdentity)
    expect(JSON.stringify(JSON.parse(await readFile(profile.managedAuthPath, 'utf8')))).not.toContain('TEST-OTHER-auth-key')
    expect(JSON.stringify([scope, profile])).not.toContain('TEST-ONLY-key')
    await writeFile(join(env.XDG_DATA_HOME, 'opencode', 'auth.json'), JSON.stringify({
      'local-lab': { type: 'api', key: 'TEST-ROTATED-unselected-key' },
    }), { mode: 0o600 })
    const retainedScope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model',
      purpose: 'launch_runtime', env: profile.env, cacheSnapshot: false })
    expect(retainedScope.scopeToken).toBe(scope.scopeToken)
    const live = JSON.parse(JSON.stringify(profile.managedConfig)
      .replace(/\{env:([^}]+)\}/g, (_match, name: string) => profile.env[name] || ''))
    live.provider['local-lab'].options.apiKey = 'TEST-ONLY-key'
    const diagnostics: unknown[] = []
    let rotateDuringEvidence = false
    const host = { profile, baseUrl: 'http://127.0.0.1:19132' }
    const refresh = () => refreshSelectedProfileAuthority({ host, selectedModel: 'local-lab/model',
      expectedBehaviorFingerprint: 'TEST-expected', onRejection: (diagnostic: unknown) => diagnostics.push(diagnostic) } as never, {
      clientFactory: { create: () => ({ getConfig: async () => live,
        listAgents: async () => effectiveAgentsFixture(profile.managedConfig, profile.xdgDataHome) }) },
      mcpManager: { ensureAppMcp: async () => ({ summary: { matchedServerName: 'agent-teams', connected: true } }) },
      collectBehavior: async () => ({ projectBehaviorFingerprint: profile.projectBehaviorFingerprint }),
      buildEvidence: async () => {
        if (rotateDuringEvidence) await writeFile(join(directory, filename), 'TEST-ROTATED-key', { mode: 0o600 })
        return { expectedBehaviorFingerprint: 'TEST-expected' }
      },
    } as never)
    const options = (profile.managedConfig.provider as Record<string, { options: { apiKey: string } }>)['local-lab'].options
    const reference = options.apiKey
    options.apiKey = 'TEST-ONLY-key'
    profile.managedConfigFingerprint = buildManagedConfigFingerprint(profile.managedConfig, profile.env)
    expect(await refresh()).not.toBeNull() // Control: the mocked live host and policies are valid.
    options.apiKey = reference
    profile.managedConfigFingerprint = buildManagedConfigFingerprint(profile.managedConfig, profile.env)
    diagnostics.length = 0
    const ready = await refresh()
    if (ready === null) expect(diagnostics).toContainEqual({ check: 'selected_config_match', fields: ['provider'] })
    expect(ready).not.toBeNull()
    live.provider['local-lab'].options.apiKey = 'TEST-wrong-key'
    diagnostics.length = 0
    expect(await refresh()).toBeNull()
    expect(diagnostics).toContainEqual({ check: 'selected_config_match', fields: ['provider'] })
    live.provider['local-lab'].options.apiKey = 'TEST-ONLY-key'
    rotateDuringEvidence = true
    diagnostics.length = 0
    expect(await refresh()).toBeNull()
    rotateDuringEvidence = false
    expect(await refresh()).toBeNull()
    expect(JSON.stringify(diagnostics)).not.toContain('TEST-ONLY-key')
    expect(JSON.stringify(diagnostics)).not.toContain('TEST-ROTATED-key')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.each([['local-lab', false], ['Local-Lab', false], ['local-lab', true]] as const)('retained global file-key authority tracks %s source with inline=%s', async (providerKey, inline) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-issue1316-global-refresh-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(project)
    const configPath = join(home, '.config', 'opencode', 'opencode.json')
    const hash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const keyFile = join(directory, `local-lab-${hash}-${randomUUID()}.key`)
    await writeFile(keyFile, 'TEST-global-key', { mode: 0o600 })
    const writeConfig = (baseURL: string) => writeFile(configPath, JSON.stringify({ provider: { [providerKey]: {
      npm: '@ai-sdk/openai-compatible', options: { baseURL, apiKey: `{file:${keyFile}}` }, models: { model: {} },
    } } }))
    await writeConfig('http://127.0.0.1:19131/v1')
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
      XDG_DATA_HOME: join(root, 'data'), XDG_CACHE_HOME: join(root, 'cache'),
      ...(inline ? { OPENCODE_CONFIG_CONTENT: JSON.stringify({ provider: { [providerKey]: { options: { timeout: 12345 } } } }) } : {}),
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    const profile = await new OpenCodeProfileManager().prepareProfile(project, { profileScope: scope })
    const refresh = () => resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model',
      purpose: 'launch_runtime', env: profile.env, cacheSnapshot: false })
    expect((await refresh()).scopeToken).toBe(scope.scopeToken)
    await writeConfig('http://127.0.0.1:19132/v1')
    expect((await refresh()).scopeToken).not.toBe(scope.scopeToken)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.each(['absolute', 'legacy'] as const)('V1 catalog tracks the selected %s file key before and after profile preparation', async spelling => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-issue1316-v1-catalog-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(project)
    const config = join(home, '.config', 'opencode', 'opencode.json')
    const hash = createHash('sha256').update(config).digest('hex').slice(0, 16)
    const name = `local-lab-${hash}-${randomUUID()}.key`, file = join(directory, name)
    await writeFile(file, 'TEST-catalog-key', { mode: 0o600 })
    const reference = spelling === 'absolute' ? `{file:${file}}` : `{file:~/.config/opencode/agent-teams-credentials/${name}}`
    await writeFile(config, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'http://127.0.0.1:19131/v1', apiKey: reference }, models: { model: {} } } } }))
    const env = { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(root, 'data'),
      XDG_CACHE_HOME: join(root, 'cache'), CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'),
      CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    await mkdir(join(env.XDG_DATA_HOME, 'opencode'), { recursive: true })
    await writeFile(join(env.XDG_DATA_HOME, 'opencode', 'auth.json'), JSON.stringify({ 'local-lab': { type: 'api', key: 'TEST-unselected-key' } }))
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/catalog', purpose: 'catalog', env })
    const manager = new OpenCodeProfileManager()
    const before = await manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })
    expect(before.source).toBe(scope.selectedAuthIdentity)
    expect(before.managed).toBe('absent')
    await writeFile(join(env.XDG_DATA_HOME, 'opencode', 'auth.json'), '{broken-json')
    expect(await manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).toEqual(before)
    const profile = await manager.prepareProfile(project, { profileScope: scope })
    const after = await manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })
    expect(after.source).toBe(scope.selectedAuthIdentity)
    expect(after.managed).toBe(scope.selectedAuthIdentity)
    if (spelling === 'legacy') {
      // Simulate interrupted staging while the managed home remains present.
      const staged = join(profile.homePath, '.config', 'opencode', 'agent-teams-credentials', name)
      await unlink(staged)
      expect((await manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).managed).toBe('absent')
      await manager.prepareProfile(project, { profileScope: scope })
      expect((await manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).managed)
        .toBe(scope.selectedAuthIdentity)
    }
    await writeFile(profile.managedAuthPath, JSON.stringify({ 'local-lab': { type: 'api', key: 'TEST-foreign-managed' } }))
    expect((await manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).managed)
      .not.toBe(scope.selectedAuthIdentity)
    await writeFile(profile.managedAuthPath, '{}')
    const originalConfig = await readFile(config, 'utf8')
    await writeFile(config, originalConfig.replace('19131', '19132'))
    await expect(manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).rejects.toThrow()
    await writeFile(config, originalConfig)
    if (spelling === 'legacy') {
      const staged = join(profile.homePath, '.config', 'opencode', 'agent-teams-credentials', name)
      await writeFile(staged, 'TEST-changed-staged-key', { mode: 0o600 })
      await expect(manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).rejects.toThrow()
    }
    await writeFile(file, 'TEST-rotated-catalog-key', { mode: 0o600 })
    await expect(manager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: scope })).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})
