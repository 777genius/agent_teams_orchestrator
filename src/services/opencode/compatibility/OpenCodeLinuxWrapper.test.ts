import { expect, test } from 'bun:test'
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { resolveOpenCodeLinuxWrapper } from './OpenCodeLinuxWrapper.js'

test('resolves only transparent Linux wrappers and keeps their native target', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'TEST-opencode-wrapper-'))
  try {
    const bin = path.join(root, 'bin'), lib = path.join(root, 'node_modules', '@opencode', 'cli-linux-x64', 'bin')
    await mkdir(bin); await mkdir(lib, { recursive: true })
    const wrapper = path.join(bin, 'opencode'), target = path.join(lib, 'opencode')
    await writeFile(target, Buffer.from('7f454c46', 'hex'))
    for (const content of [
      `#!/bin/sh\nexec ${target} "$@"\n`,
      `#!/bin/bash\r\nexec "${target}" "$@"\r\n`,
    ]) {
      await writeFile(wrapper, content)
      expect(await resolveOpenCodeLinuxWrapper(wrapper, 'linux')).toBe(await realpath(target))
      expect(await resolveOpenCodeLinuxWrapper(wrapper, 'darwin')).toBe(wrapper)
    }
    const alias = path.join(root, 'alias', 'opencode')
    await mkdir(path.dirname(alias)); await symlink(target, alias)
    await writeFile(wrapper, `#!/bin/sh\nexec ${alias} "$@"\n`)
    expect(await resolveOpenCodeLinuxWrapper(wrapper, 'linux')).toBe(await realpath(target))
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('does not interpret shell statements, arguments, substitutions or large files', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'TEST-opencode-wrapper-refusal-'))
  try {
    const wrapper = path.join(root, 'opencode'), target = '/usr/lib/opencode/opencode'
    for (const content of [
      `#!/bin/sh\necho surprise\nexec ${target} "$@"\n`,
      `#!/bin/sh\nexec ${target} --extra "$@"\n`,
      `#!/bin/sh\nexec\n${target} "$@"\n`,
      `#!/bin/sh\nexec ${target} "$@"; touch /tmp/TEST-bad\n`,
      '#!/bin/sh\nexec "$(id)" "$@"\n',
      `#!/bin/sh\nexec ${target} $@\n`,
      `#!/bin/sh\nexec /usr/bin/other "$@"\n`,
      'x'.repeat(4097),
    ]) {
      await writeFile(wrapper, content)
      expect(await resolveOpenCodeLinuxWrapper(wrapper, 'linux')).toBe(wrapper)
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('rejects a transparent wrapper that points back to itself', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'TEST-opencode-wrapper-loop-'))
  try {
    const wrapper = path.join(root, 'opencode')
    await writeFile(wrapper, `#!/bin/sh\nexec ${wrapper} "$@"\n`)
    await expect(resolveOpenCodeLinuxWrapper(await realpath(wrapper), 'linux')).rejects.toThrow('identity_mismatch')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('rejects a transparent wrapper with a missing target as an identity mismatch', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'TEST-opencode-wrapper-missing-'))
  try {
    const wrapper = path.join(root, 'opencode')
    await writeFile(wrapper, `#!/bin/sh\nexec ${root}/missing/opencode "$@"\n`)
    try {
      await resolveOpenCodeLinuxWrapper(wrapper, 'linux')
      throw new Error('Expected identity rejection')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('identity_mismatch')
      expect(((error as Error).cause as NodeJS.ErrnoException).code).toBe('ENOENT')
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('classifies a missing selected file as an identity mismatch', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'TEST-opencode-selected-missing-'))
  try {
    try {
      await resolveOpenCodeLinuxWrapper(path.join(root, 'opencode'), 'linux')
      throw new Error('Expected identity rejection')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).message).toBe('identity_mismatch')
      expect(((error as Error).cause as NodeJS.ErrnoException).code).toBe('ENOENT')
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.skipIf(process.platform !== 'linux')('identity admission preserves V2 and V1 selections', async () => {
  const child = Bun.spawn([process.execPath, import.meta.dir + '/OpenCodeLinuxWrapperIdentity.fixture.ts'], { stdout: 'pipe', stderr: 'pipe' })
  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
  expect({ code, stderr }).toEqual({ code: 0, stderr: '' })
}, 15000)
