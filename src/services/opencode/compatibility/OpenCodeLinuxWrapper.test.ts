import { expect, mock, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { chmod, mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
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
    await expect(resolveOpenCodeLinuxWrapper(wrapper, 'linux')).rejects.toThrow('identity_mismatch')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test.skipIf(process.platform !== 'linux')('identity admission binds to the native target, never the wrapper', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'TEST-opencode-wrapper-identity-')))
  const previous = process.env.CLAUDE_MULTIMODEL_OPENCODE_BIN_PATH
  try {
    const bin = path.join(root, 'bin'), lib = path.join(root, 'lib')
    await mkdir(bin); await mkdir(lib)
    const wrapper = path.join(bin, 'opencode'), target = path.join(lib, 'opencode')
    await writeFile(target, Buffer.from('7f454c46', 'hex')); await chmod(target, 0o700)
    await writeFile(wrapper, `#!/bin/sh\nexec ${target} "$@"\n`); await chmod(wrapper, 0o700)
    process.env.CLAUDE_MULTIMODEL_OPENCODE_BIN_PATH = wrapper
    const probed: string[] = []
    let version = 'opencode v2.6.7\n'
    mock.module(import.meta.resolve('./OpenCodeVersionProbe.ts'), () => ({
      readOpenCodeOwnedVersion: async (file: string, roots: { remove(): Promise<void> }) => {
        probed.push(file); await roots.remove(); return version
      },
    }))
    const { inspectOpenCodeReadSelection } = await import('./OpenCodeNativeIdentity.js')
    const identity = await inspectOpenCodeReadSelection()
    expect(identity.path).toBe(target)
    expect(identity.native?.executablePath).toBe(target)
    expect(identity.native?.version).toBe('2.6.7')
    expect(probed).toEqual([target])
    version = '1.18.34\n'
    const v1 = await inspectOpenCodeReadSelection()
    expect(v1.path).toBe(wrapper)
    const { resolveOpenCodeBinaryPath } = await import('../OpenCodeBinaryResolver.js')
    expect(v1.path).toBe(await realpath((await resolveOpenCodeBinaryPath())!))
    expect(v1.native).toBeNull()
    expect(v1.policy).toEqual({ generation: 'v1', version: '1.18.34' })
    expect(v1.fingerprint).toBe(createHash('sha256').update(Buffer.from(await Bun.file(wrapper).arrayBuffer())).digest('hex'))
    expect(probed.slice(-2)).toEqual([target, wrapper])
    version = 'opencode v2.6.7\n'
    await writeFile(wrapper, `#!/bin/sh\nexec ${target} --extra "$@"\n`)
    await expect(inspectOpenCodeReadSelection()).rejects.toThrow('identity_mismatch')
    expect(probed.at(-1)).toBe(wrapper)
  } finally {
    if (previous === undefined) delete process.env.CLAUDE_MULTIMODEL_OPENCODE_BIN_PATH
    else process.env.CLAUDE_MULTIMODEL_OPENCODE_BIN_PATH = previous
    mock.restore()
    await rm(root, { recursive: true, force: true })
  }
})
