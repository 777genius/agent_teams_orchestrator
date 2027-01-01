import { expect, test } from 'bun:test'
import { createHash, randomUUID } from 'node:crypto'
import { chmod, link, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureOpenCodeLocalCredentialFile } from './OpenCodeLocalCredentialFile.js'
import { assertOpenCodeLocalLegacyCredentialBridge, prepareOpenCodeLocalLegacyCredentialBridge, readOpenCodeLocalLegacyCredentialBridgeState } from './OpenCodeLocalLegacyCredentialBridge.js'

test('bridges only the selected legacy key and refuses stale or changed private copies', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-legacy-bridge-')))
  try {
    const home = join(root, 'home'), managedHome = join(root, 'managed'), project = join(root, 'project')
    const sourceDir = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(sourceDir, { recursive: true, mode: 0o700 }); await mkdir(managedHome); await mkdir(project)
    const configPath = join(project, 'opencode.json')
    const scope = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const name = `local-lab-${scope}-${randomUUID()}.key`, reference = `{file:~/.config/opencode/agent-teams-credentials/${name}}`
    const sourceFile = join(sourceDir, name)
    await writeFile(sourceFile, 'TEST-ONLY-key', { mode: 0o600 })
    const captured = await captureOpenCodeLocalCredentialFile({ home, configPath, providerId: 'local-lab', reference })
    const source = { ...captured, reference, configPath }
    const stagedFile = join(managedHome, '.config', 'opencode', 'agent-teams-credentials', name)
    const stagedDirectory = join(managedHome, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(stagedDirectory, { recursive: true, mode: 0o700 })
    const interrupted = join(stagedDirectory, `.agent-teams-stage-${randomUUID()}`)
    await writeFile(interrupted, 'TEST-partial', { mode: 0o600 })
    await prepareOpenCodeLocalLegacyCredentialBridge(managedHome, 'local-lab', source)
    expect(await readFile(interrupted, 'utf8')).toBe('TEST-partial')
    const published = join(stagedDirectory, `.agent-teams-stage-${randomUUID()}`)
    await link(stagedFile, published)
    expect(await readOpenCodeLocalLegacyCredentialBridgeState(managedHome, 'local-lab', source)).toBe('current')
    await expect(readFile(published)).rejects.toThrow()
    await Promise.all(Array.from({ length: 4 }, () => prepareOpenCodeLocalLegacyCredentialBridge(managedHome, 'local-lab', source)))
    await prepareOpenCodeLocalLegacyCredentialBridge(managedHome, 'local-lab', source)
    expect(await readFile(stagedFile, 'utf8')).toBe('TEST-ONLY-key')
    await writeFile(stagedFile, 'TEST-foreign', { mode: 0o600 })
    await expect(assertOpenCodeLocalLegacyCredentialBridge(managedHome, 'local-lab', source)).rejects.toThrow()
    await expect(prepareOpenCodeLocalLegacyCredentialBridge(managedHome, 'local-lab', source)).rejects.toThrow()
    expect(await readFile(stagedFile, 'utf8')).toBe('TEST-foreign')
    expect(await readFile(sourceFile, 'utf8')).toBe('TEST-ONLY-key')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.skipIf(process.platform === 'win32')('does not follow a redirected profile credential directory', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'TEST-legacy-redirect-')))
  try {
    const home = join(root, 'home'), managed = join(root, 'managed'), project = join(root, 'project'), foreign = join(root, 'foreign')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(managed); await mkdir(project); await mkdir(foreign)
    const configPath = join(project, 'opencode.json')
    const hash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const name = `local-lab-${hash}-${randomUUID()}.key`, reference = `{file:~/.config/opencode/agent-teams-credentials/${name}}`
    await writeFile(join(directory, name), 'TEST-ONLY-key', { mode: 0o600 })
    const captured = await captureOpenCodeLocalCredentialFile({ home, configPath, providerId: 'local-lab', reference })
    await symlink(foreign, join(managed, '.config'))
    await expect(prepareOpenCodeLocalLegacyCredentialBridge(managed, 'local-lab', { ...captured, reference, configPath })).rejects.toThrow()
    await expect(readFile(join(foreign, 'opencode', 'agent-teams-credentials', name))).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.skipIf(process.platform === 'win32')('does not publish a key below a writable ancestor', async () => {
  const root = await realpath(await mkdtemp(join('/tmp', 'TEST-legacy-unsafe-parent-')))
  try {
    const home = join(root, 'home'), managed = join(root, 'managed'), project = join(root, 'project')
    const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
    await mkdir(directory, { recursive: true, mode: 0o700 }); await mkdir(managed); await mkdir(project)
    const configPath = join(project, 'opencode.json')
    const hash = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
    const name = `local-lab-${hash}-${randomUUID()}.key`, reference = `{file:~/.config/opencode/agent-teams-credentials/${name}}`
    await writeFile(join(directory, name), 'TEST-ONLY-key', { mode: 0o600 })
    const captured = await captureOpenCodeLocalCredentialFile({ home, configPath, providerId: 'local-lab', reference })
    const unsafe = join(managed, '.config')
    await chmod(root, 0o755); await chmod(managed, 0o755)
    await mkdir(unsafe); await chmod(unsafe, 0o777)
    await expect(prepareOpenCodeLocalLegacyCredentialBridge(managed, 'local-lab', { ...captured, reference, configPath })).rejects.toThrow()
    await expect(readFile(join(unsafe, 'opencode', 'agent-teams-credentials', name))).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})
