/** A conservative independent stop oracle: a reused PID is treated as live. */
export function observeWindowsPid(pid: number): { pid: number; startTicks: string; bootId: string; state: string } | null {
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Invalid process id')
  try { process.kill(pid, 0) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return null
    throw error
  }
  return { pid, startTicks: '0', bootId: 'windows-pid-absence', state: 'R' }
}
