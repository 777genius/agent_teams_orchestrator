import { expect, test } from 'bun:test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureOpenCodeLocalAuthorityDescriptor, assertOpenCodeLocalAuthorityDescriptor, assertOpenCodeLocalAuthorityMatchesKey } from './OpenCodeLocalAuthorityDescriptor.js'
import { deriveOpenCodePrivateAuthFingerprint } from './OpenCodePrivateAuthFingerprint.js'
import { captureOpenCodeLocalCredentialFile } from './OpenCodeLocalCredentialFile.js'

test('transferable local authority rejects config, newly created source and key changes without exposing secrets', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-local-authority-')))
  try {
    const home = join(root, 'home'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(project)
    const configPath = join(project, 'opencode.json'), otherPath = join(project, 'opencode.jsonc')
    const uuid = randomUUID(), scopeHash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const keyPath = join(directory, `local-lab-${scopeHash}-${uuid}.key`), reference = `{file:${keyPath}}`
    const config = JSON.stringify({ provider: { 'local-lab': { options: { apiKey: reference } },
      other: { options: { apiKey: 'TEST-OTHER-SECRET' } } } })
    await writeFile(configPath, config); await writeFile(keyPath, 'TEST-ONLY-key', { mode: 0o600 })
    const kdf = { version: 1, salt: uuid.replaceAll('-', '') } as const
    const selectedAuthIdentity = `known:${await deriveOpenCodePrivateAuthFingerprint(
      Buffer.from(JSON.stringify(['agent-teams.opencode.local-key/v1', 'local-lab', 'TEST-ONLY-key'])), kdf)}` as const
    const credential = await captureOpenCodeLocalCredentialFile({ home, configPath, providerId: 'local-lab', reference })
    const capture = () => captureOpenCodeLocalAuthorityDescriptor({ home, projectPath: project, configPath, providerId: 'local-lab', reference,
      kdf, selectedAuthIdentity, keyMetadataFingerprint: credential.fileMetadataFingerprint,
      configPaths: [configPath, otherPath, join(project, '.opencode', 'opencode.json'), join(project, '.opencode', 'opencode.jsonc')] })
    const descriptor = await capture()
    expect(JSON.stringify(descriptor)).not.toContain('TEST-ONLY-key')
    expect(JSON.stringify(descriptor)).not.toContain('TEST-OTHER-SECRET')
    expect(JSON.stringify(descriptor)).not.toContain(createHash('sha256').update(config).digest('hex'))
    await assertOpenCodeLocalAuthorityDescriptor(descriptor)
    await assertOpenCodeLocalAuthorityMatchesKey(descriptor, 'TEST-ONLY-key')
    await expect(assertOpenCodeLocalAuthorityMatchesKey(descriptor, 'TEST-OTHER-key')).rejects.toThrow()
    const verifyInChild = async () => {
      const code = `import { assertOpenCodeLocalAuthorityDescriptor } from ${JSON.stringify(import.meta.resolve('./OpenCodeLocalAuthorityDescriptor.ts'))};
        try { await assertOpenCodeLocalAuthorityDescriptor(JSON.parse(await Bun.stdin.text())); process.exit(0) }
        catch { process.exit(1) }`
      const child = Bun.spawn([process.execPath, '-e', code], { cwd: project, env: { HOME: home, PATH: process.env.PATH },
        stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' })
      child.stdin.write(JSON.stringify(descriptor)); child.stdin.end()
      return child.exited
    }
    expect(await verifyInChild()).toBe(0)
    await writeFile(configPath, config + ' ')
    await expect(assertOpenCodeLocalAuthorityDescriptor(descriptor)).rejects.toThrow()
    expect(await verifyInChild()).toBe(1)
    await writeFile(configPath, config)
    const refreshed = await capture()
    await writeFile(otherPath, '{}')
    await expect(assertOpenCodeLocalAuthorityDescriptor(refreshed)).rejects.toThrow()
    await rm(otherPath)
    const replacement = join(directory, 'replacement')
    await writeFile(replacement, 'TEST-ONLY-key', { mode: 0o600 }); await rename(replacement, keyPath)
    await expect(assertOpenCodeLocalAuthorityDescriptor(refreshed)).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
}, 20000)
