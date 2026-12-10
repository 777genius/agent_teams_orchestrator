import { describe, expect, jest, test } from 'bun:test'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { nativeHelperFailureDiagnostic, observeNativeHelper, observeNativeMeasurementOutput } from './OpenCodeNativeCustody.js'
import { observeNativeStartup, type NativeStartupObservation, type NativeStartupPhase } from './OpenCodeNativeStartupDiagnostic.js'

describe('native startup phase observation', () => {
  test('an absent observer preserves the original Promise and invokes work once', async () => {
    const value = Object.freeze({ original: true }), original = Promise.resolve(value)
    let calls = 0
    const observed = observeNativeStartup(undefined, 'health', () => { calls++; return original })
    expect(observed).toBe(original)
    expect(calls).toBe(1)
    expect(await observed).toBe(value)
  })

  test('a pending operation reports its begin before settlement without adding an operation', async () => {
    const observations: NativeStartupObservation[] = []
    let finish!: (value: object) => void, calls = 0
    const original = new Promise<object>(resolve => { finish = resolve })
    const observed = observeNativeStartup(value => observations.push(value), 'measure-stdout', () => { calls++; return original })
    expect(observations).toEqual([{ phase: 'measure-stdout', event: 'begin' }])
    expect(calls).toBe(1)
    const value = Object.freeze({ original: true })
    finish(value)
    expect(await observed).toBe(value)
    expect(observations).toEqual([{ phase: 'measure-stdout', event: 'begin' }, { phase: 'measure-stdout', event: 'settled' }])
    expect(observations.every(Object.isFrozen)).toBe(true)
  })

  test('a throwing observer preserves the original asynchronous refusal and its private error', async () => {
    const failure = new Error('TEST private original refusal'), observations: NativeStartupObservation[] = []
    const observed = observeNativeStartup(value => { observations.push(value); throw new Error('TEST observer failed') },
      'launch-reply', () => Promise.reject(failure))
    const actual = await observed.then(() => null, error => error)
    expect(actual).toBe(failure)
    expect(observations).toEqual([{ phase: 'launch-reply', event: 'begin' }, { phase: 'launch-reply', event: 'settled' }])
    expect(JSON.stringify(observations)).not.toContain('TEST private')
    expect(JSON.stringify(observations)).not.toContain('observer failed')
  })

  test('synchronous factory failure stays synchronous and keeps the same original error', () => {
    const failure = new Error('TEST original synchronous refusal'), observations: NativeStartupObservation[] = []
    let actual: unknown, calls = 0
    try {
      observeNativeStartup(value => { observations.push(value); throw null }, 'image-copy', () => { calls++; throw failure })
    } catch (error) { actual = error }
    expect(actual).toBe(failure)
    expect(calls).toBe(1)
    expect(observations).toEqual([{ phase: 'image-copy', event: 'begin' }, { phase: 'image-copy', event: 'settled' }])
  })

  test('nested measurement stages remain visibly pending until their original work returns', async () => {
    const observations: NativeStartupObservation[] = []
    let finish!: () => void
    const original = new Promise<void>(resolve => { finish = resolve })
    const observer = (value: NativeStartupObservation) => { observations.push(value) }
    const observed = observeNativeStartup(observer, 'native-measure', () =>
      observeNativeStartup(observer, 'measure-stdout', () => original))
    expect(observations).toEqual([{ phase: 'native-measure', event: 'begin' }, { phase: 'measure-stdout', event: 'begin' }])
    finish(); await observed
    expect(observations).toEqual([{ phase: 'native-measure', event: 'begin' }, { phase: 'measure-stdout', event: 'begin' },
      { phase: 'measure-stdout', event: 'settled' }, { phase: 'native-measure', event: 'settled' }])
  })

  test('unknown phase text is not projected and observation records have only closed fields', async () => {
    const observations: NativeStartupObservation[] = [], value = { unchanged: true }
    expect(await observeNativeStartup(item => observations.push(item), 'TEST private path' as NativeStartupPhase,
      () => Promise.resolve(value))).toBe(value)
    expect(observations).toEqual([])
    expect(await observeNativeStartup(item => observations.push(item), 'birth', () => Promise.resolve(value))).toBe(value)
    expect(observations.map(item => Object.keys(item).sort())).toEqual([['event', 'phase'], ['event', 'phase']])
    expect(observations.every(Object.isFrozen)).toBe(true)
  })
})

describe('captured native measurement output', () => {
  test('captures every chunk when readable EOF arrives before the terminal is consumed', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    try {
      stdout.write('1.18.')
      stdout.end('34\n')
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(stdout.readableEnded).toBe(true)
      expect((await output.read()).toString()).toBe('1.18.34\n')
    } finally { output.dispose(); stdout.destroy() }
  })

  test('waits for readable EOF but does not require the duplex writable side to end', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    let settled = false
    try {
      const read = output.read().then(bytes => { settled = true; return bytes })
      stdout.push(Buffer.from('1.18.3'))
      await Promise.resolve()
      expect(settled).toBe(false)
      stdout.push(Buffer.from('4\n'))
      stdout.push(null)
      expect((await read).toString()).toBe('1.18.34\n')
      expect(stdout.writableEnded).toBe(false)
    } finally { output.dispose(); stdout.destroy() }
  })

  test('premature close refuses a truncated but otherwise valid version instead of waiting forever', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    let deadline: ReturnType<typeof setTimeout> | undefined
    try {
      const read = output.read()
      stdout.write('1.18.3')
      stdout.destroy()
      await expect(Promise.race([read, new Promise<never>((_resolve, reject) => {
        deadline = setTimeout(() => reject(new Error('TEST output remained pending after close')), 100)
      })])).rejects.toThrow('Premature close')
    } finally { clearTimeout(deadline); output.dispose(); stdout.destroy() }
  })

  test('retains an output error observed before the terminal is consumed', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    const failure = new Error('TEST measurement output failure')
    try {
      stdout.destroy(failure)
      await new Promise<void>(resolve => setImmediate(resolve))
      expect(await output.read().catch(error => error)).toBe(failure)
    } finally { output.dispose(); stdout.destroy() }
  })

  test('a later cancellation cannot replace an unrelated stream failure', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    const controller = new AbortController(), reason = new Error('TEST later cancellation')
    const failure = new Error('TEST original stream failure', { cause: reason })
    try {
      stdout.destroy(failure)
      await new Promise<void>(resolve => setImmediate(resolve))
      controller.abort(reason)
      expect(await output.read(controller.signal).catch(error => error)).toBe(failure)
    } finally { output.dispose(); stdout.destroy() }
  })

  test('cancellation settles a pending readable without asserting native closure', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    const controller = new AbortController(), reason = new Error('TEST startup cancelled')
    try {
      const read = output.read(controller.signal)
      stdout.write('1.18.3')
      controller.abort(reason)
      expect(await read.catch(error => error)).toBe(reason)
      expect(stdout.destroyed).toBe(false)
      expect(stdout.readableEnded).toBe(false)
    } finally { output.dispose(); stdout.destroy() }
  })

  test('an already aborted startup cannot accept even fully drained output', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    const controller = new AbortController(), reason = new Error('TEST startup already cancelled')
    try {
      stdout.end('1.18.34\n')
      await new Promise<void>(resolve => setImmediate(resolve))
      controller.abort(reason)
      expect(await output.read(controller.signal).catch(error => error)).toBe(reason)
    } finally { output.dispose(); stdout.destroy() }
  })

  test('the existing ten-second reply budget refuses a missing EOF without accepting partial bytes', async () => {
    jest.useFakeTimers()
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    let settled = false
    try {
      const read = output.read().then(bytes => { settled = true; return bytes }, error => { settled = true; return error })
      stdout.write('1.18.3')
      jest.advanceTimersByTime(9999)
      await Promise.resolve()
      expect(settled).toBe(false)
      jest.advanceTimersByTime(1)
      expect(await read).toMatchObject({ message: 'native_custody_timeout' })
      expect(stdout.destroyed).toBe(false)
      expect(stdout.readableEnded).toBe(false)
    } finally { output.dispose(); stdout.destroy(); jest.useRealTimers() }
  })

  for (const chunks of [[Buffer.alloc(4097)], [Buffer.alloc(4096), Buffer.from('x')]]) {
    test(`refuses output over 4096 bytes across ${chunks.length} chunks`, async () => {
      const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
      try {
        for (const chunk of chunks) stdout.write(chunk)
        stdout.end()
        await expect(output.read()).rejects.toThrow('native_custody_unavailable')
      } finally { output.dispose(); stdout.destroy() }
    })
  }

  test('disposing an unconsumed observation releases its listeners without declaring EOF', async () => {
    const stdout = new PassThrough(), events = ['data', 'end', 'close', 'error'] as const
    const counts = events.map(event => stdout.listenerCount(event))
    const output = observeNativeMeasurementOutput(stdout)
    output.dispose()
    await Promise.resolve()
    expect(events.map(event => stdout.listenerCount(event))).toEqual(counts)
    expect(stdout.destroyed).toBe(true)
    expect(stdout.readableEnded).toBe(false)
    stdout.destroy()
  })

  test('disposing a pending read closes only its local stream and cannot report successful EOF', async () => {
    const stdout = new PassThrough(), output = observeNativeMeasurementOutput(stdout)
    stdout.write('1.18.3')
    const read = output.read().then(() => 'accepted', () => 'refused')
    output.dispose()
    expect(await read).toBe('refused')
    expect(stdout.destroyed).toBe(true)
    expect(stdout.readableEnded).toBe(false)
  })
})

// Lifecycle-only synthetic events. These do not count as native custody or cold-recovery proof.
function helper(onKill?: (signal: NodeJS.Signals, child: ChildProcess) => void) {
  const child = new EventEmitter() as ChildProcess
  const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough()
  const signals: NodeJS.Signals[] = []
  const stdio = [stdin, stdout, stderr, new PassThrough(), new PassThrough()] as const
  Object.assign(child, { stdin, stdout, stderr, stdio: [...stdio, null],
    kill(signal: NodeJS.Signals) { signals.push(signal); onKill?.(signal, child); return true },
  })
  return { child, stdout, signals, stdio }
}
function hello(output: PassThrough) {
  const body = Buffer.from(JSON.stringify({ protocol: 1, pid: 1 })), size = Buffer.alloc(4)
  size.writeUInt32BE(body.length); output.write(Buffer.concat([size, body]))
}

describe('captured native helper pre-packet lifecycle', () => {

  for (const fd of [2, 3, 4] as const) {
    test(`an asynchronous FD ${fd} error rejects pending HELLO without escaping its owner`, async () => {
      const fixture = helper()
      const operation = fd === 2 ? 'measure' : fd === 3 ? 'launch' : 'control-stop'
      const observed = observeNativeHelper(fixture.child, operation)
      const pending = observed.stream.next('hello').then(() => null, error => error)
      try {
        // Models Bun's net.connect({ fd }) rejection after spawn returned.
        await Promise.resolve()
        expect(() => fixture.stdio[fd].emit('error', Object.assign(new Error('TEST private pipe failure'), { code: 'ECONNRESET' }))).not.toThrow()
        const failure = await pending
        expect(failure).toBeInstanceOf(Error)
        expect(failure.message).toBe('native_custody_protocol')
        expect(nativeHelperFailureDiagnostic(failure)).toMatchObject({ waitPhase: 'hello', trigger: 'stdio-error', operation,
          triggerFd: fd, triggerCode: 'ECONNRESET', exitObservedAtTrigger: false, closeObservedAtTrigger: false })
        expect(JSON.stringify(nativeHelperFailureDiagnostic(failure))).not.toContain('TEST private')
        expect(() => observed.assertLive()).toThrow('native_custody_protocol')
      } finally { fixture.child.emit('close', -1, null) }
      expect(await observed.closeUnadmitted()).toBe(true)
      expect(fixture.signals).toEqual([])
    })

    test(`a queued HELLO cannot admit a packet after an FD ${fd} error`, async () => {
      const fixture = helper()
      const observed = observeNativeHelper(fixture.child)
      let bytes = 0
      fixture.child.stdin!.on('data', (value: Buffer) => { bytes += value.length })
      try {
        hello(fixture.stdout)
        await Promise.resolve()
        expect(() => fixture.stdio[fd].emit('error', new Error('TEST late private pipe failure'))).not.toThrow()
        await expect(observed.stream.next('hello')).rejects.toThrow('native_custody_protocol')
        expect(() => {
          observed.assertLive()
          fixture.child.stdin!.write('TEST packet must stay private')
        }).toThrow('native_custody_protocol')
        expect(bytes).toBe(0)
      } finally { fixture.child.emit('close', -1, null) }
      expect(await observed.closeUnadmitted()).toBe(true)
      expect(fixture.signals).toEqual([])
    })
  }

  test('owns the original refusal before reentrant errno inspection and ignores later projections', async () => {
    const fixture = helper(), observed = observeNativeHelper(fixture.child, 'launch')
    const pending = observed.stream.next('hello').then(() => null, failure => failure)
    let duringProjection: Promise<Error | null> | undefined, laterReads = 0
    let duringLiveCheck: unknown
    const later = new Proxy({}, { getOwnPropertyDescriptor() { laterReads++; throw new Error('TEST later projection must not run') } })
    const first = new Proxy({}, { getOwnPropertyDescriptor() {
      try { observed.assertLive() } catch (error) { duringLiveCheck = error }
      duringProjection = observed.stream.next('hello').then(() => null, failure => failure)
      fixture.stdio[3].emit('error', later)
      fixture.child.emit('exit', 112, null)
      return { configurable: true, enumerable: true, value: 'EIO' }
    } })
    try {
      expect(() => fixture.stdio[4].emit('error', first)).not.toThrow()
      const failure = await pending
      expect(duringLiveCheck).toBe(failure)
      expect(failure.message).toBe('native_custody_protocol')
      expect(await duringProjection).toBe(failure)
      expect(nativeHelperFailureDiagnostic(failure)).toMatchObject({ operation: 'launch', triggerFd: 4, triggerCode: 'EIO',
        exitObservedAtTrigger: false, closeObservedAtTrigger: false, exitObserved: true, closeObserved: false, exitCode: 112 })
      expect(laterReads).toBe(0)
    } finally { fixture.child.emit('close', 112, null) }
    expect(await observed.closeUnadmitted()).toBe(true)
    expect(fixture.signals).toEqual([])
  })
  test('keeps the first pipe error separate from a later cleanup exit 112', async () => {
    const fixture = helper((_signal, child) => { queueMicrotask(() => { child.emit('exit', 112, null); child.emit('close', 112, null) }) })
    const observed = observeNativeHelper(fixture.child, 'control-peer')
    const pending = observed.stream.next('hello').then(() => null, error => error)
    let bytes = 0
    fixture.child.stdin!.on('data', (value: Buffer) => { bytes += value.length })
    fixture.stdio[4].emit('error', Object.assign(new Error('TEST first private error'), { code: 'EIO' }))
    const failure = await pending
    expect(nativeHelperFailureDiagnostic(failure)).toMatchObject({ triggerFd: 4, triggerCode: 'EIO',
      exitObservedAtTrigger: false, closeObservedAtTrigger: false, exitObserved: false, closeObserved: false })
    expect(await observed.closeUnadmitted()).toBe(true)
    fixture.stdio[3].emit('error', Object.assign(new Error('TEST later private error'), { code: 'EPIPE' }))
    expect(nativeHelperFailureDiagnostic(failure)).toMatchObject({ operation: 'control-peer', waitPhase: 'hello',
      trigger: 'stdio-error', triggerFd: 4, triggerCode: 'EIO', exitObservedAtTrigger: false, closeObservedAtTrigger: false,
      exitObserved: true, closeObserved: true, exitCode: 112, signal: null })
    expect(failure.message).toBe('native_custody_protocol')
    expect(() => { observed.assertLive(); fixture.child.stdin!.write('TEST packet must stay private') }).toThrow('native_custody_protocol')
    expect(bytes).toBe(0)
    expect(fixture.signals).toEqual(['SIGTERM'])
  })
  test('pipe diagnostics ignore getters, inherited codes and unrecognized private values', async () => {
    let getterReads = 0
    const getter = Object.defineProperty(new Error('TEST private accessor'), 'code', {
      get() { getterReads++; throw new Error('TEST getter must not run') },
    })
    const errors = [getter, Object.create({ code: 'EACCES', message: 'TEST inherited private data' }),
      Object.assign(new Error('TEST private message'), { code: 'TEST_PRIVATE_CODE' }),
      new Proxy({}, { getOwnPropertyDescriptor() { throw new Error('TEST private descriptor failure') } })]
    for (const error of errors) {
      const fixture = helper(), observed = observeNativeHelper(fixture.child, 'measure')
      const pending = observed.stream.next('hello').then(() => null, failure => failure)
      try {
        expect(() => fixture.stdio[2].emit('error', error)).not.toThrow()
        const failure = await pending
        const diagnostic = nativeHelperFailureDiagnostic(failure)
        expect(diagnostic).toMatchObject({ operation: 'measure', trigger: 'stdio-error', triggerFd: 2, triggerCode: 'unknown' })
        expect(JSON.stringify(diagnostic)).not.toContain('TEST')
        expect(() => observed.assertLive()).toThrow('native_custody_protocol')
      } finally { fixture.child.emit('close', -1, null) }
      expect(await observed.closeUnadmitted()).toBe(true)
      expect(fixture.signals).toEqual([])
    }
    expect(getterReads).toBe(0)
  })
  test('an output error during cleanup cannot substitute for captured child close', async () => {
    const fixture = helper()
    const observed = observeNativeHelper(fixture.child)
    const pending = observed.stream.next('hello').then(() => null, error => error)
    let settled = false
    const closing = observed.closeUnadmitted().then(closed => { settled = true; return closed })
    try {
      await Promise.resolve()
      expect(fixture.signals).toEqual(['SIGTERM'])
      expect(() => fixture.stdio[3].emit('error', new Error('TEST connect failure during cleanup'))).not.toThrow()
      expect((await pending).message).toBe('native_custody_protocol')
      fixture.stdio[3].emit('close')
      await Promise.resolve()
      expect(settled).toBe(false)
      fixture.child.emit('exit', 0, null)
      await Promise.resolve()
      expect(settled).toBe(false)
      expect(() => fixture.stdio[3].emit('error', new Error('TEST second output failure'))).not.toThrow()
    } finally { fixture.child.emit('close', 0, null) }
    expect(await closing).toBe(true)
    expect(fixture.signals).toEqual(['SIGTERM'])
  })
  test('retains immediate spawn error and close across an awaited receipt closure', async () => {
    const fixture = helper()
    const observed = observeNativeHelper(fixture.child)
    // Models the asynchronous receipt.close interval before HELLO is consumed.
    await Promise.resolve()
    fixture.child.emit('error', new Error('TEST EACCES: private executable unavailable'))
    fixture.child.emit('close', -1, null)
    await expect(observed.stream.next()).rejects.toThrow('native_custody_protocol')
    expect(await observed.closeUnadmitted()).toBe(true)
    expect(fixture.signals).toEqual([])
  })
  test('a queued HELLO cannot mask a later spawn error before it is consumed', async () => {
    const fixture = helper()
    const observed = observeNativeHelper(fixture.child)
    hello(fixture.stdout)
    fixture.child.emit('error', new Error('TEST failed helper'))
    fixture.child.emit('close', -1, null)
    await expect(observed.stream.next()).rejects.toThrow('native_custody_protocol')
    expect(await observed.closeUnadmitted()).toBe(true)
  })
  test('a complete terminal frame drains after ordinary close, but no further packet is admitted', async () => {
    const fixture = helper()
    const observed = observeNativeHelper(fixture.child)
    const terminal = { protocol: 1, closed: true, status: 0 }
    const body = Buffer.from(JSON.stringify(terminal)), size = Buffer.alloc(4)
    size.writeUInt32BE(body.length); fixture.stdout.write(Buffer.concat([size, body]))
    fixture.child.emit('exit', 0, null)
    fixture.child.emit('close', 0, null)
    expect(await observed.stream.next()).toEqual(terminal)
    await expect(observed.stream.next()).rejects.toThrow('native_custody_protocol')
    expect(() => observed.assertLive()).toThrow('native_custody_unavailable')
    expect(await observed.closeUnadmitted()).toBe(true)
    expect(fixture.signals).toEqual([])
  })
  test('post-HELLO pre-packet failure waits for captured child close and never writes a packet', async () => {
    const fixture = helper((_signal, child) => { queueMicrotask(() => { child.emit('exit', 0, null); child.emit('close', 0, null) }) })
    const observed = observeNativeHelper(fixture.child)
    let bytes = 0
    fixture.child.stdin!.on('data', (value: Buffer) => { bytes += value.length })
    hello(fixture.stdout)
    expect(await observed.stream.next()).toMatchObject({ protocol: 1 })
    expect(await observed.closeUnadmitted()).toBe(true)
    expect(bytes).toBe(0)
    expect(fixture.signals).toEqual(['SIGTERM'])
  })
  test('exit without pipe closure remains unconfirmed and never signals a reaped child again', async () => {
    const fixture = helper((_signal, child) => { child.emit('exit', 0, null) })
    const observed = observeNativeHelper(fixture.child)
    hello(fixture.stdout)
    await observed.stream.next()
    try {
      expect(await observed.closeUnadmitted()).toBe(false)
      expect(fixture.signals).toEqual(['SIGTERM'])
    } finally { fixture.child.emit('close', 0, null) }
  }, 5000)
})
