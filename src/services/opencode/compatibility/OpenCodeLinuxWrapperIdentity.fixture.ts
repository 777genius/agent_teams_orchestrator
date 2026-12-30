import { expect, mock } from 'bun:test'
import { createHash } from 'node:crypto'
import { chmod, mkdtemp, mkdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

await (async () => {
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
    let replaceWrapper = false
    mock.module(import.meta.resolve('./OpenCodeVersionProbe.ts'), () => ({
      readOpenCodeOwnedVersion: async (file: string, roots: { remove(): Promise<void> }) => {
        probed.push(file); await roots.remove()
        if (replaceWrapper) {
          replaceWrapper = false
          const replacement = path.join(bin, 'replacement')
          await writeFile(replacement, `#!/bin/sh\nexec ${root}/missing/opencode "$@"\n`)
          await rename(replacement, wrapper)
        }
        return version
      },
    }))
    const { inspectOpenCodeReadSelection } = await import('./OpenCodeNativeIdentity.js')
    const identity = await inspectOpenCodeReadSelection()
    expect(identity.path).toBe(target)
    expect(identity.native?.executablePath).toBe(target)
    expect(identity.native?.version).toBe('2.6.7')
    expect(probed).toEqual([target])
    replaceWrapper = true
    const race = await inspectOpenCodeReadSelection().then(() => null, error => error)
    expect(race).toBeInstanceOf(Error)
    expect(race.message).toBe('identity_mismatch')
    expect(race.cause?.code).toBe('ENOENT')
    await writeFile(wrapper, `#!/bin/sh\nexec ${target} "$@"\n`); await chmod(wrapper, 0o700)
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
})()
