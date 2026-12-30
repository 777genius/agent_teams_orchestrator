import { expect, test } from 'bun:test'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { OpenCodeProfileManager, resolveOpenCodeProfileScope } from './OpenCodeProfileManager.js'

// Catalog's owned launch image has read-only directories. Restore write access
// only inside this test root; never follow a link while preparing cleanup.
async function removeTestRoot(root: string): Promise<void> {
  const visit = async (directory: string): Promise<void> => {
    await chmod(directory, 0o700)
    for (const entry of await readdir(directory, { withFileTypes: true }))
      if (entry.isDirectory()) await visit(join(directory, entry.name))
  }
  await visit(root)
  await rm(root, { recursive: true, force: true })
}

test.skipIf(!process.env.ISSUE1316_NATIVE_V1)('native V1 reads the selected legacy key through the isolated managed HOME', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-1316-v1-managed-')))
  let authorized = 0, rejected = 0
  const realLlama = process.env.ISSUE1316_TEST_LLAMA_URL
  if (realLlama) {
    const target = new URL(realLlama)
    expect(target.protocol).toBe('http:')
    expect(target.hostname).toBe('127.0.0.1')
  }
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
    if (request.headers.get('authorization') !== 'Bearer TEST-ONLY-key') {
      rejected++; return new Response('unauthorized', { status: 401 })
    }
    authorized++
    if (realLlama) {
      const url = new URL(request.url)
      return fetch(new URL(url.pathname + url.search, realLlama), { method: request.method, headers: request.headers,
        ...(request.method === 'GET' || request.method === 'HEAD' ? {} : { body: await request.arrayBuffer() }) })
    }
    const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: 'TEST-completion', object: 'chat.completion.chunk',
      created: 0, model: 'model', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`
    return new Response(chunk({ role: 'assistant', content: 'TEST-READY' }, null) + chunk({}, 'stop') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } })
  } })
  try {
    const home = join(root, 'home'), project = join(root, 'project'), data = join(root, 'data'), temp = join(root, 'temp')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(project); await mkdir(temp); await mkdir(join(data, 'opencode'), { recursive: true })
    const configPath = join(project, 'opencode.json')
    const scopeHash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const filename = `local-lab-${scopeHash}-${randomUUID()}.key`
    await writeFile(join(directory, filename), 'TEST-ONLY-key', { mode: 0o600 })
    await writeFile(join(data, 'opencode', 'auth.json'), JSON.stringify({ 'local-lab': { type: 'api', key: 'TEST-OTHER-key' } }), { mode: 0o600 })
    await writeFile(configPath, JSON.stringify({ provider: { 'local-lab': { npm: '@ai-sdk/openai-compatible', name: 'TEST local',
      options: { baseURL: `http://127.0.0.1:${server.port}/v1`, apiKey: `{file:~/.config/opencode/agent-teams-credentials/${filename}}` },
      models: { model: { name: 'test', limit: { context: 8192, output: 128 } } } } } }))
    const env = { HOME: home, USERPROFILE: home, APPDATA: join(root, 'appdata'), LOCALAPPDATA: join(root, 'localappdata'),
      TMPDIR: temp, TMP: temp, TEMP: temp, XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: data,
      XDG_CACHE_HOME: join(root, 'cache'), PATH: process.env.PATH,
      CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY: join(root, 'TEST-mcp-entry.js'),
      CLAUDE_MULTIMODEL_DATA_HOME: join(root, 'runtime-data'), CLAUDE_MULTIMODEL_CACHE_HOME: join(root, 'runtime-cache') }
    const scope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/model', purpose: 'launch_runtime', env })
    const profile = await new OpenCodeProfileManager().prepareProfile(project, { profileScope: scope })
    const child = Bun.spawn([process.env.ISSUE1316_NATIVE_V1!, 'run', '--pure', '--format', 'json', '--model', 'local-lab/model', realLlama ? 'Once upon a time' : 'Say TEST-READY'], {
      cwd: project, env: { ...profile.env, OPENCODE_DISABLE_MODELS_FETCH: 'true', OPENCODE_DISABLE_AUTOUPDATE: 'true',
        OPENCODE_DISABLE_SHARE: 'true', NO_COLOR: '1' }, stdout: 'pipe', stderr: 'pipe',
    })
    const timer = setTimeout(() => child.kill(), realLlama ? 150000 : 45000)
    try {
      const [code, output, errors] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
      expect({ code, authorized: authorized > 0, rejected, replied: realLlama ? output.includes('"type":"text"') : output.includes('TEST-READY'), errors: errors.length === 0 })
        .toEqual({ code: 0, authorized: true, rejected: 0, replied: true, errors: true })
      expect(JSON.stringify(profile)).not.toContain('TEST-ONLY-key')
    } finally { clearTimeout(timer) }
    // An interrupted catalog preparation can leave its home but no staged key.
    // Exercise the real catalog command's preidentity gate and recovery.
    const catalogEnv = { ...process.env, ...env, CLAUDE_MULTIMODEL_OPENCODE_BIN_PATH: process.env.ISSUE1316_NATIVE_V1!,
      OPENCODE_DISABLE_MODELS_FETCH: 'true', OPENCODE_DISABLE_AUTOUPDATE: 'true', OPENCODE_DISABLE_SHARE: 'true' }
    const catalogScope = await resolveOpenCodeProfileScope({ projectPath: project, selectedModel: 'local-lab/catalog', purpose: 'catalog', env: catalogEnv })
    const catalogManager = new OpenCodeProfileManager()
    const catalogProfile = await catalogManager.prepareProfile(project, { profileScope: catalogScope })
    const staged = join(catalogProfile.homePath, '.config', 'opencode', 'agent-teams-credentials', filename)
    await unlink(staged)
    expect((await catalogManager.readCatalogSelectedAuthIdentity({ projectPath: project, profileScope: catalogScope })).managed).toBe('absent')
    // Catalog discovery must use the same selected file authority, even when
    // the unrelated auth store contains a different key for this provider.
    const catalog = Bun.spawn([process.execPath, join(import.meta.dir, '../../entrypoints/cli.tsx'),
      'runtime', 'providers', 'models', '--runtime', 'opencode', '--provider', 'local-lab', '--json'], {
      cwd: project, env: catalogEnv,
      stdout: 'pipe', stderr: 'pipe',
    })
    // Windows performs repeated native ACL observations before publishing the
    // catalog. A real runner has completed this in just over 60 seconds.
    const catalogTimer = setTimeout(() => catalog.kill(), 180000)
    try {
      const [code, output] = await Promise.all([catalog.exited, new Response(catalog.stdout).text(), new Response(catalog.stderr).text()])
      expect(code).toBe(0)
      const result = JSON.parse(output) as { models: { providerId: string; catalogState: string; models: { modelId: string }[] } }
      expect(result.models).toMatchObject({ providerId: 'local-lab', catalogState: 'fresh' })
      expect(result.models.models.some(model => model.modelId === 'local-lab/model')).toBe(true)
      expect(await readFile(staged, 'utf8')).toBe('TEST-ONLY-key')
      expect(output).not.toContain('TEST-ONLY-key')
      expect(output).not.toContain('TEST-OTHER-key')
    } finally { clearTimeout(catalogTimer) }
  } finally { server.stop(true); await removeTestRoot(root) }
}, 300000)
