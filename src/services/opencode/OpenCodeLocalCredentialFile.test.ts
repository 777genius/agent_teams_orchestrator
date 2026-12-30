import { expect, test } from 'bun:test'
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmod, mkdir, mkdtemp, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureOpenCodeLocalCredentialFile } from './OpenCodeLocalCredentialFile.js'

async function fixture(base = tmpdir()) {
  const root = await realpath(await mkdtemp(join(base, 'TEST-local-credential-')))
  const home = join(root, 'home'), project = join(root, 'project')
  const directory = join(home, '.config', 'opencode', 'agent-teams-credentials')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await mkdir(project)
  const configPath = join(project, 'opencode.json')
  const scope = createHash('sha256').update(configPath).digest('hex').slice(0, 16)
  const filename = `local-lab-${scope}-${randomUUID()}.key`
  const file = join(directory, filename), key = 'TEST-only-local-key'
  await writeFile(file, key, { mode: 0o600 })
  return { root, file, key, input: { home, configPath, providerId: 'local-lab',
    reference: `{file:~/.config/opencode/agent-teams-credentials/${filename}}` } }
}

test('captures only the selected Desktop credential and refuses a changed file', async () => {
  const f = await fixture()
  try {
    const captured = await captureOpenCodeLocalCredentialFile(f.input)
    expect(await captured.readKey()).toBe(f.key)
    const absolute = await captureOpenCodeLocalCredentialFile({ ...f.input, reference: `{file:${f.file}}` })
    expect(await absolute.readKey()).toBe(f.key)
    expect(JSON.stringify(captured)).not.toContain(f.key)
    await writeFile(join(f.input.home, '.config', 'opencode', 'agent-teams-credentials', 'unrelated.key'), 'other', { mode: 0o600 })
    expect(await captured.readKey()).toBe(f.key)
    expect((await captureOpenCodeLocalCredentialFile(f.input)).fileMetadataFingerprint).toBe(captured.fileMetadataFingerprint)
    await writeFile(f.file, 'TEST-replacement')
    await expect(captured.readKey()).rejects.toThrow('OpenCode selected local credential is unavailable or changed')
    expect((await captureOpenCodeLocalCredentialFile(f.input)).fileMetadataFingerprint).not.toBe(captured.fileMetadataFingerprint)
    await writeFile(f.file, f.key)
    await expect(captured.readKey()).rejects.toThrow()
  } finally { await rm(f.root, { recursive: true, force: true }) }
})

test('rejects foreign provider and configuration ownership without exposing the reference', async () => {
  const f = await fixture()
  try {
    for (const input of [
      { ...f.input, providerId: 'foreign' },
      { ...f.input, configPath: join(f.root, 'foreign', 'opencode.json') },
      { ...f.input, reference: '{file:/tmp/foreign}' },
    ]) {
      try { await captureOpenCodeLocalCredentialFile(input); throw new Error('unexpected acceptance') }
      catch (error) {
        expect((error as Error).message).toBe('OpenCode selected local credential is unavailable or changed')
        expect((error as Error).message).not.toContain(f.key)
        expect((error as Error).message).not.toContain(f.file)
      }
    }
  } finally { await rm(f.root, { recursive: true, force: true }) }
})

test('rejects a replaced credential even when its bytes are unchanged', async () => {
  const f = await fixture()
  try {
    const captured = await captureOpenCodeLocalCredentialFile(f.input)
    await writeFile(f.file + '.next', f.key, { mode: 0o600 })
    await rename(f.file + '.next', f.file)
    await expect(captured.assertCurrent()).rejects.toThrow()
  } finally { await rm(f.root, { recursive: true, force: true }) }
})

test.skipIf(process.platform === 'win32')('refuses symlinks and nonprivate credential files', async () => {
  const f = await fixture()
  try {
    await chmod(f.file, 0o644)
    await expect(captureOpenCodeLocalCredentialFile(f.input)).rejects.toThrow()
    await chmod(f.file, 0o600)
    await rename(f.file, f.file + '.target')
    await symlink(f.file + '.target', f.file)
    await expect(captureOpenCodeLocalCredentialFile(f.input)).rejects.toThrow()
    await unlink(f.file)
  } finally { await rm(f.root, { recursive: true, force: true }) }
})

test.skipIf(process.platform === 'win32')('refuses an ancestor that another user can replace', async () => {
  const f = await fixture('/tmp')
  try {
    const parent = join(f.input.home, '.config', 'opencode')
    await chmod(f.root, 0o755)
    await chmod(f.input.home, 0o755)
    await chmod(join(f.input.home, '.config'), 0o755)
    await chmod(parent, 0o777)
    await expect(captureOpenCodeLocalCredentialFile(f.input)).rejects.toThrow()
  } finally { await rm(f.root, { recursive: true, force: true }) }
})

test.skipIf(process.platform !== 'darwin')('refuses a named ACL granting a foreign principal access to the key', async () => {
  const f = await fixture()
  try {
    execFileSync('/bin/chmod', ['+a', 'everyone allow read', f.file])
    await expect(captureOpenCodeLocalCredentialFile(f.input)).rejects.toThrow()
  } finally { await rm(f.root, { recursive: true, force: true }) }
})

test.skipIf(process.platform !== 'win32')('refuses a Windows ACL granting Everyone access to the key', async () => {
  const f = await fixture()
  try {
    const captured = await captureOpenCodeLocalCredentialFile(f.input)
    const icacls = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'icacls.exe')
    execFileSync(icacls, [f.file, '/grant', '*S-1-1-0:(R)'], { windowsHide: true, stdio: 'ignore' })
    await expect(captured.readKey()).rejects.toThrow()
    await expect(captureOpenCodeLocalCredentialFile(f.input)).rejects.toThrow()
    execFileSync(icacls, [f.file, '/remove:g', '*S-1-1-0'], { windowsHide: true, stdio: 'ignore' })
    await expect(captured.readKey()).rejects.toThrow()
    expect(await (await captureOpenCodeLocalCredentialFile(f.input)).readKey()).toBe(f.key)
  } finally { await rm(f.root, { recursive: true, force: true }) }
})
