import { isAbsolute } from 'node:path'

export type LocalCredentialConfigSource = Readonly<{ path: string | null; config: Record<string, unknown> }>

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Locate the file that supplied the selected apiKey leaf after ordered config
 * merge. Sources must be the same already-filtered objects in the same order
 * used by the runtime merger; providerKey is the actual selected config key,
 * before canonical-ID isolation. A later scalar at any ancestor retires the
 * older leaf. Inline values cannot be promoted to an app-owned file. */
export function selectedLocalCredentialOrigin(input: {
  sources: readonly LocalCredentialConfigSource[]
  providerKey: string
  reference: string
}): string | null {
  let winner: { path: string | null; value: unknown } | null = null
  for (const source of input.sources) {
    if (!Object.hasOwn(source.config, 'provider')) continue
    const providers = source.config.provider
    if (!record(providers)) { winner = null; continue }
    if (!Object.hasOwn(providers, input.providerKey)) continue
    const provider = providers[input.providerKey]
    if (!record(provider)) { winner = null; continue }
    if (!Object.hasOwn(provider, 'options')) continue
    const options = provider.options
    if (!record(options)) { winner = null; continue }
    if (Object.hasOwn(options, 'apiKey')) winner = { path: source.path, value: options.apiKey }
  }
  return winner?.path && isAbsolute(winner.path) && winner.value === input.reference ? winner.path : null
}
