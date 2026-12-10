import { describe, expect, test, spyOn } from 'bun:test'
import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, readFile, rename, chmod, writeFile, mkdir, symlink, lstat, realpath } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { discoverOpenCodeV2Run, awaitOpenCodeV2RunMemberReadiness, isTransientOpenCodeV2ControlRead, parseRunControlRequest, readOpenCodeV2RunStop, readRunProcessIdentity, requestOpenCodeV2Run, reserveRunControlDirectory, serveOpenCodeV2RunControl, writeRunControlFile } from './OpenCodeV2RunControl.js'
import { boundOpenCodeRead } from '../transport/OpenCodeBoundedFetch.js'
import { openCodeV2LaunchRefusal } from '../compatibility/OpenCodeV2Registry.js'
import type { RunControlRecord, RunUnixControlRecord } from './OpenCodeV2RunTypes.js'
import { listenOnPosixRunControl } from './OpenCodeV2RunControlListener.js'

function requireUnixControl(record: RunControlRecord | null): asserts record is RunUnixControlRecord {
  if (!record || !('socketPath' in record)) throw new Error('TEST_unix_control_required')
}

const peer = fileURLToPath(new URL('./fixtures/OpenCodeV2RunControlPeer.ts', import.meta.url))
const qualifiedPeerTest = openCodeV2LaunchRefusal('2.1.4') === null ? test : test.skip
const binding = { teamId: 'TEST-team', runId: 'TEST-run', controllerInstanceId: 'controller', ownerId: 'owner' }
const execute = promisify(execFile)
describe('POSIX run-control listener FD ownership (mock binding)', () => {
  function fixture(platform: 'linux' | 'darwin' = 'linux') {
    const calls: string[] = [], addresses: { bytes: Buffer; length: number }[] = []
    const state = { socket: 43, bind: 0, cloexec: 0, close: 0, listening: false }
    let onListen: (ready: () => void) => void = () => { state.listening = true }
    const native = {
      socket: (domain: number, type: number, protocol: number) => {
        calls.push(`socket:${domain}:${type}:${protocol}`); return state.socket
      },
      setCloseOnExec: (fd: number) => { calls.push(`cloexec:${fd}`); return state.cloexec },
      bind: (fd: number, address: Buffer, length: number) => {
        calls.push(`bind:${fd}`); addresses.push({ bytes: Buffer.from(address), length }); return state.bind
      },
      close: (fd: number) => { calls.push(`close:${fd}`); return state.close },
      dispose: () => { calls.push('dispose') },
    }
    const server = {
      get listening() { return state.listening },
      listen: (options: { fd: number; exclusive: true }, ready: () => void) => {
        expect(options).toEqual({ fd: 43, exclusive: true }); calls.push('listen'); onListen(ready)
      },
    }
    const socketPath = platform === 'darwin' ? 'control.sock' : '/proc/self/fd/42/control.sock'
    const run = (within?: (operation: () => void) => void, afterLoad?: () => void) => listenOnPosixRunControl({
      platform, socketPath, server, ready: () => { calls.push('ready') }, within,
    }, async () => { calls.push('load'); afterLoad?.(); return native })
    return { calls, addresses, state, socketPath, run, listen: (operation: typeof onListen) => { onListen = operation } }
  }
  test('accepted FD transfers before the readiness callback and is never closed by the binder', async () => {
    const f = fixture()
    let ready: (() => void) | undefined
    f.listen(callback => { f.state.listening = true; ready = callback })
    await f.run()
    expect(f.calls).toEqual(['load', 'socket:1:524289:0', 'bind:43', 'listen', 'dispose'])
    const bound = f.addresses[0]!
    expect(bound.bytes.length).toBe(110)
    expect(bound.bytes.readUInt16LE(0)).toBe(1)
    expect(bound.bytes.subarray(2, bound.length - 1).toString()).toBe(f.socketPath)
    expect(bound.bytes[bound.length - 1]).toBe(0)
    ready?.()
    expect(f.calls.at(-1)).toBe('ready')
  })
  test('Darwin binds and hands off inside the retained-vnode scope with its native sockaddr layout', async () => {
    const f = fixture('darwin')
    await f.run(operation => { f.calls.push('enter'); try { operation() } finally { f.calls.push('leave') } })
    expect(f.calls).toEqual(['load', 'socket:1:1:0', 'cloexec:43', 'enter', 'bind:43', 'listen', 'leave', 'dispose'])
    const bound = f.addresses[0]!
    expect(bound.bytes.length).toBe(106)
    expect(bound.bytes[0]).toBe(15)
    expect(bound.bytes[1]).toBe(1)
    expect(bound.length).toBe(15)
    expect(bound.bytes.subarray(2, 14).toString()).toBe('control.sock')
    expect(bound.bytes[14]).toBe(0)
  })
  test.each(['socket', 'bind', 'cloexec'] as const)('%s failure closes only an acquired untransferred FD', async phase => {
    const f = fixture(phase === 'cloexec' ? 'darwin' : 'linux')
    f.state[phase] = -1
    await expect(f.run()).rejects.toThrow('run_control_listen_unknown')
    expect(f.calls.filter(call => call.startsWith('close:'))).toEqual(phase === 'socket' ? [] : ['close:43'])
    expect(f.calls).not.toContain('listen')
    expect(f.calls.at(-1)).toBe('dispose')
  })
  test('refused native adoption closes the retained FD and cannot signal readiness', async () => {
    const f = fixture()
    f.listen(() => {})
    await expect(f.run()).rejects.toThrow('run_control_listen_unknown')
    expect(f.calls.slice(-2)).toEqual(['close:43', 'dispose'])
    expect(f.calls).not.toContain('ready')
  })
  test.each([false, true])('a listen throw preserves the original error and respects adoption=%s', async adopted => {
    const f = fixture(), error = new Error('TEST_listen_failure')
    f.listen(() => { f.state.listening = adopted; throw error })
    await expect(f.run()).rejects.toBe(error)
    expect(f.calls.filter(call => call.startsWith('close:'))).toEqual(adopted ? [] : ['close:43'])
    expect(f.calls.at(-1)).toBe('dispose')
  })
  test('an already-listening server is foreign and never acquires another FD', async () => {
    const f = fixture(); f.state.listening = true
    await expect(f.run()).rejects.toThrow('run_control_foreign')
    expect(f.calls).toEqual([])
  })
  test('a listener acquired during native loading is foreign and cannot take ownership of a new FD', async () => {
    const f = fixture()
    await expect(f.run(undefined, () => { f.state.listening = true })).rejects.toThrow('run_control_foreign')
    expect(f.calls).toEqual(['load', 'dispose'])
  })
  test('an early ready callback cannot hide a retained-vnode restore failure or reclaim its adopted FD', async () => {
    const f = fixture('darwin'), error = new Error('TEST_cwd_restore_failed')
    f.listen(ready => { f.state.listening = true; ready() })
    await expect(f.run(operation => { operation(); throw error })).rejects.toBe(error)
    expect(f.calls).toContain('ready')
    expect(f.calls.filter(call => call.startsWith('close:'))).toEqual([])
    expect(f.calls.at(-1)).toBe('dispose')
  })
  test('failed native close remains cleanup_unknown without retry or success', async () => {
    const f = fixture(); f.state.bind = -1; f.state.close = -1
    await expect(f.run()).rejects.toThrow('run_control_cleanup_unknown')
    expect(f.calls.slice(-2)).toEqual(['close:43', 'dispose'])
    expect(f.calls.filter(call => call === 'close:43')).toHaveLength(1)
  })
})
test('readiness retries only proven read transport failures and preserves fatal custody errors', () => {
  for (const message of ['run_control_timeout', 'run_control_disconnected',
    'run_control_timeout:read:995', 'run_control_disconnected:read:109']) {
    expect(isTransientOpenCodeV2ControlRead(new Error(message))).toBe(true)
  }
  for (const message of ['execution_native_timeout', 'cleanup_unknown', 'run_control_foreign',
    'run_control_timeout:write:995', 'run_control_timeout:read:5',
    'run_control_disconnected:read:995', 'run_control_timeout:foreign:995',
    'run_control_timeout:read:0995', 'run_control_timeout:read:995:SECRET']) {
    expect(isTransientOpenCodeV2ControlRead(new Error(message))).toBe(false)
  }
  expect(isTransientOpenCodeV2ControlRead({ message: 'run_control_timeout' })).toBe(false)
})
test.skipIf(process.platform === 'win32')('shared owned V1 ancestor permits private V2 runs but writable or symlink ancestors fail', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-shared-opencode-')))
  const ancestor = path.join(root, 'opencode')
  try {
    await mkdir(ancestor, { mode: 0o755 }); await chmod(ancestor, 0o755)
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    expect((await lstat(ancestor)).mode & 0o777).toBe(0o755)
    for (const file of [path.join(ancestor, 'v2'), path.dirname(directory), directory]) {
      expect((await lstat(file)).mode & 0o777).toBe(0o700)
    }
    expect((await lstat(path.join(directory, 'challenge'))).mode & 0o777).toBe(0o600)
    await chmod(path.join(ancestor, 'v2'), 0o755)
    await expect(reserveRunControlDirectory(root, { ...binding, runId: 'TEST-exposed-v2' }, 'a'.repeat(64))).rejects.toThrow('run_control_foreign')
    await chmod(path.join(ancestor, 'v2'), 0o700)
    await chmod(ancestor, 0o777)
    await expect(reserveRunControlDirectory(root, { ...binding, runId: 'TEST-writable' }, 'a'.repeat(64))).rejects.toThrow('run_control_foreign')
    await chmod(ancestor, 0o755); await rename(ancestor, path.join(root, 'original'))
    await symlink(path.join(root, 'original'), ancestor)
    await expect(reserveRunControlDirectory(root, { ...binding, runId: 'TEST-symlink' }, 'a'.repeat(64))).rejects.toThrow('run_control_foreign')
  } finally { await rm(root, { recursive: true, force: true }) }
})
function ready(child: ChildProcess): Promise<void> {
  return boundOpenCodeRead(new Promise<void>((resolve, reject) => {
    let output = '', stderr = ''
    child.stderr?.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-4096) })
    child.stdout?.on('data', chunk => { output += String(chunk); if (output.includes('ready\n')) resolve() })
    child.once('error', reject); child.once('exit', () => reject(new Error('TEST_peer_exited_before_ready: ' + stderr)))
  // The source peer imports the runtime graph before its bounded 20s initialization.
  // Match that fixture budget; a 5s import-plus-ready race can reject healthy peers.
  }), 20_000)
}
async function stopTestChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>(resolve => child.once('exit', () => resolve()))
  child.kill('SIGTERM'); await boundOpenCodeRead(exited, 3000)
}

/** Serialized into the fresh Darwin CLI fixtures, before their source import. */
function darwinControlTimings(scenario: 'status' | 'close') {
  const started = performance.now()
  return (phase: 'before-import' | 'after-import' | 'after-discovery' | 'after-status' | 'after-listen' | 'after-close') => {
    process.stderr.write(JSON.stringify({ event: 'TEST_darwin_run_control_phase', scenario, phase,
      elapsedMs: Math.round(performance.now() - started) }) + '\n')
  }
}

/** Serialized after Bun transpilation; the complete kernel peer remains typechecked here. */
function socketEndpointPeer(fs: typeof import('node:fs'), net: typeof import('node:net')): void {
  const directory = process.argv[1]
  if (!directory) throw new Error('TEST_peer_directory_required')
  const fd = fs.openSync(directory, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW)
  const endpoint = `/proc/self/fd/${fd}/control.sock.original`
  const inode = fs.lstatSync(endpoint)
  const facts: { canonical: string; socket: boolean; device: number; inode: number; pathBytes: number;
    connected: boolean; errorCode?: string } = {
    canonical: fs.realpathSync(`/proc/self/fd/${fd}`), socket: inode.isSocket(), device: inode.dev,
    inode: inode.ino, pathBytes: Buffer.byteLength(endpoint), connected: false,
  }
  const socket = net.createConnection(endpoint)
  socket.once('error', (error: NodeJS.ErrnoException) => { facts.errorCode = error.code })
  socket.once('connect', () => { facts.connected = true; socket.destroy() })
  socket.once('close', () => { fs.closeSync(fd); console.log(JSON.stringify(facts)) })
}

describe('private run control with separate synthetic CLI processes', () => {
  test.skipIf(process.platform !== 'darwin')('Darwin retained long directory authenticates status and retires its exact socket without cwd leakage', async () => {
    const parent = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-darwin-control-')))
    const root = path.join(parent, 'durable-owner-directory-'.repeat(7))
    await mkdir(root, { mode: 0o700 })
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64)), cwd = process.cwd(), deadline = Date.now() + 30_000
    const control = await serveOpenCodeV2RunControl(directory, binding, deadline, 'a'.repeat(64),
      async () => ({ kind: 'status', state: 'starting', members: [], deadline }))
    requireUnixControl(control.record)
    try {
      expect(Buffer.byteLength(control.record.socketPath)).toBeGreaterThan(103)
      expect(process.cwd()).toBe(cwd)
      expect(control.record.process.startTicks).toMatch(/^\d+:[1-9]\d*$/)
      expect(await requestOpenCodeV2Run(control.record, { operation: 'status' }, 5000)).toEqual({ kind: 'status', state: 'starting', members: [], deadline })
      const module = fileURLToPath(new URL('./OpenCodeV2RunControl.ts', import.meta.url))
      // Like the neighboring source CLI fixtures, the outer 20s includes cold
      // import and identity reads. The status protocol/read deadline stays 5s;
      // it is not an absolute watchdog around those preparation steps.
      const freshCLI = await execute(process.execPath, ['-e', `const mark=(${darwinControlTimings.toString()})('status');
        mark('before-import');
        const {discoverOpenCodeV2Run,requestOpenCodeV2Run}=await import(${JSON.stringify(module)});
        mark('after-import');
        const record=await discoverOpenCodeV2Run(${JSON.stringify(root)},'TEST-team','TEST-run');
        mark('after-discovery');
        if(!record) throw Error('TEST_missing_original');
        const result=await requestOpenCodeV2Run(record,{operation:'status'},5000);
        mark('after-status');
        console.log(JSON.stringify({pid:process.pid,result}));`], { cwd: parent, timeout: 20_000 })
      process.stderr.write(freshCLI.stderr)
      const fresh = JSON.parse(freshCLI.stdout)
      expect(fresh.result).toEqual({ kind: 'status', state: 'starting', members: [], deadline })
      await expect(readRunProcessIdentity(fresh.pid)).rejects.toMatchObject({ code: 'ESRCH' })
      expect(process.cwd()).toBe(cwd)
      await expect(requestOpenCodeV2Run({ ...control.record, process: { ...control.record.process, startTicks: '0:1' } }, { operation: 'status' }, 5000)).rejects.toThrow('run_control_changed')
      await control.close()
      await expect(lstat(control.record.socketPath)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(process.cwd()).toBe(cwd)
    } finally { await control.close(); await rm(parent, { recursive: true, force: true }) }
  })
  test.skipIf(process.platform !== 'darwin')('Darwin listener close preserves a foreign socket basename in the process cwd', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-darwin-cwd-')))
    const module = fileURLToPath(new URL('./OpenCodeV2RunControl.ts', import.meta.url))
    try {
      await writeFile(path.join(root, 'control.sock'), 'TEST foreign sentinel', { mode: 0o600 })
      const result = await execute(process.execPath, ['-e', `const mark=(${darwinControlTimings.toString()})('close');
        mark('before-import');
        const {reserveRunControlDirectory,serveOpenCodeV2RunControl}=await import(${JSON.stringify(module)});
        mark('after-import');
        import {readFile,lstat} from 'node:fs/promises';
        const binding=${JSON.stringify(binding)}, directory=await reserveRunControlDirectory(process.cwd(),binding,'a'.repeat(64));
        const control=await serveOpenCodeV2RunControl(directory,binding,Date.now()+5000,'a'.repeat(64),async()=>{throw Error('TEST_no_operation')});
        mark('after-listen');
        await control.close();
        mark('after-close');
        console.log(JSON.stringify({sentinel:await readFile('control.sock','utf8'),socketGone:await lstat(control.record.socketPath).then(()=>false,e=>e.code==='ENOENT')}));`],
        { cwd: root, timeout: 20_000 })
      process.stderr.write(result.stderr)
      expect(JSON.parse(result.stdout)).toEqual({ sentinel: 'TEST foreign sentinel', socketGone: true })
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  qualifiedPeerTest('long durable path authenticates fresh CLI and scoped stop retires the same socket without touching a foreign sentinel', async () => {
    const parent = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-r249-ctl-')))
    const root = path.join(parent, 'long-durable-data-root-'.repeat(7))
    await mkdir(root, { mode: 0o700 })
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    expect(Buffer.byteLength(path.join(directory, 'control.sock'))).toBeGreaterThan(103)
    const owner = spawn(process.execPath, [peer, 'serve', root, JSON.stringify(binding)], { stdio: ['ignore', 'pipe', 'pipe'] })
    const foreign = spawn(process.execPath, [peer, 'sentinel'], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
    try {
      await Promise.all([ready(owner), ready(foreign)])
      const record = await discoverOpenCodeV2Run(root, binding.teamId, binding.runId)
      requireUnixControl(record)
      expect(record?.process.pid).toBe(owner.pid)
      expect(record?.socketPath).toBe(path.join(directory, 'control.sock'))
      const observed = await execute(process.execPath, [peer, 'call', root, JSON.stringify(binding), JSON.stringify({ operation: 'status' })], { timeout: 20_000 })
      expect(JSON.parse(observed.stdout).kind).toBe('status')
      const send = { operation: 'send', memberId: 'worker', originalSessionId: 'ses_TESToriginal', intent: { delivery: 'queue',
        identity: { requestId: 'request', deliveryAttemptId: 'attempt', localMessageId: 'local', nativeInputID: 'msg_TESToriginal' },
        input: { nativeInputID: 'msg_TESToriginal', text: 'TEST durable original', resume: true } } }
      const sent = await execute(process.execPath, [peer, 'semantic-send', root, JSON.stringify(binding), JSON.stringify(send)], { timeout: 20_000 })
      expect(JSON.parse(sent.stdout)).toMatchObject({ accepted: true, sessionId: 'ses_TESToriginal', runtimePromptMessageId: send.intent.identity.nativeInputID })
      const repeatedSend = await execute(process.execPath, [peer, 'semantic-send', root, JSON.stringify(binding), JSON.stringify(send)], { timeout: 20_000 })
      expect(JSON.parse(repeatedSend.stdout)).toMatchObject({ accepted: true, runtimePromptMessageId: send.intent.identity.nativeInputID })
      const transcript = await execute(process.execPath, [peer, 'call', root, JSON.stringify(binding), JSON.stringify({ operation: 'observe',
        memberId: 'worker', originalSessionId: 'ses_TESToriginal', nativeInputID: 'msg_TESToriginal' })], { timeout: 20_000 })
      expect(JSON.parse(transcript.stdout)).toMatchObject({ kind: 'observe', admission: { identity: send.intent.identity }, turn: { state: 'pending', reason: 'input_not_delivered', assistantMessageIds: [], toolEffects: [], visibleReplies: [] } })
      const stopped = await execute(process.execPath, [peer, 'call', root, JSON.stringify(binding), JSON.stringify({ operation: 'stop' })], { timeout: 20_000 })
      expect(JSON.parse(stopped.stdout)).toMatchObject({ kind: 'stop', state: 'cleanup_unknown', ownerRetired: true })
      const repeated = await execute(process.execPath, [peer, 'call', root, JSON.stringify(binding), JSON.stringify({ operation: 'stop' })], { timeout: 20_000 })
      expect(JSON.parse(repeated.stdout)).toMatchObject({ kind: 'stop', state: 'cleanup_unknown', ownerRetired: true })
      expect((await discoverOpenCodeV2Run(root, binding.teamId, binding.runId))?.process.pid).toBe(owner.pid)
      if (!record) throw new Error('TEST_record_missing')
      expect(JSON.parse(await readFile(path.join(record.directory, 'synthetic-effects.json'), 'utf8'))).toEqual({ prompted: 1, closed: 1 })
      const outcomes = JSON.parse(await readFile(path.join(root, 'opencode', 'command-outcomes.json'), 'utf8'))
      expect(outcomes.records.request).toMatchObject({ status: 'prompt_accepted', safeToRetry: false,
        runtimePromptMessageId: send.intent.identity.nativeInputID, sessionId: 'ses_TESToriginal' })
      await expect(lstat(record.socketPath)).rejects.toMatchObject({ code: 'ENOENT' })
      expect(foreign.exitCode).toBeNull(); expect(foreign.signalCode).toBeNull()
      const pong = new Promise<unknown>(resolve => foreign.once('message', resolve))
      foreign.send('ping'); expect(await boundOpenCodeRead(pong, 1000)).toBe('alive')
      if (record) await expect(requestOpenCodeV2Run(record, { operation: 'status' }, 1000)).rejects.toThrow()
    } finally { await Promise.all([stopTestChild(owner), stopTestChild(foreign)]); await rm(parent, { recursive: true, force: true }) }
  }, 120_000)
  test('operation failures retain only exact private codes while the public result remains unknown', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-run-private-failure-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    let failure = 'mutable_readback'
    const control = await serveOpenCodeV2RunControl(directory, binding, Date.now() + 30_000, 'a'.repeat(64),
      async () => { throw new Error(failure) })
    try {
      await expect(requestOpenCodeV2Run(control.record, { operation: 'status' }, 5000)).rejects.toThrow('run_operation_unknown')
      const first = JSON.parse(await readFile(path.join(directory, 'operation-failure.json'), 'utf8'))
      expect(first).toEqual({ schemaVersion: 1, event: 'opencode_v2_run_operation_failure', binding,
        operation: 'status', category: 'mutable_readback', timestamp: expect.any(String) })
      failure = 'mutable_readback SECRET provider body /private/auth'
      await expect(requestOpenCodeV2Run(control.record, { operation: 'status' }, 5000)).rejects.toThrow('run_operation_unknown')
      const text = await readFile(path.join(directory, 'operation-failure.json'), 'utf8')
      expect(JSON.parse(text).category).toBe('unclassified')
      expect(text).not.toContain('SECRET')
      expect(text).not.toContain('/private/auth')
      expect((await lstat(path.join(directory, 'operation-failure.json'))).mode & 0o777).toBe(0o600)
    } finally {
      await control.close()
      await rm(root, { recursive: true, force: true })
    }
  }, 30_000)
  for (const archiveDelayMs of [250, 10_001]) test(`stop archive reads retain the caller deadline after ${archiveDelayMs}ms`, async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-stop-archive-deadline-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    const origin = Date.now()
    let clock = origin, calls = 0, signedDeadline: number | undefined
    const control = await serveOpenCodeV2RunControl(directory, binding, origin + 5000, 'a'.repeat(64),
      async (_request, deadline) => { calls++; signedDeadline = deadline; throw new Error('TEST_stop_observed') })
    await writeRunControlFile(directory, 'tombstone.json', { binding })
    await writeRunControlFile(directory, 'stop.json', { binding, receipt: { kind: 'stop', state: 'cleanup_unknown', members: [] } })
    const now = spyOn(Date, 'now').mockImplementation(() => clock)
    try {
      const pending = requestOpenCodeV2Run(control.record, { operation: 'stop' }, 10_000)
      // The public request is now awaiting real archive filesystem reads.
      clock += archiveDelayMs
      let failure: unknown
      try { await pending } catch (error) { failure = error }
      if (archiveDelayMs < 10_000) {
        expect(calls).toBe(1)
        expect(signedDeadline).toBe(origin + 10_000)
        expect(failure).toMatchObject({ message: 'run_operation_unknown' })
      } else {
        expect(calls).toBe(0)
        expect(failure).toMatchObject({ message: 'run_deadline_expired' })
      }
    } finally {
      now.mockRestore()
      await control.close()
      await rm(root, { recursive: true, force: true })
    }
  })
  qualifiedPeerTest('published control waits for the same delayed native member before its sole original admission', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-r261-ready-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    const owner = spawn(process.execPath, [peer, 'serve-delayed', root, JSON.stringify(binding)], { stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      await ready(owner)
      const record = await discoverOpenCodeV2Run(root, binding.teamId, binding.runId)
      if (!record) throw new Error('TEST_record_missing')
      const target = { memberId: 'worker', originalSessionId: 'ses_TESToriginal', selectedModel: 'TEST/TEST', pin: '2.1.4' as const }
      const send = { operation: 'send' as const, memberId: target.memberId, originalSessionId: target.originalSessionId,
        intent: { delivery: 'queue' as const, identity: { requestId: 'request', deliveryAttemptId: 'attempt', localMessageId: 'local', nativeInputID: 'msg_TESToriginal' },
          input: { nativeInputID: 'msg_TESToriginal', text: 'TEST delayed original', resume: true } } }
      expect(await requestOpenCodeV2Run(record, { operation: 'status' }, 5000)).toMatchObject({ kind: 'status', state: 'starting' })
      // This is the previous probe ordering: endpoint-ready alone cannot admit input.
      await expect(requestOpenCodeV2Run(record, send, 5000)).rejects.toThrow('run_operation_unknown')
      await expect(lstat(path.join(directory, 'synthetic-effects.json'))).rejects.toMatchObject({ code: 'ENOENT' })
      await expect(awaitOpenCodeV2RunMemberReadiness(record, { ...target, originalSessionId: 'ses_TESTreplacement' }, 5000))
        .rejects.toThrow('run_readiness_changed')
      const waiting = awaitOpenCodeV2RunMemberReadiness(record, target, 15_000)
      await new Promise(resolve => setTimeout(resolve, 100))
      expect(await requestOpenCodeV2Run(record, { operation: 'status' }, 5000)).toMatchObject({ state: 'starting' })
      await writeFile(path.join(directory, 'TEST-release-initialization'), '', { flag: 'wx', mode: 0o600 })
      expect(await waiting).toMatchObject({ ...target, opencodeSessionId: target.originalSessionId,
        runtimeSessionId: target.originalSessionId, state: 'accepted', bootstrap: { verified: true, missingNativeMessageID: true } })
      const result = await requestOpenCodeV2Run(record, send, 5000)
      expect(result).toMatchObject({ kind: 'send', admission: { identity: send.intent.identity } })
      expect(JSON.parse(await readFile(path.join(directory, 'synthetic-effects.json'), 'utf8'))).toEqual({ prompted: 1, closed: 0 })
      expect(await requestOpenCodeV2Run(record, { operation: 'stop' }, 5000)).toMatchObject({ kind: 'stop', state: 'cleanup_unknown', ownerRetired: true })
      expect(JSON.parse(await readFile(path.join(directory, 'synthetic-effects.json'), 'utf8'))).toEqual({ prompted: 1, closed: 1 })
    } finally { await stopTestChild(owner); await rm(root, { recursive: true, force: true }) }
  }, 120_000)
  qualifiedPeerTest('permanent starting and original stop never authorize admission', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-r261-ready-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    const owner = spawn(process.execPath, [peer, 'serve-delayed', root, JSON.stringify(binding)], { stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      await ready(owner)
      const record = await discoverOpenCodeV2Run(root, binding.teamId, binding.runId)
      if (!record) throw new Error('TEST_record_missing')
      const target = { memberId: 'worker', originalSessionId: 'ses_TESToriginal', selectedModel: 'TEST/TEST', pin: '2.1.4' as const }
      expect(await awaitOpenCodeV2RunMemberReadiness(record, target, 1000)).toBeNull()
      await expect(lstat(path.join(directory, 'synthetic-effects.json'))).rejects.toMatchObject({ code: 'ENOENT' })
      const waiting = awaitOpenCodeV2RunMemberReadiness(record, target, 5000).catch(() => null)
      await requestOpenCodeV2Run(record, { operation: 'stop' }, 5000).catch((error: unknown) => {
        // The fixture awaits initialization just like the production entrypoint.
        // Aborting its held acquisition can close the endpoint before the reply.
        if (!(error instanceof Error && error.message === 'run_control_disconnected')) throw error
      })
      expect(JSON.parse(await readFile(path.join(directory, 'tombstone.json'), 'utf8'))).toMatchObject({ binding })
      expect(await waiting).toBeNull()
      await expect(lstat(path.join(directory, 'synthetic-effects.json'))).rejects.toMatchObject({ code: 'ENOENT' })
    } finally { await stopTestChild(owner); await rm(root, { recursive: true, force: true }) }
  }, 120_000)
  qualifiedPeerTest('changed socket/owner binding or public challenge permissions cannot authorize a stop', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-r249-ctl-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    const owner = spawn(process.execPath, [peer, 'serve', root, JSON.stringify(binding)], { stdio: ['ignore', 'pipe', 'pipe'] })
    try {
      await ready(owner)
      const record = await discoverOpenCodeV2Run(root, binding.teamId, binding.runId)
      expect(record).not.toBeNull()
      if (!record) throw new Error('TEST_record_missing')
      requireUnixControl(record)
      await expect(requestOpenCodeV2Run({ ...record, binding: { ...binding, ownerId: 'foreign' } }, { operation: 'stop' }, 1000)).rejects.toThrow('run_control_changed')
      const challenge = path.join(directory, 'challenge')
      await chmod(challenge, 0o644)
      await expect(requestOpenCodeV2Run(record, { operation: 'stop' }, 1000)).rejects.toThrow('run_control_foreign')
      await chmod(challenge, 0o600)
      await rename(record.socketPath, `${record.socketPath}.original`)
      await writeFile(record.socketPath, '', { mode: 0o600 })
      await expect(requestOpenCodeV2Run(record, { operation: 'stop' }, 1000)).rejects.toThrow('run_control_foreign')
      const durable = JSON.parse(await readFile(path.join(directory, 'control.json'), 'utf8'))
      expect(durable.binding.ownerId).toBe('owner'); expect(owner.exitCode).toBeNull()
    } finally { await stopTestChild(owner); await rm(root, { recursive: true, force: true }) }
  }, 30_000)
  test.skipIf(process.platform !== 'linux')('replaced pathname refuses cleanup but still retires the owned listener without unlinking the replacement', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-r249-ctl-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    const control = await serveOpenCodeV2RunControl(directory, binding, Date.now() + 5000, 'a'.repeat(64),
      async () => { throw new Error('TEST_no_operation') })
    requireUnixControl(control.record)
    const original = `${control.record.socketPath}.original`
    try {
      await rename(control.record.socketPath, original)
      await writeFile(control.record.socketPath, 'foreign', { mode: 0o600 })
      const node = process.env.TEST_OPENCODE_NODE_BINARY
      if (!node) throw new Error('TEST_pinned_node_required')
      const connect = async () => {
        const peer = `(${socketEndpointPeer.toString()})(require('node:fs'), require('node:net'))`
        const result = await execute(node, ['-e', peer, directory], { timeout: 3000 })
        return JSON.parse(result.stdout)
      }
      const before = await connect()
      expect(before).toMatchObject({ canonical: directory, socket: true, connected: true })
      expect(before.pathBytes).toBeLessThanOrEqual(103)
      await expect(control.close()).rejects.toThrow('run_control_foreign')
      expect(await readFile(control.record.socketPath, 'utf8')).toBe('foreign')
      await expect(control.close()).rejects.toThrow('run_control_foreign')
      const inode = await lstat(original)
      expect(inode.isSocket()).toBe(true)
      expect(inode.ino).toBe(control.record.socketInode)
      const after = await connect()
      expect(after).toMatchObject({ canonical: directory, socket: true, device: before.device,
        inode: before.inode, connected: false, errorCode: 'ECONNREFUSED' })
      expect(after.pathBytes).toBeLessThanOrEqual(103)
    } finally { await control.close().catch(() => undefined); await rm(root, { recursive: true, force: true }) }
  })
  test('existing foreign socket path and symlink cannot be reclaimed on startup', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-r249-ctl-')))
    const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
    const socketPath = path.join(directory, 'control.sock'), sentinel = path.join(root, 'foreign-sentinel')
    try {
      await writeFile(sentinel, 'untouched', { mode: 0o600 })
      await symlink(sentinel, socketPath)
      await expect(serveOpenCodeV2RunControl(directory, binding, Date.now() + 5000, 'a'.repeat(64),
        async () => { throw new Error('TEST_no_operation') })).rejects.toThrow('run_control_foreign')
      expect(await readFile(sentinel, 'utf8')).toBe('untouched')
      expect((await lstat(socketPath)).isSymbolicLink()).toBe(true)
      await rm(socketPath)
      await writeFile(socketPath, 'foreign', { mode: 0o600 })
      await expect(serveOpenCodeV2RunControl(directory, binding, Date.now() + 5000, 'a'.repeat(64),
        async () => { throw new Error('TEST_no_operation') })).rejects.toThrow('run_control_foreign')
      expect(await readFile(socketPath, 'utf8')).toBe('foreign')
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  test('control DTO cannot supply lease, endpoint, changed original ID, or V1 noReply authority', () => {
    expect(() => parseRunControlRequest({ operation: 'status', authority: {} })).toThrow('run_control_invalid')
    expect(() => parseRunControlRequest({ operation: 'observe', memberId: 'worker', originalSessionId: 'replacement', nativeInputID: 'msg_original' }))
      .toThrow('run_control_invalid')
    expect(() => parseRunControlRequest({ operation: 'send', memberId: 'worker', originalSessionId: 'ses_original', intent: {
      delivery: 'queue', identity: { requestId: 'request', deliveryAttemptId: 'attempt', localMessageId: 'local', nativeInputID: 'msg_original' },
      input: { nativeInputID: 'msg_original', text: 'hello', resume: false, noReply: true },
    } })).toThrow('run_control_invalid')
  })
})

describe('lost stop reply confirmation', () => {
  const stoppedReceipt = { kind: 'stop', state: 'stopped', members: [{ memberId: 'worker', cleanup: { scopeClosed: true,
    processRetired: true, descendantsRetired: true, pid: 4242, birth: { format: 'darwin-pidversion', value: '4242:1', bootId: null } },
  errors: [] }] }
  const lostStopCases = {
    archive: 'confirms a timely stopped archive after owner retirement',
    late: 'confirms an archive that lands inside the reconcile window',
    corrupt: 'surfaces the archive custody refusal instead of the transport code',
    unknown: 'keeps the original transport code when the archive is not stopped',
  } as const
  for (const variant of Object.keys(lostStopCases) as (keyof typeof lostStopCases)[])
    test(`lost stop reply ${lostStopCases[variant]}`, async () => {
      const parent = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-stop-drop-')))
      const root = path.join(parent, 'stop-drop-data-root-'.repeat(4))
      await mkdir(root, { mode: 0o700 })
      const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
      const owner = spawn(process.execPath, [peer, `serve-drop-${variant}`, root, JSON.stringify(binding)], { stdio: ['ignore', 'pipe', 'pipe'] })
      try {
        await ready(owner)
        const record = await discoverOpenCodeV2Run(root, binding.teamId, binding.runId)
        if (!record) throw new Error('TEST_record_missing')
        requireUnixControl(record)
        if (variant === 'late') void (async () => {
          await new Promise(resolve => setTimeout(resolve, 250))
          await writeRunControlFile(directory, 'tombstone.json', { binding })
          await writeRunControlFile(directory, 'stop.json', { binding, receipt: stoppedReceipt })
        })()
        const pending = requestOpenCodeV2Run(record, { operation: 'stop' }, 5000)
        if (variant === 'archive' || variant === 'late')
          await expect(pending).resolves.toMatchObject({ kind: 'stop', state: 'stopped', ownerRetired: true })
        else if (variant === 'corrupt') await expect(pending).rejects.toThrow(/^run_control_(changed|invalid)$/)
        else await expect(pending).rejects.toThrow('run_control_disconnected')
      } finally { await stopTestChild(owner); await rm(parent, { recursive: true, force: true }) }
    }, 30_000)
})
test('lost stop reply confirmation stays finite while the wall clock is frozen', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-stop-frozen-')))
  const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
  // The owner never answers, so no late diagnostic write can race the cleanup below.
  const control = await serveOpenCodeV2RunControl(directory, binding, Date.now() + 60_000, 'a'.repeat(64),
    () => new Promise<never>(() => {}))
  const clock = Date.now()
  const now = spyOn(Date, 'now').mockImplementation(() => clock)
  try {
    // The reply never arrives and no archive lands: only the original transport code may surface.
    await expect(requestOpenCodeV2Run(control.record, { operation: 'stop' }, 1000)).rejects.toThrow('run_control_timeout')
  } finally {
    now.mockRestore()
    await control.close()
    await rm(root, { recursive: true, force: true })
  }
}, 60_000)
test('cleanup stop and status accept the 45s budget and pin the signed deadline while send keeps the 30s cap', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-stop-budget-')))
  const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
  const origin = Date.now()
  let clock = origin
  const signed: number[] = []
  const control = await serveOpenCodeV2RunControl(directory, binding, origin + 60_000, 'a'.repeat(64),
    async (_request, operationDeadline) => { signed.push(operationDeadline); throw new Error('TEST_budget_observed') })
  const now = spyOn(Date, 'now').mockImplementation(() => clock)
  try {
    for (const request of [{ operation: 'stop' } as const, { operation: 'status' } as const])
      await expect(requestOpenCodeV2Run(control.record, request, 45_000)).rejects.toThrow('run_operation_unknown')
    expect(signed).toEqual([origin + 45_000, origin + 45_000])
    const send = { operation: 'send' as const, memberId: 'worker', originalSessionId: 'ses_TESToriginal',
      intent: { delivery: 'queue' as const, identity: { requestId: 'request', deliveryAttemptId: 'attempt',
        localMessageId: 'local', nativeInputID: 'msg_TESToriginal' },
      input: { nativeInputID: 'msg_TESToriginal', text: 'TEST budget original', resume: true } } }
    await expect(requestOpenCodeV2Run(control.record, send, 45_000)).rejects.toThrow('run_control_invalid')
    expect(signed).toHaveLength(2)
  } finally {
    now.mockRestore()
    await control.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
test('unix stop archive requires clean member receipts before any stopped claim', async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'TEST-stop-junk-')))
  const directory = await reserveRunControlDirectory(root, binding, 'a'.repeat(64))
  const deadline = Date.now() + 20_000
  const control = await serveOpenCodeV2RunControl(directory, binding, deadline, 'a'.repeat(64),
    async () => ({ kind: 'status', state: 'starting', members: [], deadline }))
  try {
    await writeRunControlFile(directory, 'tombstone.json', { binding })
    const clean = { scopeClosed: true, processRetired: true, descendantsRetired: true, pid: 4242,
      birth: { format: 'darwin-pidversion', value: '4242:1', bootId: null } }
    for (const receipt of [
      { kind: 'stop', state: 'stopped', members: [] },
      { kind: 'stop', state: 'stopped', members: [{ memberId: 'worker', cleanup: null, errors: [] }] },
      { kind: 'stop', state: 'stopped', members: [{ memberId: 'worker', cleanup: clean, errors: ['open_sesame'] }] },
    ]) {
      await writeRunControlFile(directory, 'stop.json', { binding, receipt })
      await expect(readOpenCodeV2RunStop(control.record)).rejects.toThrow('run_control_invalid')
    }
  } finally {
    await control.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
