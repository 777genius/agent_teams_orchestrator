import { expect, test } from 'bun:test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { selectedLocalCredentialOrigin } from './OpenCodeLocalCredentialOrigin.js'

test('only the winning selected key leaf retains its actual file origin', () => {
  const global = join(tmpdir(), 'TEST-global-opencode.json')
  const project = join(tmpdir(), 'TEST-project-opencode.json')
  const selected = '{file:/TEST-credential}'
  const source = (path: string | null, config: Record<string, unknown>) => ({ path, config })
  const provider = (options: unknown, id = 'local') => ({ provider: { [id]: { options } } })
  const origin = (sources: Parameters<typeof selectedLocalCredentialOrigin>[0]['sources'], reference = selected) =>
    selectedLocalCredentialOrigin({ sources, providerKey: 'local', reference })

  expect(origin([source(global, provider({ apiKey: selected }))])).toBe(global)
  expect(origin([source(global, provider({ apiKey: selected })), source(project, provider({ baseURL: 'http://localhost' }))])).toBe(global)
  expect(origin([source(global, provider({ apiKey: selected })), source(project, provider({ apiKey: selected }))])).toBe(project)
  expect(origin([source(global, provider({ apiKey: selected })), source(project, provider({ apiKey: 'TEST-other-secret' }))])).toBeNull()
  expect(origin([source(global, provider({ apiKey: selected })), source(project, provider({ apiKey: selected }, 'foreign'))])).toBe(global)
  expect(origin([source(global, provider({ apiKey: selected })), source(null, provider({ apiKey: selected }))])).toBeNull()
  expect(origin([source(global, provider({ apiKey: selected })), source(project, provider(null)), source(project, provider({ baseURL: 'http://localhost' }))])).toBeNull()
  expect(origin([source(global, provider({ apiKey: selected })), source(project, { provider: null })])).toBeNull()
  expect(origin([source('relative.json', provider({ apiKey: selected }))])).toBeNull()
})
