import type { OpenCodeMessage } from './types.js'

/**
 * Value for the `before` query parameter that pages back from `message`.
 *
 * OpenCode expects the cursor it also returns in `X-Next-Cursor`: base64url
 * JSON of the boundary message id and creation time. A bare message id is
 * rejected with HTTP 400. Returns null when the message cannot be a boundary.
 */
export function buildOpenCodeMessagePageCursor(message: OpenCodeMessage | undefined): string | null {
  const id = message?.info.id
  const time = message?.info.time
  const created = time !== null && typeof time === 'object' ? (time as Record<string, unknown>).created : undefined
  if (typeof id !== 'string' || !id || typeof created !== 'number' || !Number.isFinite(created)) return null
  return Buffer.from(JSON.stringify({ id, time: created })).toString('base64url')
}
