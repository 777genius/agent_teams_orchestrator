import { win32 } from 'node:path'

function comparableWindowsPath(value: string): string {
  if (/^\\\\\?\\UNC\\/i.test(value)) return `\\\\${value.slice(8)}`
  if (/^\\\\\?\\[a-z]:\\/i.test(value)) return value.slice(4)
  return value
}

/** NTFS may report the same junction target with an extended path prefix. */
export function sameWindowsJunctionDestination(link: string, current: string, target: string): boolean {
  return comparableWindowsPath(win32.resolve(win32.dirname(link), current))
    === comparableWindowsPath(win32.resolve(target))
}

/** Preserve external targets and retarget links inside the directory being moved. */
export function migratedWindowsJunctionTarget(
  sourceEntry: string, linkTarget: string, sourceRoot: string, targetRoot: string,
): string {
  const absolute = win32.resolve(win32.dirname(sourceEntry), linkTarget)
  const relative = win32.relative(comparableWindowsPath(sourceRoot), comparableWindowsPath(absolute))
  const internal = relative !== '..' && !relative.startsWith(`..${win32.sep}`) && !win32.isAbsolute(relative)
  return internal ? win32.join(targetRoot, relative) : absolute
}
