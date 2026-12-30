import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { OpenCodeClientFactory } from './OpenCodeClientFactory.js'
import { observeOpenCodeDeliveryResponse } from './OpenCodeDeliveryResponseObserver.js'
import { CLAUDE_MULTIMODEL_CACHE_HOME_ENV, CLAUDE_MULTIMODEL_DATA_HOME_ENV } from './OpenCodeManagedPaths.js'
import { OpenCodeSessionBridge } from './OpenCodeSessionBridge.js'
import type { OpenCodeHostHandle, OpenCodeMessage, OpenCodePreparedProfile, OpenCodeSessionRecord } from './types.js'

const SESSION = 'ses_TEST'
const PROMPT = 'msg_TEST_prompt'

// Scope resolution reads real config and auth even with an injected profile.
const environmentKeys = [CLAUDE_MULTIMODEL_DATA_HOME_ENV, CLAUDE_MULTIMODEL_CACHE_HOME_ENV, 'HOME', 'USERPROFILE', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY', 'CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_COMMAND'] as const
let originalEnvironment: Record<string, string | undefined>
let root: string

beforeEach(async () => {
  originalEnvironment = Object.fromEntries(environmentKeys.map(key => [key, process.env[key]]))
  root = await mkdtemp(path.join(os.tmpdir(), 'opencode-message-pagination-'))
  for (const key of environmentKeys) process.env[key] = path.join(root, key)
  process.env.CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_COMMAND = process.execPath
  await writeFile(process.env.CLAUDE_MULTIMODEL_AGENT_TEAMS_MCP_ENTRY!, '')
  await mkdir(path.join(root, 'XDG_DATA_HOME', 'opencode'), { recursive: true })
  await writeFile(path.join(root, 'XDG_DATA_HOME', 'opencode', 'auth.json'), JSON.stringify({ openai: { type: 'api', key: 'TEST-key' } }))
})

afterEach(async () => {
  for (const key of environmentKeys) {
    if (originalEnvironment[key] === undefined) delete process.env[key]
    else process.env[key] = originalEnvironment[key]
  }
  await rm(root, { recursive: true, force: true })
})

const profile = {
  projectPath: '/tmp/TEST-project', canonicalProjectPath: '/tmp/TEST-project', workingDirectoryPath: '/tmp/TEST-project',
  scopeToken: null, profileRootKey: 'profile-root', projectBehaviorFingerprint: 'behavior', managedConfig: {},
  managedConfigFingerprint: 'managed-config', sourceAuthFingerprint: 'source', managedAuthFingerprint: 'managed',
  authState: 'ok', behaviorSources: [], env: {},
} as unknown as OpenCodePreparedProfile

const host = {
  hostKey: 'host-key', profileRootKey: 'profile-root', projectPath: profile.projectPath, projectBehaviorFingerprint: 'behavior',
  baseUrl: 'http://TEST-loopback', port: 4096, pid: 123, version: '1.19.6', state: 'healthy', profile,
  resolvedConfigFingerprint: 'resolved', diagnostics: [],
} as unknown as OpenCodeHostHandle

const record: OpenCodeSessionRecord = {
  teamId: 'TEST-team', laneId: 'primary', memberName: 'alice', providerId: 'opencode', selectedModel: 'openai/gpt-5.4-mini',
  projectPath: profile.projectPath, profileRootKey: 'profile-root', hostKey: 'host-key', profileScope: null,
  resolvedBehaviorFingerprint: 'resolved', opencodeSessionId: SESSION, lastCanonicalCursor: null, lastKnownRawStatus: null,
  lastKnownDurableState: null, sourceAuthFingerprint: 'source', managedAuthFingerprint: 'managed',
  projectBehaviorFingerprint: 'behavior', staleReason: null, createdAt: '2026-04-21T00:00:00Z', updatedAt: '2026-04-21T00:00:00Z',
}

/** `older` settled messages, then one prompt answered by `steps` assistant messages. */
function transcript(older: number, steps: number): OpenCodeMessage[] {
  const info = (index: number, id: string, extra: Record<string, unknown>) => ({
    id, sessionID: SESSION, time: { created: 1_000 + index, completed: 1_000 + index }, ...extra,
  })
  return [
    ...Array.from({ length: older }, (_, index) => ({ info: info(index, `msg_TEST_old_${index}`, { role: 'user' }), parts: [] })),
    { info: info(older, PROMPT, { role: 'user' }), parts: [] },
    ...Array.from({ length: steps }, (_, index) => ({
      info: info(older + 1 + index, `msg_TEST_step_${index}`, { role: 'assistant', parentID: PROMPT, finish: index === steps - 1 ? 'stop' : 'tool-calls' }),
      parts: [{ id: `prt_TEST_${index}`, sessionID: SESSION, messageID: `msg_TEST_step_${index}`, type: 'text', text: index === steps - 1 ? 'Work finished.' : '' }],
    })),
  ] as OpenCodeMessage[]
}

/** Same `before` contract as OpenCode 1.19: opaque base64url cursor, HTTP 400 for anything else. */
function server(messages: OpenCodeMessage[]) {
  const pages: (string | null)[] = []
  const fetchImpl = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.pathname === '/session/status') return Response.json({})
    if (!url.pathname.endsWith('/message')) {
      return url.pathname.includes('/message/') ? new Response('{}', { status: 404 }) : Response.json([])
    }
    const before = url.searchParams.get('before')
    let end = messages.length
    if (before) {
      try {
        const cursor = JSON.parse(Buffer.from(before, 'base64url').toString()) as { id: string; time: number }
        end = messages.findIndex(message => message.info.id === cursor.id && (message.info.time as { created: number }).created === cursor.time)
        if (end < 0) throw new Error('unknown cursor')
      } catch {
        return Response.json({ _tag: 'BadRequest' }, { status: 400 })
      }
    }
    pages.push(before)
    const limit = Number(url.searchParams.get('limit') ?? messages.length)
    return Response.json(messages.slice(Math.max(0, end - limit), end))
  }, { preconnect: globalThis.fetch.preconnect }) as typeof fetch
  return { fetchImpl, pages }
}

async function observe(messages: OpenCodeMessage[], lastCanonicalCursor: string | null = null) {
  const { fetchImpl, pages } = server(messages)
  const bridge = new OpenCodeSessionBridge({
    prepareProfile: async () => profile,
    hostManager: { ensureHost: async () => host, releaseHost: async () => {} },
    sessionStore: { get: async () => null, upsert: async () => 'unchanged', markStale: async () => null },
    clientFactory: new OpenCodeClientFactory({ fetchImpl }),
  } as unknown as ConstructorParameters<typeof OpenCodeSessionBridge>[0])
  const { summary } = await bridge.reconcileSession({ ...record, lastCanonicalCursor }, {
    limit: 80, runtimePromptMessageId: PROMPT, remainingMs: () => 8_000,
  })
  return { pages, observation: observeOpenCodeDeliveryResponse({ inboundMessageId: 'TEST-inbox', runtimePromptMessageId: PROMPT, summary }) }
}

test.each([[10, 49], [10, 50], [10, 127], [0, 180]])('attributes a turn after %d older messages and %d steps to its prompt', async (older, steps) => {
  const { observation } = await observe(transcript(older, steps))
  expect(observation).toMatchObject({ state: 'responded_plain_text', deliveredUserMessageId: PROMPT })
})

test('reads a single page when the prompt is in the latest window', async () => {
  expect((await observe(transcript(100, 5))).pages).toEqual([null])
})

test('stops at the page budget and keeps reporting an unknown prompt', async () => {
  const { observation, pages } = await observe(transcript(0, 260))
  expect(pages).toHaveLength(4)
  expect(observation.state).toBe('prompt_not_indexed')
})

test('pages back to the stored cursor with the same contract', async () => {
  const { observation } = await observe(transcript(20, 90), 'msg_TEST_old_5')
  expect(observation.deliveredUserMessageId).toBe(PROMPT)
})

test('message lookup fallback pages with a cursor OpenCode accepts', async () => {
  const { fetchImpl } = server(transcript(0, 120))
  const client = new OpenCodeClientFactory({ fetchImpl }).create('http://TEST-loopback', { boundedReconciliation: true })
  expect((await client.getSessionMessage(SESSION, PROMPT))?.info.id).toBe(PROMPT)
})
