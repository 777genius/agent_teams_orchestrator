type PosixPlatform = 'linux' | 'darwin'
type RunControlListener = {
  readonly listening: boolean
  listen(options: { fd: number; exclusive: true }, ready: () => void): unknown
}
type NativeBinding = {
  socket(domain: number, type: number, protocol: number): number
  setCloseOnExec?(descriptor: number): number
  bind(descriptor: number, address: Buffer, length: number): number
  close(descriptor: number): number
  dispose(): void
}

async function openNativeBinding(platform: PosixPlatform): Promise<NativeBinding> {
  const { dlopen, FFIType, ptr } = await import('bun:ffi')
  const calls = {
    socket: { args: [FFIType.i32, FFIType.i32, FFIType.i32], returns: FFIType.i32 },
    bind: { args: [FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
    close: { args: [FFIType.i32], returns: FFIType.i32 },
  } as const
  let native: ReturnType<typeof dlopen<typeof calls>>
  let setFlags: ((descriptor: number, command: number, flags: bigint) => number) | undefined
  if (platform === 'darwin') {
    const darwin = dlopen('/usr/lib/libSystem.B.dylib', {
      ...calls,
      // Darwin's fixed-ABI syscall stub avoids the ARM64 variadic fcntl ABI.
      __fcntl: { args: [FFIType.i32, FFIType.i32, FFIType.i64], returns: FFIType.i32 },
    })
    native = darwin; setFlags = darwin.symbols.__fcntl
  } else native = dlopen('libc.so.6', calls)
  return {
    socket: (domain, type, protocol) => native.symbols.socket(domain, type, protocol),
    ...(setFlags ? { setCloseOnExec: (descriptor: number) =>
      setFlags(descriptor, 2 /* F_SETFD */, 1n /* FD_CLOEXEC */) } : {}),
    bind: (descriptor, address, length) => native.symbols.bind(descriptor, ptr(address), length),
    close: descriptor => native.symbols.close(descriptor),
    dispose: () => native.close(),
  }
}

/** Bind under the existing retained-directory owner, then give Bun only the FD.
 * A pathname listener may unlink a replacement on close/finalize. Bun 1.4.2/1.4.4
 * consume an accepted listen FD without retaining its pathname; a refused FD
 * stays ours. The outer owner alone validates and unlinks its socket inode. */
export async function listenOnPosixRunControl(request: {
  platform: PosixPlatform; socketPath: string; server: RunControlListener; ready: () => void
  within?: (operation: () => void) => void
}, loadNative: (platform: PosixPlatform) => Promise<NativeBinding> = openNativeBinding): Promise<void> {
  const { platform, socketPath, server, ready } = request
  if (server.listening) throw new Error('run_control_foreign')
  const pathname = Buffer.from(socketPath)
  if (!pathname.length || pathname.includes(0)) throw new Error('run_control_invalid')
  if (pathname.length > 103) throw new Error('run_socket_path_too_long')
  const address = Buffer.alloc(platform === 'darwin' ? 106 : 110)
  const length = 2 + pathname.length + 1
  if (platform === 'darwin') { address[0] = length; address[1] = 1 /* AF_UNIX */ }
  else address.writeUInt16LE(1 /* AF_UNIX */, 0)
  pathname.copy(address, 2)
  const native = await loadNative(platform)
  let descriptor = -1
  try {
    if (server.listening) throw new Error('run_control_foreign')
    descriptor = native.socket(1 /* AF_UNIX */, 1 /* SOCK_STREAM */ |
      (platform === 'linux' ? 0x80000 /* SOCK_CLOEXEC */ : 0), 0)
    if (descriptor < 0) throw new Error('run_control_listen_unknown')
    if (platform === 'darwin' && native.setCloseOnExec?.(descriptor) !== 0) throw new Error('run_control_listen_unknown')
    const bindAndListen = () => {
      if (native.bind(descriptor, address, length) !== 0) throw new Error('run_control_listen_unknown')
      try { server.listen({ fd: descriptor, exclusive: true }, ready) }
      finally {
        // Public listening state is set synchronously by the pinned Bun FD
        // adapter, before its next-tick callback. Never close an adopted FD.
        if (server.listening) descriptor = -1
      }
      if (!server.listening) throw new Error('run_control_listen_unknown')
    }
    if (request.within) request.within(bindAndListen)
    else bindAndListen()
  } finally {
    try {
      if (descriptor >= 0 && native.close(descriptor) !== 0) throw new Error('run_control_cleanup_unknown')
    } finally { native.dispose() }
  }
}
