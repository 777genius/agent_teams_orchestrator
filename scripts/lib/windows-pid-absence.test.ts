import { expect, test } from 'bun:test'
import { observeWindowsPid } from './windows-pid-absence.js'

test('the PID absence oracle requires the original child to exit', async () => {
  const child = Bun.spawn([process.execPath, '-e', 'setTimeout(() => {}, 30000)'], { stdout: 'ignore', stderr: 'ignore' })
  try {
    expect(observeWindowsPid(child.pid)?.pid).toBe(child.pid)
  } finally {
    child.kill()
    await child.exited
  }
  expect(observeWindowsPid(child.pid)).toBeNull()
})
