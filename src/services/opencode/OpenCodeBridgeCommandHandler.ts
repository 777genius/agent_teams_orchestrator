import { inheritNativeRequestOwner } from './native/OpenCodeNativeCustody.js'
import { parseOpenCodePromptFileParts, SUPPORTED_COMMANDS, validateEnvelope, type BridgeEnvelope } from './bridge/OpenCodeBridgeProtocol.js'
import { openCodeDeliveryJournalRecoveryData, teamDiagnosticToOutcomeString, commandStatusFromOutcomeStatus, isAcceptedOutcomeStatus, outcomeSendMessageDataToCommandData, commandStatusMismatchReason, type CommandStatusCommandData, markSendMessageOutcome, type SendMessageCommandData, type SendMessageOutcomeBase, type TeamDiagnostic } from './bridge/OpenCodeBridgeDeliveryJournal.js'
import { drainStartupTaskkills, pendingStartupTaskkillPids } from '../../utils/processKill.js'
import { buildOpenCodeGroupChatRunProof, readOwnedOAuthGroupControlBinding, type OpenCodeGroupChatRunProof } from './OpenCodeGroupChatCapability.js'
import { isBoundGroupChatControl, readFreshGroupChatCatalog } from '../../utils/groupChatControlClient.js'
import { assertValidGroupMailboxRows, buildGroupMailboxPrompt, hasGroupMailboxMarker } from '../../utils/groupMailbox.js'
import { OpenCodeStartupCleanupBudget } from './OpenCodeStartupCleanupBudget.js'
import type { OpenCodeOAuthNativeProbeOwner } from './OpenCodeAuthStore.js'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import nodePath from 'node:path'
import { formatOpenCodeLockFailure, safeOpenCodeLockFailure } from './OpenCodeLockFailure.js'

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

import {
  OPENCODE_STOP_RECOVERY_CONTRACT_VERSION, parseOpenCodeStopRequest,
  type OpenCodeStopRequest, type OpenCodeStopData,
} from './OpenCodeStopRecovery.js'
import { readOpenCodeLegacyStopCapability } from './OpenCodeLegacyStopAuthority.js'
import {
  openCodeExecutionProbe,
  probeOutputMatchesExpected,
} from './OpenCodeExecutionProbe.js'
import {
  buildOpenCodeExecutionProof,
  parseOpenCodeExecutionProof,
  validateOpenCodeExecutionProof,
} from './OpenCodeExecutionProof.js'
import { resolveOpenCodeBinaryPath } from './OpenCodeBinaryResolver.js'
import { openCodeClientFactory } from './OpenCodeClientFactory.js'
import { readOpenCodeAuthCredential } from './OpenCodeAuthStore.js'
import {
  type OpenCodeBridgeCommandEvidence,
  parseOpenCodeBridgePreconditions,
  parseOptionalOpenCodeManifestHighWatermark,
  requireOpenCodeExpectedBehaviorFingerprint,
  validateOpenCodeBridgeStateChangingPreconditions,
} from './OpenCodeBridgePreconditions.js'
import {
  buildOpenCodeExpectedBehaviorEvidence,
  OPEN_CODE_EXPECTED_BEHAVIOR_FINGERPRINT_SCHEMA_VERSION,
} from './OpenCodeExpectedBehaviorFingerprint.js'
import {
  hasOpenCodeBuiltinFreeModel,
  openCodeInventoryService,
} from './OpenCodeInventoryService.js'
import {
  buildOpenCodeModelAccessCatalogFromProvisioningSnapshot,
  evaluateOpenCodeModelAccess,
  isKnownAuthlessOpenCodeProviderId,
  requiresExactOpenCodeLaunchOutput,
} from './OpenCodeModelAccessPolicy.js'
import {
  OPEN_CODE_APP_MCP_SERVER_NAME,
  type ResolvedAppMcpLaunchConfig,
  resolveOpenCodeAppMcpLaunchConfig,
} from './OpenCodeMcpManager.js'
import { resolveOpenCodeProviderScopedModel } from './OpenCodeModelResolver.js'
import { parseOpenCodeProviderScopedModelRef } from './OpenCodeModelRef.js'
import { canonicalizeOpenCodeProviderId } from './OpenCodeProviderIdentity.js'
import { resolveOpenCodeCursorManagedAssets } from './OpenCodeCursorManagedAssets.js'
import { applyOpenCodeManagedPathsToAppMcpLaunchConfig, buildManagedConfigFingerprint, canonicalizeOpenCodeProjectPath, openCodeProfileManager } from './OpenCodeProfileManager.js'
import { resolveClaudeMultimodelPaths } from './OpenCodeManagedPaths.js'
import { normalizeOpenCodePermissions } from './OpenCodePermissionNormalizer.js'
import { openCodeProvisioningProbe, type OpenCodeAuthorityRejection } from './OpenCodeProvisioningProbe.js'
import { normalizeOpenCodeProjectIdentity } from './OpenCodeProjectIdentity.js'
import {
  isOpenCodeHostProcessGoneError,
  isOpenCodeUnregisteredHostProcessGoneError,
  openCodeHostManager,
} from './OpenCodeHostManager.js'
import {
  PROCESS_ATTRIBUTION_SCHEMA_VERSION,
  resolveProcessAttributionDirectory,
} from './OpenCodeProcessAttributionStore.js'
import {
  beforeOpenCodePromptSubmission,
  isOpenCodeRuntimeDeadlineError,
  OpenCodeRuntimeDeadline,
  raceOpenCodeAbortSignal,
  waitForOpenCodeAbortableDelay,
  type OpenCodePhaseContext,
  type OpenCodeProvisioningStage,
  type OpenCodeRuntimeDeadlineError,
  throwOpenCodeAbortReason,
} from './OpenCodeRuntimeDeadline.js'
import { normalizeOpenCodeSessionStatus } from './OpenCodeEventTranslator.js'
import { openCodeOfflineSessionReader } from './OpenCodeOfflineSessionReader.js'
import {
  isOpenCodeStrictSessionCompatible,
  openCodeSessionBridge as v1OpenCodeSessionBridge,
} from './OpenCodeSessionBridge.js'
import type { OpenCodeSessionSemanticPorts } from './bridge/OpenCodeRuntimeAdapterFactory.js'

import { isOpenCodeSessionStopped, openCodeSessionStore, type MaterializationOwnerToken } from './OpenCodeSessionStore.js'
import {
  coordinateStrictLaunch,
  type StrictCommittedMember,
  type StrictLaunchPorts,
  type StrictMember,
  type StrictPortResult,
  type StrictResource,
} from './OpenCodeStrictLaunchCoordinator.js'
import {
  observeOpenCodeDeliveryResponse,
  type OpenCodeDeliveryResponseObservation,
} from './OpenCodeDeliveryResponseObserver.js'
import {
  summarizeOpenCodeBootstrapMcpFailure,
  summarizeOpenCodeBootstrapMcpReadiness,
} from './OpenCodeBootstrapMcpFailure.js'
import { openCodeTurnSettledEmissionCoordinator } from './OpenCodeTurnSettledEmissionCoordinator.js'
import type { OpenCodeTurnSettledSummary } from './OpenCodeTurnSettledObserver.js'
import {
  OPENCODE_TASK_LEDGER_EVIDENCE_CONTRACT_VERSION,
  openCodeLedgerBridgeService,
} from './OpenCodeLedgerBridgeService.js'
import {
  openCodeCommandOutcomeStore,
  type OpenCodeCommandOutcomeRecord,
} from './OpenCodeCommandOutcomeStore.js'
import {
  getClaudeConfigHomeDir,
  getTeamsDir,
  isEnvDefinedFalsy,
} from '../../utils/envUtils.js'
import { writeJsonFileAtomic } from '../../utils/atomicWrite.js'

import type { OpenCodeSnapshotBoundary } from './OpenCodeChangeEvidence.js'
import type {
  OpenCodeMessage,
  OpenCodeMcpServerConfig,
  OpenCodeExecutionProof,
  OpenCodeHostHandle,
  OpenCodePendingPermission,
  OpenCodeProvisioningSnapshot,
  OpenCodeNormalizedPermission,
  OpenCodeSessionRecord,
  OpenCodeSessionReconcileSummary,
  OpenCodeToolApprovalMode,
} from './types.js'

const openCodeSessionBridge: OpenCodeSessionSemanticPorts = v1OpenCodeSessionBridge

const BRIDGE_SCHEMA_VERSION = 1
// Manifest high watermarks are owned by the desktop app's runtime store. The
// bridge has none of its own, so this is the value reported when there is no
// supplied watermark to echo: a command or handshake that carries none, and the
// runStop() 'lane belongs to another active run' early return, which answers
// before the command preconditions are parsed and therefore reports this even
// when the command did supply a watermark.
const UNSPECIFIED_MANIFEST_HIGH_WATERMARK = 0
// App-managed bootstrap deliberately bypasses the launch-time model tool-call
// requirement for OpenCode only. Bump this when changing the injected context
// or the candidate proof shape so the desktop app can reject stale evidence.
const OPENCODE_APP_MANAGED_BOOTSTRAP_CONTRACT_VERSION = 1
const OPENCODE_DELIVERY_ACCEPTANCE_CONTRACT_VERSION = 2
const OPENCODE_FILE_PARTS_CONTRACT_VERSION = 2
const OPENCODE_SEND_RECONCILE_TIMEOUT_MS = 5_000
const OPENCODE_OBSERVE_MESSAGE_TIMEOUT_MS = 8_000
// This is intentionally longer than the UI wait budget: the app can return
// acceptanceUnknown early while this bridge keeps observing the real turn.
const OPENCODE_SEND_TURN_SETTLED_TIMEOUT_MS = 25_000
const OPENCODE_SEND_TURN_SETTLED_IDLE_TIMEOUT_MS = 2_500
const OPENCODE_MESSAGE_SEND_TOOL_ERROR_FALLBACK_GRACE_MS = 6_000
const OPENCODE_MESSAGE_SEND_TOOL_ERROR_FALLBACK_GRACE_ENV =
  'AGENT_TEAMS_OPENCODE_MESSAGE_SEND_TOOL_ERROR_FALLBACK_GRACE_MS'
const OPEN_CODE_TEAMMATE_AGENT = 'teammate'
const OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT = 'teammate-bootstrap'
const ELECTRON_RUN_AS_NODE_ENV = 'ELECTRON_RUN_AS_NODE'
function resolveLaunchToolApprovalMode(body: Record<string, unknown>): OpenCodeToolApprovalMode {
  return body.skipPermissions === false ? 'manual' : 'auto'
}
type BridgeDiagnosticEvent = {
  type: string
  providerId: 'opencode'
  severity: 'info' | 'warning' | 'error'
  message: string
  data?: Record<string, unknown>
  createdAt: string
}

type TeamWarning = {
  code: string
  message: string
}

type LaunchMemberDraft = {
  groupChatRunProof?: OpenCodeGroupChatRunProof
  sessionId: string
  launchState: 'created' | 'confirmed_alive' | 'permission_blocked' | 'failed'
  pendingPermissionRequestIds?: string[]
  pendingPermissions?: OpenCodeNormalizedPermission[]
  runtimePid?: number
  bootstrapEvidenceSource?: 'runtime_bootstrap_checkin' | 'app_managed_bootstrap'
  bootstrapMode?: 'model_tool_checkin' | 'app_managed_context'
  appManagedBootstrapCandidate?: OpenCodeAppManagedBootstrapCandidate
  evidence: Array<{ kind: string; observedAt: string }>
  diagnostics: string[]
}

type OpenCodeAppManagedBootstrapCandidate = {
  groupChatRunProof?: OpenCodeGroupChatRunProof
  schemaVersion: 1
  source: 'app_managed_bootstrap'
  teamName: string
  memberName: string
  runId: string
  laneId: string
  runtimeSessionId: string
  messageID: string
  contextHash: string
  briefingHash: string
  injectionVerifiedAt: string
  candidateAt: string
  model?: string
  agent?: string
}

type ObserveMessageDeliveryCommandData = {
  observed: boolean
  sessionId?: string
  memberName: string
  runtimePid?: number
  runtimePromptMessageId?: string
  snapshotBoundary?: OpenCodeSnapshotBoundary
  responseObservation: OpenCodeDeliveryResponseObservation
  diagnostics: TeamDiagnostic[]
}

function messageMatchesRuntimePromptId(message: OpenCodeMessage, runtimePromptMessageId: string): boolean {
  const info = asRecord(message.info)
  return asString(info?.id) === runtimePromptMessageId && asString(info?.role) === 'user'
}

async function findPromptAcceptedEvidenceReadOnly(input: {
  record: OpenCodeCommandOutcomeRecord
  runtimePromptMessageId: string
}): Promise<{
  accepted: boolean
  source: 'offline_sqlite' | 'active_host' | null
  diagnostics: string[]
}> {
  const diagnostics: string[] = []
  const sessionRecord = await openCodeSessionStore.get(
    input.record.teamId,
    input.record.laneId,
    input.record.memberName,
  )
  if (!sessionRecord) {
    return {
      accepted: false,
      source: null,
      diagnostics: ['OpenCode command status could not find the stored session record.'],
    }
  }
  if (input.record.sessionId && sessionRecord.opencodeSessionId !== input.record.sessionId) {
    return {
      accepted: false,
      source: null,
      diagnostics: [
        `OpenCode command status session mismatch: outcome=${input.record.sessionId}, store=${sessionRecord.opencodeSessionId}.`,
      ],
    }
  }

  const offline = await openCodeOfflineSessionReader.readSession(sessionRecord)
  if (offline) {
    diagnostics.push(...offline.diagnostics)
    if (offline.messages.some(message => messageMatchesRuntimePromptId(message, input.runtimePromptMessageId))) {
      return {
        accepted: true,
        source: 'offline_sqlite',
        diagnostics,
      }
    }
  }

  const activeHost = openCodeHostManager.getHost(sessionRecord.hostKey)
  if (!activeHost) {
    return {
      accepted: false,
      source: null,
      diagnostics: [...diagnostics, 'OpenCode command status found no already-active host for live transcript proof.'],
    }
  }

  try {
    const client = openCodeClientFactory.create(activeHost.baseUrl, undefined, activeHost)
    const message = client.getSessionMessage
      ? await client.getSessionMessage(sessionRecord.opencodeSessionId, input.runtimePromptMessageId)
      : null
    if (message && messageMatchesRuntimePromptId(message, input.runtimePromptMessageId)) {
      return {
        accepted: true,
        source: 'active_host',
        diagnostics,
      }
    }
    if (!client.getSessionMessage) {
      const messages = await client.getSessionMessages(sessionRecord.opencodeSessionId, 100)
      if (messages.some(candidate => messageMatchesRuntimePromptId(candidate, input.runtimePromptMessageId))) {
        return {
          accepted: true,
          source: 'active_host',
          diagnostics,
        }
      }
    }
  } catch (error) {
    diagnostics.push(
      `OpenCode command status live transcript proof failed - ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  return {
    accepted: false,
    source: null,
    diagnostics,
  }
}

async function buildCommandStatusReadOnlySnapshot(projectPath: string): Promise<OpenCodeProvisioningSnapshot> {
  const inventory = await openCodeInventoryService.probe(projectPath, {
    mode: 'passive',
    includeAppMcp: false,
  })
  return {
    detected: inventory.detected,
    hostHealthy: false,
    projectPath: inventory.projectPath,
    models: [...inventory.models],
    modelMetadata: [...(inventory.modelMetadata ?? [])],
    profile: inventory.profile,
    host: null,
    config: null,
    configProviders: null,
    providers: null,
    providerAuth: null,
    agents: [],
    mcp: null,
    appMcp: null,
    probeError: inventory.probeError,
    diagnostics: [
      ...inventory.diagnostics,
      'OpenCode command status used read-only summary inventory snapshot; host state was not probed.',
    ],
  }
}

function buildSendMessageStoredSessionSnapshot(
  projectPath: string,
  record: OpenCodeSessionRecord,
): OpenCodeProvisioningSnapshot {
  return {
    detected: true,
    hostHealthy: false,
    projectPath: record.projectPath || projectPath,
    models: record.selectedModel ? [record.selectedModel] : [],
    modelMetadata: [],
    profile: null,
    host: null,
    config: null,
    configProviders: null,
    providers: null,
    providerAuth: null,
    agents: [],
    mcp: null,
    appMcp: null,
    probeError: null,
    diagnostics: [
      'OpenCode sendMessage used stored session state; provisioning preflight was not probed.',
    ],
  }
}

function buildTranscriptStoredSessionSnapshot(
  projectPath: string,
  record: OpenCodeSessionRecord,
): OpenCodeProvisioningSnapshot {
  return {
    ...buildSendMessageStoredSessionSnapshot(projectPath, record),
    diagnostics: [
      'OpenCode transcript used stored session state; provisioning preflight was not probed.',
    ],
  }
}

const REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_NAMES = [
  'cross_team_get_outbox',
  'cross_team_list_targets',
  'cross_team_send',
  'message_send',
  'process_list',
  'process_register',
  'process_stop',
  'process_unregister',
  'review_approve',
  'review_request',
  'review_request_changes',
  'review_start',
  'runtime_deliver_message',
  'runtime_task_event',
  'runtime_heartbeat',
  'task_add_comment',
  'task_attach_comment_file',
  'task_attach_file',
  'task_briefing',
  'task_complete',
  'task_create',
  'task_create_from_message',
  'task_get',
  'task_get_comment',
  'task_link',
  'task_list',
  'task_set_clarification',
  'task_set_owner',
  'task_set_status',
  'task_start',
  'task_unlink',
] as const

const REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_IDS = REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_NAMES.map(tool =>
  `${OPEN_CODE_APP_MCP_SERVER_NAME}_${tool}`,
)

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => asString(item)).filter((item): item is string => item !== null)
    : []
}

function assertUniqueOpenCodeMemberNames(items: unknown[], context: string): void {
  const seen = new Set<string>()
  for (const [index, item] of items.entries()) {
    const name = asString(asRecord(item)?.name)
    if (!name) {
      throw new Error(`${context} contains member without a valid name at index ${index}`)
    }
    const key = name.toLowerCase()
    if (seen.has(key)) {
      throw new Error(`${context} contains duplicate member name "${name}"`)
    }
    seen.add(key)
  }
}

function nowIso(): string {
  return new Date().toISOString()
}

function hashStable(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(normalizeStable(value))).digest('hex')
}

function hashText(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function buildOpenCodeAppManagedBootstrapMessageID(input: {
  teamName: string
  memberName: string
  runId: string
  laneId: string
  runtimeSessionId: string
  contextHash: string
}): string {
  const digest = hashStable({
    purpose: 'opencode-app-managed-bootstrap-message-id-v2',
    teamName: input.teamName,
    memberName: input.memberName,
    runId: input.runId,
    laneId: input.laneId,
    runtimeSessionId: input.runtimeSessionId,
    contextHash: input.contextHash,
  })
  return `msg_000000000000${digest.slice(0, 14)}`
}

function getOpenCodeSessionCompatibilityStaleReason(record: OpenCodeSessionRecord): string | null {
  const bootstrapMessageId = record.appManagedBootstrap?.messageID
  if (!bootstrapMessageId) return null
  return bootstrapMessageId.startsWith('msg_')
    ? null
    : 'app_managed_bootstrap_message_id_not_opencode_sortable'
}

export function buildOpenCodeAppManagedBootstrapContextText(input: {
  teamName: string
  memberName: string
  runId: string
  laneId: string
  runtimeSessionId: string
  prompt: string
}): string {
  const runtimeIdentity = {
    teamName: input.teamName,
    memberName: input.memberName,
    runtimeProvider: 'opencode',
    runtimeSessionId: input.runtimeSessionId,
    runId: input.runId,
    laneId: input.laneId,
  }
  return [
    '<agent_teams_app_managed_bootstrap>',
    'AGENT_TEAMS_APP_MANAGED_BOOTSTRAP_V1',
    'This OpenCode teammate session was created, attached to Agent Teams MCP, and bootstrapped by the desktop app.',
    'The app has already injected your team/member context and will verify runtime availability outside of the model turn.',
    'Do not call runtime_bootstrap_checkin or member_briefing just to prove launch readiness.',
    'When a real user, lead, teammate, task, or runtime-delivery message arrives, answer or act on that message normally.',
    'For visible replies, use the exposed Agent Teams message_send tool when available. Do not use SendMessage.',
    `Runtime identity: ${xmlEscape(JSON.stringify(runtimeIdentity))}`,
    '<member_briefing_context>',
    xmlEscape(input.prompt),
    '</member_briefing_context>',
    '</agent_teams_app_managed_bootstrap>',
  ].join('\n')
}

function delayMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

// OpenCode can report a session before the app MCP attach is visible inside
// that session. Use a small bounded wait here, but keep launch availability
// gated by committed desktop-side evidence, not by this readiness check alone.
async function waitForLaunchSessionAppMcpReady(
  record: OpenCodeSessionRecord,
  options: { attachIfMissing?: boolean } = {},
): Promise<Awaited<ReturnType<typeof openCodeSessionBridge.ensureSessionAppMcpReady>>> {
  const delays = [0, 250, 750, 1_500]
  const attachIfMissing = options.attachIfMissing ?? true
  let latest: Awaited<ReturnType<typeof openCodeSessionBridge.ensureSessionAppMcpReady>> | null = null
  for (const [index, delay] of delays.entries()) {
    if (delay > 0) {
      await delayMs(delay)
    }
    latest = await openCodeSessionBridge.ensureSessionAppMcpReady(record, {
      attachIfMissing: attachIfMissing && (index === 0 || latest?.connected !== true),
    })
    if (latest.ok) {
      return latest
    }
  }
  return latest ?? openCodeSessionBridge.ensureSessionAppMcpReady(record, { attachIfMissing })
}

function normalizeStable(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(item => normalizeStable(item))
  }
  if (!value || typeof value !== 'object') {
    return value
  }
  const record = value as Record<string, unknown>
  return Object.keys(record).sort().reduce<Record<string, unknown>>((acc, key) => {
    const normalized = normalizeStable(record[key])
    if (normalized !== undefined) {
      acc[key] = normalized
    }
    return acc
  }, {})
}

function uniqueSortedStrings(values: Iterable<string>): string[] {
  return Array.from(new Set(Array.from(values).filter(Boolean))).sort()
}

function canonicalizeAppMcpToolId(rawName: string): string {
  const prefixes = [
    `mcp__${OPEN_CODE_APP_MCP_SERVER_NAME}__`,
    'mcp__agent_teams__',
    `${OPEN_CODE_APP_MCP_SERVER_NAME}_`,
    'agent_teams_',
  ]
  const rawTrimmed = rawName.trim()
  const proxyStripped = rawTrimmed.startsWith('proxy_') ? rawTrimmed.slice('proxy_'.length) : rawTrimmed
  const trimmed =
    rawTrimmed.startsWith('proxy_') && prefixes.some(prefix => proxyStripped.startsWith(prefix))
      ? proxyStripped
      : rawTrimmed
  let toolName = trimmed
  for (const prefix of prefixes) {
    if (toolName.startsWith(prefix)) {
      toolName = toolName.slice(prefix.length)
      break
    }
  }
  return `${OPEN_CODE_APP_MCP_SERVER_NAME}_${toolName}`
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workerCount = Math.max(1, Math.min(concurrency, items.length))
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await worker(items[index]!, index)
    }
  }))
  return results
}

function buildOpenCodeRuntimeIdentityBlock(input: {
  teamName: string
  memberName: string
  runId: string
  runtimeSessionId: string
  purpose?: 'launch' | 'reminder'
  groupChatId?: string | null
}): string {
  const purpose = input.purpose ?? 'reminder'
  const checkinPayload = {
    teamName: input.teamName,
    runId: input.runId,
    memberName: input.memberName,
    runtimeSessionId: input.runtimeSessionId,
  }
  const briefingPayload = {
    teamName: input.teamName,
    memberName: input.memberName,
    runtimeProvider: 'opencode',
  }

  return [
    '<opencode_runtime_identity>',
    'You are an OpenCode teammate managed by the desktop app.',
    purpose === 'launch'
      ? 'Launch bootstrap is app-managed. This context is an identity attachment, not a request to prove readiness with bootstrap tools.'
      : 'Runtime identity reminder for this delivered app message. This session is already attached by the app; do not call runtime_bootstrap_checkin just to answer this delivered message unless the app explicitly asks you to re-check in.',
    `Attached runtime context: ${JSON.stringify(checkinPayload)}`,
    purpose === 'launch'
      ? 'Do not call member_briefing just to prove launch readiness. Wait for app-delivered messages or actionable task assignments.'
      : 'Do not call member_briefing just to answer this delivered message unless the app explicitly asks you to refresh teammate rules.',
    `Attached teammate context: ${JSON.stringify(briefingPayload)}`,
    ...(purpose === 'launch'
      ? [
          'Launch bootstrap is a silent attach, not a user/team conversation turn.',
          'Do not call task_briefing, message_send, or cross_team_send just to announce readiness, say understood, report no tasks, or ask for work.',
          'If the briefing says there are no actionable tasks, stay idle silently.',
        ]
      : [
          input.groupChatId ? 'For this group delivery, use group_chat_send in the explicit group with the physical inbound relayOfMessageId for requested or substantive replies. For an optional informational acknowledgement, use group_chat_react with the same group and physical inbound relayOfMessageId. After success stop; never send an extra OK or answer a reaction. When a peer message needs no response, finish with exactly [[AGENT_TEAMS_NO_REPLY]] as the entire final text; never publish this marker through a message tool. Do not explain that no reply is needed.' : 'For this delivered app message, prioritize the requested visible reply through message_send.',
          'Only send a visible message when you are replying to this delivered app message or reporting real task/blocker/result context.',
          'Do not send unrelated readiness, understood, idle, or no-task acknowledgements.',
        ]),
    input.groupChatId ? 'This is a group message. Never redirect it to message_send or SendMessage. A blocked group send is terminal; do not repair or fall back to a private message.' : 'For visible team/app messages, use the exposed Agent Teams message_send tool, usually agent-teams_message_send or mcp__agent-teams__message_send. Do not use SendMessage.',
    'Do not use runtime_deliver_message for ordinary visible replies unless a runtime-delivery prompt explicitly provides runId/runtimeSessionId/idempotencyKey.',
    '</opencode_runtime_identity>',
  ].join('\n')
}

type ConfirmedStopRuntime = NonNullable<OpenCodeSessionRecord['stopAuthority']>['runtime']

function createRuntimeSnapshot(snapshot?: OpenCodeProvisioningSnapshot | null, storedSession?: OpenCodeSessionRecord) {
  const capabilitySnapshotId = snapshot
    ? `opencode:${hashStable({
      version: storedSession?.opencodeVersion ?? snapshot.host?.version ?? null,
      projectPath: normalizeOpenCodeProjectIdentity(snapshot.projectPath),
      // Keep the launch-gate snapshot stable across equivalent host restarts.
      // The live resolved fingerprint may include ephemeral host-specific MCP payloads,
      // so use stable project + managed-config identity here instead.
      projectBehaviorFingerprint: storedSession?.projectBehaviorFingerprint ?? snapshot.profile?.projectBehaviorFingerprint ?? null,
      managedConfigFingerprint: storedSession?.managedConfigFingerprint ?? snapshot.profile?.managedConfigFingerprint ?? null,
      mcpServers: Object.keys(snapshot.mcp ?? {}).sort(),
      providers: uniqueSortedStrings(snapshot.providers?.connected ?? []),
    }).slice(0, 32)}`
    : null

  return {
    providerId: 'opencode' as const,
    binaryPath: storedSession || snapshot?.host ? 'opencode' : null,
    binaryFingerprint: (storedSession?.opencodeVersion ?? snapshot?.host?.version)
      ? `version:${storedSession?.opencodeVersion ?? snapshot?.host?.version}` : null,
    version: storedSession?.opencodeVersion ?? snapshot?.host?.version ?? null,
    capabilitySnapshotId,
  }
}

function createRuntimePreconditionSnapshot(
  snapshot?: OpenCodeProvisioningSnapshot | null,
  overrides: { runtimeStoreManifestHighWatermark?: number | null; confirmedStopRuntime?: ConfirmedStopRuntime; deliveryRuntime?: ReturnType<typeof createRuntimeSnapshot> } = {},
) {
  return {
    ...(overrides.confirmedStopRuntime ?? overrides.deliveryRuntime ?? createRuntimeSnapshot(snapshot)),
    runtimeStoreManifestHighWatermark:
      overrides.runtimeStoreManifestHighWatermark ?? UNSPECIFIED_MANIFEST_HIGH_WATERMARK,
    // A capable runtime is detected by this block, never by parsing a version
    // string: an older runtime simply does not advertise one.
    processAttribution: {
      schemaVersion: PROCESS_ATTRIBUTION_SCHEMA_VERSION,
      directory: resolveProcessAttributionDirectory(),
    },
    activeRunId: null,
  }
}

function shouldUseLightweightLaunchHandshake(body: Record<string, unknown>): boolean {
  if (body.requiredCommand !== 'opencode.launchTeam') {
    return false
  }
  if (asString(body.expectedCapabilitySnapshotId)) {
    return false
  }
  const preconditions = asRecord(body.preconditions)
  if (asString(preconditions?.expectedCapabilitySnapshotId)) {
    return false
  }
  return true
}

function expectedCapabilitySnapshotId(body: Record<string, unknown>): string | null {
  return asString(asRecord(body.preconditions)?.expectedCapabilitySnapshotId)
    ?? asString(body.expectedCapabilitySnapshotId)
}

type StoredLaneAuthority = {
  snapshot: OpenCodeProvisioningSnapshot | null
  records: OpenCodeSessionRecord[]
  release: (keepAlive?: boolean) => Promise<void> | void
  confirmedStopRuntime?: ConfirmedStopRuntime
  deliveryRuntime?: ReturnType<typeof createRuntimeSnapshot>
  hostGone?: boolean
  /** Set with hostGone when the host has no registry record left; the pid
   * every stored session of the run is pinned to. */
  unregisteredHostPid?: number
  signal?: AbortSignal
  assertOwner?: () => Promise<void>
  ownedOAuthHost?: { hostKey: string; pid: number; baseUrl: string }
}

// Receipts attest a confirmed Stop. When none exist, cleanup binds the exact
// desktop-persisted launch capability instead, never a capability derived from
// current provider state.
async function resolveStoredStopRuntime(
  authorityRecords: OpenCodeSessionRecord[],
  legacyInput: { teamsPath: string; teamId: string; laneId: string; runId: string },
  options: { legacyCursor: boolean },
): Promise<ConfirmedStopRuntime> {
  const receiptRuntime = options.legacyCursor
    ? undefined
    : authorityRecords.find(record => record.stopAuthority)?.stopAuthority?.runtime
  if (receiptRuntime) return receiptRuntime
  const legacyVersion = authorityRecords[0]?.opencodeVersion ?? null
  return {
    providerId: 'opencode',
    binaryPath: 'opencode',
    binaryFingerprint: legacyVersion ? `version:${legacyVersion}` : null,
    version: legacyVersion,
    capabilitySnapshotId: await readOpenCodeLegacyStopCapability(legacyInput),
  }
}

function assertStoredStopRuntimeMatchesLane(input: {
  authorityRecords: OpenCodeSessionRecord[]
  runtime: ConfirmedStopRuntime
  body: Record<string, unknown>
  preconditions: ReturnType<typeof parseOpenCodeBridgePreconditions>
  allowReceiptlessRecords: boolean
}): void {
  const { authorityRecords, runtime, body, preconditions, allowReceiptlessRecords } = input
  if (runtime.providerId !== 'opencode'
    || !/^opencode:[a-f0-9]{32}$/.test(runtime.capabilitySnapshotId)
    || authorityRecords.some(record => !/^[a-f0-9]{64}$/.test(record.expectedBehaviorFingerprint ?? '')
      || (record.stopAuthority
        ? record.stopAuthority.expectedBehaviorFingerprint !== record.expectedBehaviorFingerprint
          || hashStable(record.stopAuthority.runtime) !== hashStable(runtime)
        : !allowReceiptlessRecords))
    || expectedCapabilitySnapshotId(body) !== runtime.capabilitySnapshotId
    || (preconditions?.expectedBehaviorFingerprint
      && authorityRecords.some(record => record.expectedBehaviorFingerprint !== preconditions.expectedBehaviorFingerprint))) {
    throw new Error('OpenCode confirmed stop authority mismatch')
  }
}

async function probeStoredLaneAuthority(
  envelope: BridgeEnvelope,
  command: string,
  phaseContext?: OpenCodePhaseContext,
): Promise<StoredLaneAuthority> {
  const body = envelope.body
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const laneId = asString(body.laneId)
  if (!teamId || !laneId) throw new Error('OpenCode lifecycle authority requires teamId and laneId')
  const preconditions = parseOpenCodeBridgePreconditions(body.preconditions)
  if (preconditions?.laneId && preconditions.laneId !== laneId) {
    throw new Error('OpenCode bridge expected laneId precondition does not match command laneId')
  }
  if (preconditions?.expectedRunId && asString(body.runId)
    && preconditions.expectedRunId !== asString(body.runId)) {
    throw new Error('OpenCode bridge expectedRunId precondition does not match command runId')
  }
  const records = (await openCodeSessionStore.list()).filter(record =>
    record.teamId === teamId && (record.laneId ?? 'primary') === laneId)
    .map(record => structuredClone(record))
  if (body.allowEmptyLaneStop === true) {
    if (command !== 'opencode.stopTeam' || expectedCapabilitySnapshotId(body) || records.length) {
      throw new Error('OpenCode empty-lane stop authority mismatch')
    }
    return { snapshot: null, records, release: async () => {} }
  }
  if (records.length === 0) {
    throw new Error('OpenCode lifecycle selected lane authority is unavailable')
  }
  if (!expectedCapabilitySnapshotId(body) && command !== 'opencode.observeMessageDelivery') {
    throw new Error('OpenCode lifecycle existing lane requires a capability snapshot')
  }
  const runId = asString(body.runId) ?? asString(body.expectedRunId)
  if (!runId) throw new Error('OpenCode lifecycle authority requires runId')
  const selectsRun = command === 'opencode.stopTeam'
    || command === 'opencode.sendMessage' || command === 'opencode.observeMessageDelivery'
  const authorityRecords = selectsRun
    ? records.filter(record => record.runId === runId)
    : records
  if (
    selectsRun
    && records.some(record => record.runId !== runId && !isOpenCodeSessionStopped(record))
  ) {
    throw new Error('OpenCode lifecycle stored run authority mismatch; another run is active')
  }
  if (authorityRecords.length === 0) {
    throw new Error('OpenCode lifecycle selected run authority is unavailable')
  }
  if ((command === 'opencode.sendMessage' || command === 'opencode.observeMessageDelivery')
    && authorityRecords.some(isOpenCodeSessionStopped)) {
    throw new Error('OpenCode delivery lane is stopped; launch a new run')
  }
  const firstAuthority = authorityRecords[0]
  if (!firstAuthority) throw new Error('OpenCode lifecycle selected run authority is unavailable')
  const projectPath = await canonicalizeOpenCodeProjectPath(asString(body.projectPath) ?? envelope.cwd)
  const selectedModel = parseOpenCodeProviderScopedModelRef(firstAuthority.selectedModel)
  const mode = firstAuthority.toolApprovalMode
  const scope = firstAuthority.profileScope
  if (!selectedModel || scope?.purpose !== 'launch_runtime'
    || (mode !== 'auto' && mode !== 'manual')) {
    throw new Error('OpenCode lifecycle selected lane scope is unavailable')
  }
  for (const record of authorityRecords) {
    if (!record.runId || record.runId !== runId) {
      throw new Error('OpenCode lifecycle stored run authority mismatch; relaunch the lane with current runtime')
    }
    if (await canonicalizeOpenCodeProjectPath(record.projectPath) !== projectPath) {
      throw new Error('OpenCode lifecycle lane project authority mismatch')
    }
    if (record.selectedModel !== selectedModel.raw || record.toolApprovalMode !== mode
      || record.profileScope?.purpose !== 'launch_runtime'
      || record.profileScope.providerId !== selectedModel.providerId
      || record.profileScope.scopeToken !== scope.scopeToken) {
      throw new Error('OpenCode lifecycle lane scope is ambiguous')
    }
  }
  if (command === 'opencode.stopTeam' && (selectedModel.providerId === 'cursor-acp'
    || authorityRecords.every(record => record.stopAuthority || isOpenCodeSessionStopped(record)))) {
    const allHaveReceipt = authorityRecords.every(record => record.stopAuthority)
    // Every session already terminal completes idempotently even when
    // process-absence retirement minted no receipt: no live session remains
    // whose Stop this request must attest.
    const allTerminal = authorityRecords.every(record => isOpenCodeSessionStopped(record))
    if (!allHaveReceipt && selectedModel.providerId !== 'cursor-acp' && !allTerminal) {
      throw new Error('OpenCode confirmed stop authority mismatch')
    }
    // Pre-fix Cursor records lack the receipt, but the desktop persists the
    // original launch capability. Preserve that exact capability for cleanup.
    const legacyCursor = selectedModel.providerId === 'cursor-acp' && !allHaveReceipt
    const runtime = await resolveStoredStopRuntime(authorityRecords,
      { teamsPath: getTeamsDir(), teamId, laneId, runId }, { legacyCursor })
    assertStoredStopRuntimeMatchesLane({
      authorityRecords, runtime, body, preconditions,
      allowReceiptlessRecords: legacyCursor || allTerminal,
    })
    for (const record of authorityRecords.filter(record => !isOpenCodeSessionStopped(record))) {
      await openCodeHostManager.resolveOwnedSessionEndpoint(record.hostKey, {
        teamId: record.teamId, laneId: record.laneId, memberName: record.memberName,
        runId: record.runId, sessionId: record.opencodeSessionId, projectPath: record.projectPath,
      }, phaseContext?.signal)
    }
    return {
      snapshot: null,
      records: authorityRecords,
      confirmedStopRuntime: runtime,
      release: async () => {},
    }
  }
  const existingHostKey = firstAuthority.hostKey
  if (!existingHostKey || authorityRecords.some(record => record.hostKey !== existingHostKey)) {
    throw new Error('OpenCode lifecycle lane host authority is ambiguous')
  }
  const runtimePids = new Set(authorityRecords.map(record => record.runtimePid).filter(
    (pid): pid is number => typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0,
  ))
  if (runtimePids.size > 1) throw new Error('OpenCode lifecycle lane process authority is ambiguous')
  const expectedRuntimePid = runtimePids.values().next().value
  if (selectedModel.providerId === 'xai' && (command === 'opencode.sendMessage' || command === 'opencode.observeMessageDelivery')) {
    // Discover the existing host without preparing a different credential scope.
    // Reads stay available while native work owns publication. Actual sends
    // recover that receipt and verify live selected authority in SessionBridge
    // before arming the next prompt under the OAuth publication lock.
    const ownerChecks: Array<() => Promise<void>> = []
    let snapshot = buildSendMessageStoredSessionSnapshot(projectPath, firstAuthority)
    let ownedOAuthHost: StoredLaneAuthority['ownedOAuthHost']
    for (const record of authorityRecords) {
      if (!record.opencodeVersion || !record.managedConfigFingerprint
        || record.resolvedBehaviorFingerprint !== record.managedConfigFingerprint
        || !/^[a-f0-9]{64}$/.test(record.expectedBehaviorFingerprint ?? '')
        || record.opencodeVersion !== firstAuthority.opencodeVersion
        || record.managedConfigFingerprint !== firstAuthority.managedConfigFingerprint
        || record.projectBehaviorFingerprint !== firstAuthority.projectBehaviorFingerprint) {
        throw new Error('OpenCode observation launch authority is unavailable')
      }
      await openCodeSessionBridge.withOwnedOAuthSessionObservation(record, async (endpoint, assertOwner) => {
        const { baseUrl, runtimePid } = endpoint
        ownerChecks.push(assertOwner)
        if (record === authorityRecords[0]) {
          ownedOAuthHost = inheritNativeRequestOwner({ hostKey: record.hostKey, pid: runtimePid, baseUrl }, endpoint)
          const client = openCodeClientFactory.create(baseUrl, phaseContext ? {
            signal: phaseContext.signal, remainingMs: phaseContext.remainingMs,
          } : undefined, endpoint)
          const [mcp, config] = await Promise.all([client.getMcp(), client.getConfig()])
          snapshot = { ...snapshot, mcp, config,
            diagnostics: ['OpenCode delivery observation used the exact persisted launch and owned endpoint.'] }
        }
      }, phaseContext?.signal)
    }
    const deliveryRuntime = createRuntimeSnapshot(snapshot, authorityRecords[0])
    validateOpenCodeBridgeStateChangingPreconditions({ body, runtime: createRuntimePreconditionSnapshot(snapshot, { deliveryRuntime }) })
    return { snapshot, records: authorityRecords, deliveryRuntime, signal: phaseContext?.signal,
      ownedOAuthHost, assertOwner: async () => { for (const check of ownerChecks) await check() },
      release: async (_keepAlive?: boolean) => {} }
  }
  try {
    const retained = await openCodeProvisioningProbe.probeRetainingHost(projectPath, {
      selectedModel: selectedModel.raw, toolApprovalMode: mode, phaseContext,
      existingHostKey,
      ...(expectedRuntimePid !== undefined ? { expectedRuntimePid } : {}),
      ...(command === 'opencode.stopTeam' ? { attachAppMcp: false } : {}),
    })
    return { snapshot: retained.snapshot, records: authorityRecords, release: retained.release }
  } catch (error) {
    // Absence is closure evidence only for the exact process every stored
    // session is pinned to. Records without a runtime pid stay fail-closed.
    if (command !== 'opencode.stopTeam' || expectedRuntimePid === undefined) throw error
    const registeredHostGone = isOpenCodeHostProcessGoneError(error) && error.pid === expectedRuntimePid
    // Startup cleanup deletes a dead host's registry record, after which the
    // check above can never succeed again. Without a record, every session of
    // the run must name the same pid and that pid must be ESRCH-gone. OAuth
    // lanes keep their strict release path, so they stay fail-closed here.
    const unregisteredHostGone = !registeredHostGone
      && isOpenCodeUnregisteredHostProcessGoneError(error) && error.pid === expectedRuntimePid
      && selectedModel.providerId !== 'xai'
      && authorityRecords.every(record => record.runtimePid === expectedRuntimePid)
    if (!registeredHostGone && !unregisteredHostGone) throw error
    // The host process is provably absent. A Stop request may close
    // the lane from stored authority plus desktop-owned launch capability; no
    // confirmed Stop receipt is minted from process absence.
    const runtime = await resolveStoredStopRuntime(authorityRecords,
      { teamsPath: getTeamsDir(), teamId, laneId, runId }, { legacyCursor: false })
    assertStoredStopRuntimeMatchesLane({
      authorityRecords, runtime, body, preconditions,
      allowReceiptlessRecords: true,
    })
    return {
      snapshot: null,
      records: authorityRecords,
      confirmedStopRuntime: runtime,
      hostGone: true,
      ...(unregisteredHostGone ? { unregisteredHostPid: expectedRuntimePid } : {}),
      release: async () => {},
    }
  }
}

// Bind delivery to the member captured before provisioning, including across
// outcome-store and reconciliation awaits. SessionBridge still checks live host
// authority and cancellation inside its operations.
async function assertStoredDeliveryAuthority(
  record: OpenCodeSessionRecord,
  authority?: Awaited<ReturnType<typeof probeStoredLaneAuthority>>,
): Promise<void> {
  if (!authority) {
    if (record.profileScope?.purpose === 'launch_runtime') {
      throw new Error('OpenCode selected delivery requires persisted lane capability authority')
    }
    return
  }
  const retained = authority.records.find(candidate => candidate.teamId === record.teamId
    && (candidate.laneId ?? 'primary') === (record.laneId ?? 'primary')
    && candidate.memberName === record.memberName)
  const current = await openCodeSessionStore.get(record.teamId, record.laneId ?? 'primary', record.memberName)
  if (!retained || [record, current].some(candidate => !candidate
    || isOpenCodeSessionStopped(candidate)
    || candidate.teamId !== retained.teamId
    || (candidate.laneId ?? 'primary') !== (retained.laneId ?? 'primary')
    || candidate.memberName !== retained.memberName
    || candidate.runId !== retained.runId
    || candidate.opencodeSessionId !== retained.opencodeSessionId
    || candidate.hostKey !== retained.hostKey
    || candidate.runtimePid !== retained.runtimePid
    || candidate.projectPath !== retained.projectPath
    || candidate.selectedModel !== retained.selectedModel
    || candidate.selectedVariant !== retained.selectedVariant
    || candidate.toolApprovalMode !== retained.toolApprovalMode
    || candidate.expectedBehaviorFingerprint !== retained.expectedBehaviorFingerprint
    || candidate.managedConfigFingerprint !== retained.managedConfigFingerprint
    || candidate.resolvedBehaviorFingerprint !== retained.resolvedBehaviorFingerprint
    || hashStable(candidate.profileScope ?? null) !== hashStable(retained.profileScope ?? null))) {
    throw new Error('OpenCode selected delivery session authority changed; relaunch the lane')
  }
}

// Keep authority discovery within the command budget, including cancellation and
// late host acquisition by a dependency that does not honor its abort signal.
async function withStoredLaneAuthority<T>(
  envelope: BridgeEnvelope,
  command: string,
  deadline: OpenCodeRuntimeDeadline,
  externalSignal: AbortSignal | undefined,
  operation: (authority: Awaited<ReturnType<typeof probeStoredLaneAuthority>>) => Promise<T>,
): Promise<T> {
  const signal = externalSignal ? AbortSignal.any([deadline.signal, externalSignal]) : deadline.signal
  const acquire = () => deadline.runPhase('host_start', async context => {
    const phaseContext = { ...context, signal, throwIfExpired: () => {
      signal.throwIfAborted()
      context.throwIfExpired()
    } }
    phaseContext.throwIfExpired()
    const pending = probeStoredLaneAuthority(envelope, command, phaseContext)
    let retained: Awaited<typeof pending>
    try {
      retained = await raceOpenCodeAbortSignal(pending, signal)
      phaseContext.throwIfExpired()
    } catch (error) {
      void pending.then(late => late.release(true)).catch(() => undefined)
      throw error
    }
    return retained
  })
  const retained = command === 'opencode.sendMessage'
    ? await beforeOpenCodePromptSubmission(acquire)
    : await acquire()
  try {
    signal.throwIfAborted()
    const value = await operation(retained)
    await retained.assertOwner?.()
    return value
  } finally {
    await retained.release(envelope.command !== 'opencode.handshake' ? true : undefined)
  }
}

export function createBridgeServerIdentity(
  snapshot?: OpenCodeProvisioningSnapshot | null,
  overrides: { runtimeStoreManifestHighWatermark?: number | null; confirmedStopRuntime?: ConfirmedStopRuntime; deliveryRuntime?: ReturnType<typeof createRuntimeSnapshot>; groupChatRunProof?: OpenCodeGroupChatRunProof } = {},
) {
  return {
    schemaVersion: BRIDGE_SCHEMA_VERSION,
    peer: 'agent_teams_orchestrator',
    appVersion: '1.0.0',
    gitSha: null,
    buildId: null,
    bridgeProtocol: {
      minVersion: 1,
      currentVersion: 1,
      supportedCommands: SUPPORTED_COMMANDS,
      opencodeTaskLedgerEvidenceContractVersion: OPENCODE_TASK_LEDGER_EVIDENCE_CONTRACT_VERSION,
      opencodeAppManagedBootstrapContractVersion: OPENCODE_APP_MANAGED_BOOTSTRAP_CONTRACT_VERSION,
      opencodeDeliveryAcceptanceContractVersion: OPENCODE_DELIVERY_ACCEPTANCE_CONTRACT_VERSION,
      opencodeFilePartsContractVersion: OPENCODE_FILE_PARTS_CONTRACT_VERSION,
      ...(overrides.groupChatRunProof ? { groupChatProtocolVersion: 1 as const } : {}),
      expectedBehaviorFingerprintSchemaVersion:
        OPEN_CODE_EXPECTED_BEHAVIOR_FINGERPRINT_SCHEMA_VERSION,
    },
    runtime: {
      ...createRuntimePreconditionSnapshot(snapshot, overrides),
      ...(overrides.groupChatRunProof ? { groupChatRunProof: overrides.groupChatRunProof } : {}),
    },
    featureFlags: {
      opencodeTeamLaunch: true,
      opencodeStateChangingCommands: true,
    },
  }
}

function isTerminalForSnapshotBoundary(observation: OpenCodeDeliveryResponseObservation): boolean {
  return observation.state === 'responded_visible_message' ||
    observation.state === 'responded_plain_text' ||
    observation.state === 'responded_tool_call' ||
    observation.state === 'responded_non_visible_tool' ||
    observation.state === 'tool_error'
}

function buildSnapshotBoundaryStatus(input: {
  snapshot: OpenCodeProvisioningSnapshot
  responseObservation: OpenCodeDeliveryResponseObservation
}): OpenCodeSnapshotBoundary {
  const snapshotEnabled = input.snapshot.config?.snapshot === true ||
    input.snapshot.profile?.managedConfig?.snapshot === true
  if (!snapshotEnabled) {
    return {
      schemaVersion: 1,
      captureStatus: 'snapshot-disabled',
      ...(input.snapshot.host?.version ? { opencodeVersion: input.snapshot.host.version } : {}),
    }
  }
  if (!isTerminalForSnapshotBoundary(input.responseObservation)) {
    return {
      schemaVersion: 1,
      captureStatus: 'not-terminal',
      ...(input.snapshot.host?.version ? { opencodeVersion: input.snapshot.host.version } : {}),
    }
  }
  return {
    schemaVersion: 1,
    captureStatus: 'not-configured',
    ...(input.snapshot.host?.version ? { opencodeVersion: input.snapshot.host.version } : {}),
    diagnostics: ['OpenCode snapshot boundary capture provider is not configured for production use.'],
  }
}

function diagnostic(
  message: string,
  severity: BridgeDiagnosticEvent['severity'] = 'info',
  type = 'opencode_bridge',
  data?: Record<string, unknown>,
): BridgeDiagnosticEvent {
  return {
    type,
    providerId: 'opencode',
    severity,
    message,
    data,
    createdAt: nowIso(),
  }
}

function teamDiagnostic(
  code: string,
  message: string,
  severity: TeamDiagnostic['severity'] = 'info',
): TeamDiagnostic {
  return { code, message, severity }
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(Date.now() - startedAt))
}

function formatMs(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}ms` : 'n/a'
}

function reconcileFailedObservation(message: string): OpenCodeDeliveryResponseObservation {
  return {
    state: 'reconcile_failed',
    deliveredUserMessageId: null,
    assistantMessageId: null,
    toolCallNames: [],
    visibleMessageToolCallId: null,
    visibleReplyMessageId: null,
    visibleReplyCorrelation: null,
    latestAssistantPreview: null,
    reason: message,
  }
}

function isMessageSendToolErrorObservation(
  observation: OpenCodeDeliveryResponseObservation | undefined,
): boolean {
  return observation?.state === 'tool_error' &&
    observation.toolCallNames.includes('message_send')
}

function shouldContinueMessageSendToolErrorFallbackGrace(
  observation: OpenCodeDeliveryResponseObservation | undefined,
): boolean {
  if (!observation) return false
  if (isMessageSendToolErrorObservation(observation)) return true
  return observation.state === 'pending' ||
    observation.state === 'empty_assistant_turn'
}

function messageSendToolErrorFallbackGraceMs(): number {
  const configured = Number(process.env[OPENCODE_MESSAGE_SEND_TOOL_ERROR_FALLBACK_GRACE_ENV])
  if (Number.isFinite(configured) && configured >= 0) {
    return Math.min(Math.round(configured), 10_000)
  }
  return OPENCODE_MESSAGE_SEND_TOOL_ERROR_FALLBACK_GRACE_MS
}

async function reobserveAfterMessageSendToolErrorFallbackGrace(input: {
  record: OpenCodeSessionRecord
  inboundMessageId: string | null
  groupChatId?: string | null
  memberName?: string | null
  teamName?: string | null
  prePromptCursor: string | null
  runtimePromptMessageId?: string | null
  sessionId?: string | null
  timeoutMs: number
  limit?: number
  diagnosticCode: string
  signal?: AbortSignal
  deadline?: OpenCodeRuntimeDeadline
}): Promise<{
  record: OpenCodeSessionRecord
  summary: OpenCodeSessionReconcileSummary
  responseObservation: OpenCodeDeliveryResponseObservation
  diagnostics: TeamDiagnostic[]
}> {
  const fallbackGraceMs = messageSendToolErrorFallbackGraceMs()
  const startedAt = Date.now()
  const pollIntervalMs = Math.min(1_000, Math.max(1, Math.floor(fallbackGraceMs / 4)))
  let attemptCount = 0
  let reconciled: Awaited<ReturnType<typeof openCodeSessionBridge.reconcileSession>> | null = null
  let responseObservation: OpenCodeDeliveryResponseObservation | null = null

  do {
    input.signal?.throwIfAborted()
    input.deadline?.throwIfExpired()
    const elapsedMs = Math.max(0, Date.now() - startedAt)
    const waitMs = Math.min(pollIntervalMs, Math.max(0, fallbackGraceMs - elapsedMs))
    if (waitMs > 0) {
      await waitForOpenCodeAbortableDelay(waitMs, input.signal)
    }
    input.signal?.throwIfAborted()
    input.deadline?.throwIfExpired()
    attemptCount += 1
    reconciled = await raceOpenCodeAbortSignal(withTimeout(
      openCodeSessionBridge.reconcileSession(
        input.record,
        typeof input.limit === 'number' || input.sessionId || input.signal
          ? { limit: input.limit, sessionId: input.sessionId, runtimePromptMessageId: input.runtimePromptMessageId, remainingMs: input.deadline ? () => input.deadline!.remainingMs() : undefined, ...(input.signal ? { signal: input.signal } : {}) }
          : undefined,
      ),
      input.timeoutMs,
    ), input.signal)
    input.signal?.throwIfAborted()
    input.deadline?.throwIfExpired()
    responseObservation = observeOpenCodeDeliveryResponse({
      inboundMessageId: input.inboundMessageId,
      groupChatId: input.groupChatId, memberName: input.memberName, teamName: input.teamName,
      prePromptCursor: input.prePromptCursor,
      runtimePromptMessageId: input.runtimePromptMessageId,
      summary: reconciled.summary,
    })
  } while (
    shouldContinueMessageSendToolErrorFallbackGrace(responseObservation) &&
    Date.now() - startedAt < fallbackGraceMs
  )

  if (!reconciled || !responseObservation) {
    throw new Error('OpenCode message_send tool_error fallback reobserve did not run')
  }

  return {
    record: reconciled.record,
    summary: reconciled.summary,
    responseObservation,
    diagnostics: [
      teamDiagnostic(
        `${input.diagnosticCode}_message_send_tool_error_fallback_grace`,
        `Reconciled OpenCode session during ${fallbackGraceMs}ms message_send tool_error fallback grace (${attemptCount} attempt${attemptCount === 1 ? '' : 's'}).`,
        'info',
      ),
      ...reconciled.summary.diagnostics.map(message =>
        teamDiagnostic(input.diagnosticCode, message, 'info'),
      ),
    ],
  }
}

function success<TData>(
  envelope: BridgeEnvelope,
  data: TData,
  startedAtMs: number,
  snapshot?: OpenCodeProvisioningSnapshot | null,
  diagnostics: BridgeDiagnosticEvent[] = [],
  runtimeOverride?: ReturnType<typeof createRuntimeSnapshot>,
) {
  return {
    ok: true,
    schemaVersion: BRIDGE_SCHEMA_VERSION,
    requestId: envelope.requestId,
    command: envelope.command,
    completedAt: nowIso(),
    durationMs: Math.max(0, Date.now() - startedAtMs),
    runtime: runtimeOverride ?? createRuntimeSnapshot(snapshot),
    diagnostics,
    data,
  }
}

function nonblankFailureMessage(message: unknown): string {
  return typeof message === 'string' && message.trim() ? message : 'OpenCode bridge operation failed'
}

function failure(
  envelope: BridgeEnvelope,
  kind: 'unsupported_schema' | 'unsupported_command' | 'invalid_input' | 'runtime_not_ready' | 'provider_error' | 'timeout' | 'contract_violation' | 'internal_error',
  message: string,
  startedAtMs: number,
  retryable: boolean,
  diagnostics: BridgeDiagnosticEvent[] = [],
  details?: Record<string, unknown>,
) {
  return {
    ok: false,
    schemaVersion: BRIDGE_SCHEMA_VERSION,
    requestId: envelope.requestId,
    command: envelope.command,
    completedAt: nowIso(),
    durationMs: Math.max(0, Date.now() - startedAtMs),
    error: {
      kind,
      message: nonblankFailureMessage(message),
      retryable,
      ...(details ? { details } : {}),
    },
    diagnostics,
  }
}

type AppMcpToolProof = {
  ok: boolean
  observedTools: string[]
  missingTools: string[]
  diagnostics: string[]
  route: string | null
  contractConfigIdentity: string | null
}

// Cold workspace/source MCP startup can take longer than a model turn on dev
// machines. Keep this below the outer readiness timeout but avoid false launch
// failures before OpenCode ever gets a chance to attach Agent Teams tools.
const DEFAULT_APP_MCP_PREFLIGHT_TIMEOUT_MS = 45_000
const SOURCE_APP_MCP_PREFLIGHT_TIMEOUT_MS = 90_000
const APP_MCP_PREFLIGHT_TIMEOUT_ENV = 'AGENT_TEAMS_OPENCODE_MCP_PREFLIGHT_TIMEOUT_MS'
const APP_MCP_PREFLIGHT_CLOSE_TIMEOUT_MS = 2_000
const APP_MCP_TOOL_PROOF_CACHE_TTL_MS = 15_000
const APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION = 2
const APP_MCP_TOOL_PROOF_PERSISTED_CACHE_TTL_MS = 10 * 60_000
const APP_MCP_TOOL_PROOF_PERSISTED_CACHE_PATH_ENV =
  'AGENT_TEAMS_OPENCODE_MCP_TOOL_PROOF_CACHE_PATH'
const APP_MCP_TOOL_PROOF_PERSISTED_CACHE_DISABLED_ENV =
  'AGENT_TEAMS_OPENCODE_MCP_TOOL_PROOF_CACHE_DISABLED'

type AppMcpToolProofCacheEntry = {
  expiresAt: number
  proof: AppMcpToolProof
}

type AppMcpToolProofPersistedCacheEntry = {
  expiresAt: number
  proof: AppMcpToolProof
}

type AppMcpToolProofPersistedCacheFile = {
  version: typeof APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION
  entries: Record<string, AppMcpToolProofPersistedCacheEntry>
}

const appMcpToolProofCache = new Map<string, AppMcpToolProofCacheEntry>()
const appMcpToolProofInFlight = new Map<string, Promise<AppMcpToolProof>>()

async function createAppMcpToolProofCacheKey(
  launchConfig: ResolvedAppMcpLaunchConfig,
): Promise<string> {
  return hashStable({
    source: launchConfig.source,
    config: launchConfig.config,
    commandFiles: await fingerprintAppMcpLaunchCommandFiles(launchConfig.config.command),
  })
}

export function __resetAppMcpToolProofCacheForTests(): void {
  appMcpToolProofCache.clear()
  appMcpToolProofInFlight.clear()
}

async function fingerprintAppMcpLaunchCommandFiles(
  command: string[] | undefined,
): Promise<Array<{ path: string; size: number; mtimeMs: number } | { path: string; missing: true }>> {
  if (!command || command.length === 0) {
    return []
  }

  const absolutePaths = uniqueSortedStrings(
    command.filter(item => typeof item === 'string' && nodePath.isAbsolute(item)),
  )

  return Promise.all(absolutePaths.map(async item => {
    try {
      const stats = await stat(item)
      return {
        path: item,
        size: stats.size,
        mtimeMs: Math.trunc(stats.mtimeMs),
      }
    } catch {
      return {
        path: item,
        missing: true as const,
      }
    }
  }))
}

function appMcpToolProofPersistentCacheEnabled(): boolean {
  return !isEnvDefinedFalsy(process.env[APP_MCP_TOOL_PROOF_PERSISTED_CACHE_DISABLED_ENV])
}

function isSourceAppMcpLaunchConfig(launchConfig: ResolvedAppMcpLaunchConfig): boolean {
  if (launchConfig.config.type !== 'local') {
    return false
  }

  const command = launchConfig.config.command ?? []
  return command.some(part => {
    const normalized = part.trim().toLowerCase()
    return normalized.endsWith('/tsx') ||
      normalized.endsWith('\\tsx') ||
      normalized.endsWith('/tsx.cmd') ||
      normalized.endsWith('\\tsx.cmd') ||
      normalized.endsWith('.ts')
  })
}

function appMcpPreflightTimeoutMs(launchConfig: ResolvedAppMcpLaunchConfig): number {
  const configured = Number(process.env[APP_MCP_PREFLIGHT_TIMEOUT_ENV])
  if (Number.isFinite(configured) && configured > 0) {
    return Math.min(Math.round(configured), 180_000)
  }
  return isSourceAppMcpLaunchConfig(launchConfig)
    ? SOURCE_APP_MCP_PREFLIGHT_TIMEOUT_MS
    : DEFAULT_APP_MCP_PREFLIGHT_TIMEOUT_MS
}

export function __getAppMcpPreflightTimeoutMsForTests(
  launchConfig: ResolvedAppMcpLaunchConfig,
): number {
  return appMcpPreflightTimeoutMs(launchConfig)
}

function getAppMcpToolProofPersistedCachePath(): string {
  const override = process.env[APP_MCP_TOOL_PROOF_PERSISTED_CACHE_PATH_ENV]?.trim()
  if (override) {
    return override
  }
  return nodePath.join(
    getClaudeConfigHomeDir(),
    'opencode',
    'app-mcp-tool-proof-cache.json',
  )
}

async function readAppMcpToolProofPersistedCache(): Promise<AppMcpToolProofPersistedCacheFile> {
  if (!appMcpToolProofPersistentCacheEnabled()) {
    return {
      version: APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION,
      entries: {},
    }
  }

  try {
    const raw = await readFile(getAppMcpToolProofPersistedCachePath(), 'utf8')
    const parsed = asRecord(JSON.parse(raw))
    if (parsed?.version !== APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION) {
      return {
        version: APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION,
        entries: {},
      }
    }
    const entriesRecord = asRecord(parsed.entries) ?? {}
    const entries: Record<string, AppMcpToolProofPersistedCacheEntry> = {}
    const now = Date.now()
    for (const [key, value] of Object.entries(entriesRecord)) {
      const entry = asRecord(value)
      const proof = asRecord(entry?.proof)
      const expiresAt = typeof entry?.expiresAt === 'number' ? entry.expiresAt : 0
      if (expiresAt <= now || !proof) {
        continue
      }
      const normalizedProof = normalizeAppMcpToolProof(proof)
      if (!normalizedProof?.ok) {
        continue
      }
      entries[key] = {
        expiresAt,
        proof: normalizedProof,
      }
    }
    return {
      version: APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION,
      entries,
    }
  } catch {
    return {
      version: APP_MCP_TOOL_PROOF_PERSISTED_CACHE_VERSION,
      entries: {},
    }
  }
}

function normalizeAppMcpToolProof(value: Record<string, unknown>): AppMcpToolProof | null {
  const ok = value.ok === true
  const observedTools = asStringArray(value.observedTools).sort()
  const missingTools = asStringArray(value.missingTools).sort()
  const diagnostics = asStringArray(value.diagnostics)
  const route = asString(value.route)
  const contractConfigIdentity = asString(value.contractConfigIdentity)
  if (!ok) {
    return null
  }
  return {
    ok,
    observedTools,
    missingTools,
    diagnostics,
    route,
    contractConfigIdentity,
  }
}

async function readPersistedAppMcpToolProof(
  cacheKey: string,
): Promise<AppMcpToolProof | null> {
  const cache = await readAppMcpToolProofPersistedCache()
  const entry = cache.entries[cacheKey]
  if (!entry || entry.expiresAt <= Date.now()) {
    return null
  }
  return {
    ...entry.proof,
    diagnostics: [
      ...entry.proof.diagnostics,
      'opencode_app_mcp_tool_proof_persisted_cache_hit',
    ],
  }
}

async function writePersistedAppMcpToolProof(
  cacheKey: string,
  proof: AppMcpToolProof,
): Promise<void> {
  if (!appMcpToolProofPersistentCacheEnabled() || !proof.ok) {
    return
  }

  const cachePath = getAppMcpToolProofPersistedCachePath()
  const cache = await readAppMcpToolProofPersistedCache()
  cache.entries[cacheKey] = {
    expiresAt: Date.now() + APP_MCP_TOOL_PROOF_PERSISTED_CACHE_TTL_MS,
    proof,
  }

  await writeJsonFileAtomic(cachePath, cache)
}

async function proveAppMcpTools(
  snapshot: OpenCodeProvisioningSnapshot,
  phaseContext?: OpenCodePhaseContext,
): Promise<AppMcpToolProof> {
  if (!snapshot.host) {
    return {
      ok: false,
      observedTools: [],
      missingTools: [...REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_IDS],
      diagnostics: ['OpenCode host is unavailable; app MCP tools cannot be proven'],
      route: null,
      contractConfigIdentity: null,
    }
  }

  return proveAppMcpToolsFromLaunchConfig(phaseContext)
}

function getRetainedAppMcpLaunchConfig(host: OpenCodeHostHandle): ResolvedAppMcpLaunchConfig {
  const source = host.profile.appMcpLaunchSource
  const config = asRecord(host.profile.managedConfig.mcp)
    ?.[OPEN_CODE_APP_MCP_SERVER_NAME] as OpenCodeMcpServerConfig | undefined
  if (!source || !config) {
    throw new Error('OpenCode retained App MCP launch source/config is unavailable')
  }
  return { source, config }
}

async function proveAppMcpToolsFromLaunchConfig(
  phaseContext?: OpenCodePhaseContext,
  preparedHost?: OpenCodeHostHandle,
): Promise<AppMcpToolProof> {
  const launchConfig: ResolvedAppMcpLaunchConfig = preparedHost
    ? getRetainedAppMcpLaunchConfig(preparedHost)
    : await resolveOpenCodeAppMcpLaunchConfig()
  const cacheKey = await createAppMcpToolProofCacheKey(launchConfig)
  const cached = appMcpToolProofCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.proof
  }

  const persisted = await readPersistedAppMcpToolProof(cacheKey)
  if (persisted) {
    appMcpToolProofCache.set(cacheKey, {
      expiresAt: Date.now() + APP_MCP_TOOL_PROOF_CACHE_TTL_MS,
      proof: persisted,
    })
    return persisted
  }

  const inFlight = appMcpToolProofInFlight.get(cacheKey)
  if (inFlight) {
    return raceOpenCodeAbortSignal(inFlight, phaseContext?.signal)
  }

  let proofPromise: Promise<AppMcpToolProof> | undefined
  proofPromise = (async () => {
    try {
      const observedTools = await listAppMcpToolsFromResolvedLaunchConfig(
        launchConfig,
        phaseContext,
        preparedHost?.profile.env,
      )
      const proof = matchAppMcpTools(observedTools, 'direct-contract:mcp/tools/list')
      proof.contractConfigIdentity = hashStable(launchConfig.config)
      if (proof.ok) {
        appMcpToolProofCache.set(cacheKey, {
          expiresAt: Date.now() + APP_MCP_TOOL_PROOF_CACHE_TTL_MS,
          proof,
        })
        await writePersistedAppMcpToolProof(cacheKey, proof).catch(() => undefined)
      }
      return proof
    } catch (error) {
      if (phaseContext?.signal.aborted) {
        throwOpenCodeAbortReason(phaseContext.signal)
      }
      return {
        ok: false,
        observedTools: [],
        missingTools: [...REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_IDS],
        diagnostics: [
          `Agent Teams MCP direct contract tools/list preflight failed: ${error instanceof Error ? error.message : String(error)}`,
          'OpenCode 1.14.19 experimental tool endpoints do not expose MCP tools, so they are not accepted as production proof.',
        ],
        route: 'direct-contract:mcp/tools/list',
        contractConfigIdentity: hashStable(launchConfig.config),
      }
    } finally {
      if (appMcpToolProofInFlight.get(cacheKey) === proofPromise) {
        appMcpToolProofInFlight.delete(cacheKey)
      }
    }
  })()

  appMcpToolProofInFlight.set(cacheKey, proofPromise)
  return proofPromise
}

async function listAppMcpToolsFromResolvedLaunchConfig(
  launchConfig: ResolvedAppMcpLaunchConfig,
  phaseContext?: OpenCodePhaseContext,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const preflightTimeoutMs = Math.min(
    appMcpPreflightTimeoutMs(launchConfig),
    phaseContext?.remainingMs() ?? Number.POSITIVE_INFINITY,
  )
  const remoteUrl = launchConfig.config.url
  if (launchConfig.config.type === 'remote' || remoteUrl) {
    if (!remoteUrl) {
      throw new Error('Agent Teams MCP launch config is missing a remote URL')
    }

    const url = new URL(remoteUrl)
    const transportOptions = launchConfig.config.headers
      ? {
          requestInit: {
            headers: launchConfig.config.headers,
          },
        }
      : undefined
    const transports = [
      () => new StreamableHTTPClientTransport(url, transportOptions),
      () => new SSEClientTransport(url, transportOptions),
    ]
    let lastError: unknown = null

    for (const createTransport of transports) {
      const client = new Client({
        name: 'agent-teams-opencode-readiness',
        version: '1.0.0',
      })
      const transport = createTransport()
      try {
        await withTimeout(client.connect(transport), preflightTimeoutMs, phaseContext?.signal)
        const result = await withTimeout(client.listTools(), preflightTimeoutMs, phaseContext?.signal)
        return (result.tools ?? [])
          .map(tool => tool.name)
          .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
      } catch (error) {
        if (phaseContext?.signal.aborted) throwOpenCodeAbortReason(phaseContext.signal)
        lastError = error
      } finally {
        await closeMcpClient(client)
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(String(lastError ?? 'Agent Teams MCP remote tools/list preflight failed'))
  }

  const command = launchConfig.config.command
  if (!command || command.length === 0) {
    throw new Error('Agent Teams MCP launch config is missing a local command')
  }

  const [binary, ...args] = command
  if (!binary) {
    throw new Error('Agent Teams MCP launch config binary is empty')
  }

  const client = new Client({
    name: 'agent-teams-opencode-readiness',
    version: '1.0.0',
  })
  const transport = new StdioClientTransport({
    command: binary,
    args,
    env: buildMcpPreflightEnv(baseEnv, launchConfig.config.environment),
    stderr: 'pipe',
  })
  let stderr = ''
  const stderrStream = transport.stderr as unknown as NodeJS.ReadableStream | null
  stderrStream?.setEncoding('utf8')
  stderrStream?.on('data', chunk => {
    stderr += String(chunk)
  })

  try {
    await withTimeout(client.connect(transport), preflightTimeoutMs, phaseContext?.signal)
    const result = await withTimeout(client.listTools(), preflightTimeoutMs, phaseContext?.signal)
    return (result.tools ?? [])
      .map(tool => tool.name)
      .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
  } catch (error) {
    if (phaseContext?.signal.aborted) throwOpenCodeAbortReason(phaseContext.signal)
    const detail = stderr.trim()
    if (detail) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`${message}\nAgent Teams MCP stderr:\n${detail.slice(0, 4000)}`)
    }
    throw error
  } finally {
    await closeMcpClient(client)
  }
}

/** xAI observations have no retained profile, but the host was prepared
 * with managed data/cache paths. Compare and tools/list against that same
 * effective local MCP config, never the unprepared bridge env projection. */
async function resolveOpenCodeGroupAppMcpLaunchConfig(
  snapshot: OpenCodeProvisioningSnapshot,
): Promise<ResolvedAppMcpLaunchConfig> {
  if (snapshot.host) return getRetainedAppMcpLaunchConfig(snapshot.host)
  return applyOpenCodeManagedPathsToAppMcpLaunchConfig(
    await resolveOpenCodeAppMcpLaunchConfig(),
    resolveClaudeMultimodelPaths(),
  )
}

/** Resolve the group-control owner from the same MCP launch configuration
 * selected by the live host, not from an unrelated child or stale bridge hint. */
async function readOpenCodeGroupControlBinding(
  snapshot: OpenCodeProvisioningSnapshot,
  launchConfig: ResolvedAppMcpLaunchConfig,
  signal?: AbortSignal,
): Promise<{ controlUrl: string; context: string } | null> {
  if (!snapshot.host) {
    return readOwnedOAuthGroupControlBinding(launchConfig.config, process.env, signal)
  }
  const env = { ...snapshot.host.profile.env, ...launchConfig.config.environment }
  return isBoundGroupChatControl(env.AGENT_TEAMS_BOUND_CONTROL_URL, env.AGENT_TEAMS_BOUND_CONTEXT_JSON)
    ? { controlUrl: env.AGENT_TEAMS_BOUND_CONTROL_URL!, context: env.AGENT_TEAMS_BOUND_CONTEXT_JSON! }
    : null
}

async function readLiveGroupChatRunProofs(
  snapshot: OpenCodeProvisioningSnapshot | null,
  records: OpenCodeSessionRecord[],
  phaseContext?: OpenCodePhaseContext,
  ownedOAuthHost?: StoredLaneAuthority['ownedOAuthHost'],
): Promise<OpenCodeGroupChatRunProof[]> {
  if (!snapshot || (!snapshot.host && !ownedOAuthHost)
    || (snapshot.host && !isAppMcpConnected(snapshot))) return []
  try {
    const launchConfig = await resolveOpenCodeGroupAppMcpLaunchConfig(snapshot)
    const baseEnv = snapshot.host?.profile.env ?? process.env
    if (ownedOAuthHost) {
      // SessionBridge attests this exact endpoint. Verify its loaded MCP config
      // against the app-controlled launch source before invoking tools/list.
      const liveMcp = asRecord(asRecord(snapshot.config)?.mcp)?.[OPEN_CODE_APP_MCP_SERVER_NAME]
      if (!asRecord(liveMcp) || hashStable(liveMcp) !== hashStable(launchConfig.config)) return []
    }
    const binding = await readOpenCodeGroupControlBinding(snapshot, launchConfig, phaseContext?.signal)
    if (!binding) return []
    // Deliberately bypass the persisted/version-scoped tools cache for this run.
    const observed = await listAppMcpToolsFromResolvedLaunchConfig(launchConfig, phaseContext, baseEnv)
    const client = openCodeClientFactory.create(snapshot.host?.baseUrl ?? ownedOAuthHost!.baseUrl, phaseContext ? {
      signal: phaseContext.signal, remainingMs: phaseContext.remainingMs,
    } : {}, snapshot.host ?? ownedOAuthHost)
    const mcp = await client.getMcp()
    if (mcp['agent-teams']?.status !== 'connected') return []
    const proofs: OpenCodeGroupChatRunProof[] = []
    for (const record of records) {
      const session = await client.getSession(record.opencodeSessionId)
      if (session.id !== record.opencodeSessionId) continue
      const current = await openCodeSessionStore.get(record.teamId, record.laneId ?? 'primary', record.memberName)
      if (!current || current.runId !== record.runId || current.hostKey !== record.hostKey ||
          current.runtimePid !== record.runtimePid || current.opencodeSessionId !== record.opencodeSessionId) continue
      if (ownedOAuthHost && (current.profileScope?.providerId !== 'xai'
        || current.hostKey !== ownedOAuthHost.hostKey || current.runtimePid !== ownedOAuthHost.pid)) continue
      const proof = buildOpenCodeGroupChatRunProof(
        { ...snapshot, mcp }, current, observed.map(canonicalizeAppMcpToolId),
        ownedOAuthHost && !snapshot.host ? {
          hostKey: ownedOAuthHost.hostKey, pid: ownedOAuthHost.pid,
          controlUrl: binding.controlUrl,
          controlContext: binding.context,
        } : undefined,
      )
      if (proof) proofs.push(proof)
    }
    return proofs
  } catch {
    if (phaseContext?.signal.aborted) throwOpenCodeAbortReason(phaseContext.signal)
    return []
  }
}

async function attachGroupChatLaunchProofs(
  snapshot: OpenCodeProvisioningSnapshot,
  members: Record<string, LaunchMemberDraft>,
  teamId: string, laneId: string, runId: string,
): Promise<void> {
  const host = snapshot.host
  if (!host) return
  const binding = { ...host.profile.env, ...host.profile.managedConfig.mcp?.[OPEN_CODE_APP_MCP_SERVER_NAME]?.environment }
  if (!isBoundGroupChatControl(binding.AGENT_TEAMS_BOUND_CONTROL_URL, binding.AGENT_TEAMS_BOUND_CONTEXT_JSON)) return
  const records: OpenCodeSessionRecord[] = []
  for (const [name, member] of Object.entries(members)) {
    if (member.launchState !== 'created' && member.launchState !== 'confirmed_alive') continue
    const record = await openCodeSessionStore.get(teamId, laneId, name)
    if (record?.runId === runId && record.opencodeSessionId === member.sessionId) records.push(record)
  }
  for (const capability of await readLiveGroupChatRunProofs(snapshot, records)) {
    const member = members[capability.memberName]!
    member.groupChatRunProof = capability
    if (member.appManagedBootstrapCandidate) member.appManagedBootstrapCandidate.groupChatRunProof = capability
  }
}

function buildMcpPreflightEnv(
  base: NodeJS.ProcessEnv,
  extra?: Record<string, string>,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(base)) {
    if (typeof value === 'string') {
      env[key] = value
    }
  }
  delete env[ELECTRON_RUN_AS_NODE_ENV]
  return {
    ...env,
    ...(extra ?? {}),
  }
}

async function closeMcpClient(client: Client): Promise<void> {
  await withTimeout(client.close(), APP_MCP_PREFLIGHT_CLOSE_TIMEOUT_MS).catch(() => undefined)
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let removeAbortListener = () => {}
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs)
        }),
      ...(signal
        ? [new Promise<never>((_, reject) => {
            const rejectForAbort = () => {
              try {
                throwOpenCodeAbortReason(signal)
              } catch (error) {
                reject(error)
              }
            }
            if (signal.aborted) {
              rejectForAbort()
              return
            }
            signal.addEventListener('abort', rejectForAbort, { once: true })
            removeAbortListener = () => signal.removeEventListener('abort', rejectForAbort)
          })]
        : []),
    ])
  } finally {
    removeAbortListener()
    if (timer) {
      clearTimeout(timer)
    }
  }
}

function matchAppMcpTools(observedTools: string[], route: string): AppMcpToolProof {
  const observed = new Set(observedTools.map(canonicalizeAppMcpToolId))
  const missingTools = REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_IDS.filter(tool => !observed.has(tool))
  return {
    ok: missingTools.length === 0,
    observedTools: Array.from(observed).sort(),
    missingTools,
    diagnostics: missingTools.length === 0
      ? []
      : [`Agent Teams MCP direct contract tools missing from ${route}: ${missingTools.join(', ')}`],
    route,
    contractConfigIdentity: null,
  }
}

export function __readinessDataForTests(...args: Parameters<typeof readinessData>) {
  return readinessData(...args)
}

function readinessData(
  snapshot: OpenCodeProvisioningSnapshot,
  selectedModel: string | null,
  executionOutcome: Awaited<ReturnType<typeof openCodeExecutionProbe.probeModel>> | undefined,
  toolProof: AppMcpToolProof,
  requireSelectedModel: boolean,
  executionProof?: OpenCodeExecutionProof,
  expectedBehaviorEvidence = executionProof?.expectedBehaviorEvidence,
) {
  const connectedProviders = snapshot.providers?.connected ?? []
  const models = getOpenCodeAccessPolicyModels(snapshot)
  const appMcpConnected = snapshot.appMcp?.connected === true || snapshot.appMcp?.status === 'present' || snapshot.appMcp?.status === 'attached'
  const requiredToolsPresent = appMcpConnected && toolProof.ok
  const hasAuthFreeOpenCodeProvider = hasOpenCodeBuiltinFreeModel(models, snapshot.modelMetadata)
  const selectedModelAccess = evaluateOpenCodeModelAccess({
    selectedModel,
    catalog: getOpenCodeAccessPolicyCatalog(snapshot),
    executionOutcome,
  })
  const appMcpUnavailable = !appMcpConnected || !requiredToolsPresent
  const hasLaunchProvider =
    connectedProviders.length > 0
    || hasAuthFreeOpenCodeProvider
    || selectedModelAccess.launchAllowed
  const diagnostics = [
    ...snapshot.diagnostics,
    ...(executionOutcome?.diagnostics ?? []),
    ...toolProof.diagnostics,
  ]
  let state: string = 'ready'
  let launchAllowed = true
  const missing: string[] = []
  const freeTierRestricted = executionOutcome?.failureCode === 'free_tier_restricted'

  if (!snapshot.detected) {
    state = 'not_installed'
    launchAllowed = false
    missing.push('OpenCode CLI not detected')
  } else if (!snapshot.hostHealthy) {
    state = 'unknown_error'
    launchAllowed = false
    missing.push(snapshot.probeError ?? 'OpenCode host is not healthy')
  } else if (executionOutcome && executionOutcome.outcome === 'not_authenticated') {
    state = 'not_authenticated'
    launchAllowed = false
    missing.push(
      executionOutcome.reason ?? 'OpenCode provider authentication failed for the selected model',
    )
  } else if (freeTierRestricted) {
    // Before the MCP branch: a missing MCP contract must not mask the provider's refusal.
    state = 'model_unavailable'
    launchAllowed = false
    missing.push(executionOutcome?.reason ?? 'OpenCode rejected this free-tier request')
  } else if (
    executionOutcome
    && executionOutcome.outcome !== 'available'
    && appMcpUnavailable
  ) {
    state = 'mcp_unavailable'
    launchAllowed = false
    missing.push(
      toolProof.missingTools.length > 0
        ? `Agent Teams MCP direct server contract is missing required tools: ${toolProof.missingTools.join(', ')}`
        : 'Agent Teams MCP direct server contract is unavailable',
    )
  } else if (executionOutcome && executionOutcome.outcome !== 'available') {
    state = 'model_unavailable'
    launchAllowed = false
    missing.push(executionOutcome.reason ?? 'OpenCode selected model execution is unavailable')
  } else if (!hasLaunchProvider) {
    state = 'not_authenticated'
    launchAllowed = false
    missing.push(selectedModelAccess.reason ?? 'No connected OpenCode providers found')
  } else if (requireSelectedModel && !selectedModel) {
    state = 'model_unavailable'
    launchAllowed = false
    missing.push('No OpenCode model is available')
  } else if (appMcpUnavailable) {
    state = 'mcp_unavailable'
    launchAllowed = false
    missing.push(
      toolProof.missingTools.length > 0
        ? `Agent Teams MCP direct server contract is missing required tools: ${toolProof.missingTools.join(', ')}`
        : 'Agent Teams MCP direct server contract is unavailable',
    )
  } else if (
    selectedModelAccess.kind === 'configured_authless'
    && selectedModelAccess.requiresExecutionProof
  ) {
    state = 'not_authenticated'
    launchAllowed = false
    missing.push(selectedModelAccess.reason ?? 'OpenCode selected model requires execution verification')
  } else if (selectedModelAccess.kind === 'unknown_model') {
    state = 'model_unavailable'
    launchAllowed = false
    missing.push(selectedModelAccess.reason ?? 'OpenCode selected model is unavailable')
  } else if (selectedModelAccess.kind === 'not_authenticated') {
    state = 'not_authenticated'
    launchAllowed = false
    missing.push(selectedModelAccess.reason ?? 'OpenCode selected model provider is not connected')
  }

  return {
    state,
    launchAllowed,
    modelId: selectedModel,
    availableModels: models,
    opencodeVersion: snapshot.host?.version ?? null,
    installMethod: 'unknown',
    binaryPath: 'opencode',
    hostHealthy: snapshot.hostHealthy,
    appMcpConnected,
    requiredToolsPresent,
    permissionBridgeReady: true,
    runtimeStoresReady: true,
    supportLevel: launchAllowed ? 'production_supported' : null,
    missing,
    diagnostics,
    ...(freeTierRestricted ? { failureCode: 'free_tier_restricted' } : {}),
    evidence: {
      capabilitiesReady: true,
      mcpToolProofRoute: toolProof.route,
      observedMcpTools: toolProof.observedTools,
      runtimeStoreReadinessReason: 'runtime_store_manifest_valid',
    },
    ...(expectedBehaviorEvidence
      ? { expectedBehaviorEvidence }
      : {}),
    ...(executionProof ? { executionProof } : {}),
  }
}

function getOpenCodeAccessPolicyModels(snapshot: OpenCodeProvisioningSnapshot): string[] {
  return Array.from(new Set([
    ...(snapshot.configProviders?.providers
      ?.flatMap(provider => {
        const providerId = asString(provider.id)
        return providerId
          ? Object.keys(asRecord(provider.models) ?? {}).map(model => `${providerId}/${model}`)
          : []
      })
      ?? []),
    ...(snapshot.models ?? []),
  ])).sort()
}

function getOpenCodeAccessPolicyCatalog(snapshot: OpenCodeProvisioningSnapshot) {
  return buildOpenCodeModelAccessCatalogFromProvisioningSnapshot({
    ...snapshot,
    models: getOpenCodeAccessPolicyModels(snapshot),
  })
}

function isAppManagedOpenCodeBootstrap(
  record: Pick<OpenCodeSessionRecord, 'bootstrapMode'>,
): boolean {
  // TODO(opencode-bootstrap): Legacy proof cleanup plan lives in
  // docs/opencode-app-managed-bootstrap-legacy-cleanup-todo.md.
  return record.bootstrapMode !== 'model_tool_checkin'
}

function resolvedOpenCodeBootstrapMode(
  record: Pick<OpenCodeSessionRecord, 'bootstrapMode'>,
): 'model_tool_checkin' | 'app_managed_context' {
  return record.bootstrapMode === 'model_tool_checkin' ? 'model_tool_checkin' : 'app_managed_context'
}

function resolvedOpenCodeBootstrapEvidenceSource(
  record: Pick<OpenCodeSessionRecord, 'bootstrapMode'>,
): 'runtime_bootstrap_checkin' | 'app_managed_bootstrap' {
  return record.bootstrapMode === 'model_tool_checkin'
    ? 'runtime_bootstrap_checkin'
    : 'app_managed_bootstrap'
}

function hasAppManagedOpenCodeBootstrapReadinessEvidence(
  record: Pick<OpenCodeSessionRecord, 'appManagedBootstrap' | 'bootstrapEvidenceSource'>,
  summary: Pick<OpenCodeSessionReconcileSummary, 'latestAssistantMessageId' | 'latestAssistantText' | 'latestAssistantPreview'>,
): boolean {
  return Boolean(
    record.appManagedBootstrap ||
    record.bootstrapEvidenceSource === 'app_managed_bootstrap' ||
    summary.latestAssistantMessageId ||
    summary.latestAssistantText ||
    summary.latestAssistantPreview
  )
}

function bridgeStateFromSummary(
  record: OpenCodeSessionRecord,
  summary: OpenCodeSessionReconcileSummary,
): 'created' | 'confirmed_alive' | 'permission_blocked' | 'failed' {
  if (summary.staleReason || summary.errorCount > 0) {
    return 'failed'
  }
  if (summary.pendingPermissionRequestIds.length > 0 || summary.durableState === 'blocked') {
    return 'permission_blocked'
  }
  if (isAppManagedOpenCodeBootstrap(record)) {
    return hasAppManagedOpenCodeBootstrapReadinessEvidence(record, summary)
      ? 'confirmed_alive'
      : 'created'
  }
  const bootstrapMcpReadiness = summarizeOpenCodeBootstrapMcpReadiness(summary)
  if (bootstrapMcpReadiness.failure) {
    return 'failed'
  }
  if (bootstrapMcpReadiness.ready) {
    return 'confirmed_alive'
  }
  return 'created'
}

function evidenceFromSummary(record: OpenCodeSessionRecord, summary: OpenCodeSessionReconcileSummary) {
  const observedAt = nowIso()
  const evidence = [
    { kind: 'member_session_recorded', observedAt },
  ]
  const permissionBlocked = summary.pendingPermissionRequestIds.length > 0 || summary.durableState === 'blocked'
  const appManagedReady = isAppManagedOpenCodeBootstrap(record) &&
    hasAppManagedOpenCodeBootstrapReadinessEvidence(record, summary)
  const bootstrapMcpReadiness = isAppManagedOpenCodeBootstrap(record)
    ? null
    : summarizeOpenCodeBootstrapMcpReadiness(summary)
  const failed = Boolean(summary.staleReason) ||
    summary.errorCount > 0 ||
    Boolean(bootstrapMcpReadiness?.failure)
  if (permissionBlocked) {
    evidence.push({ kind: 'permission_blocked', observedAt })
  }
  if (!failed && !permissionBlocked && appManagedReady) {
    if (record.appManagedBootstrap || record.bootstrapEvidenceSource === 'app_managed_bootstrap') {
      evidence.push({ kind: 'app_managed_bootstrap_context_injected', observedAt })
    }
    evidence.push({ kind: 'bootstrap_confirmed', observedAt })
    evidence.push({ kind: 'member_ready', observedAt })
  } else if (!failed && bootstrapMcpReadiness?.ready) {
    evidence.push({ kind: 'bootstrap_confirmed', observedAt })
    evidence.push({ kind: 'member_ready', observedAt })
  }
  return evidence
}

function summarizeBootstrapMcpFailure(
  record: OpenCodeSessionRecord,
  summary: OpenCodeSessionReconcileSummary,
): TeamDiagnostic | null {
  if (isAppManagedOpenCodeBootstrap(record)) {
    return null
  }
  const failure = summarizeOpenCodeBootstrapMcpFailure(summary)
  if (!failure) {
    return null
  }

  return teamDiagnostic(
    'opencode_bootstrap_mcp_failed',
    failure.message,
    'error',
  )
}

async function recreateSessionAfterBootstrapMcpFailure(params: {
  record: OpenCodeSessionRecord
  runId?: string | null
  diagnostics: TeamDiagnostic[]
}): Promise<OpenCodeSessionRecord> {
  if (isAppManagedOpenCodeBootstrap(params.record)) {
    return params.record
  }
  const bootstrapFailure = await withTimeout(
    openCodeSessionBridge.reconcileSession(params.record, { limit: 80 }),
    OPENCODE_SEND_RECONCILE_TIMEOUT_MS,
  ).then(reconciled => summarizeBootstrapMcpFailure(params.record, reconciled.summary))
    .catch(error => {
      params.diagnostics.push(
        teamDiagnostic(
          'opencode_send_bootstrap_reconcile_failed',
          error instanceof Error ? error.message : String(error),
          'warning',
        ),
      )
      return null
    })

  if (!bootstrapFailure) {
    return params.record
  }

  if (params.record.profileScope?.purpose === 'launch_runtime') {
    throw new Error('OpenCode selected session bootstrap MCP failed; relaunch the lane')
  }
  params.diagnostics.push(bootstrapFailure)
  await openCodeSessionStore.markStale(
    params.record.teamId,
    params.record.laneId ?? 'primary',
    params.record.memberName,
    'bootstrap_app_mcp_unavailable',
    params.record,
  )
  const recreated = await openCodeSessionBridge.ensureSession({
    teamId: params.record.teamId,
    laneId: params.record.laneId,
    memberName: params.record.memberName,
    selectedModel: params.record.selectedModel,
    selectedVariant: params.record.selectedVariant,
    projectPath: params.record.projectPath,
    runId: params.runId,
    toolApprovalMode: params.record.toolApprovalMode,
  })
  params.diagnostics.push(
    teamDiagnostic(
      'opencode_send_session_recreated_after_bootstrap_mcp_failure',
      'Recreated OpenCode session before message delivery because bootstrap MCP failed in the stored session.',
      'warning',
    ),
  )
  return recreated
}

function buildTeamLaunchData(params: {
  runId: string
  selectedModel: string
  members: Record<string, LaunchMemberDraft>
  expectedMemberNames?: string[]
  diagnostics: TeamDiagnostic[]
  warnings?: TeamWarning[]
  commandEvidence?: OpenCodeBridgeCommandEvidence
  expectedBehaviorFingerprint?: string
}) {
  const states = Object.values(params.members).map(member => member.launchState)
  const now = nowIso()
  const materializedMemberNames = new Set(Object.keys(params.members))
  const missingExpectedMemberCount = (params.expectedMemberNames ?? []).filter(
    memberName => !materializedMemberNames.has(memberName),
  ).length
  const anyFailed = states.includes('failed')
  const anyPermissionBlocked = states.includes('permission_blocked')
  const allReady =
    states.length > 0 &&
    missingExpectedMemberCount === 0 &&
    states.every(state => state === 'confirmed_alive')
  const teamLaunchState = anyFailed
    ? 'failed'
    : anyPermissionBlocked
      ? 'permission_blocked'
      : allReady
        ? 'ready'
        : 'launching'
  return {
    runId: params.runId,
    ...(params.expectedBehaviorFingerprint
      ? { expectedBehaviorFingerprint: params.expectedBehaviorFingerprint }
      : {}),
    teamLaunchState,
    members: Object.fromEntries(
      Object.entries(params.members).map(([memberName, member]) => [
        memberName,
        {
          sessionId: member.sessionId,
          ...(member.groupChatRunProof ? { groupChatRunProof: member.groupChatRunProof } : {}),
          launchState: member.launchState,
          ...(member.bootstrapEvidenceSource
            ? { bootstrapEvidenceSource: member.bootstrapEvidenceSource }
            : {}),
          ...(member.bootstrapMode ? { bootstrapMode: member.bootstrapMode } : {}),
          ...(member.appManagedBootstrapCandidate
            ? { appManagedBootstrapCandidate: member.appManagedBootstrapCandidate }
            : {}),
          ...(member.pendingPermissionRequestIds?.length
            ? { pendingPermissionRequestIds: [...new Set(member.pendingPermissionRequestIds)] }
            : {}),
          ...(member.pendingPermissions?.length
            ? { pendingPermissions: member.pendingPermissions }
            : {}),
          ...(member.diagnostics.length ? { diagnostics: [...member.diagnostics] } : {}),
          model: params.selectedModel,
          ...(typeof member.runtimePid === 'number' && member.runtimePid > 0
            ? { runtimePid: member.runtimePid }
            : {}),
          evidence: member.evidence,
        },
      ]),
    ),
    warnings: params.warnings ?? [],
    diagnostics: params.diagnostics,
    ...(params.commandEvidence?.idempotencyKey
      ? { idempotencyKey: params.commandEvidence.idempotencyKey }
      : {}),
    manifestHighWatermark: params.commandEvidence?.manifestHighWatermark ?? null,
    runtimeStoreManifestHighWatermark:
      params.commandEvidence?.runtimeStoreManifestHighWatermark ?? null,
    durableCheckpoints: [
      { name: 'required_tools_proven', observedAt: now },
      { name: 'delivery_ready', observedAt: now },
      ...(allReady ? [{ name: 'run_ready', observedAt: now }] : []),
    ],
  }
}

function buildOpenCodeExecutionOutcome(
  modelId: string,
  outcome: 'available' | 'unavailable' | 'not_authenticated' | 'unknown',
  reason: string | null,
) {
  return {
    providerId: 'opencode' as const,
    modelId,
    probePrompt: '',
    expectedOutput: '',
    outcome,
    reason,
    durationMs: 0,
    rawStatus: null,
    durableState: 'unknown' as const,
    latestAssistantText: null,
    latestAssistantPreview: null,
    toolCallCount: 0,
    errorCount: reason ? 1 : 0,
    diagnostics: reason ? [reason] : [],
  }
}

function shouldDisposeBridgeProbeHostOnRelease(): boolean {
  // Windows packaged bridge processes can lose stdout if they dispose the
  // just-used OpenCode host before the response is flushed. Release only the
  // short preflight lease there; cleanupHosts handles stale persistent hosts.
  return process.platform !== 'win32'
}

function openCodeLaunchProofOutputMatches(
  latestAssistantText: string | null | undefined,
  latestAssistantPreview: string | null | undefined,
  expectedOutput: string,
  requireExactOutput: boolean,
): boolean {
  return probeOutputMatchesExpected(latestAssistantText, expectedOutput, requireExactOutput)
    || probeOutputMatchesExpected(latestAssistantPreview, expectedOutput, requireExactOutput)
}

async function assertOpenCodeSelectedModelLaunchAccess(
  selectedModel: string,
  snapshot: OpenCodeProvisioningSnapshot,
  executionProof?: OpenCodeExecutionProof | null,
  runtimeDeadline?: OpenCodeRuntimeDeadline,
): Promise<void> {
  const catalog = getOpenCodeAccessPolicyCatalog(snapshot)
  const access = evaluateOpenCodeModelAccess({
    selectedModel,
    catalog,
  })

  if (access.launchAllowed) {
    return
  }

  if (access.kind !== 'configured_authless' || !access.requiresExecutionProof) {
    throw new Error(access.reason ?? 'OpenCode selected model provider is not connected')
  }

  if (executionProof) {
    const validateProof = () => validateOpenCodeExecutionProof({
      proof: executionProof,
      selectedModel,
      projectPath: snapshot.projectPath,
      snapshot,
      capabilitySnapshotId: createRuntimeSnapshot(snapshot).capabilitySnapshotId,
    })
    const proofValidation = runtimeDeadline
      ? await runtimeDeadline.runPhase('execution_submit', validateProof)
      : await validateProof()
    if (proofValidation.valid) {
      return
    }
  }

  const executionOutcome = await openCodeExecutionProbe.probeModel({
    selectedModel,
    projectPath: snapshot.projectPath,
    bypassCache: true,
    disposeHostOnRelease: shouldDisposeBridgeProbeHostOnRelease(),
    ...(runtimeDeadline ? { runtimeDeadline } : {}),
  }).catch(error => {
    if (isOpenCodeRuntimeDeadlineError(error)) throw error
    return buildOpenCodeExecutionOutcome(
      selectedModel,
      'unknown',
      error instanceof Error ? error.message : String(error),
    )
  })
  const verifiedAccess = evaluateOpenCodeModelAccess({
    selectedModel,
    catalog,
    executionOutcome,
  })
  if (verifiedAccess.launchAllowed) {
    return
  }

  throw new Error(
    verifiedAccess.reason
      ?? executionOutcome.reason
      ?? 'OpenCode selected model execution is unavailable',
  )
}

async function shouldForceFreshOpenCodeExecutionProbe(
  selectedModel: string,
  snapshot: OpenCodeProvisioningSnapshot,
): Promise<boolean> {
  const parsed = parseOpenCodeProviderScopedModelRef(selectedModel)
  const authPath = snapshot.profile?.managedAuthPath
  if (!parsed || !authPath) return false
  const credential = await readOpenCodeAuthCredential({
    authPath,
    providerId: parsed.providerId,
  }).catch(() => null)
  return credential?.type === 'oauth'
}

function assertOpenCodeSelectedModelReconcilable(
  selectedModel: string,
  snapshot: OpenCodeProvisioningSnapshot,
): void {
  const access = evaluateOpenCodeModelAccess({
    selectedModel,
    catalog: getOpenCodeAccessPolicyCatalog(snapshot),
  })
  if (
    access.launchAllowed
    || (access.kind === 'configured_authless' && access.requiresExecutionProof)
  ) {
    return
  }

  throw new Error(access.reason ?? 'OpenCode selected model provider is not connected')
}

function skippedAppMcpToolProof(): AppMcpToolProof {
  return {
    ok: true,
    observedTools: [],
    missingTools: [],
    diagnostics: [],
    route: null,
    contractConfigIdentity: null,
  }
}

function shouldFastFailAuthlessModelWhenAppMcpUnavailable(selectedModel: string | null): boolean {
  const parsed = parseOpenCodeProviderScopedModelRef(selectedModel)
  return parsed ? isKnownAuthlessOpenCodeProviderId(parsed.providerId) : false
}

function mcpUnavailableReadinessData(input: {
  selectedModel: string | null
  toolProof: AppMcpToolProof
  diagnostics?: string[]
}) {
  const missingMessage = input.toolProof.missingTools.length > 0
    ? `Agent Teams MCP direct server contract is missing required tools: ${input.toolProof.missingTools.join(', ')}`
    : 'Agent Teams MCP direct server contract is unavailable'
  const diagnostics = uniqueSortedStrings([
    ...(input.diagnostics ?? []),
    ...input.toolProof.diagnostics,
  ])
  return {
    state: 'mcp_unavailable',
    launchAllowed: false,
    modelId: input.selectedModel,
    availableModels: [],
    opencodeVersion: null,
    installMethod: 'unknown',
    binaryPath: 'opencode',
    hostHealthy: false,
    appMcpConnected: false,
    requiredToolsPresent: false,
    permissionBridgeReady: true,
    runtimeStoresReady: true,
    supportLevel: null,
    missing: [missingMessage],
    diagnostics,
    evidence: {
      capabilitiesReady: true,
      mcpToolProofRoute: input.toolProof.route,
      observedMcpTools: input.toolProof.observedTools,
      runtimeStoreReadinessReason: 'runtime_store_manifest_valid',
    },
  }
}

function preHostCursorFailureReadinessData(input: {
  selectedModel: string
  binaryPath: string
  executionOutcome: Awaited<ReturnType<typeof openCodeExecutionProbe.probeModel>>
  toolProof: AppMcpToolProof
}) {
  const reason = input.executionOutcome.reason
    ?? 'Cursor selected model execution is unavailable'
  const appMcpProven = input.toolProof.route !== null && input.toolProof.ok
  return {
    state: input.executionOutcome.outcome === 'not_authenticated'
      ? 'not_authenticated'
      : 'model_unavailable',
    launchAllowed: false,
    modelId: input.selectedModel,
    availableModels: [],
    opencodeVersion: null,
    installMethod: 'unknown',
    binaryPath: input.binaryPath,
    hostHealthy: false,
    appMcpConnected: appMcpProven,
    requiredToolsPresent: appMcpProven,
    permissionBridgeReady: true,
    runtimeStoresReady: true,
    supportLevel: null,
    missing: [reason],
    diagnostics: uniqueSortedStrings([
      ...input.executionOutcome.diagnostics,
      ...input.toolProof.diagnostics,
      input.executionOutcome.failureCode === 'execution_timeout'
        ? 'Skipped OpenCode host startup and Agent Teams MCP direct preflight because Cursor native preflight timed out.'
        : 'Skipped OpenCode host startup and Agent Teams MCP direct preflight because Cursor native preflight returned a terminal provider failure.',
    ]),
    evidence: {
      capabilitiesReady: true,
      mcpToolProofRoute: input.toolProof.route,
      observedMcpTools: input.toolProof.observedTools,
      runtimeStoreReadinessReason: 'runtime_store_manifest_valid',
    },
  }
}

/** One rendering of an authority rejection, so every gate reports it the same. */
function describeAuthorityRejection(diagnostic: OpenCodeAuthorityRejection): string {
  return diagnostic.check === 'exception'
    ? ` (${diagnostic.check}:${diagnostic.phase}:${diagnostic.errorClass})`
    : diagnostic.check === 'behavior_match' && diagnostic.fields
      ? ` (${diagnostic.check}:${diagnostic.fields.join(',')})`
    : diagnostic.check === 'selected_config_match'
      ? ` (${diagnostic.check}:${diagnostic.fields.join(',')})`
      : diagnostic.check === 'behavior_match' && diagnostic.comparison
        ? ` (${diagnostic.check}:${JSON.stringify(diagnostic.comparison)})`
        : ` (${diagnostic.check})`
}

function unsupportedExtensionBoundReadinessData(
  selectedModel: string,
  providerId: string,
  // Naming why the managed path was unavailable turns "not supported" into
  // something actionable: staging missing, platform, or a failed probe.
  supportReason = 'unknown',
) {
  const reason =
    `OpenCode model ${selectedModel} uses extension-bound provider ${providerId}, `
    + 'which is not supported by the current Agent Teams launch runtime. Choose another OpenCode model. '
    + `(managed path unavailable: ${supportReason})`
  return {
    state: 'model_unavailable',
    launchAllowed: false,
    modelId: selectedModel,
    availableModels: [],
    opencodeVersion: null,
    installMethod: 'unknown',
    binaryPath: 'opencode',
    hostHealthy: false,
    appMcpConnected: false,
    requiredToolsPresent: false,
    permissionBridgeReady: true,
    runtimeStoresReady: true,
    supportLevel: null,
    missing: [reason],
    diagnostics: [reason],
    evidence: {
      capabilitiesReady: true,
      mcpToolProofRoute: null,
      observedMcpTools: [],
      runtimeStoreReadinessReason: 'runtime_store_manifest_valid',
    },
  }
}

/**
 * Cursor is extension-bound and stays refused unless this build ships verified
 * managed assets: the reviewed plugin artifact the launch depends on. Kiro has no
 * such path. Every gate on the launch route must agree, or a launch passes one
 * check and dies at the next one with a different message.
 */
async function resolveManagedCursorLaunchSupport(
  providerId: string,
): Promise<{ supported: boolean; reason: string }> {
  if (providerId !== 'cursor-acp') return { supported: false, reason: 'provider_has_no_managed_path' }
  return await resolveOpenCodeCursorManagedAssets()
    .then(result => result.available
      ? { supported: true, reason: 'staged' }
      : { supported: false, reason: result.reason })
    .catch(error => ({ supported: false, reason: `asset_probe_failed:${String(error).slice(0, 80)}` }))
}

async function runReadiness(
  envelope: BridgeEnvelope,
  runtimeDeadline: OpenCodeRuntimeDeadline,
) {
  const disposeReadinessHostOnRelease = shouldDisposeBridgeProbeHostOnRelease()
  const projectPath = asString(envelope.body.projectPath) ?? envelope.cwd
  const hasSelectedModel = envelope.body.selectedModel !== undefined
    && envelope.body.selectedModel !== null
  const selectedModel = asString(envelope.body.selectedModel)
  const requireSelectedModel = envelope.body.requireExecutionProbe === true || selectedModel !== null
  const shouldProbeSelectedModel = envelope.body.requireExecutionProbe === true && selectedModel !== null
  const qualifiedSelectedModel = parseOpenCodeProviderScopedModelRef(selectedModel)
  if (hasSelectedModel && !qualifiedSelectedModel) {
    throw new Error('OpenCode readiness requires a provider-qualified selectedModel')
  }
  if (qualifiedSelectedModel
    && (qualifiedSelectedModel.providerId === 'kiro'
      || qualifiedSelectedModel.providerId === 'cursor-acp')) {
    const managedSupport = await resolveManagedCursorLaunchSupport(qualifiedSelectedModel.providerId)
    if (!managedSupport.supported) {
      return {
        snapshot: null,
        data: unsupportedExtensionBoundReadinessData(
          qualifiedSelectedModel.raw,
          qualifiedSelectedModel.providerId,
          managedSupport.reason,
        ),
      }
    }
  }
  const runProvisioningPhase = async (
    phase: 'host_start' | 'post_probe_refresh',
    options: Parameters<typeof openCodeProvisioningProbe.probe>[1],
  ): Promise<OpenCodeProvisioningSnapshot> => {
    const pending: { value: Promise<OpenCodeProvisioningSnapshot> | null } = { value: null }
    try {
      return await runtimeDeadline.runPhase(phase, context => {
        pending.value = openCodeProvisioningProbe.probe(projectPath, {
          ...options,
          phaseContext: context,
        })
        return pending.value
      })
    } catch (error) {
      if (isOpenCodeRuntimeDeadlineError(error) && pending.value) {
        await withTimeout(pending.value.catch(() => undefined), 5_000).catch(() => undefined)
      }
      throw error
    }
  }
  const runDirectToolProof = async (preparedHost?: OpenCodeHostHandle): Promise<AppMcpToolProof> => {
    const pending: { value: Promise<AppMcpToolProof> | null } = { value: null }
    try {
      return await runtimeDeadline.runPhase('mcp_preflight', context => {
        context.throwIfExpired()
        pending.value = proveAppMcpToolsFromLaunchConfig(context, preparedHost)
        return pending.value.then(proof => {
          context.throwIfExpired()
          return proof
        })
      })
    } catch (error) {
      if (isOpenCodeRuntimeDeadlineError(error) && pending.value) {
        await withTimeout(pending.value.catch(() => undefined), 5_000).catch(() => undefined)
      }
      throw error
    }
  }
  if (qualifiedSelectedModel) {
    let retained: Awaited<ReturnType<typeof openCodeProvisioningProbe.probeRetainingHost>> | null = null
    try {
      retained = await runtimeDeadline.runPhase('host_start', context =>
        openCodeProvisioningProbe.probeRetainingHost(projectPath, {
          selectedModel: qualifiedSelectedModel.raw,
          toolApprovalMode: resolveLaunchToolApprovalMode(envelope.body),
          phaseContext: context,
        }))
      if (!retained.snapshot.detected || !retained.snapshot.hostHealthy) {
        return {
          snapshot: retained.snapshot,
          data: readinessData(
            retained.snapshot, qualifiedSelectedModel.raw, undefined,
            skippedAppMcpToolProof(), true,
          ),
        }
      }
      assertOpenCodeLaunchRuntimeAvailable(retained.snapshot)
      if (!retained.host) throw new Error('OpenCode readiness retained host is unavailable')
      const retainedHost = retained.host
      const selectedAccess = evaluateOpenCodeModelAccess({
        selectedModel: qualifiedSelectedModel.raw,
        catalog: getOpenCodeAccessPolicyCatalog(retained.snapshot),
      })
      const selectedProviderCatalogued = retained.snapshot.configProviders?.providers
        ?.some(provider => canonicalizeOpenCodeProviderId(asString(provider.id) ?? '')
          === qualifiedSelectedModel.providerId) === true
      if (selectedProviderCatalogued && (selectedAccess.kind === 'unknown_model'
        || selectedAccess.kind === 'not_authenticated')) {
        const data = readinessData(
          retained.snapshot, qualifiedSelectedModel.raw, undefined,
          skippedAppMcpToolProof(), true,
        )
        data.state = selectedAccess.kind === 'unknown_model'
          ? 'model_unavailable' : 'not_authenticated'
        data.launchAllowed = false
        data.supportLevel = null
        data.missing = [selectedAccess.reason ?? (selectedAccess.kind === 'unknown_model'
          ? 'OpenCode selected model is unavailable'
          : 'OpenCode selected model provider is not connected')]
        return {
          snapshot: retained.snapshot,
          data,
        }
      }
      if (!shouldProbeSelectedModel) {
        const toolProof = await runDirectToolProof(retained.host)
        const data = readinessData(
          retained.snapshot, qualifiedSelectedModel.raw, undefined, toolProof, true,
        )
        if (data.launchAllowed) {
          data.state = 'model_unavailable'
          data.launchAllowed = false
          data.supportLevel = null
          data.missing.push('OpenCode selected model execution proof was not requested')
        }
        return {
          snapshot: retained.snapshot,
          data,
        }
      }
      const initialEvidence = await buildOpenCodeExpectedBehaviorEvidence({
        profile: retained.host.profile,
        fullModelId: qualifiedSelectedModel.raw,
        effectiveConfigFingerprint: retained.host.profile.managedConfigFingerprint,
      })
      const toolProof = await runDirectToolProof(retained.host)
      if (!toolProof.ok) {
        return {
          snapshot: retained.snapshot,
          data: readinessData(
            retained.snapshot, qualifiedSelectedModel.raw, undefined, toolProof, true,
          ),
        }
      }
      let authorityDiagnostic = ''
      const onRejection = (diagnostic: OpenCodeAuthorityRejection) => {
        authorityDiagnostic = describeAuthorityRejection(diagnostic)
      }
      const refreshedBefore = await runtimeDeadline.runPhase('post_probe_refresh', phaseContext => openCodeProvisioningProbe.refreshSelectedProfileAuthority({
        host: retainedHost,
        selectedModel: qualifiedSelectedModel.raw,
        expectedBehaviorFingerprint: initialEvidence.expectedBehaviorFingerprint,
        initialExpectedBehaviorEvidence: initialEvidence,
        contractConfigIdentity: toolProof.contractConfigIdentity,
        onRejection,
        phaseContext,
      }))
      if (!refreshedBefore) {
        throw new Error(`OpenCode selected readiness host/config/auth/project/MCP authority is unavailable${authorityDiagnostic}`)
      }
      let completedOAuthProbe: OpenCodeOAuthNativeProbeOwner | undefined
      // Keep local proof on this retained host. A disposable second probe host
      // races Ollama/llama.cpp locks the same way launch used to.
      const executionOutcome = await openCodeExecutionProbe.probeModelOnHost({
        onOwnedOAuthProbeSuccess: owner => { completedOAuthProbe = owner },
        host: retainedHost,
        selectedModel: qualifiedSelectedModel.raw,
        runtimeDeadline,
        cleanupSuccessfulSession: true,
      })
      const refreshedAfter = await runtimeDeadline.runPhase('post_probe_refresh', phaseContext => openCodeProvisioningProbe.refreshSelectedProfileAuthority({
        host: retainedHost,
        selectedModel: qualifiedSelectedModel.raw,
        completedOAuthProbe: executionOutcome.outcome === 'available'
          && executionOutcome.observedProviderId === qualifiedSelectedModel.providerId
          && executionOutcome.observedModelId === qualifiedSelectedModel.modelId
          ? completedOAuthProbe : undefined,
        expectedBehaviorFingerprint: initialEvidence.expectedBehaviorFingerprint,
        initialExpectedBehaviorEvidence: initialEvidence,
        contractConfigIdentity: toolProof.contractConfigIdentity,
        onRejection,
        phaseContext,
      }))
      if (!refreshedAfter) {
        throw new Error(`OpenCode selected readiness authority changed during execution proof${authorityDiagnostic}`)
      }
      const snapshot = {
        ...retained.snapshot,
        profile: refreshedAfter,
        host: retained.snapshot.host ? inheritNativeRequestOwner({ ...retained.snapshot.host, profile: refreshedAfter }, retained.snapshot.host) : null,
      }
      const observedModelMatches =
        executionOutcome.observedProviderId === qualifiedSelectedModel.providerId
        && executionOutcome.observedModelId === qualifiedSelectedModel.modelId
      if (executionOutcome.outcome === 'available' && !observedModelMatches) {
        executionOutcome.outcome = 'unavailable'
        executionOutcome.reason = 'OpenCode selected readiness observed provider/model was unavailable or mismatched'
        executionOutcome.diagnostics.push(executionOutcome.reason)
        delete executionOutcome.verifiedAt
      }
      const executionProof = executionOutcome.outcome === 'available' && executionOutcome.verifiedAt
        ? await buildOpenCodeExecutionProof({
            selectedModel: qualifiedSelectedModel.raw,
            snapshot,
            capabilitySnapshotId: createRuntimeSnapshot(snapshot).capabilitySnapshotId,
            verifiedAt: executionOutcome.verifiedAt,
          }).catch(error => {
            executionOutcome.diagnostics.push(
              `OpenCode execution proof could not be created: ${strictPublicError(error)}`,
            )
            return undefined
          })
        : undefined
      return {
        snapshot,
        data: readinessData(
          snapshot,
          qualifiedSelectedModel.raw,
          executionOutcome,
          toolProof,
          true,
          executionProof,
          executionProof?.expectedBehaviorEvidence ?? initialEvidence,
        ),
      }
    } finally {
      await retained?.release().catch(() => undefined)
    }
  }
  let earlyCursorExecutionOutcome: Awaited<ReturnType<
    typeof openCodeExecutionProbe.probeModel
  >> | undefined
  const parsedSelectedModel = parseOpenCodeProviderScopedModelRef(selectedModel)
  const openCodeBinaryPath = shouldProbeSelectedModel
    && parsedSelectedModel?.providerId === 'cursor-acp'
    ? await resolveOpenCodeBinaryPath()
    : null
  if (
    shouldProbeSelectedModel
    && selectedModel !== null
    && parsedSelectedModel?.providerId === 'cursor-acp'
    && openCodeBinaryPath
  ) {
    earlyCursorExecutionOutcome = await openCodeExecutionProbe.probeModel({
      selectedModel,
      projectPath,
      disposeHostOnRelease: disposeReadinessHostOnRelease,
      runtimeDeadline,
      cursorNativePreflightBeforeHost: true,
      cursorNativePreflightOnly: true,
    }).catch(error => {
      if (isOpenCodeRuntimeDeadlineError(error)) throw error
      return buildOpenCodeExecutionOutcome(
        selectedModel,
        'unknown',
        error instanceof Error ? error.message : String(error),
      )
    })
    if (
      earlyCursorExecutionOutcome.outcome === 'unavailable'
      || earlyCursorExecutionOutcome.outcome === 'not_authenticated'
      || earlyCursorExecutionOutcome.failureCode === 'execution_timeout'
    ) {
      return {
        snapshot: null,
        data: preHostCursorFailureReadinessData({
          selectedModel,
          binaryPath: openCodeBinaryPath,
          executionOutcome: earlyCursorExecutionOutcome,
          toolProof: skippedAppMcpToolProof(),
        }),
      }
    }
    if (earlyCursorExecutionOutcome.outcome !== 'available') {
      earlyCursorExecutionOutcome = undefined
    }
  }

  let directToolProof: AppMcpToolProof | null = shouldProbeSelectedModel
    ? await runDirectToolProof()
    : null
  if (
    shouldProbeSelectedModel
    && shouldFastFailAuthlessModelWhenAppMcpUnavailable(selectedModel)
  ) {
    if (directToolProof && !directToolProof.ok) {
      return {
        snapshot: null,
        data: mcpUnavailableReadinessData({
          selectedModel,
          toolProof: directToolProof,
          diagnostics: [
            'Skipped OpenCode host startup and model verification because Agent Teams MCP direct preflight failed.',
          ],
        }),
      }
    }
  }

  const modelSnapshot = await runProvisioningPhase('host_start', {
    disposeHostOnRelease: disposeReadinessHostOnRelease,
    ensureAppMcp: !shouldProbeSelectedModel,
    bypassCache: shouldProbeSelectedModel,
  })
  let snapshot = modelSnapshot
  let executionModel: string | null = null
  let executionOutcomePromise: Promise<Awaited<ReturnType<typeof openCodeExecutionProbe.probeModel>> | undefined> =
    Promise.resolve(undefined)

  // A failed host/config probe cannot authoritatively say whether a selected
  // model exists. Preserve the provider-level transport failure so callers can
  // retry it instead of misclassifying an empty timeout snapshot as a terminal
  // `model_unavailable` result.
  if (!modelSnapshot.detected || !modelSnapshot.hostHealthy) {
    return {
      snapshot: modelSnapshot,
      data: readinessData(
        modelSnapshot,
        selectedModel,
        undefined,
        skippedAppMcpToolProof(),
        requireSelectedModel,
      ),
    }
  }

  if (selectedModel) {
    try {
      executionModel = resolveOpenCodeProviderScopedModel(selectedModel, snapshot)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const executionOutcome = buildOpenCodeExecutionOutcome(selectedModel, 'unavailable', reason)
      const fallbackReadiness = readinessData(
        modelSnapshot,
        selectedModel,
        executionOutcome,
        skippedAppMcpToolProof(),
        requireSelectedModel,
      )
      return {
        snapshot,
        data: {
          ...fallbackReadiness,
          state: 'model_unavailable',
          launchAllowed: false,
          missing: [reason],
          diagnostics: uniqueSortedStrings([
            ...modelSnapshot.diagnostics,
            ...executionOutcome.diagnostics,
            reason,
          ]),
        },
      }
    }
  }

  if (executionModel && envelope.body.requireExecutionProbe !== true) {
    const selectedModelAccess = evaluateOpenCodeModelAccess({
      selectedModel: executionModel,
      catalog: getOpenCodeAccessPolicyCatalog(snapshot),
    })
    if (
      !selectedModelAccess.launchAllowed &&
      (
        selectedModelAccess.kind === 'not_authenticated' ||
        selectedModelAccess.kind === 'configured_authless'
      )
    ) {
      return {
        snapshot,
        data: readinessData(
          snapshot,
          executionModel,
          undefined,
          skippedAppMcpToolProof(),
          requireSelectedModel,
        ),
      }
    }
  }

  if (envelope.body.requireExecutionProbe === true && executionModel) {
    directToolProof ??= await runDirectToolProof()
    const selectedModelAccess = evaluateOpenCodeModelAccess({
      selectedModel: executionModel,
      catalog: getOpenCodeAccessPolicyCatalog(snapshot),
    })
    if (
      selectedModelAccess.kind === 'configured_authless'
      && selectedModelAccess.requiresExecutionProof
      && modelSnapshot.host
    ) {
      if (!directToolProof.ok) {
        const executionOutcome = buildOpenCodeExecutionOutcome(
          executionModel,
          'unknown',
          'Skipped model verification because Agent Teams MCP tools are unavailable',
        )
        return {
          snapshot: modelSnapshot,
          data: readinessData(
            modelSnapshot,
            executionModel,
            executionOutcome,
            directToolProof,
            requireSelectedModel,
          ),
        }
      }
    }

    const bypassCache = await shouldForceFreshOpenCodeExecutionProbe(
      executionModel,
      modelSnapshot,
    )
    const executionOutcome = earlyCursorExecutionOutcome
      ?? await openCodeExecutionProbe.probeModel({
        selectedModel: executionModel,
        projectPath: modelSnapshot.projectPath,
        // OAuth credentials can rotate or expire independently, so they always
        // receive a fresh execution request. API-key and authless local models
        // may reuse the exact short-lived execution result.
        bypassCache,
        disposeHostOnRelease: disposeReadinessHostOnRelease,
        runtimeDeadline,
      }).catch(error => {
        if (isOpenCodeRuntimeDeadlineError(error)) throw error
        return buildOpenCodeExecutionOutcome(
          executionModel,
          'unknown',
          error instanceof Error ? error.message : String(error),
        )
      })
    executionOutcomePromise = Promise.resolve(executionOutcome)
    if (executionOutcome.outcome === 'unavailable') {
      const terminalReadiness = readinessData(
        modelSnapshot,
        executionModel,
        executionOutcome,
        directToolProof,
        requireSelectedModel,
      )
      return {
        snapshot: modelSnapshot,
        data: {
          ...terminalReadiness,
          state: 'model_unavailable',
          launchAllowed: false,
          missing: [
            executionOutcome.reason ?? 'OpenCode selected model execution is unavailable',
          ],
        },
      }
    }
    snapshot = await runProvisioningPhase('post_probe_refresh', {
      disposeHostOnRelease: disposeReadinessHostOnRelease,
      ensureAppMcp: true,
      bypassCache: true,
    })
  }
  directToolProof ??= await runDirectToolProof()
  const executionOutcome = await executionOutcomePromise
  let executionProof: OpenCodeExecutionProof | undefined
  if (executionOutcome?.outcome === 'available' && executionOutcome.verifiedAt) {
    executionProof = await buildOpenCodeExecutionProof({
      selectedModel: executionModel ?? selectedModel ?? executionOutcome.modelId,
      snapshot,
      capabilitySnapshotId: createRuntimeSnapshot(snapshot).capabilitySnapshotId,
      verifiedAt: executionOutcome.verifiedAt,
    }).catch(error => {
      executionOutcome.diagnostics.push(
        `OpenCode execution proof could not be created: ${error instanceof Error ? error.message : String(error)}`,
      )
      return undefined
    })
  }

  return {
    snapshot,
    data: readinessData(
      snapshot,
      executionModel ?? selectedModel,
      executionOutcome,
      directToolProof,
      requireSelectedModel,
      executionProof,
    ),
  }
}

async function runCursorAgentReap(envelope: BridgeEnvelope) {
  return { snapshot: null, data: await openCodeHostManager.reapUnleasedCursorAgentTrees(envelope.body) }
}

async function runCleanupHosts(envelope: BridgeEnvelope) {
  const startup = envelope.command === 'opencode.cleanupStartupHosts'
  if (startup && process.platform !== 'win32') throw new Error('Startup host cleanup is Windows-only')
  const startupBudget = startup ? new OpenCodeStartupCleanupBudget(envelope.body.deadlineUnixMs) : undefined
  const mode = asString(envelope.body.mode) === 'force' ? 'force' : 'stale'
  const staleAgeMs = typeof envelope.body.staleAgeMs === 'number'
    ? envelope.body.staleAgeMs
    : null
  const leaseStaleAgeMs = typeof envelope.body.leaseStaleAgeMs === 'number'
    ? envelope.body.leaseStaleAgeMs
    : null
  const preflightLeaseStaleAgeMs = typeof envelope.body.preflightLeaseStaleAgeMs === 'number'
    ? envelope.body.preflightLeaseStaleAgeMs
    : null
  const result = await openCodeHostManager.reconcilePersistentHosts({
    mode,
    reason: asString(envelope.body.reason) ?? 'manual',
    projectPath: asString(envelope.body.projectPath),
    staleAgeMs,
    leaseStaleAgeMs,
    preflightLeaseStaleAgeMs,
    ...(startupBudget ? { startupBudget } : {}),
  })
  if (startup) {
    // Observe the original operation only. Reconciliation must not be rerun:
    // its source identity, lease checks and failed-tree coverage still apply.
    await drainStartupTaskkills()
    if (result.startupCleanup) {
      result.startupCleanup.completion = pendingStartupTaskkillPids().length > 0 ? 'unknown' : 'drained'
    }
  }
  return {
    snapshot: null,
    data: result,
  }
}

function isAppMcpConnected(snapshot: OpenCodeProvisioningSnapshot): boolean {
  return snapshot.appMcp?.connected === true ||
    snapshot.appMcp?.status === 'present' ||
    snapshot.appMcp?.status === 'attached'
}

function assertOpenCodeLaunchRuntimeAvailable(
  snapshot: OpenCodeProvisioningSnapshot,
): void {
  if (!snapshot.detected) {
    throw new Error('OpenCode CLI not detected')
  }
  if (!snapshot.hostHealthy) {
    throw new Error(snapshot.probeError ?? 'OpenCode host is not healthy')
  }
}

async function assertOpenCodeLaunchMcpReady(
  snapshot: OpenCodeProvisioningSnapshot,
  runtimeDeadline: OpenCodeRuntimeDeadline,
): Promise<void> {
  const toolProof = await runtimeDeadline.runPhase(
    'mcp_preflight',
    context => proveAppMcpTools(snapshot, context),
  )
  if (!isAppMcpConnected(snapshot) || !toolProof.ok) {
    throw new Error(
      toolProof.missingTools.length > 0
        ? `Agent Teams MCP direct server contract is missing required tools: ${toolProof.missingTools.join(', ')}`
        : 'Agent Teams MCP direct server contract is unavailable',
    )
  }
}

/**
 * Release a failed bootstrap while retaining its strict session identity.
 * The same run can safely resume bootstrap from that known remote session. Once
 * its materialization owner is released, a different strict run may atomically
 * replace the stale record instead. Delivery must never bypass strict bootstrap.
 */
async function cleanupFailedLaunchSession(
  record: OpenCodeSessionRecord,
  ownerToken?: MaterializationOwnerToken,
): Promise<TeamDiagnostic[]> {
  const diagnostics: TeamDiagnostic[] = []
  let owned = false
  try {
    owned = Boolean(await openCodeSessionStore.markStaleIfSession(record, 'launch_failed', ownerToken))
  } catch (error) {
    diagnostics.push(teamDiagnostic(
      'opencode_launch_failed_session_mark_stale_failed',
      `${record.memberName}: ${error instanceof Error ? error.message : String(error)}`,
      'warning',
    ))
  }

  if (!owned) return diagnostics
  try {
    await openCodeSessionBridge.releaseSession(record)
  } catch (error) {
    diagnostics.push(teamDiagnostic(
      'opencode_launch_failed_session_release_failed',
      `${record.memberName}: ${error instanceof Error ? error.message : String(error)}`,
      'warning',
    ))
  }

  // Deliberately no delete: strict launch retry owns recovery. sendMessage does
  // not have the proof or bootstrap input required to recreate this session.
  return diagnostics
}

async function markStaleAndReleaseSession(
  record: OpenCodeSessionRecord,
  staleReason: string,
  diagnosticPrefix: string,
): Promise<TeamDiagnostic[]> {
  const diagnostics: TeamDiagnostic[] = []
  if (!record.laneId) throw new Error('OpenCode stale session lane authority is unavailable')
  try {
    const updated = await openCodeSessionStore.markStale(
      record.teamId,
      record.laneId,
      record.memberName,
      staleReason,
      record,
    )
    if (!updated) return diagnostics
  } catch (error) {
    diagnostics.push(teamDiagnostic(
      `${diagnosticPrefix}_mark_stale_failed`,
      `${record.memberName}: ${error instanceof Error ? error.message : String(error)}`,
      'warning',
    ))
    return diagnostics
  }

  try {
    await openCodeSessionBridge.releaseSession(record)
  } catch (error) {
    diagnostics.push(teamDiagnostic(
      `${diagnosticPrefix}_release_failed`,
      `${record.memberName}: ${error instanceof Error ? error.message : String(error)}`,
      'warning',
    ))
  }
  return diagnostics
}

function strictPublicError(error: unknown): string {
  const message = (error instanceof Error ? error.message : String(error))
    .replace(
      /("(?:api[_-]?key|access[_-]?token|refresh[_-]?token|token|authorization|passwords?|credentials?|client[_-]?secret|secret)"\s*:\s*)"(?:\\.|[^"\\])*"/gi,
      '$1"[redacted]"',
    )
    .replace(/\bBearer\s+[^\s"',;}\]]+/gi, 'Bearer [redacted]')
    .replace(
      /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|token|authorization|passwords?|credentials?|client[_-]?secret|secret)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[redacted]',
    )
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
  return (message || 'OpenCode strict launch failed').slice(0, 512)
}

function strictLaunchProjection(
  record: OpenCodeSessionRecord,
  member: { name: string; fingerprint: string },
  teamId: string,
  runId: string,
  laneId: string,
  fallbackRuntimePid?: number,
): LaunchMemberDraft {
  const bootstrap = record.appManagedBootstrap
  if (!bootstrap) {
    throw new Error('OpenCode strict launch committed projection is missing bootstrap evidence')
  }
  return {
    sessionId: record.opencodeSessionId,
    launchState: 'created',
    bootstrapEvidenceSource: 'app_managed_bootstrap',
    bootstrapMode: 'app_managed_context',
    appManagedBootstrapCandidate: {
      schemaVersion: 1,
      source: 'app_managed_bootstrap',
      teamName: teamId,
      memberName: member.name,
      runId,
      laneId,
      runtimeSessionId: record.opencodeSessionId,
      messageID: bootstrap.messageID,
      contextHash: bootstrap.contextHash,
      briefingHash: member.fingerprint,
      injectionVerifiedAt: bootstrap.injectionVerifiedAt,
      candidateAt: record.updatedAt,
      model: record.selectedModel,
      agent: bootstrap.agent,
    },
    ...((typeof record.runtimePid === 'number' && record.runtimePid > 0)
      || (typeof fallbackRuntimePid === 'number' && fallbackRuntimePid > 0)
      ? { runtimePid: record.runtimePid ?? fallbackRuntimePid }
      : {}),
    evidence: [{
      kind: 'app_managed_bootstrap_context_injected',
      observedAt: bootstrap.injectionVerifiedAt,
    }],
    diagnostics: ['OpenCode app-managed bootstrap context was injected and verified.'],
  }
}

async function runLaunch(
  envelope: BridgeEnvelope,
  runtimeDeadline: OpenCodeRuntimeDeadline,
  externalSignal?: AbortSignal,
) {
  const body = envelope.body
  const runId = asString(body.runId)
  const laneId = asString(body.laneId)
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const selectedModel = asString(body.selectedModel)
  const membersRaw = Array.isArray(body.members) ? body.members : []
  if (!runId || !laneId || !teamId || !selectedModel || membersRaw.length === 0) {
    throw new Error('opencode.launchTeam requires runId, laneId, teamId/teamName, selectedModel and members')
  }
  assertUniqueOpenCodeMemberNames(membersRaw, 'opencode.launchTeam members')
  const preconditions = parseOpenCodeBridgePreconditions(body.preconditions)
  const expectedBehaviorFingerprint = requireOpenCodeExpectedBehaviorFingerprint(preconditions)
  if (preconditions?.laneId && preconditions.laneId !== laneId) {
    throw new Error('OpenCode bridge expected laneId precondition does not match command laneId')
  }
  if (preconditions?.expectedRunId && preconditions.expectedRunId !== runId) {
    throw new Error('OpenCode bridge expectedRunId precondition does not match command runId')
  }
  if (!preconditions?.commandLeaseId) {
    throw new Error('OpenCode strict launch requires full preconditions and commandLeaseId')
  }
  const selectedModelRef = parseOpenCodeProviderScopedModelRef(selectedModel)
  if (!selectedModelRef) {
    throw new Error('OpenCode strict launch requires a provider-qualified selectedModel')
  }
  if ((selectedModelRef.providerId === 'kiro' || selectedModelRef.providerId === 'cursor-acp')
    && !(await resolveManagedCursorLaunchSupport(selectedModelRef.providerId)).supported) {
    throw new Error(
      `OpenCode launch_runtime does not support extension-bound provider ${selectedModelRef.providerId}`,
    )
  }
  const apiSelectedModel = selectedModelRef.raw
  const toolApprovalMode = resolveLaunchToolApprovalMode(body)
  const deadlineAt = Date.now() + runtimeDeadline.remainingMs()
  const cleanupReserveMs = Math.min(
    5_000,
    Math.max(250, Math.floor(runtimeDeadline.remainingMs() / 10)),
  )
  const workDeadlineAt = deadlineAt - cleanupReserveMs
  const probeStartedAt = Date.now()
  let pendingProbe: ReturnType<typeof openCodeProvisioningProbe.probeRetainingHost> | null = null
  let retainedProbe: Awaited<ReturnType<typeof openCodeProvisioningProbe.probeRetainingHost>>
  const launchSignal = externalSignal
    ? AbortSignal.any([runtimeDeadline.signal, externalSignal])
    : runtimeDeadline.signal
  const provisioningController = new AbortController()
  const provisioningSignal = AbortSignal.any([launchSignal, provisioningController.signal])
  let provisioningStage: OpenCodeProvisioningStage = 'project_path'
  let provisioningStageEnteredAt = performance.now()
  const reportProvisioningStage = (stage: OpenCodeProvisioningStage): void => {
    if (provisioningSignal.aborted || Date.now() >= workDeadlineAt) return
    provisioningStage = stage
    provisioningStageEnteredAt = performance.now()
  }
  const provisioningDeadlineError = () => new Error(
    `OpenCode strict launch provisioning deadline expired (stage=${provisioningStage}, stageElapsedMs=${Math.max(0, Math.round(performance.now() - provisioningStageEnteredAt))})`,
  )
  const provisioningTimer = setTimeout(() => provisioningController.abort(
    provisioningDeadlineError(),
  ), Math.max(0, workDeadlineAt - Date.now()))
  provisioningTimer.unref?.()
  try {
    const phaseContext: OpenCodePhaseContext = {
      phase: 'host_start',
      signal: provisioningSignal,
      reportProvisioningStage,
      remainingMs: () => Math.max(0, workDeadlineAt - Date.now()),
      throwIfExpired: () => {
        if (provisioningSignal.aborted) throwOpenCodeAbortReason(provisioningSignal)
        if (Date.now() >= workDeadlineAt) throw provisioningDeadlineError()
      },
    }
    phaseContext.throwIfExpired()
    const launchProjectPath = await canonicalizeOpenCodeProjectPath(asString(body.projectPath) ?? envelope.cwd)
    reportProvisioningStage('session_store')
    const oldRecords = (await openCodeSessionStore.list()).filter(record =>
      record.teamId === teamId && (record.laneId ?? 'primary') === laneId
      && record.profileScope?.purpose === 'launch_runtime'
      && record.runId && record.runId !== runId && !isOpenCodeSessionStopped(record))
    for (const record of oldRecords) {
      reportProvisioningStage('session_recovery')
      if (await canonicalizeOpenCodeProjectPath(record.projectPath) !== launchProjectPath) {
        throw new Error('OpenCode dead runtime recovery project authority mismatch')
      }
      // Recovery needs the old active session and its exact birth/run/lease proof.
      // Finish outside the host fence: offline recovery acquires that same fence.
      await raceOpenCodeAbortSignal(
        openCodeProfileManager.finishOwnedOAuthBeforeSessionRelease(record), provisioningSignal,
      )
      phaseContext.throwIfExpired()
      await openCodeHostManager.withConfirmedAbsentHostAuthority(record, async () => {
        const retired = await openCodeSessionStore.retireAbsentRuntimeIfSession(record, runId, provisioningSignal)
        if (!retired) throw new Error('OpenCode dead runtime recovery session authority changed or is owned')
        return retired
      }, provisioningSignal)
    }
    phaseContext.throwIfExpired()
    reportProvisioningStage('probe')
    pendingProbe = openCodeProvisioningProbe.probeRetainingHost(
      asString(body.projectPath) ?? envelope.cwd,
      { toolApprovalMode, phaseContext, selectedModel: apiSelectedModel,
        leaseId: preconditions.commandLeaseId },
    )
    retainedProbe = await raceOpenCodeAbortSignal(pendingProbe, provisioningSignal)
  } catch (error) {
    provisioningController.abort(error)
    if (pendingProbe) {
      const cleanup = pendingProbe.then(async probe => {
        // An abort-ignoring provisioner still transfers this exact caller-owned
        // lease when it eventually resolves. Release it on a fresh bounded
        // cleanup budget even when the command's absolute deadline is exhausted.
        await withTimeout(probe.release(), cleanupReserveMs)
      }).catch(() => undefined)
      void cleanup
    }
    throw error
  } finally {
    clearTimeout(provisioningTimer)
  }
  const provisioningProbeMs = elapsedMs(probeStartedAt)
  const snapshot = retainedProbe.snapshot
  const host = retainedProbe.host
  let attemptOwnsRetainedProbe = true
  const releaseAttemptOwnedProbe = async () => {
    if (!attemptOwnsRetainedProbe) return
    attemptOwnsRetainedProbe = false
    await retainedProbe.release()
  }

  const diagnostics: TeamDiagnostic[] = []
  let commandEvidence: ReturnType<typeof validateOpenCodeBridgeStateChangingPreconditions>
  try {
    assertOpenCodeLaunchRuntimeAvailable(snapshot)
    if (!host || !snapshot.host || snapshot.host.hostKey !== host.hostKey) {
      throw new Error('OpenCode strict launch retained host is unavailable')
    }
    commandEvidence = validateOpenCodeBridgeStateChangingPreconditions({
      body,
      runtime: createRuntimePreconditionSnapshot(snapshot),
      allowCapabilitySnapshotRecovery: true,
    })
    const initialExpectedBehaviorEvidence = await buildOpenCodeExpectedBehaviorEvidence({
      profile: host.profile,
      fullModelId: apiSelectedModel,
      effectiveConfigFingerprint: host.resolvedConfigFingerprint,
    }).catch(() => null)
    if (initialExpectedBehaviorEvidence?.expectedBehaviorFingerprint
      !== expectedBehaviorFingerprint) {
      throw new Error('OpenCode strict launch behavior precondition mismatch')
    }
  } catch (error) {
    await releaseAttemptOwnedProbe().catch(() => undefined)
    throw error
  }
  if (commandEvidence.capabilitySnapshotRecovery) {
    diagnostics.push(teamDiagnostic(
      'opencode_capability_snapshot_recovery',
      'Accepted a fresh OpenCode capability snapshot for the explicit recovery attempt.',
      'warning',
    ))
  }
  const memberInputs = new Map<string, {
    name: string
    prompt: string
    selectedVariant?: string
    fingerprint: string
  }>()
  const strictMembers: StrictMember[] = []
  for (const item of membersRaw) {
    const member = asRecord(item)!
    const name = asString(member.name)!
    const prompt = asString(member.prompt)
      ?? `Join OpenCode team ${teamId} as ${name}. Wait for app MCP task delivery.`
    const selectedVariant = asString(member.effort) ?? asString(body.effort) ?? undefined
    const fingerprint = hashStable({
      purpose: 'opencode-app-managed-bootstrap-briefing-v1',
      teamName: teamId,
      memberName: name,
      runId,
      laneId,
      prompt,
    })
    memberInputs.set(name, { name, prompt, selectedVariant, fingerprint })
    strictMembers.push({ memberId: name, memberFingerprint: fingerprint })
  }

  const resources = new Map<string, { record: OpenCodeSessionRecord; ownerToken: MaterializationOwnerToken }>()
  const pendingAttemptReconciliations = new Set<Promise<unknown>>()
  const trackAttemptReconciliation = <T>(operation: Promise<T>): Promise<T> => {
    pendingAttemptReconciliations.add(operation)
    void operation.then(
      () => pendingAttemptReconciliations.delete(operation),
      () => pendingAttemptReconciliations.delete(operation),
    )
    return operation
  }
  const drainAttemptReconciliations = async (): Promise<void> => {
    while (pendingAttemptReconciliations.size > 0) {
      await Promise.allSettled([...pendingAttemptReconciliations])
    }
  }
  const workContext = { snapshot, host, memberInputs, expectedBehaviorFingerprint }
  const trackAttemptMaterialization = (
    operation: StrictLaunchPorts<typeof workContext, typeof workContext, LaunchMemberDraft>['materialize'],
  ): typeof operation => (...args) => trackAttemptReconciliation(operation(...args))
  const strictSessionCompatibility = (
    sessionId: string,
    input: NonNullable<ReturnType<typeof memberInputs.get>>,
  ) => {
    const contextText = buildOpenCodeAppManagedBootstrapContextText({
      teamName: teamId,
      memberName: input.name,
      runId,
      laneId,
      runtimeSessionId: sessionId,
      prompt: input.prompt,
    })
    const contextHash = hashText(contextText)
    return {
      teamId,
      runId,
      laneId,
      memberName: input.name,
      selectedModel: apiSelectedModel,
      selectedVariant: input.selectedVariant,
      host,
      toolApprovalMode,
      expectedBehaviorFingerprint,
      bootstrap: {
        messageID: buildOpenCodeAppManagedBootstrapMessageID({
          teamName: teamId,
          memberName: input.name,
          runId,
          laneId,
          runtimeSessionId: sessionId,
          contextHash,
        }),
        contextHash,
        briefingHash: input.fingerprint,
        agent: OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT,
      },
    }
  }
  let requiredMcpContractConfigIdentity: string | null = null
  // Bootstrap reported only "behavior changed", which is the one thing every
  // rejection has in common and the one thing that cannot be acted on.
  let lastAuthorityRejection = ''
  const matchesCurrentExpectedBehavior = async (signal: AbortSignal): Promise<boolean> => {
    return (await openCodeProvisioningProbe.refreshSelectedProfileAuthority({
      host,
      selectedModel: apiSelectedModel,
      expectedBehaviorFingerprint,
      contractConfigIdentity: requiredMcpContractConfigIdentity,
      onRejection: diagnostic => { lastAuthorityRejection = describeAuthorityRejection(diagnostic) },
      phaseContext: {
        phase: 'post_probe_refresh',
        signal,
        remainingMs: () => Math.max(0, workDeadlineAt - Date.now()),
        throwIfExpired: () => {
          if (signal.aborted) throwOpenCodeAbortReason(signal)
          if (Date.now() >= workDeadlineAt) {
            throw new Error('OpenCode strict launch authority refresh deadline expired')
          }
        },
      },
    })) !== null
  }
  const ports: StrictLaunchPorts<typeof workContext, typeof workContext, LaunchMemberDraft> = {
    snapshotProjection: projection => structuredClone(projection),
    acquireHost: async (_context, _identity, lease, signal) => {
      // The coordinator has set leaseUsed before invoking this port, so its
      // finally block exclusively owns release from this point forward.
      attemptOwnsRetainedProbe = false
      if (signal.aborted) throwOpenCodeAbortReason(signal)
      if (lease.expectedHostId !== host.hostKey) {
        return { kind: 'failure', error: 'retained host identity mismatch' }
      }
      return { kind: 'ok', value: { hostId: host.hostKey } }
    },
    requestProof: async (_context, strictHost, request, signal) => {
      if (strictHost.hostId !== host.hostKey || signal.aborted) {
        if (signal.aborted) throwOpenCodeAbortReason(signal)
        return { kind: 'failure', error: 'retained host identity mismatch' }
      }
      if (!await matchesCurrentExpectedBehavior(signal)) {
        return {
          kind: 'failure',
          error: `OpenCode strict launch behavior changed before proof${lastAuthorityRejection}`,
        }
      }
      const remainingMs = () => Math.max(0, deadlineAt - Date.now() - cleanupReserveMs)
      const phaseContext = (phase: OpenCodePhaseContext['phase']): OpenCodePhaseContext => ({
        phase,
        signal,
        remainingMs,
        throwIfExpired: () => {
          if (signal.aborted) throwOpenCodeAbortReason(signal)
          if (remainingMs() <= 0) throw new Error('OpenCode strict launch proof deadline expired')
        },
      })
      const launchConfig = getRetainedAppMcpLaunchConfig(host)
      const appMcpProof = await listAppMcpToolsFromResolvedLaunchConfig(
        launchConfig,
        phaseContext('mcp_preflight'),
        host.profile.env,
      ).then(tools => matchAppMcpTools(tools, 'direct-contract:mcp/tools/list'))
      appMcpProof.contractConfigIdentity = hashStable(launchConfig.config)
      requiredMcpContractConfigIdentity = appMcpProof.contractConfigIdentity
      if (!isAppMcpConnected(snapshot)
        || !appMcpProof.ok || !await matchesCurrentExpectedBehavior(signal)) {
        return { kind: 'failure', error: 'Agent Teams MCP retained connection/contract proof is unavailable' }
      }
      const expectedOutput = `STRICT_LAUNCH_${request.nonce}`
      const requireExactOutput = requiresExactOpenCodeLaunchOutput(
        apiSelectedModel,
        getOpenCodeAccessPolicyCatalog(snapshot),
      )
      const runtimeDeadline: Pick<OpenCodeRuntimeDeadline, 'signal' | 'remainingMs' | 'throwIfExpired' | 'runPhase'> = {
        signal,
        remainingMs,
        throwIfExpired: (phase = 'host_start') => phaseContext(phase).throwIfExpired(),
        runPhase: (phase, operation) => operation(phaseContext(phase)),
      }
      // Local models still accept inexact output, but proof stays on this
      // retained lane host. A disposable second host races Ollama/llama.cpp
      // locks and can leave the teammate pid dead after a "successful" launch.
      // Use the cheap PONG prompt locally; the STRICT token is for cloud/exact.
      const executionOutcome = await openCodeExecutionProbe.probeModelOnHost({
        host,
        selectedModel: apiSelectedModel,
        ...(requireExactOutput
          ? {
              prompt: `Output only this exact token: ${expectedOutput}`,
              expectedOutput,
              requireExactOutput: true,
            }
          : { requireExactOutput: false }),
        cleanupSuccessfulSession: true,
        runtimeDeadline,
      })
      if (executionOutcome.outcome !== 'available') {
        return {
          kind: executionOutcome.outcome === 'unknown' ? 'unknown' : 'failure',
          error: executionOutcome.reason
            ?? (requireExactOutput
              ? 'OpenCode exact-model execution proof failed'
              : 'OpenCode local-model execution proof failed'),
        }
      }
      if (
        executionOutcome.providerId !== 'opencode'
        || executionOutcome.modelId !== apiSelectedModel
        || executionOutcome.observedProviderId !== selectedModelRef.providerId
        || executionOutcome.observedModelId !== selectedModelRef.modelId
        || !openCodeLaunchProofOutputMatches(
          executionOutcome.latestAssistantText,
          executionOutcome.latestAssistantPreview,
          expectedOutput,
          requireExactOutput,
        )
      ) {
        return {
          kind: 'failure',
          error: requireExactOutput
            ? 'OpenCode exact-model execution proof was mismatched'
            : 'OpenCode local-model execution proof was mismatched',
        }
      }
      // The exact-model probe can take long enough for config or credentials to
      // rotate. Seal the proof only after a final fresh read on this retained host.
      if (!await matchesCurrentExpectedBehavior(signal)) {
        return { kind: 'failure', error: 'OpenCode strict launch behavior changed during proof' }
      }
      return {
        kind: 'ok',
        value: {
          attemptId: request.attemptId,
          generation: request.generation,
          nonce: request.nonce,
          hostId: host.hostKey,
          providerId: request.providerId,
          modelId: apiSelectedModel,
          behaviorFingerprint: expectedBehaviorFingerprint,
          mcpTools: [...request.mcpTools],
        },
      }
    },
    findCommitted: async (_context, member, signal) => {
      if (signal.aborted) throwOpenCodeAbortReason(signal)
      if (!await matchesCurrentExpectedBehavior(signal)) {
        return { kind: 'failure', error: 'OpenCode strict launch behavior changed before reuse' }
      }
      const input = memberInputs.get(member.memberId)!
      const materializationIdentity = { teamId, laneId, memberName: input.name }
      let observation = await openCodeSessionStore.observeMaterialization(
        materializationIdentity, signal,
      )
      if (!observation) return { kind: 'ok', value: null }
      const record = observation.record
      if (
        !isOpenCodeStrictSessionCompatible(
          record,
          strictSessionCompatibility(record.opencodeSessionId, input),
        )
      ) return { kind: 'ok', value: null }
      if (observation.ownerToken) {
        await openCodeSessionStore.releaseInactiveMaterializationOwner(
          record, observation.ownerToken, signal,
        )
        // Whether the CAS succeeded or lost, re-observe authoritative state.
        observation = await openCodeSessionStore.observeMaterialization(
          materializationIdentity, signal,
        )
        if (observation?.ownerToken) {
          return {
            kind: 'failure',
            error: 'OpenCode compatible committed session is owned by an active launch attempt',
          }
        }
        if (!observation || !isOpenCodeStrictSessionCompatible(
          observation.record,
          strictSessionCompatibility(observation.record.opencodeSessionId, input),
        )) return { kind: 'ok', value: null }
      }
      const committedRecord = observation.record
      return {
        kind: 'ok',
        value: {
          memberId: input.name,
          memberFingerprint: input.fingerprint,
          behaviorFingerprint: expectedBehaviorFingerprint,
          projection: strictLaunchProjection(committedRecord, input, teamId, runId, laneId, host.pid),
        },
      }
    },
    projectCommitted: async () => ({ kind: 'ok', value: undefined }),
    materialize: trackAttemptMaterialization(async (_context, strictHost, member, identity, signal) => {
      const input = memberInputs.get(member.memberId)!
      if (strictHost.hostId !== host.hostKey) {
        return { kind: 'failure', error: 'materialization host identity mismatch' }
      }
      if (!await matchesCurrentExpectedBehavior(signal)) {
        return {
          kind: 'failure',
          error: 'OpenCode strict launch behavior changed before materialization',
        }
      }
      let record: OpenCodeSessionRecord | null = null
      try {
        const materialized = await openCodeSessionBridge.materializeSessionOnHost({
          teamId,
          laneId,
          memberName: input.name,
          selectedModel: apiSelectedModel,
          selectedVariant: input.selectedVariant,
          title: `${teamId} - ${input.name}`,
          runId,
          attemptId: identity.attemptId,
          host,
          signal,
          remainingMs: () => Math.max(0, deadlineAt - Date.now() - cleanupReserveMs),
          toolApprovalMode,
          expectedBehaviorFingerprint,
          ...(apiSelectedModel.startsWith('cursor-acp/') ? { stopAuthority: {
            runtime: { ...createRuntimeSnapshot(snapshot),
              capabilitySnapshotId: createRuntimeSnapshot(snapshot).capabilitySnapshotId! },
            expectedBehaviorFingerprint,
          } } : {}),
          expectedBootstrapForSession: sessionId =>
            strictSessionCompatibility(sessionId, input).bootstrap,
        })
        record = materialized.record
        if (!materialized.created && !materialized.resumeBootstrap) {
          return {
            kind: 'unknown',
            error: 'OpenCode compatible committed session appeared during materialization',
          }
        }
        if (!materialized.ownerToken) {
          throw new Error('OpenCode materialization owner token is missing')
        }
        resources.set(record.opencodeSessionId, { record, ownerToken: materialized.ownerToken })
        const ownedUncommittedResources = {
          resources: [{
            ...identity,
            resourceId: record.opencodeSessionId,
            committed: false as const,
          }],
        }
        const sessionMcp = await openCodeSessionBridge.ensureSessionAppMcpReady(record, {
          attachIfMissing: false,
          host,
          signal,
          remainingMs: () => Math.max(0, deadlineAt - Date.now() - cleanupReserveMs),
        })
        if (!sessionMcp.ok) {
          return {
            kind: 'failure',
            error: 'OpenCode app MCP is unavailable on the retained member host',
            ...ownedUncommittedResources,
          }
        }
        if (!await matchesCurrentExpectedBehavior(signal)) {
          return {
            kind: 'failure',
            error: 'OpenCode strict launch behavior changed before bootstrap',
            ...ownedUncommittedResources,
          }
        }
        const contextText = buildOpenCodeAppManagedBootstrapContextText({
          teamName: teamId,
          memberName: input.name,
          runId,
          laneId,
          runtimeSessionId: record.opencodeSessionId,
          prompt: input.prompt,
        })
        const contextHash = hashText(contextText)
        const messageID = buildOpenCodeAppManagedBootstrapMessageID({
          teamName: teamId,
          memberName: input.name,
          runId,
          laneId,
          runtimeSessionId: record.opencodeSessionId,
          contextHash,
        })
        const injected = await openCodeSessionBridge.injectAppManagedBootstrapContext(record, {
          messageID,
          text: contextText,
          agent: OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT,
          contextHash,
          briefingHash: input.fingerprint,
          host,
          signal,
          remainingMs: () => Math.max(0, deadlineAt - Date.now() - cleanupReserveMs),
        })
        const candidateAt = nowIso()
        record = {
          ...record,
          staleReason: null,
          bootstrapMode: 'app_managed_context',
          bootstrapEvidenceSource: 'app_managed_bootstrap',
          appManagedBootstrap: {
            schemaVersion: 1,
            messageID: injected.messageID,
            contextHash: injected.contextHash,
            briefingHash: injected.briefingHash,
            injectionVerifiedAt: injected.injectionVerifiedAt,
            model: apiSelectedModel,
            agent: OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT,
          },
          updatedAt: candidateAt,
        }
        if (!await matchesCurrentExpectedBehavior(signal)) {
          return {
            kind: 'failure',
            error: `OpenCode strict launch behavior changed during bootstrap${lastAuthorityRejection}`,
            ...ownedUncommittedResources,
          }
        }
        await openCodeSessionStore.upsert(record, materialized.ownerToken)
        const resource: StrictResource = {
          ...identity,
          resourceId: record.opencodeSessionId,
          committed: true,
        }
        return {
          kind: 'ok',
          value: {
            ...identity,
            memberId: input.name,
            memberFingerprint: input.fingerprint,
            behaviorFingerprint: expectedBehaviorFingerprint,
            projection: strictLaunchProjection(record, input, teamId, runId, laneId, host.pid),
            resource,
          },
        }
      } catch (error) {
        const owned = record ? resources.get(record.opencodeSessionId) : undefined
        if (signal.aborted) {
          if (owned) await cleanupFailedLaunchSession(owned.record, owned.ownerToken)
          throwOpenCodeAbortReason(signal)
        }
        return {
          kind: 'unknown',
          error: strictPublicError(error),
          ...(owned ? { resources: [{ ...identity, resourceId: owned.record.opencodeSessionId,
            committed: false as const }] } : {}),
        }
      }
    }),
    cleanup: (_context, cleanupResources) =>
      trackAttemptReconciliation((async () => {
        for (const resource of cleanupResources) {
          const owned = resources.get(resource.resourceId)
          if (owned && !resource.committed) {
            await cleanupFailedLaunchSession(owned.record, owned.ownerToken)
          }
        }
      })()),
    releaseHost: async (_context, lease, keepAlive) => {
      if (lease.leaseId === preconditions.commandLeaseId) {
        await retainedProbe.release(keepAlive)
      }
    },
  }

  const result = await coordinateStrictLaunch({
    attemptId: envelope.requestId,
    generation: 1,
    nonce: randomUUID(),
    providerId: selectedModelRef.providerId,
    modelId: apiSelectedModel,
    behaviorFingerprint: expectedBehaviorFingerprint,
    mcpTools: [...REQUIRED_AGENT_TEAMS_DIRECT_MCP_TOOL_IDS],
    members: strictMembers,
    workContext,
    cleanupContext: workContext,
    hostLease: { leaseId: preconditions.commandLeaseId, expectedHostId: host.hostKey },
    deadlineAt,
    cleanupReserveMs,
    signal: launchSignal,
    scheduler: {
      now: () => Date.now(),
      waitUntil: (at, signal) => new Promise<void>((resolve, reject) => {
        const finish = () => {
          signal.removeEventListener('abort', abort)
          resolve()
        }
        const timer = setTimeout(finish, Math.max(0, at - Date.now()))
        const abort = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', abort)
          reject(signal.reason ?? new Error('OpenCode strict launch wait cancelled'))
        }
        signal.addEventListener('abort', abort, { once: true })
      }),
    },
  }, ports).finally(() => releaseAttemptOwnedProbe().catch(() => undefined))
  const releaseMaterializationOwners = openCodeSessionStore
    .trackPendingMaterializationReconciliation(
      drainAttemptReconciliations().then(() => Promise.all(
        [...resources.values()].map(({ record, ownerToken }) =>
          openCodeSessionStore.releaseMaterializationOwner(record, ownerToken)
            .catch(() => false)),
      )),
    )
  await withTimeout(
    releaseMaterializationOwners,
    Math.max(0, deadlineAt - Date.now()),
  ).catch(() => undefined)
  diagnostics.push(teamDiagnostic(
    `opencode_strict_launch_${result.status.replaceAll('-', '_')}`,
    result.status === 'committed'
      ? 'OpenCode strict launch proof and materialization completed.'
      : strictPublicError(result.reason ?? `OpenCode strict launch ${result.status}`),
    result.status === 'committed' ? 'info' : 'error',
  ))
  for (const memberId of result.committedMemberIds) {
    diagnostics.push(teamDiagnostic(
      'opencode_app_managed_bootstrap_context_verified',
      `${memberId}: OpenCode app-managed bootstrap context was injected and verified.`,
      'info',
    ))
    diagnostics.push(teamDiagnostic(
      'opencode_launch_member_timing',
      `member=${memberId} materialized_under_absolute_deadline=true`,
      'info',
    ))
  }
  diagnostics.push(teamDiagnostic(
    'opencode_launch_total_timing',
    `total=${formatMs(elapsedMs(probeStartedAt))} provisioningProbe=${formatMs(provisioningProbeMs)} members=${result.committedMemberIds.length}`,
    'info',
  ))
  if (result.status !== 'committed' && result.committedMemberIds.length === 0) {
    throw new Error(strictPublicError(result.reason ?? `OpenCode strict launch ${result.status}`))
  }
  const members = Object.fromEntries(result.projections.map(projection => [
    projection.appManagedBootstrapCandidate?.memberName ?? projection.sessionId,
    projection,
  ]))
  await attachGroupChatLaunchProofs(snapshot, members, teamId, laneId, runId)
  return {
    snapshot,
    data: buildTeamLaunchData({
      runId,
      selectedModel: apiSelectedModel,
      members,
      expectedMemberNames: strictMembers.map(member => member.memberId),
      diagnostics,
      commandEvidence,
      expectedBehaviorFingerprint,
      warnings: [],
    }),
  }
}

async function runLaunchWithProvisioningSnapshot(
  envelope: BridgeEnvelope,
  snapshot: OpenCodeProvisioningSnapshot,
  runtimeDeadline: OpenCodeRuntimeDeadline,
  timings: { provisioningProbeMs?: number } = {},
) {
  const launchStartedAt = Date.now()
  const body = envelope.body
  const runId = asString(body.runId)
  const laneId = asString(body.laneId)
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const selectedModel = asString(body.selectedModel)
  const selectedVariant = asString(body.effort)
  const membersRaw = Array.isArray(body.members) ? body.members : []
  if (!runId || !laneId || !teamId || !selectedModel || membersRaw.length === 0) {
    throw new Error('opencode.launchTeam requires runId, laneId, teamId/teamName, selectedModel and members')
  }
  assertUniqueOpenCodeMemberNames(membersRaw, 'opencode.launchTeam members')
  const toolApprovalMode = resolveLaunchToolApprovalMode(body)
  const diagnostics: TeamDiagnostic[] = []

  const commandEvidence = validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: createRuntimePreconditionSnapshot(snapshot),
    allowCapabilitySnapshotRecovery: true,
  })
  if (commandEvidence.capabilitySnapshotRecovery) {
    const recovery = commandEvidence.capabilitySnapshotRecovery
    diagnostics.push(teamDiagnostic(
      'opencode_capability_snapshot_recovery',
      `Accepted fresh OpenCode capability snapshot after app recovery attempt ${recovery.recoveryAttemptId}: expected ${recovery.expectedCapabilitySnapshotId}, actual ${recovery.actualCapabilitySnapshotId ?? 'null'}.`,
      'warning',
    ))
  }
  assertOpenCodeLaunchRuntimeAvailable(snapshot)
  const apiSelectedModel = resolveOpenCodeProviderScopedModel(selectedModel, snapshot)
  await assertOpenCodeSelectedModelLaunchAccess(
    apiSelectedModel,
    snapshot,
    parseOpenCodeExecutionProof(body.executionProof),
    runtimeDeadline,
  )
  await assertOpenCodeLaunchMcpReady(snapshot, runtimeDeadline)
  runtimeDeadline.throwIfExpired('post_probe_refresh')
  // From this point the command starts creating durable sessions. Keep the
  // pre-launch deadline from turning a completed state change into a timeout.
  runtimeDeadline.dispose()
  const members: Record<string, LaunchMemberDraft> = {}
  const memberTimings = new Map<string, {
    ensureSessionMs?: number
    injectionMs?: number
  }>()

  for (const item of membersRaw) {
    const member = asRecord(item)
    const name = asString(member?.name)
    if (!name) continue
    const prompt = asString(member?.prompt)
      ?? `Join OpenCode team ${teamId} as ${name}. Wait for app MCP task delivery.`
    const memberVariant = asString(member?.effort) ?? selectedVariant ?? undefined
    let record: OpenCodeSessionRecord | null = null
    const memberTiming = memberTimings.get(name) ?? {}
    memberTimings.set(name, memberTiming)
    try {
      const ensureStartedAt = Date.now()
      record = await openCodeSessionBridge.ensureSession({
        teamId,
        laneId,
        memberName: name,
        selectedModel: apiSelectedModel,
        selectedVariant: memberVariant,
        title: `${teamId} - ${name}`,
        projectPath: snapshot.projectPath,
        preparedProfile: snapshot.profile,
        runId,
        fresh: true,
        toolApprovalMode,
      })
      memberTiming.ensureSessionMs = elapsedMs(ensureStartedAt)
      let mcpReady = await waitForLaunchSessionAppMcpReady(record)
      if (mcpReady.runtimePid && mcpReady.runtimePid > 0 && record.runtimePid !== mcpReady.runtimePid) {
        record = { ...record, runtimePid: mcpReady.runtimePid }
      }
      for (const diagnostic of mcpReady.diagnostics) {
        diagnostics.push(teamDiagnostic('opencode_launch_mcp_ready_detail', `${name}: ${diagnostic}`, 'info'))
      }
      if (mcpReady.status === 'attached') {
        diagnostics.push(teamDiagnostic(
          'opencode_launch_mcp_attached',
          `Attached Agent Teams MCP before launch bootstrap for ${name}.`,
          'info',
        ))
        // If MCP was attached after the session was created, the existing
        // OpenCode session may not see the new tools. Recreate once before
        // injecting app-managed bootstrap context to avoid a hidden bad session.
        await openCodeSessionStore.markStale(
          teamId,
          laneId,
          name,
          'app_mcp_attached_after_session_create',
          record,
        ).catch(error => {
          diagnostics.push(teamDiagnostic(
            'opencode_launch_mcp_recreate_mark_stale_failed',
            `${name}: ${error instanceof Error ? error.message : String(error)}`,
            'warning',
          ))
        })
        record = await openCodeSessionBridge.ensureSession({
          teamId,
          laneId,
          memberName: name,
          selectedModel: apiSelectedModel,
          selectedVariant: memberVariant,
          title: `${teamId} - ${name}`,
          projectPath: snapshot.projectPath,
          preparedProfile: snapshot.profile,
          runId,
          fresh: true,
          toolApprovalMode,
        })
        diagnostics.push(teamDiagnostic(
          'opencode_launch_session_recreated_after_mcp_attach',
          `Recreated OpenCode session for ${name} after Agent Teams MCP attach so launch bootstrap sees the newly attached tools.`,
          'info',
        ))
        mcpReady = await waitForLaunchSessionAppMcpReady(record, { attachIfMissing: false })
        if (mcpReady.runtimePid && mcpReady.runtimePid > 0 && record.runtimePid !== mcpReady.runtimePid) {
          record = { ...record, runtimePid: mcpReady.runtimePid }
        }
        for (const diagnostic of mcpReady.diagnostics) {
          diagnostics.push(teamDiagnostic('opencode_launch_mcp_ready_detail', `${name}: ${diagnostic}`, 'info'))
        }
      }
      if (!mcpReady.ok) {
        throw new Error([
          `OpenCode app MCP was not ready for ${name} before launch bootstrap`,
          `(status=${mcpReady.status}, connected=${String(mcpReady.connected)}).`,
          ...mcpReady.diagnostics,
        ].join(' '))
      }
      const contextText = buildOpenCodeAppManagedBootstrapContextText({
        teamName: teamId,
        memberName: name,
        runId,
        laneId,
        runtimeSessionId: record.opencodeSessionId,
        prompt,
      })
      const contextHash = hashText(contextText)
      const briefingHash = hashStable({
        purpose: 'opencode-app-managed-bootstrap-briefing-v1',
        teamName: teamId,
        memberName: name,
        runId,
        laneId,
        prompt,
      })
      const messageID = buildOpenCodeAppManagedBootstrapMessageID({
        teamName: teamId,
        memberName: name,
        runId,
        laneId,
        runtimeSessionId: record.opencodeSessionId,
        contextHash,
      })
      const injectionStartedAt = Date.now()
      const injected = await openCodeSessionBridge.injectAppManagedBootstrapContext(record, {
        messageID,
        text: contextText,
        agent: OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT,
        contextHash,
        briefingHash,
      })
      memberTiming.injectionMs = elapsedMs(injectionStartedAt)
      try {
        record = await openCodeSessionBridge.refreshSessionEnvironment(record)
      } catch (error) {
        diagnostics.push(teamDiagnostic(
          'opencode_launch_session_environment_refresh_failed',
          `${name}: ${error instanceof Error ? error.message : String(error)}`,
          'warning',
        ))
      }
      const candidateAt = nowIso()
      const appManagedBootstrap = {
        schemaVersion: 1 as const,
        messageID: injected.messageID,
        contextHash: injected.contextHash,
        briefingHash: injected.briefingHash,
        injectionVerifiedAt: injected.injectionVerifiedAt,
        model: apiSelectedModel,
        agent: OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT,
      }
      record = {
        ...record,
        bootstrapMode: 'app_managed_context',
        bootstrapEvidenceSource: 'app_managed_bootstrap',
        appManagedBootstrap,
        updatedAt: candidateAt,
      }
      await openCodeSessionStore.upsert(record)
      const candidate: OpenCodeAppManagedBootstrapCandidate = {
        schemaVersion: 1,
        source: 'app_managed_bootstrap',
        teamName: teamId,
        memberName: name,
        runId,
        laneId,
        runtimeSessionId: injected.runtimeSessionId,
        messageID: injected.messageID,
        contextHash: injected.contextHash,
        briefingHash: injected.briefingHash,
        injectionVerifiedAt: injected.injectionVerifiedAt,
        candidateAt,
        model: apiSelectedModel,
        agent: OPEN_CODE_TEAMMATE_BOOTSTRAP_AGENT,
      }
      const memberDiagnostics = [
        injected.alreadyPresent
          ? 'OpenCode app-managed bootstrap context was already present and verified.'
          : 'OpenCode app-managed bootstrap context was injected and verified.',
      ]
      members[name] = {
        sessionId: record.opencodeSessionId,
        launchState: 'created',
        bootstrapEvidenceSource: 'app_managed_bootstrap',
        bootstrapMode: 'app_managed_context',
        appManagedBootstrapCandidate: candidate,
        ...(typeof record.runtimePid === 'number' && record.runtimePid > 0
          ? { runtimePid: record.runtimePid }
          : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
            ? { runtimePid: snapshot.host.pid }
            : {}),
        evidence: [{ kind: 'app_managed_bootstrap_context_injected', observedAt: candidateAt }],
        diagnostics: memberDiagnostics,
      }
      diagnostics.push(teamDiagnostic(
        'opencode_app_managed_bootstrap_context_verified',
        `${name}: ${memberDiagnostics[0]}`,
        'info',
      ))
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const cleanupDiagnostics = record
        ? await cleanupFailedLaunchSession(record)
        : []
      members[name] = {
        sessionId: record?.opencodeSessionId ?? `failed:${teamId}:${laneId}:${name}`,
        launchState: 'failed',
        ...(typeof record?.runtimePid === 'number' && record.runtimePid > 0
          ? { runtimePid: record.runtimePid }
          : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
            ? { runtimePid: snapshot.host.pid }
            : {}),
        evidence: [{ kind: 'member_launch_failed', observedAt: nowIso() }],
        diagnostics: [reason],
      }
      diagnostics.push(teamDiagnostic('member_launch_failed', `${name}: ${reason}`, 'error'))
      diagnostics.push(...cleanupDiagnostics)
    }
  }

  for (const [name, memberTiming] of memberTimings) {
    diagnostics.push(teamDiagnostic(
      'opencode_launch_member_timing',
      `member=${name} ensureSession=${formatMs(memberTiming.ensureSessionMs)} injection=${formatMs(memberTiming.injectionMs)}`,
      'info',
    ))
  }
  diagnostics.push(teamDiagnostic(
    'opencode_launch_total_timing',
    `total=${formatMs(elapsedMs(launchStartedAt))} provisioningProbe=${formatMs(timings.provisioningProbeMs)} members=${memberTimings.size}`,
    'info',
  ))

  await attachGroupChatLaunchProofs(snapshot, members, teamId, laneId, runId)
  return {
    snapshot,
    data: buildTeamLaunchData({
      runId,
      selectedModel,
      members,
      diagnostics,
      commandEvidence,
      warnings: [],
    }),
  }
}

async function runReconcile(envelope: BridgeEnvelope) {
  const body = envelope.body
  const runId = asString(body.runId)
  const laneId = asString(body.laneId)
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  if (!runId || !laneId || !teamId) {
    throw new Error('opencode.reconcileTeam requires runId, laneId and teamId/teamName')
  }
  const expectedMembers = Array.isArray(body.expectedMembers) ? body.expectedMembers : []
  assertUniqueOpenCodeMemberNames(expectedMembers, 'opencode.reconcileTeam expectedMembers')
  const retained = expectedCapabilitySnapshotId(body) || asRecord(body.preconditions)
    ? await probeStoredLaneAuthority(envelope, 'opencode.reconcileTeam')
    : null
  try {
  const snapshot = retained?.snapshot ?? await openCodeProvisioningProbe.probe(envelope.cwd)
  const commandEvidence = validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: createRuntimePreconditionSnapshot(snapshot),
  })
  const members: Record<string, LaunchMemberDraft> = {}
  const diagnostics: TeamDiagnostic[] = []
  let selectedModel = 'unknown/unknown'

  for (const item of expectedMembers) {
    const member = asRecord(item)
    const name = asString(member?.name)
    if (!name) continue
    const record = await openCodeSessionStore.get(teamId, laneId, name)
    if (!record) {
      diagnostics.push(teamDiagnostic('member_session_missing', `No stored OpenCode session for ${teamId}/${name}`, 'warning'))
      continue
    }
    selectedModel = record.selectedModel
    const expectedModel = asString(member?.model)
    if (expectedModel) {
      let expectedSelectedModel: string
      try {
        if (retained) {
          const parsed = parseOpenCodeProviderScopedModelRef(expectedModel)
          if (!parsed) throw new Error('OpenCode selected lane reconcile requires a provider-qualified model')
          expectedSelectedModel = parsed.raw
        } else {
          expectedSelectedModel = resolveOpenCodeProviderScopedModel(expectedModel, snapshot)
          assertOpenCodeSelectedModelReconcilable(expectedSelectedModel, snapshot)
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        members[name] = {
          sessionId: record.opencodeSessionId,
          launchState: 'failed',
          ...(typeof record.runtimePid === 'number' && record.runtimePid > 0
            ? { runtimePid: record.runtimePid }
            : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
              ? { runtimePid: snapshot.host.pid }
              : {}),
          evidence: [{ kind: 'member_reconcile_failed', observedAt: nowIso() }],
          diagnostics: [reason],
        }
        diagnostics.push(teamDiagnostic('member_model_unavailable', `${name}: ${reason}`, 'error'))
        continue
      }
      if (expectedSelectedModel !== record.selectedModel) {
        const reason = `Stored OpenCode session model "${record.selectedModel}" does not match expected model "${expectedSelectedModel}".`
        members[name] = {
          sessionId: record.opencodeSessionId,
          launchState: 'failed',
          ...(typeof record.runtimePid === 'number' && record.runtimePid > 0
            ? { runtimePid: record.runtimePid }
            : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
              ? { runtimePid: snapshot.host.pid }
              : {}),
          evidence: [{ kind: 'member_reconcile_failed', observedAt: nowIso() }],
          diagnostics: [reason],
        }
        diagnostics.push(teamDiagnostic('member_model_mismatch', `${name}: ${reason}`, 'error'))
        continue
      }
    }
    try {
      const reconciled = await openCodeSessionBridge.reconcileSession(record, { limit: 50 })
      const bootstrapFailure = summarizeBootstrapMcpFailure(record, reconciled.summary)
      const memberDiagnostics = [
        ...reconciled.summary.diagnostics,
        ...(bootstrapFailure ? [bootstrapFailure.message] : []),
      ]
      members[name] = {
        sessionId: record.opencodeSessionId,
        launchState: bridgeStateFromSummary(record, reconciled.summary),
        bootstrapEvidenceSource: resolvedOpenCodeBootstrapEvidenceSource(record),
        bootstrapMode: resolvedOpenCodeBootstrapMode(record),
        ...(reconciled.summary.pendingPermissionRequestIds.length > 0
          ? { pendingPermissionRequestIds: [...new Set(reconciled.summary.pendingPermissionRequestIds)] }
          : {}),
        ...(reconciled.summary.pendingPermissions?.length
          ? { pendingPermissions: reconciled.summary.pendingPermissions }
          : {}),
        ...(typeof reconciled.record?.runtimePid === 'number' && reconciled.record.runtimePid > 0
          ? { runtimePid: reconciled.record.runtimePid }
          : typeof record.runtimePid === 'number' && record.runtimePid > 0
            ? { runtimePid: record.runtimePid }
            : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
              ? { runtimePid: snapshot.host.pid }
              : {}),
        evidence: evidenceFromSummary(record, reconciled.summary),
        diagnostics: memberDiagnostics,
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      members[name] = {
        sessionId: record.opencodeSessionId,
        launchState: 'failed',
        ...(typeof record.runtimePid === 'number' && record.runtimePid > 0
          ? { runtimePid: record.runtimePid }
          : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
            ? { runtimePid: snapshot.host.pid }
            : {}),
        evidence: [{ kind: 'member_reconcile_failed', observedAt: nowIso() }],
        diagnostics: [reason],
      }
      diagnostics.push(teamDiagnostic('member_reconcile_failed', `${name}: ${reason}`, 'error'))
    }
  }

  await attachGroupChatLaunchProofs(snapshot, members, teamId, laneId, runId)
  return {
    snapshot,
    data: buildTeamLaunchData({
      runId,
      selectedModel,
      members,
      expectedMemberNames: expectedMembers
        .map(item => asString(asRecord(item)?.name))
        .filter((name): name is string => name !== null),
      diagnostics,
      commandEvidence,
    }),
  }
  } finally {
    await retained?.release()
  }
}

const OPEN_CODE_STOP_CONCURRENCY = 4
const OPEN_CODE_STOP_STATUS_ATTEMPTS = 3
const OPEN_CODE_STOP_STATUS_DELAYS_MS = [100, 250] as const
const OPEN_CODE_STOP_ATOMIC_CLEANUP_RESERVE_MS = 1_000
const OPEN_CODE_STOP_HOST_CLEANUP_RESERVE_MS = 5_000

type OpenCodeStopFailureCode =
  | 'opencode_stop_session_read_failed'
  | 'opencode_stop_observer_connect_failed'
  | 'opencode_stop_abort_failed'
  | 'opencode_stop_status_read_failed'
  | 'opencode_stop_idle_wait_failed'
  | 'opencode_stop_lease_release_failed'
  | 'opencode_stop_terminal_cas_failed'
  | 'opencode_stop_observer_dispose_failed'

function isExactStopSession(
  current: OpenCodeSessionRecord | null,
  expected: OpenCodeSessionRecord,
): current is OpenCodeSessionRecord {
  return current !== null
    && current.runId === expected.runId
    && current.opencodeSessionId === expected.opencodeSessionId
    && current.hostKey === expected.hostKey
    && current.teamId === expected.teamId
    && current.laneId === expected.laneId
    && current.projectPath === expected.projectPath
    && current.createdAt === expected.createdAt
}

function isExactActiveStopSession(
  current: OpenCodeSessionRecord | null,
  expected: OpenCodeSessionRecord,
): current is OpenCodeSessionRecord {
  return isExactStopSession(current, expected) && !isOpenCodeSessionStopped(current)
}

async function runStop(
  envelope: BridgeEnvelope,
  runtimeDeadline: OpenCodeRuntimeDeadline,
  externalSignal?: AbortSignal,
  stopRequest?: OpenCodeStopRequest,
) {
  const body = envelope.body
  const runId = asString(body.runId)
  const laneId = asString(body.laneId)
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  if (!runId || !laneId || !teamId) {
    throw new Error('opencode.stopTeam requires runId, laneId and teamId/teamName')
  }
  const stopSignal = externalSignal
    ? AbortSignal.any([runtimeDeadline.signal, externalSignal])
    : runtimeDeadline.signal
  const stopPreflightContext: OpenCodePhaseContext = {
    phase: 'stop_abort',
    signal: stopSignal,
    remainingMs: () => runtimeDeadline.remainingMs(),
    throwIfExpired: () => runtimeDeadline.throwIfExpired('stop_abort'),
  }
  const retained = expectedCapabilitySnapshotId(body) || asRecord(body.preconditions)
    || body.allowEmptyLaneStop === true
    ? await runtimeDeadline.runPhase('stop_abort', async () => {
      stopSignal.throwIfAborted()
      const pending = probeStoredLaneAuthority(envelope, 'opencode.stopTeam', stopPreflightContext)
      try {
        const acquired = await raceOpenCodeAbortSignal(pending, stopSignal)
        stopSignal.throwIfAborted()
        return acquired
      } catch (error) {
        // A dependency may finish acquiring after the command has timed out.
        void pending.then(late => late.release(true)).catch(() => undefined)
        throw error
      }
    })
    : null
  const hostGone = retained?.hostGone === true
  const unregisteredHostPid = hostGone ? retained?.unregisteredHostPid : undefined
  let authorityReleased = false
  const releaseAuthority = async () => {
    if (authorityReleased) return
    authorityReleased = true
    await retained?.release(true)
  }
  try {
  const laneRecords = retained?.records ?? (await openCodeSessionStore.list()).filter(
    record => record.teamId === teamId && record.laneId === laneId,
  )
  const conflictingActiveRecords = laneRecords.filter(
    record => record.runId !== runId && !isOpenCodeSessionStopped(record),
  )
  if (conflictingActiveRecords.length > 0) {
    if (stopRequest) throw new Error('OpenCode Stop target_mismatch')
    const diagnostics = [teamDiagnostic(
      'opencode_stop_identity_changed',
      `OpenCode lane ${teamId}/${laneId} belongs to another active run`,
      'error',
    )]
    return {
      snapshot: retained?.snapshot ?? null,
      confirmedStopRuntime: retained?.confirmedStopRuntime,
      data: {
        runId,
        stopped: false,
        members: {},
        warnings: [],
        diagnostics,
        manifestHighWatermark: UNSPECIFIED_MANIFEST_HIGH_WATERMARK,
        runtimeStoreManifestHighWatermark: UNSPECIFIED_MANIFEST_HIGH_WATERMARK,
      },
    }
  }
  let records = laneRecords.filter(record => record.runId === runId)
  const snapshot = retained?.snapshot ?? null
  const commandEvidence = validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: createRuntimePreconditionSnapshot(snapshot, { confirmedStopRuntime: retained?.confirmedStopRuntime }),
  })
  if (stopRequest) {
    const runtime = retained?.confirmedStopRuntime ?? createRuntimeSnapshot(snapshot)
    if (!runtime.capabilitySnapshotId) throw new Error('OpenCode Stop requires retained capability authority')
    const begun = await openCodeSessionStore.beginStop(stopRequest,
      { ...runtime, capabilitySnapshotId: runtime.capabilitySnapshotId }, stopSignal)
    if (begun.status === 'completed') {
      return { snapshot: null, confirmedStopRuntime: begun.receipt.runtime, data: begun.receipt.data }
    }
    if (begun.status !== 'started') throw new Error(`OpenCode Stop ${begun.status}; query stopOutcome/reconcileStop`)
    records = begun.records
  }
  const diagnostics: TeamDiagnostic[] = []
  const requestOptions = {
    signal: stopSignal,
    remainingMs: () => runtimeDeadline.remainingMs(),
  }
  const memberResults = await mapWithConcurrency(
    records,
    OPEN_CODE_STOP_CONCURRENCY,
    async record => {
    let stopped = false
    let stopFailureRecorded = false
    const memberDiagnostics: string[] = []
    const recordStopDeadline = (error: OpenCodeRuntimeDeadlineError) => {
      stopFailureRecorded = true
      if (memberDiagnostics.includes('opencode_stop_deadline')) return
      memberDiagnostics.push('opencode_stop_deadline', 'deadline expired')
      diagnostics.push(teamDiagnostic(
        'opencode_stop_deadline',
        `${record.memberName}: OpenCode Stop deadline expired; phase=${error.phase}; remaining=${error.remainingMs}ms`,
        'error',
      ))
    }
    const recordUnclassifiedStopFailure = () => {
      if (stopFailureRecorded) return
      stopFailureRecorded = true
      memberDiagnostics.push('opencode_stop_status_unconfirmed')
      diagnostics.push(teamDiagnostic('opencode_stop_status_unconfirmed', 'OpenCode Stop failed', 'error'))
    }
    const runStopPhase = async <T>(code: OpenCodeStopFailureCode, operation: () => Promise<T>): Promise<T> => {
      try {
        return await operation()
      } catch (error) {
        if (isOpenCodeRuntimeDeadlineError(error)) {
          recordStopDeadline(error)
        } else {
          stopFailureRecorded = true
          memberDiagnostics.push(code)
          diagnostics.push(teamDiagnostic(code, 'OpenCode Stop phase failed', 'error'))
        }
        throw error
      }
    }
    try {
      if (isOpenCodeSessionStopped(record)) {
        // Dead-host retirement permits a new launch; it does not attest that
        // this request stopped the original session. Do not mint a true receipt
        // from process-absence evidence that reconciliation treats as unknown.
        stopped = record.staleReason !== 'runtime_process_gone'
        if (!stopped) {
          memberDiagnostics.push('runtime disappeared without confirmed Stop')
          diagnostics.push(teamDiagnostic(
            'opencode_stop_status_unconfirmed',
            `${record.memberName}: runtime retirement is not confirmed Stop evidence`,
            'warning',
          ))
        }
      } else if (hostGone) {
        // The host process is provably gone, so there is no live session to
        // abort or observe. Close the exact stored owner instead: strict lease
        // release (or fenced proof that no record is left) plus terminal CAS.
        // Process absence retires the session; it is not a confirmed Stop
        // receipt, so none is minted. Nothing is killed on this path.
        runtimeDeadline.throwIfExpired('stop_cleanup')
        const beforeClose = await runStopPhase('opencode_stop_session_read_failed', () => raceOpenCodeAbortSignal(
          openCodeSessionStore.get(teamId, laneId, record.memberName),
          stopSignal,
        ))
        if (!isExactStopSession(beforeClose, record) || (unregisteredHostPid !== undefined
          && (record.runtimePid !== unregisteredHostPid || beforeClose.runtimePid !== unregisteredHostPid))) {
          diagnostics.push(teamDiagnostic(
            'opencode_stop_identity_changed',
            `${record.memberName}: session identity changed before dead-host closure`,
            'error',
          ))
          memberDiagnostics.push('identity changed before dead-host closure')
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        if (runtimeDeadline.remainingMs() < OPEN_CODE_STOP_ATOMIC_CLEANUP_RESERVE_MS) {
          const closeStep = unregisteredHostPid === undefined ? 'strict lease release' : 'dead-host closure'
          memberDiagnostics.push('deadline expired')
          diagnostics.push(teamDiagnostic(
            'opencode_stop_deadline',
            `${record.memberName}: insufficient budget for ${closeStep}; remaining=${runtimeDeadline.remainingMs()}ms`,
            'error',
          ))
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        let terminal: OpenCodeSessionRecord | null
        if (unregisteredHostPid !== undefined) {
          // No registry record means no lease is left to release. Re-prove
          // under the host startup and registry fences that the record is still
          // absent and the pinned pid is ESRCH-gone, then apply the same CAS.
          terminal = await openCodeHostManager.withConfirmedAbsentHostAuthority(
            { hostKey: record.hostKey, runtimePid: unregisteredHostPid, requireUnregistered: true },
            () => runStopPhase('opencode_stop_terminal_cas_failed', () => openCodeSessionStore.markStoppedIfSession(record)),
            stopSignal,
          )
        } else {
          await runStopPhase('opencode_stop_lease_release_failed', () => openCodeSessionBridge.releaseSession(record, { strictLeaseRelease: true, signal: stopSignal }))
          terminal = await runStopPhase('opencode_stop_terminal_cas_failed', () => openCodeSessionStore.markStoppedIfSession(record))
        }
        if (!terminal) {
          const current = await runStopPhase('opencode_stop_session_read_failed', () => openCodeSessionStore.get(teamId, laneId, record.memberName))
          if (isExactStopSession(current, record) && current.staleReason === 'runtime_process_gone') {
            memberDiagnostics.push('runtime disappeared without confirmed Stop')
            diagnostics.push(teamDiagnostic(
              'opencode_stop_status_unconfirmed',
              `${record.memberName}: runtime retirement is not confirmed Stop evidence`,
              'warning',
            ))
            return { record, stopped: false, diagnostics: memberDiagnostics }
          }
          diagnostics.push(teamDiagnostic(
            'opencode_stop_identity_changed',
            `${record.memberName}: session identity changed before confirmation`,
            'error',
          ))
          memberDiagnostics.push('identity changed before confirmation')
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        stopped = true
      } else {
        runtimeDeadline.throwIfExpired('stop_abort')
        const beforeAbort = await runStopPhase('opencode_stop_session_read_failed', () => raceOpenCodeAbortSignal(
          openCodeSessionStore.get(teamId, laneId, record.memberName),
          stopSignal,
        ))
        if (!isExactStopSession(beforeAbort, record)) {
          diagnostics.push(teamDiagnostic(
            'opencode_stop_identity_changed',
            `${record.memberName}: session identity changed before abort`,
            'error',
          ))
          memberDiagnostics.push('identity changed before abort')
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        const stopObserver = await runStopPhase('opencode_stop_observer_connect_failed', () => runtimeDeadline.runPhase(
          'stop_verify',
          () => openCodeSessionBridge.observeStopIdle(record, requestOptions),
        ))
        let stopBodyThrew = false
        try {
          runtimeDeadline.throwIfExpired('stop_abort')
          const finalBeforeAbort = await runStopPhase('opencode_stop_session_read_failed', () => raceOpenCodeAbortSignal(
            openCodeSessionStore.get(teamId, laneId, record.memberName),
            stopSignal,
          ))
          if (!isExactStopSession(finalBeforeAbort, record)) {
            diagnostics.push(teamDiagnostic(
              'opencode_stop_identity_changed',
              `${record.memberName}: session identity changed before abort`,
              'error',
            ))
            memberDiagnostics.push('identity changed before abort')
            return { record, stopped: false, diagnostics: memberDiagnostics }
          }
          stopObserver.arm()
          const abortAccepted = await runStopPhase('opencode_stop_abort_failed', () => runtimeDeadline.runPhase(
            'stop_abort',
            () => openCodeSessionBridge.abort(record, requestOptions),
          ))
        let observedStatus: 'idle' | 'busy' | 'retry' | 'missing' | 'unrecognized' = 'missing'
        for (let attempt = 0; attempt <= OPEN_CODE_STOP_STATUS_ATTEMPTS; attempt += 1) {
          runtimeDeadline.throwIfExpired('stop_verify')
          if (await runStopPhase('opencode_stop_idle_wait_failed', () => stopObserver.waitForIdle(0))) {
            observedStatus = 'idle'
            break
          }
          const rawStatus = await runStopPhase('opencode_stop_status_read_failed', () => runtimeDeadline.runPhase(
            'stop_verify',
            () => openCodeSessionBridge.getRawStatus(record, requestOptions),
          ))
          const normalized = normalizeOpenCodeSessionStatus(rawStatus)
          observedStatus = rawStatus === null
            ? 'missing'
            : normalized.status ?? 'unrecognized'
          if (observedStatus === 'idle') break
          // The last backoff also needs a fresh status read after SSE loss.
          if (attempt === OPEN_CODE_STOP_STATUS_ATTEMPTS) break
          const delayMs = Math.min(
            OPEN_CODE_STOP_STATUS_DELAYS_MS[attempt] ?? 500,
            runtimeDeadline.remainingMs(),
          )
          if (delayMs <= 0) runtimeDeadline.throwIfExpired('stop_verify')
          if (await runStopPhase('opencode_stop_idle_wait_failed', () => stopObserver.waitForIdle(delayMs))) {
            observedStatus = 'idle'
            break
          }
        }
        if (observedStatus !== 'idle') {
          if (!abortAccepted) {
            memberDiagnostics.push('abort rejected')
            diagnostics.push(teamDiagnostic(
              'opencode_stop_abort_rejected',
              `${record.memberName}: OpenCode abort was rejected`,
              'warning',
            ))
          }
          const statusReason = observedStatus === 'busy'
            ? 'still busy'
            : observedStatus === 'retry'
              ? 'retrying'
              : observedStatus === 'missing'
                ? 'status missing'
                : 'status unrecognized'
          memberDiagnostics.push(statusReason)
          diagnostics.push(teamDiagnostic(
            'opencode_stop_status_unconfirmed',
            `${record.memberName}: ${statusReason}`,
            'warning',
          ))
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        if (!abortAccepted) memberDiagnostics.push('already idle')
        runtimeDeadline.throwIfExpired('stop_cleanup')
        const beforeConfirmation = await runStopPhase('opencode_stop_session_read_failed', () => raceOpenCodeAbortSignal(
          openCodeSessionStore.get(teamId, laneId, record.memberName),
          stopSignal,
        ))
        if (!isExactStopSession(beforeConfirmation, record)) {
          diagnostics.push(teamDiagnostic(
            'opencode_stop_identity_changed',
            `${record.memberName}: session identity changed before confirmation`,
            'error',
          ))
          memberDiagnostics.push('identity changed before confirmation')
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        if (stopObserver.currentStatus() === 'busy' || stopObserver.currentStatus() === 'retry') {
          const reason = stopObserver.currentStatus() === 'busy' ? 'still busy' : 'retrying'
          memberDiagnostics.push(reason)
          diagnostics.push(teamDiagnostic(
            'opencode_stop_status_unconfirmed',
            `${record.memberName}: ${reason} after idle observation`,
            'warning',
          ))
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        if (runtimeDeadline.remainingMs() < OPEN_CODE_STOP_ATOMIC_CLEANUP_RESERVE_MS) {
          memberDiagnostics.push('deadline expired')
          diagnostics.push(teamDiagnostic(
            'opencode_stop_deadline',
            `${record.memberName}: insufficient budget for strict lease release; remaining=${runtimeDeadline.remainingMs()}ms`,
            'error',
          ))
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        // Once the atomic lease mutation starts, await it to completion. Racing an
        // uncancellable registry write could remove a lease after a timeout response.
        await runStopPhase('opencode_stop_lease_release_failed', () => openCodeSessionBridge.releaseSession(record, { strictLeaseRelease: true, signal: stopSignal }))
        const runtime = retained?.confirmedStopRuntime ?? record.stopAuthority?.runtime ?? createRuntimeSnapshot(snapshot)
        let terminal: OpenCodeSessionRecord | null
        try {
          terminal = await runStopPhase('opencode_stop_terminal_cas_failed', () => openCodeSessionStore.markStoppedIfSession(record,
            runtime.capabilitySnapshotId && record.expectedBehaviorFingerprint
              ? { runtime: { ...runtime, capabilitySnapshotId: runtime.capabilitySnapshotId },
                expectedBehaviorFingerprint: record.expectedBehaviorFingerprint }
              : undefined))
        } catch (casError) {
          try {
            const afterCasFailure = await runStopPhase('opencode_stop_session_read_failed', () => openCodeSessionStore.get(
              teamId,
              laneId,
              record.memberName,
            ))
            if (isExactActiveStopSession(afterCasFailure, record)) {
              await openCodeSessionBridge.restoreSessionLease(record)
              diagnostics.push(teamDiagnostic(
                'opencode_stop_lease_restored',
                `${record.memberName}: restored the exact session lease after terminal CAS failed`,
                'warning',
              ))
            }
          } catch {
            memberDiagnostics.push('opencode_stop_compensation_failed')
            diagnostics.push(teamDiagnostic(
              'opencode_stop_compensation_failed',
              `${record.memberName}: terminal CAS failed and exact lease restoration failed`,
              'error',
            ))
            throw casError
          }
          throw casError
        }
        if (!terminal) {
          const current = await runStopPhase('opencode_stop_session_read_failed', () => openCodeSessionStore.get(teamId, laneId, record.memberName))
          if (isExactStopSession(current, record) && current.staleReason === 'runtime_process_gone') {
            memberDiagnostics.push('runtime disappeared without confirmed Stop')
            diagnostics.push(teamDiagnostic(
              'opencode_stop_status_unconfirmed',
              `${record.memberName}: runtime retirement is not confirmed Stop evidence`,
              'warning',
            ))
            return { record, stopped: false, diagnostics: memberDiagnostics }
          }
          diagnostics.push(teamDiagnostic(
            'opencode_stop_identity_changed',
            `${record.memberName}: session identity changed before confirmation`,
            'error',
          ))
          memberDiagnostics.push('identity changed before confirmation')
          return { record, stopped: false, diagnostics: memberDiagnostics }
        }
        stopped = true
        if (runtimeDeadline.remainingMs() <= 0) {
          stopped = false
          memberDiagnostics.push('deadline expired')
          diagnostics.push(teamDiagnostic(
            'opencode_stop_deadline',
            `${record.memberName}: deadline expired while completing the atomic lease/CAS transition`,
            'error',
          ))
        }
        } catch (error) {
          stopBodyThrew = true
          if (isOpenCodeRuntimeDeadlineError(error)) recordStopDeadline(error)
          else recordUnclassifiedStopFailure()
          throw error
        } finally {
          try {
            await runStopPhase('opencode_stop_observer_dispose_failed', () => stopObserver.dispose())
          } catch (disposeError) {
            // Cleanup cannot replace the primary throw, including thrown undefined.
            // Without a primary throw, disposal still prevents a confirmed Stop.
            if (!stopBodyThrew) throw disposeError
          }
        }
      }
    } catch (error) {
      stopped = false
      if (isOpenCodeRuntimeDeadlineError(error)) {
        recordStopDeadline(error)
      } else {
        recordUnclassifiedStopFailure()
        memberDiagnostics.push('stop failed')
      }
    }
    return { record, stopped, diagnostics: memberDiagnostics }
  })
  const members: Record<string, { sessionId?: string; stopped: boolean; diagnostics: string[] }> = {}
  for (const result of memberResults) {
    members[result.record.memberName] = {
      sessionId: result.record.opencodeSessionId,
      stopped: result.stopped,
      diagnostics: result.diagnostics,
    }
  }

  // The stop preflight must not keep this host alive during stale-host cleanup.
  // Keep the process alive on release so cleanup can honor other lanes' leases.
  await releaseAuthority()

  // Stale cleanup deletes every dead registry record, while a retried gone-host
  // Stop can re-prove absence only from that exact record. Keep it until every
  // member of this lane is closed.
  const deadHostEvidenceNeeded = hostGone && memberResults.some(result => !result.stopped)
  const cleanupAllowed = runtimeDeadline.remainingMs() >= OPEN_CODE_STOP_HOST_CLEANUP_RESERVE_MS
    && !stopSignal.aborted && !deadHostEvidenceNeeded
  if (deadHostEvidenceNeeded) {
    diagnostics.push(teamDiagnostic(
      'opencode_host_cleanup_warning',
      'OpenCode host cleanup deferred so a Stop retry can re-prove the gone host',
      'warning',
    ))
  } else if (!cleanupAllowed) {
    diagnostics.push(teamDiagnostic(
      'opencode_stop_deadline',
      `OpenCode host cleanup skipped because only ${runtimeDeadline.remainingMs()}ms remained`,
      'warning',
    ))
  }

  const cleanupProjectPaths = new Set(
    records
      .map(record => record.projectPath.trim())
      .filter(projectPath => projectPath.length > 0),
  )
  for (const projectPath of cleanupAllowed ? cleanupProjectPaths : []) {
    try {
      const cleanup = await openCodeHostManager.reconcilePersistentHosts({
        mode: 'stale',
        reason: 'stopTeam',
        projectPath,
        staleAgeMs: 0,
        leaseStaleAgeMs: null,
        preflightLeaseStaleAgeMs: null,
      })
      if (cleanup.cleaned > 0) {
        diagnostics.push({
          code: 'opencode_host_cleanup',
          severity: 'info',
          message: `Disposed ${cleanup.cleaned} OpenCode host${cleanup.cleaned === 1 ? '' : 's'} without active leases`,
        })
      }
      if (cleanup.diagnostics.length > 0) {
        diagnostics.push({
          code: 'opencode_host_cleanup_warning',
          severity: 'warning',
          message: 'OpenCode host cleanup reported a warning',
        })
      }
    } catch {
      diagnostics.push({
        code: 'opencode_host_cleanup_failed',
        severity: 'warning',
        message: 'OpenCode host cleanup failed',
      })
    }
  }

  const data: OpenCodeStopData = {
    runId,
    stopped: Object.values(members).every(member => member.stopped),
    members,
    warnings: [],
    diagnostics,
    ...(commandEvidence.idempotencyKey ? { idempotencyKey: commandEvidence.idempotencyKey } : {}),
    manifestHighWatermark: commandEvidence.manifestHighWatermark,
    runtimeStoreManifestHighWatermark: commandEvidence.runtimeStoreManifestHighWatermark,
  }
  if (stopRequest) await openCodeSessionStore.completeStop(stopRequest, data)
  if (externalSignal?.aborted) throwOpenCodeAbortReason(externalSignal)
  return { snapshot, confirmedStopRuntime: retained?.confirmedStopRuntime, data }
  } finally {
    await releaseAuthority()
  }
}

async function runSendMessage(
  envelope: BridgeEnvelope,
  authority?: Awaited<ReturnType<typeof probeStoredLaneAuthority>>,
  signal?: AbortSignal,
  deadline?: OpenCodeRuntimeDeadline,
): Promise<{
  snapshot: OpenCodeProvisioningSnapshot
  deliveryRuntime?: ReturnType<typeof createRuntimeSnapshot>
  data: SendMessageCommandData
}> {
  const checkOperation = () => { signal?.throwIfAborted(); deadline?.throwIfExpired() }
  checkOperation()
  const authoritySnapshot = authority?.snapshot
  const body = envelope.body
  if (hasGroupMailboxMarker(body) && !asString(body.groupChatId)) throw new Error('GROUP_INVALID_ENVELOPE: explicit group destination required')
  if (hasGroupMailboxMarker(body) && (!authority || body.groupChatProtocolVersion !== 1 || !asString(body.groupRunKey))) {
    throw new Error('GROUP_RECIPIENT_INCOMPATIBLE: group delivery requires an existing bound run')
  }
  if (hasGroupMailboxMarker(body)) {
    try { assertValidGroupMailboxRows([{ ...body, read: false }]) }
    catch { throw new Error('GROUP_INVALID_ENVELOPE: valid group, canonical and physical origin fields required') }
  }
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const laneId = asString(body.laneId)
  const memberName = asString(body.memberName)
  const text = asString(body.text)
  const fileParts = parseOpenCodePromptFileParts(body.fileParts ?? body.parts)
  if (!teamId || !laneId || !memberName || !text) {
    throw new Error('opencode.sendMessage requires teamId/teamName, laneId, memberName and text')
  }
  const projectPath = asString(body.projectPath) ?? envelope.cwd
  const runId = asString(body.runId)
  const forceSessionRefreshReason = asString(body.forceSessionRefreshReason)?.trim()
  const outcomeBase: SendMessageOutcomeBase = {
    requestId: envelope.requestId,
    body,
    teamId,
    teamName: asString(body.teamName) ?? teamId,
    laneId,
    memberName,
    projectPath,
    runId,
  }
  await markSendMessageOutcome(outcomeBase, {
    status: 'received',
  })

  const commandEvidence = validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: createRuntimePreconditionSnapshot(authoritySnapshot, { deliveryRuntime: authority?.deliveryRuntime }),
  })
  await markSendMessageOutcome(outcomeBase, {
    status: 'preconditions_checked',
  })
  const record = await openCodeSessionStore.get(teamId, laneId, memberName)
  if (!record) {
    await markSendMessageOutcome(outcomeBase, {
      status: 'failed_before_accept',
      completedAt: nowIso(),
      error: `No stored OpenCode session record for ${teamId}/${laneId}/${memberName}`,
    })
    throw new Error(`No stored OpenCode session record for ${teamId}/${laneId}/${memberName}`)
  }
  await assertStoredDeliveryAuthority(record, authority)
  let deliveryRecord = record
  let snapshot = authoritySnapshot ?? buildSendMessageStoredSessionSnapshot(projectPath, deliveryRecord)
  let mcpRuntimePid: number | undefined
  const mcpDiagnostics: TeamDiagnostic[] = []
  const compatibilityStaleReason = getOpenCodeSessionCompatibilityStaleReason(record)
  const staleReason = record.staleReason ?? compatibilityStaleReason
  if (staleReason === 'launch_failed') {
    throw new Error('OpenCode member launch did not complete; retry launch for the same run or relaunch the lane')
  }
  if (authority && (staleReason || forceSessionRefreshReason)) {
    throw new Error('OpenCode selected session cannot be recreated without strict launch proof; relaunch the lane')
  }
  if (staleReason) {
    if (!record.staleReason) {
      await openCodeSessionStore.markStale(teamId, laneId, memberName, staleReason, record).catch(error => {
        mcpDiagnostics.push(
          teamDiagnostic(
            'opencode_send_session_compatibility_mark_stale_failed',
            error instanceof Error ? error.message : String(error),
            'warning',
          ),
        )
      })
    }
    deliveryRecord = await openCodeSessionBridge.ensureSession({
      teamId,
      laneId,
      memberName,
      selectedModel: record.selectedModel,
      selectedVariant: record.selectedVariant,
      projectPath: record.projectPath,
      runId,
      toolApprovalMode: record.toolApprovalMode,
    })
    snapshot = authoritySnapshot ?? buildSendMessageStoredSessionSnapshot(projectPath, deliveryRecord)
    mcpDiagnostics.push(
      teamDiagnostic(
        'opencode_send_session_recreated_after_stale_record',
        `Recreated OpenCode session before message delivery because the stored session was stale (${staleReason}).`,
        'warning',
      ),
    )
  } else if (forceSessionRefreshReason) {
    await openCodeSessionStore.markStale(teamId, laneId, memberName, forceSessionRefreshReason, record)
    deliveryRecord = await openCodeSessionBridge.ensureSession({
      teamId,
      laneId,
      memberName,
      selectedModel: record.selectedModel,
      selectedVariant: record.selectedVariant,
      projectPath: record.projectPath,
      runId,
      toolApprovalMode: record.toolApprovalMode,
    })
    snapshot = authoritySnapshot ?? buildSendMessageStoredSessionSnapshot(projectPath, deliveryRecord)
    mcpDiagnostics.push(
      teamDiagnostic(
        'opencode_send_session_recreated_after_forced_refresh',
        `Recreated OpenCode session before message delivery because the app requested a session refresh (${forceSessionRefreshReason}).`,
        'info',
      ),
    )
  }
  deliveryRecord = await recreateSessionAfterBootstrapMcpFailure({
    record: deliveryRecord,
    runId,
    diagnostics: mcpDiagnostics,
  })
  snapshot = authoritySnapshot ?? buildSendMessageStoredSessionSnapshot(projectPath, deliveryRecord)
  await markSendMessageOutcome(outcomeBase, {
    status: 'session_resolved',
    sessionId: deliveryRecord.opencodeSessionId,
    runtimePid: deliveryRecord.runtimePid ?? null,
    prePromptCursor: deliveryRecord.lastCanonicalCursor ?? null,
    diagnostics: mcpDiagnostics.map(teamDiagnosticToOutcomeString),
  })
  await assertStoredDeliveryAuthority(deliveryRecord, authority)
  const initialMcpReady = await openCodeSessionBridge.ensureSessionAppMcpReady(deliveryRecord, {
    attachIfMissing: true,
  })
  if (initialMcpReady.ok) {
    mcpRuntimePid = initialMcpReady.runtimePid
    mcpDiagnostics.push(
      teamDiagnostic(
        initialMcpReady.status === 'attached'
          ? 'opencode_send_mcp_reattached'
          : 'opencode_send_mcp_ready',
        initialMcpReady.status === 'attached'
          ? 'OpenCode app MCP was reattached before message delivery.'
          : 'OpenCode app MCP is connected for message delivery.',
        'info',
      ),
    )
    mcpDiagnostics.push(
      ...initialMcpReady.diagnostics.map(message =>
        teamDiagnostic('opencode_send_mcp_ready_detail', message, 'info'),
      ),
    )
    await markSendMessageOutcome(outcomeBase, {
      status: 'mcp_ready',
      sessionId: deliveryRecord.opencodeSessionId,
      runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
      prePromptCursor: deliveryRecord.lastCanonicalCursor ?? null,
      diagnostics: mcpDiagnostics.map(teamDiagnosticToOutcomeString),
    })
  } else {
    mcpDiagnostics.push(
      teamDiagnostic(
        'opencode_send_mcp_unavailable',
        [
          `OpenCode app MCP was not connected before message delivery (status=${initialMcpReady.status}, connected=${String(initialMcpReady.connected)}).`,
          ...initialMcpReady.diagnostics,
        ].join(' '),
        'warning',
      ),
    )
    if (authority) {
      throw new Error('OpenCode selected session app MCP is unavailable; relaunch the lane')
    }
    await openCodeSessionStore.markStale(teamId, laneId, memberName, 'app_mcp_unavailable', deliveryRecord)
    deliveryRecord = await openCodeSessionBridge.ensureSession({
      teamId,
      laneId,
      memberName,
      selectedModel: record.selectedModel,
      selectedVariant: record.selectedVariant,
      projectPath: record.projectPath,
      runId: asString(body.runId),
      toolApprovalMode: record.toolApprovalMode,
    })
    snapshot = authoritySnapshot ?? buildSendMessageStoredSessionSnapshot(projectPath, deliveryRecord)
    mcpDiagnostics.push(
      teamDiagnostic(
        'opencode_send_session_recreated_after_mcp_failure',
        'Recreated OpenCode session after app MCP was unavailable on the stored session.',
        'warning',
      ),
    )
    const recreatedMcpReady = await openCodeSessionBridge.ensureSessionAppMcpReady(deliveryRecord, {
      attachIfMissing: true,
    })
    if (!recreatedMcpReady.ok) {
      const mcpUnavailableDiagnostic = teamDiagnostic(
        'opencode_send_mcp_unavailable',
        [
          `OpenCode app MCP unavailable for ${teamId}/${laneId}/${memberName} after session recreate`,
          `(status=${recreatedMcpReady.status}, connected=${String(recreatedMcpReady.connected)}).`,
          ...recreatedMcpReady.diagnostics,
        ].join(' '),
        'error',
      )
      const cleanupDiagnostics = await markStaleAndReleaseSession(
        deliveryRecord,
        'app_mcp_unavailable_after_recreate',
        'opencode_send_unavailable_session_cleanup',
      )
      const diagnostics = [
        ...mcpDiagnostics,
        mcpUnavailableDiagnostic,
        ...cleanupDiagnostics,
      ]
      const responseObservation = reconcileFailedObservation(mcpUnavailableDiagnostic.message)
      await markSendMessageOutcome(outcomeBase, {
        status: 'failed_before_accept',
        sessionId: deliveryRecord.opencodeSessionId,
        runtimePid: deliveryRecord.runtimePid ?? null,
        prePromptCursor: deliveryRecord.lastCanonicalCursor ?? null,
        completedAt: nowIso(),
        error: responseObservation.reason ?? 'OpenCode app MCP unavailable',
        diagnostics: diagnostics.map(teamDiagnosticToOutcomeString),
      })
      return {
        snapshot,
        data: {
          accepted: false,
          sessionId: deliveryRecord.opencodeSessionId,
          memberName,
          ...(typeof deliveryRecord.runtimePid === 'number' && deliveryRecord.runtimePid > 0
            ? { runtimePid: deliveryRecord.runtimePid }
            : {}),
          prePromptCursor: deliveryRecord.lastCanonicalCursor ?? null,
          snapshotBoundary: buildSnapshotBoundaryStatus({ snapshot, responseObservation }),
          responseObservation,
          diagnostics,
        },
      }
    }
    mcpRuntimePid = recreatedMcpReady.runtimePid
    mcpDiagnostics.push(
      teamDiagnostic(
        recreatedMcpReady.status === 'attached'
          ? 'opencode_send_mcp_reattached'
          : 'opencode_send_mcp_ready',
        recreatedMcpReady.status === 'attached'
          ? 'OpenCode app MCP was reattached on the recreated session before message delivery.'
          : 'OpenCode app MCP is connected on the recreated session for message delivery.',
        'info',
      ),
    )
    mcpDiagnostics.push(
      ...recreatedMcpReady.diagnostics.map(message =>
        teamDiagnostic('opencode_send_mcp_ready_detail', message, 'info'),
      ),
    )
    await markSendMessageOutcome(outcomeBase, {
      status: 'mcp_ready',
      sessionId: deliveryRecord.opencodeSessionId,
      runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
      prePromptCursor: deliveryRecord.lastCanonicalCursor ?? null,
      diagnostics: mcpDiagnostics.map(teamDiagnosticToOutcomeString),
    })
  }
  const prePromptCursor = deliveryRecord.lastCanonicalCursor ?? null

  const groupChatId = asString(body.groupChatId)
  if (groupChatId) {
    const [capability] = await readLiveGroupChatRunProofs(snapshot, [deliveryRecord], undefined, authority?.ownedOAuthHost)
    if (!authority || !capability || capability.runId !== runId ||
        capability.runKey !== asString(body.groupRunKey) ||
        body.groupChatProtocolVersion !== 1 || !asString(body.groupMessageId) ||
        !asString(body.messageId) || body.messageId === body.groupMessageId) {
      throw new Error('GROUP_RECIPIENT_INCOMPATIBLE: current group bridge/run proof unavailable')
    }
    await assertStoredDeliveryAuthority(deliveryRecord, authority)
  }
  const identityReminder = runId
    ? buildOpenCodeRuntimeIdentityBlock({
      teamName: teamId,
      memberName,
      runId,
      runtimeSessionId: deliveryRecord.opencodeSessionId,
      purpose: 'reminder',
      groupChatId: asString(body.groupChatId),
    })
    : null

  let groupCatalog: unknown
  if (groupChatId && (snapshot.host || authority?.ownedOAuthHost)) {
    try {
      const launchConfig = await resolveOpenCodeGroupAppMcpLaunchConfig(snapshot)
      const binding = await readOpenCodeGroupControlBinding(snapshot, launchConfig)
      if (binding) groupCatalog = await readFreshGroupChatCatalog(teamId, memberName, binding)
    } catch { /* Unavailable is explicit in the handoff prompt. */ }
    await assertStoredDeliveryAuthority(deliveryRecord, authority)
  }
  const groupPrompt = groupChatId ? buildGroupMailboxPrompt({
    groupChatId, groupChatName: asString(body.groupChatName) ?? undefined,
    groupMessageId: asString(body.groupMessageId)!, messageId: asString(body.messageId)!,
    from: asString(body.from)!, text, timestamp: asString(body.timestamp)!,
  }, teamId, memberName, groupCatalog) : text
  const deliveryText = identityReminder ? `${identityReminder}\n\n${groupPrompt}` : groupPrompt
  const deliveryAgent = asString(body.agent) ?? OPEN_CODE_TEAMMATE_AGENT
  const noReply = body.noReply === true
  const settlementMode = body.settlementMode === 'acceptance' ? 'acceptance' : 'observed'
  let runtimePromptMessageId: string | null = null
  let turnSettled: OpenCodeTurnSettledSummary | null = null
  let promptEndpointAccepted = false
  const onPromptDefinitelyUnsubmitted = async (event: {
    sessionId: string; runtimePromptMessageId: string; error: unknown
  }) => {
    // Use the exact admitting prompt and immutable command identity. Do not
    // infer non-submission from the generic failure path or native history.
    await markSendMessageOutcome(outcomeBase, {
      status: 'failed_before_accept',
      sessionId: event.sessionId,
      runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
      prePromptCursor,
      runtimePromptMessageId: event.runtimePromptMessageId,
      definitelyUnsubmitted: { runtimePromptMessageId: event.runtimePromptMessageId },
      completedAt: nowIso(),
      error: event.error instanceof Error ? event.error.message : String(event.error),
      diagnostics: ['opencode_prompt_definitely_unsubmitted'],
    })
  }
  try {
    checkOperation()
    await assertStoredDeliveryAuthority(deliveryRecord, authority)
    checkOperation()
    if (noReply) {
      await openCodeSessionBridge.promptAsync(deliveryRecord, {
        text: deliveryText,
        parts: fileParts,
        agent: deliveryAgent,
        noReply: true,
        onPromptDefinitelyUnsubmitted,
        onPromptSubmitting: async event => {
          runtimePromptMessageId = event.runtimePromptMessageId
          await markSendMessageOutcome(outcomeBase, {
            status: 'prompt_submitting', sessionId: event.sessionId, runtimePromptMessageId,
            runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null, prePromptCursor,
          })
        },
      })
      promptEndpointAccepted = true
      const runtimePid = mcpRuntimePid ?? deliveryRecord.runtimePid ?? undefined
      const finalData: SendMessageCommandData = {
        accepted: true,
        ...(runId ? { runId } : {}),
        sessionId: deliveryRecord.opencodeSessionId,
        memberName,
        ...(runtimePid ? { runtimePid } : {}),
        prePromptCursor,
        ...(runtimePromptMessageId ? { runtimePromptMessageId } : {}),
        diagnostics: [
          ...mcpDiagnostics,
          teamDiagnostic(
            'opencode_send_no_reply_accepted',
            'OpenCode prompt_async accepted with noReply; no assistant turn will be observed.',
            'info',
          ),
        ],
        ...(commandEvidence.idempotencyKey ? { idempotencyKey: commandEvidence.idempotencyKey } : {}),
        manifestHighWatermark: commandEvidence.manifestHighWatermark,
        runtimeStoreManifestHighWatermark: commandEvidence.runtimeStoreManifestHighWatermark,
      }
      await markSendMessageOutcome(outcomeBase, {
        status: 'reconciled',
        sessionId: deliveryRecord.opencodeSessionId,
        runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
        prePromptCursor,
        // Acceptance must name the exact prompt admitted by onPromptSubmitting.
        runtimePromptMessageId,
        acceptedAt: nowIso(),
        completedAt: nowIso(),
        sendMessageData: finalData,
        diagnostics: finalData.diagnostics.map(teamDiagnosticToOutcomeString),
      }).catch(() => undefined)
      return {
        snapshot, deliveryRuntime: authority?.deliveryRuntime,
        data: finalData,
      }
    } else if (settlementMode === 'acceptance') {
      const prompted = await openCodeSessionBridge.promptAsyncUntilAccepted(deliveryRecord, {
        text: deliveryText,
        parts: fileParts,
        agent: deliveryAgent,
        noReply: false,
        onPromptDefinitelyUnsubmitted,
        onPromptSubmitting: async ({ sessionId, runtimePromptMessageId }) => {
          await markSendMessageOutcome(outcomeBase, {
            status: 'prompt_submitting',
            sessionId,
            runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
            prePromptCursor,
            runtimePromptMessageId,
            diagnostics: mcpDiagnostics.map(teamDiagnosticToOutcomeString),
          })
        },
        onPromptAccepted: async ({ sessionId, runtimePromptMessageId }) => {
          promptEndpointAccepted = true
          await markSendMessageOutcome(outcomeBase, {
            status: 'prompt_accepted',
            sessionId,
            runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
            prePromptCursor,
            runtimePromptMessageId,
            acceptedAt: nowIso(),
            diagnostics: [
              ...mcpDiagnostics.map(teamDiagnosticToOutcomeString),
              'opencode_send_settlement_acceptance',
            ],
          })
        },
      })
      runtimePromptMessageId = prompted.runtimePromptMessageId
      if (prompted.hookDiagnostics.length > 0) {
        mcpDiagnostics.push(
          ...prompted.hookDiagnostics.map(message =>
            teamDiagnostic('opencode_send_outcome_hook_failed', message, 'warning'),
          ),
        )
      }
    } else {
      const prompted = await openCodeSessionBridge.promptAsyncWithTurnSettled(deliveryRecord, {
        signal,
        text: deliveryText,
        parts: fileParts,
        agent: deliveryAgent,
        noReply: false,
        timeoutMs: OPENCODE_SEND_TURN_SETTLED_TIMEOUT_MS,
        idleTimeoutMs: OPENCODE_SEND_TURN_SETTLED_IDLE_TIMEOUT_MS,
        onPromptDefinitelyUnsubmitted,
        onPromptSubmitting: async ({ sessionId, runtimePromptMessageId }) => {
          await markSendMessageOutcome(outcomeBase, {
            status: 'prompt_submitting',
            sessionId,
            runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
            prePromptCursor,
            runtimePromptMessageId,
            diagnostics: mcpDiagnostics.map(teamDiagnosticToOutcomeString),
          })
        },
        onPromptAccepted: async ({ sessionId, runtimePromptMessageId }) => {
          promptEndpointAccepted = true
          await markSendMessageOutcome(outcomeBase, {
            status: 'prompt_accepted',
            sessionId,
            runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
            prePromptCursor,
            runtimePromptMessageId,
            acceptedAt: nowIso(),
          })
        },
        onTurnObserved: async ({ sessionId, runtimePromptMessageId }) => {
          await markSendMessageOutcome(outcomeBase, {
            status: 'turn_observed',
            sessionId,
            runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
            prePromptCursor,
            runtimePromptMessageId,
            turnObservedAt: nowIso(),
          })
        },
      })
      runtimePromptMessageId = prompted.runtimePromptMessageId
      turnSettled = prompted.turnSettled
      if (prompted.hookDiagnostics.length > 0) {
        mcpDiagnostics.push(
          ...prompted.hookDiagnostics.map(message =>
            teamDiagnostic('opencode_send_outcome_hook_failed', message, 'warning'),
          ),
        )
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    await markSendMessageOutcome(outcomeBase, {
      status: promptEndpointAccepted ? 'failed_after_accept' : 'failed_before_accept',
      sessionId: deliveryRecord.opencodeSessionId,
      runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
      prePromptCursor,
      runtimePromptMessageId,
      completedAt: nowIso(),
      error: message,
      diagnostics: [...mcpDiagnostics.map(teamDiagnosticToOutcomeString), message],
    }).catch(() => undefined)
    throw error
  }

  checkOperation()
  if (!noReply && settlementMode === 'acceptance') {
    const acceptedRuntimePid = mcpRuntimePid ?? deliveryRecord.runtimePid ?? undefined
    const finalData: SendMessageCommandData = {
      accepted: true,
      ...(runId ? { runId } : {}),
      sessionId: deliveryRecord.opencodeSessionId,
      memberName,
      ...(acceptedRuntimePid ? { runtimePid: acceptedRuntimePid } : {}),
      prePromptCursor,
      ...(runtimePromptMessageId ? { runtimePromptMessageId } : {}),
      diagnostics: [
        ...mcpDiagnostics,
        teamDiagnostic(
          'opencode_send_settlement_acceptance',
          'OpenCode prompt_async was accepted without waiting for the assistant turn; response observation remains delegated to durable app-side ledger reconciliation.',
          'info',
        ),
      ],
      ...(commandEvidence.idempotencyKey ? { idempotencyKey: commandEvidence.idempotencyKey } : {}),
      manifestHighWatermark: commandEvidence.manifestHighWatermark,
      runtimeStoreManifestHighWatermark: commandEvidence.runtimeStoreManifestHighWatermark,
    }
    await markSendMessageOutcome(outcomeBase, {
      status: 'prompt_accepted',
      sessionId: deliveryRecord.opencodeSessionId,
      runtimePid: mcpRuntimePid ?? deliveryRecord.runtimePid ?? null,
      prePromptCursor,
      runtimePromptMessageId,
      acceptedAt: nowIso(),
      sendMessageData: finalData,
      diagnostics: finalData.diagnostics.map(teamDiagnosticToOutcomeString),
    }).catch(() => undefined)
    checkOperation()
    await openCodeTurnSettledEmissionCoordinator.emitDelivery({
      record: deliveryRecord,
      runtimePromptMessageId,
      turnSettled,
      reconcileSummary: null,
    })
    return {
      snapshot, deliveryRuntime: authority?.deliveryRuntime,
      data: finalData,
    }
  }

  let runtimePid =
    typeof deliveryRecord.runtimePid === 'number' && deliveryRecord.runtimePid > 0
      ? deliveryRecord.runtimePid
      : mcpRuntimePid
  let reconcileDiagnostics: TeamDiagnostic[] = mcpDiagnostics
  let responseObservation: OpenCodeDeliveryResponseObservation | undefined
  let reconcileSummary: OpenCodeSessionReconcileSummary | null = null
  let emitRecord = deliveryRecord
  try {
    checkOperation()
    const reconciled = await raceOpenCodeAbortSignal(withTimeout(
      openCodeSessionBridge.reconcileSession(deliveryRecord, { limit: 50, signal, runtimePromptMessageId, remainingMs: deadline ? () => deadline.remainingMs() : undefined }),
      OPENCODE_SEND_RECONCILE_TIMEOUT_MS,
    ), signal)
    checkOperation()
    emitRecord = reconciled.record
    reconcileSummary = reconciled.summary
    runtimePid =
      typeof reconciled.record.runtimePid === 'number' && reconciled.record.runtimePid > 0
        ? reconciled.record.runtimePid
        : runtimePid
    reconcileDiagnostics = [
      ...mcpDiagnostics,
      ...reconciled.summary.diagnostics.map(message =>
        teamDiagnostic('opencode_send_reconcile', message, 'info'),
      ),
    ]
    responseObservation = observeOpenCodeDeliveryResponse({
      inboundMessageId: asString(body.messageId),
      groupChatId: asString(body.groupChatId), memberName, teamName: teamId,
      prePromptCursor,
      runtimePromptMessageId,
      summary: reconciled.summary,
    })
    if (isMessageSendToolErrorObservation(responseObservation)) {
      try {
        const reobserved = await reobserveAfterMessageSendToolErrorFallbackGrace({
          record: reconciled.record,
          signal, deadline,
          inboundMessageId: asString(body.messageId),
      groupChatId: asString(body.groupChatId), memberName, teamName: teamId,
          prePromptCursor,
          runtimePromptMessageId,
          timeoutMs: OPENCODE_SEND_RECONCILE_TIMEOUT_MS,
          limit: 50,
          diagnosticCode: 'opencode_send_reconcile',
        })
        checkOperation()
        emitRecord = reobserved.record
        reconcileSummary = reobserved.summary
        responseObservation = reobserved.responseObservation
        runtimePid =
          typeof reobserved.record.runtimePid === 'number' && reobserved.record.runtimePid > 0
            ? reobserved.record.runtimePid
            : runtimePid
        reconcileDiagnostics = [
          ...reconcileDiagnostics,
          ...reobserved.diagnostics,
        ]
      } catch (fallbackError) {
        const fallbackMessage = fallbackError instanceof Error
          ? fallbackError.message
          : String(fallbackError)
        reconcileDiagnostics = [
          ...reconcileDiagnostics,
          teamDiagnostic(
            'opencode_send_reconcile_message_send_tool_error_fallback_failed',
            fallbackMessage,
            'warning',
          ),
        ]
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    reconcileDiagnostics = [
      ...mcpDiagnostics,
      teamDiagnostic(
        'opencode_send_reconcile_failed_after_prompt_accept',
        message,
        'warning',
      ),
    ]
    responseObservation = reconcileFailedObservation(message)
  }
  checkOperation()
  if (!noReply) {
    checkOperation()
    await openCodeTurnSettledEmissionCoordinator.emitDelivery({
      record: emitRecord,
      runtimePromptMessageId,
      turnSettled,
      reconcileSummary,
      responseObservation,
    })
  }

  const finalData: SendMessageCommandData = {
    accepted: true,
    ...(runId ? { runId } : {}),
    sessionId: deliveryRecord.opencodeSessionId,
    memberName,
    ...(runtimePid ? { runtimePid } : {}),
    prePromptCursor,
    ...(runtimePromptMessageId ? { runtimePromptMessageId } : {}),
    ...(responseObservation
      ? {
          snapshotBoundary: buildSnapshotBoundaryStatus({ snapshot, responseObservation }),
          responseObservation,
        }
        : {}),
    diagnostics: reconcileDiagnostics,
    ...(commandEvidence.idempotencyKey ? { idempotencyKey: commandEvidence.idempotencyKey } : {}),
    manifestHighWatermark: commandEvidence.manifestHighWatermark,
    runtimeStoreManifestHighWatermark: commandEvidence.runtimeStoreManifestHighWatermark,
  }
  try {
    await markSendMessageOutcome(outcomeBase, {
      status: 'reconciled',
      sessionId: deliveryRecord.opencodeSessionId,
      runtimePid: runtimePid ?? null,
      prePromptCursor,
      runtimePromptMessageId,
      completedAt: nowIso(),
      sendMessageData: finalData,
      diagnostics: reconcileDiagnostics.map(teamDiagnosticToOutcomeString),
    })
  } catch (error) {
    finalData.diagnostics.push(
      teamDiagnostic(
        'opencode_send_outcome_reconciled_store_failed',
        error instanceof Error ? error.message : String(error),
        'warning',
      ),
    )
  }

  return {
    snapshot, deliveryRuntime: authority?.deliveryRuntime,
    data: finalData,
  }
}

async function runObserveMessageDelivery(
  envelope: BridgeEnvelope,
  authority?: Awaited<ReturnType<typeof probeStoredLaneAuthority>>,
  signal?: AbortSignal,
  deadline?: OpenCodeRuntimeDeadline,
): Promise<{
  snapshot: OpenCodeProvisioningSnapshot
  deliveryRuntime?: ReturnType<typeof createRuntimeSnapshot>
  data: ObserveMessageDeliveryCommandData
}> {
  const authoritySnapshot = authority?.snapshot
  const body = envelope.body
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const laneId = asString(body.laneId)
  const memberName = asString(body.memberName)
  const messageId = asString(body.messageId)
  const requestedSessionId = asString(body.sessionId)
  const runtimePromptMessageId = asString(body.runtimePromptMessageId)
  if (!teamId || !laneId || !memberName || !messageId) {
    throw new Error(
      'opencode.observeMessageDelivery requires teamId/teamName, laneId, memberName and messageId',
    )
  }

  const record = await openCodeSessionStore.get(teamId, laneId, memberName)
  if (!record) {
    throw new Error(`No stored OpenCode session record for ${teamId}/${laneId}/${memberName}`)
  }
  await assertStoredDeliveryAuthority(record, authority)
  const projectPath = asString(body.projectPath) ?? envelope.cwd
  if (await canonicalizeOpenCodeProjectPath(projectPath)
    !== await canonicalizeOpenCodeProjectPath(record.projectPath)
    || (record.profileScope?.purpose === 'launch_runtime'
      && (!record.runId || asString(body.runId) !== record.runId || isOpenCodeSessionStopped(record)))) {
    throw new Error('OpenCode delivery observation does not match active session authority')
  }
  const snapshot = authoritySnapshot ?? await openCodeProvisioningProbe.probe(projectPath, {
    toolApprovalMode: record.toolApprovalMode,
  })
  validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: createRuntimePreconditionSnapshot(snapshot, { deliveryRuntime: authority?.deliveryRuntime }),
  })

  await assertStoredDeliveryAuthority(record, authority)

  let runtimePid =
    typeof record.runtimePid === 'number' && record.runtimePid > 0 ? record.runtimePid : undefined
  const diagnostics: TeamDiagnostic[] = []
  let responseObservation: OpenCodeDeliveryResponseObservation
  try {
    signal?.throwIfAborted()
    deadline?.throwIfExpired()
    const limited = await raceOpenCodeAbortSignal(withTimeout(
      openCodeSessionBridge.reconcileSession(record, {
        limit: 80,
        sessionId: requestedSessionId, signal: signal ?? authority?.signal, runtimePromptMessageId,
        remainingMs: deadline ? () => deadline.remainingMs() : undefined,
      }),
      OPENCODE_OBSERVE_MESSAGE_TIMEOUT_MS,
    ), signal)
    signal?.throwIfAborted()
    deadline?.throwIfExpired()
    let observeRecord = limited.record
    runtimePid =
      typeof limited.record.runtimePid === 'number' && limited.record.runtimePid > 0
        ? limited.record.runtimePid
        : runtimePid
    diagnostics.push(
      ...limited.summary.diagnostics.map(message =>
        teamDiagnostic('opencode_observe_reconcile', message, 'info'),
      ),
    )
    responseObservation = observeOpenCodeDeliveryResponse({
      inboundMessageId: messageId,
      groupChatId: asString(body.groupChatId), memberName, teamName: teamId,
      prePromptCursor: asString(body.prePromptCursor),
      runtimePromptMessageId,
      summary: limited.summary,
    })

    if (responseObservation.needsFullHistory === true) {
      await assertStoredDeliveryAuthority(limited.record, authority)
      signal?.throwIfAborted()
      deadline?.throwIfExpired()
      const full = await raceOpenCodeAbortSignal(withTimeout(
        openCodeSessionBridge.reconcileSession(limited.record, {
          sessionId: requestedSessionId, signal: signal ?? authority?.signal, runtimePromptMessageId,
          remainingMs: deadline ? () => deadline.remainingMs() : undefined,
        }),
        OPENCODE_OBSERVE_MESSAGE_TIMEOUT_MS,
      ), signal)
      signal?.throwIfAborted()
      deadline?.throwIfExpired()
      observeRecord = full.record
      runtimePid =
        typeof full.record.runtimePid === 'number' && full.record.runtimePid > 0
          ? full.record.runtimePid
          : runtimePid
      diagnostics.push(
        ...full.summary.diagnostics.map(message =>
          teamDiagnostic('opencode_observe_full_reconcile', message, 'info'),
        ),
      )
      responseObservation = observeOpenCodeDeliveryResponse({
        inboundMessageId: messageId,
      groupChatId: asString(body.groupChatId), memberName, teamName: teamId,
        prePromptCursor: asString(body.prePromptCursor),
        runtimePromptMessageId,
        summary: full.summary,
      })
    }
    if (isMessageSendToolErrorObservation(responseObservation)) {
      try {
        const reobserved = await reobserveAfterMessageSendToolErrorFallbackGrace({
          record: observeRecord,
          inboundMessageId: messageId,
      groupChatId: asString(body.groupChatId), memberName, teamName: teamId,
          prePromptCursor: asString(body.prePromptCursor),
          runtimePromptMessageId,
          sessionId: requestedSessionId, signal: signal ?? authority?.signal, deadline,
          timeoutMs: OPENCODE_OBSERVE_MESSAGE_TIMEOUT_MS,
          limit: 80,
          diagnosticCode: 'opencode_observe_reconcile',
        })
        runtimePid =
          typeof reobserved.record.runtimePid === 'number' && reobserved.record.runtimePid > 0
            ? reobserved.record.runtimePid
            : runtimePid
        responseObservation = reobserved.responseObservation
        diagnostics.push(...reobserved.diagnostics)
      } catch (fallbackError) {
        signal?.throwIfAborted()
        deadline?.throwIfExpired()
        const fallbackMessage = fallbackError instanceof Error
          ? fallbackError.message
          : String(fallbackError)
        diagnostics.push(
          teamDiagnostic(
            'opencode_observe_reconcile_message_send_tool_error_fallback_failed',
            fallbackMessage,
            'warning',
          ),
        )
      }
    }
  } catch (error) {
    signal?.throwIfAborted()
    deadline?.throwIfExpired()
    const message = error instanceof Error ? error.message : String(error)
    diagnostics.push(teamDiagnostic('opencode_observe_reconcile_failed', message, 'warning'))
    responseObservation = reconcileFailedObservation(message)
  }

  await assertStoredDeliveryAuthority(record, authority)
  signal?.throwIfAborted()
  deadline?.throwIfExpired()
  return {
    snapshot, deliveryRuntime: authority?.deliveryRuntime,
    data: {
      observed: true,
      sessionId: requestedSessionId ?? record.opencodeSessionId,
      memberName,
      ...(runtimePid ? { runtimePid } : {}),
      ...(runtimePromptMessageId ? { runtimePromptMessageId } : {}),
      snapshotBoundary: buildSnapshotBoundaryStatus({ snapshot, responseObservation }),
      responseObservation,
      diagnostics,
    },
  }
}

async function runAnswerPermission(envelope: BridgeEnvelope) {
  const body = envelope.body
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const memberName = asString(body.memberName)
  const requestId = asString(body.requestId)
  const decision = asString(body.decision)
  if (!teamId || !requestId || (decision !== 'allow' && decision !== 'always' && decision !== 'reject')) {
    throw new Error('opencode.answerPermission requires teamId/teamName, requestId and allow/always/reject decision')
  }
  const snapshot = await openCodeProvisioningProbe.probe(
    asString(body.projectPath) ?? envelope.cwd,
  )
  const commandEvidence = validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: createRuntimePreconditionSnapshot(snapshot),
  })
  const laneId = parseOpenCodeBridgePreconditions(body.preconditions)?.laneId ?? asString(body.laneId)
  const candidates = memberName
    ? (
      laneId
        ? [await openCodeSessionStore.get(teamId, laneId, memberName)]
        : (await openCodeSessionStore.list()).filter(
          record => record.teamId === teamId && record.memberName === memberName,
        )
    )
    : (await openCodeSessionStore.list()).filter(
      record => record.teamId === teamId && (!laneId || (record.laneId ?? 'primary') === laneId),
    )
  if (!laneId && candidates.filter((candidate): candidate is OpenCodeSessionRecord => candidate !== null).length > 1) {
    throw new Error(`Multiple OpenCode lanes exist for ${teamId}; laneId is required`)
  }
  const record = candidates.find((candidate): candidate is OpenCodeSessionRecord => candidate !== null)
  if (!record) {
    throw new Error(`No OpenCode session record found for ${teamId}`)
  }
  if (laneId && (record.laneId ?? 'primary') !== laneId) {
    throw new Error('OpenCode bridge selected session laneId does not match command laneId')
  }
  validateOpenCodeBridgeStateChangingPreconditions({
    body,
    runtime: { ...createRuntimePreconditionSnapshot(snapshot), activeRunId: record.runId },
    requireActiveRunAuthority: true,
  })
  await openCodeSessionBridge.answerPermission(record, { requestId, decision })
  const laneRecords = (await openCodeSessionStore.list()).filter(
    candidate => candidate.teamId === record.teamId && candidate.laneId === record.laneId,
  )
  const selectedModel = record.selectedModel
  const members: Record<string, LaunchMemberDraft> = {}
  const diagnostics: TeamDiagnostic[] = []
  for (const laneRecord of laneRecords) {
    try {
      const reconciled = await openCodeSessionBridge.reconcileSession(laneRecord, { limit: 50 })
      members[laneRecord.memberName] = {
        sessionId: laneRecord.opencodeSessionId,
        launchState: bridgeStateFromSummary(laneRecord, reconciled.summary),
        bootstrapEvidenceSource: resolvedOpenCodeBootstrapEvidenceSource(laneRecord),
        bootstrapMode: resolvedOpenCodeBootstrapMode(laneRecord),
        ...(reconciled.summary.pendingPermissionRequestIds.length > 0
          ? { pendingPermissionRequestIds: [...new Set(reconciled.summary.pendingPermissionRequestIds)] }
          : {}),
        ...(reconciled.summary.pendingPermissions?.length
          ? { pendingPermissions: reconciled.summary.pendingPermissions }
          : {}),
        ...(typeof reconciled.record?.runtimePid === 'number' && reconciled.record.runtimePid > 0
          ? { runtimePid: reconciled.record.runtimePid }
          : typeof laneRecord.runtimePid === 'number' && laneRecord.runtimePid > 0
            ? { runtimePid: laneRecord.runtimePid }
            : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
              ? { runtimePid: snapshot.host.pid }
              : {}),
        evidence: evidenceFromSummary(laneRecord, reconciled.summary),
        diagnostics: reconciled.summary.diagnostics,
      }
      diagnostics.push(
        ...reconciled.summary.diagnostics.map(message =>
          teamDiagnostic('permission_reconcile', `${laneRecord.memberName}: ${message}`, 'info'),
        ),
      )
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      members[laneRecord.memberName] = {
        sessionId: laneRecord.opencodeSessionId,
        launchState: 'failed',
        ...(typeof laneRecord.runtimePid === 'number' && laneRecord.runtimePid > 0
          ? { runtimePid: laneRecord.runtimePid }
          : typeof snapshot.host?.pid === 'number' && snapshot.host.pid > 0
            ? { runtimePid: snapshot.host.pid }
            : {}),
        evidence: [{ kind: 'member_reconcile_failed', observedAt: nowIso() }],
        diagnostics: [reason],
      }
      diagnostics.push(teamDiagnostic('permission_reconcile_failed', `${laneRecord.memberName}: ${reason}`, 'error'))
    }
  }
  return {
    snapshot,
    data: buildTeamLaunchData({
      runId: asString(body.runId) ?? 'unknown',
      selectedModel,
      members,
      diagnostics,
      commandEvidence,
    }),
  }
}

async function runListPermissions(envelope: BridgeEnvelope) {
  const snapshot = await openCodeProvisioningProbe.probe(envelope.cwd)
  let permissions: OpenCodePendingPermission[] = []
  if (snapshot.host) {
    const body = envelope.body
    const teamId = asString(body.teamId) ?? asString(body.teamName)
    const laneId = asString(body.laneId)
    const memberName = asString(body.memberName)
    const sessionId = asString(body.sessionId)
    let records = await openCodeSessionStore.list()
    if (teamId) {
      records = records.filter(record => record.teamId === teamId)
      if (laneId) {
        records = records.filter(record => record.laneId === laneId)
      }
      if (memberName) {
        records = records.filter(record => record.memberName === memberName)
      }
      if (sessionId) {
        records = records.filter(record => record.opencodeSessionId === sessionId)
      }
    }
    if (!laneId && teamId) {
      const laneCount = new Set(records.map(record => record.laneId)).size
      if (laneCount > 1) {
        throw new Error(`Multiple OpenCode lanes exist for ${teamId}; laneId is required`)
      }
    }
    if (records.length > 0) {
      const requestIds = new Set<string>()
      const permissionByRequestId = new Map<string, OpenCodePendingPermission>()
      for (const record of records) {
        const reconciled = await openCodeSessionBridge.reconcileSession(record, { limit: 1 })
        for (const permission of reconciled.summary.pendingPermissions ?? []) {
          const requestID = permission.requestId.trim()
          if (requestID) {
            requestIds.add(requestID)
            permissionByRequestId.set(requestID, {
              ...permission.raw,
              sessionID: permission.sessionId ?? record.opencodeSessionId,
            })
          }
        }
        for (const requestID of reconciled.summary.pendingPermissionRequestIds) {
          if (requestID.trim()) {
            const trimmedRequestID = requestID.trim()
            requestIds.add(trimmedRequestID)
            if (!permissionByRequestId.has(trimmedRequestID)) {
              permissionByRequestId.set(trimmedRequestID, {
                requestID: trimmedRequestID,
                sessionID: record.opencodeSessionId,
              })
            }
          }
        }
      }
      permissions = [...requestIds].map(requestID => permissionByRequestId.get(requestID) ?? { requestID })
    }
  }
  return {
    snapshot,
    data: {
      permissions: normalizeOpenCodePermissions(permissions),
    },
  }
}

async function runTranscript(envelope: BridgeEnvelope) {
  const body = envelope.body
  const teamId = asString(body.teamId) ?? asString(body.teamName)
  const laneId = asString(body.laneId)
  const memberName = asString(body.memberName)
  const sessionId = asString(body.sessionId)
  if (!teamId || !memberName) {
    throw new Error('opencode.getRuntimeTranscript requires teamId/teamName and memberName')
  }
  const matchesSession = (candidate: OpenCodeSessionRecord): boolean =>
    !sessionId || candidate.opencodeSessionId === sessionId
  const record = laneId
    ? await openCodeSessionStore.get(teamId, laneId, memberName)
    : (await openCodeSessionStore.list()).find(
      candidate => candidate.teamId === teamId && candidate.memberName === memberName && matchesSession(candidate),
    ) ?? null
  if (laneId && record && !matchesSession(record)) {
    throw new Error(
      `Stored OpenCode session record for ${teamId}/${laneId}/${memberName} does not match sessionId ${sessionId}`,
    )
  }
  if (!laneId) {
    const candidateCount = (await openCodeSessionStore.list()).filter(
      candidate => candidate.teamId === teamId && candidate.memberName === memberName && matchesSession(candidate),
    ).length
    if (sessionId && candidateCount === 0) {
      throw new Error(`No stored OpenCode session record for ${teamId}/${memberName} with session ${sessionId}`)
    }
    if (candidateCount > 1) {
      throw new Error(`Multiple OpenCode lanes exist for ${teamId}/${memberName}; laneId is required`)
    }
  }
  if (!record) {
    throw new Error(`No stored OpenCode session record for ${teamId}/${memberName}`)
  }
  const result = await openCodeSessionBridge.projectLogMessages(record, { limit: 100 })
  const snapshot = buildTranscriptStoredSessionSnapshot(envelope.cwd, result.record)
  return {
    snapshot,
    data: {
      sessionId: result.record.opencodeSessionId,
      durableState: result.summary.durableState,
      messages: result.summary.messages,
      logProjection: result.logProjection,
      diagnostics: result.summary.diagnostics,
    },
  }
}

async function runCommandStatus(envelope: BridgeEnvelope): Promise<{
  snapshot: OpenCodeProvisioningSnapshot
  data: CommandStatusCommandData
}> {
  const body = envelope.body
  const snapshot = await buildCommandStatusReadOnlySnapshot(asString(body.projectPath) ?? envelope.cwd)
  const originalRequestId = asString(body.originalRequestId) ?? asString(body.requestId)
  const deliveryAttemptId = asString(body.deliveryAttemptId)
  if (!originalRequestId && !deliveryAttemptId) {
    return {
      snapshot,
      data: {
        status: 'unknown',
        safeToRetry: false,
        accepted: false,
        diagnostics: ['opencode.commandStatus requires originalRequestId or deliveryAttemptId.'],
      },
    }
  }

  const query = await openCodeCommandOutcomeStore.query({
    requestId: originalRequestId,
    deliveryAttemptId,
  })
  if (!query.record) {
    const preconditionMismatch = query.diagnostics.some(diagnostic =>
      diagnostic.includes('matched different requestId and deliveryAttemptId'),
    )
    return {
      snapshot,
      data: {
        status: preconditionMismatch ? 'precondition_mismatch' : 'unknown',
        safeToRetry: false,
        accepted: false,
        ...(originalRequestId ? { originalRequestId } : {}),
        ...(deliveryAttemptId ? { deliveryAttemptId } : {}),
        diagnostics: query.diagnostics.length
          ? query.diagnostics
          : ['No orchestrator-side command outcome record matched the requested OpenCode command.'],
      },
    }
  }

  const mismatchReason = commandStatusMismatchReason(query.record, body)
  if (mismatchReason) {
    return {
      snapshot,
      data: {
        status: 'precondition_mismatch',
        safeToRetry: false,
        accepted: false,
        originalRequestId: query.record.requestId,
        ...(query.record.deliveryAttemptId ? { deliveryAttemptId: query.record.deliveryAttemptId } : {}),
        diagnostics: [...query.diagnostics, `OpenCode command status ${mismatchReason}.`],
      },
    }
  }

  let status = commandStatusFromOutcomeStatus(query.record.status)
  let accepted = isAcceptedOutcomeStatus(status)
  const diagnostics = [...query.diagnostics, ...query.record.diagnostics]

  if (status === 'prompt_submitting' && query.record.runtimePromptMessageId) {
    const proof = await findPromptAcceptedEvidenceReadOnly({
      record: query.record,
      runtimePromptMessageId: query.record.runtimePromptMessageId,
    })
    diagnostics.push(...proof.diagnostics)
    if (proof.accepted) {
      status = 'prompt_accepted'
      accepted = true
      diagnostics.push(`OpenCode prompt acceptance recovered from ${proof.source}.`)
    }
  }

  const safeToRetry = accepted
    ? false
    : status === 'prompt_submitting'
      ? false
      : status === 'failed_before_accept'
        ? true
        : query.record.safeToRetry

  return {
    snapshot,
    data: {
      status,
      safeToRetry,
      accepted,
      originalRequestId: query.record.requestId,
      ...(query.record.deliveryAttemptId ? { deliveryAttemptId: query.record.deliveryAttemptId } : {}),
      ...(query.record.sessionId ? { sessionId: query.record.sessionId } : {}),
      ...(typeof query.record.runtimePid === 'number' && query.record.runtimePid > 0
        ? { runtimePid: query.record.runtimePid }
        : {}),
      ...(query.record.runtimePromptMessageId
        ? { runtimePromptMessageId: query.record.runtimePromptMessageId }
        : {}),
      ...(query.record.prePromptCursor !== null
        ? { prePromptCursor: query.record.prePromptCursor }
        : {}),
      ...(query.record.sendMessageData
        ? { sendMessageData: outcomeSendMessageDataToCommandData(query.record.sendMessageData) }
        : {}),
      diagnostics,
    },
  }
}

function stopRecoveryRequest(envelope: BridgeEnvelope): OpenCodeStopRequest {
  const request = parseOpenCodeStopRequest(envelope.body.stopRecovery)
  const target = request.target
  if (envelope.cwd !== target.projectPath) throw new Error('OpenCode Stop target project mismatch')
  if (envelope.command === 'opencode.stopTeam') {
    const preconditions = parseOpenCodeBridgePreconditions(envelope.body.preconditions)
    if (request.originalRequestId !== envelope.requestId
      || target.teamId !== (asString(envelope.body.teamId) ?? asString(envelope.body.teamName))
      || target.laneId !== envelope.body.laneId || target.runId !== envelope.body.runId
      || (envelope.body.projectPath !== undefined && target.projectPath !== envelope.body.projectPath)
      || target.capabilitySnapshotId !== expectedCapabilitySnapshotId(envelope.body)
      || target.expectedBehaviorFingerprint !== preconditions?.expectedBehaviorFingerprint
      || request.idempotencyKey !== preconditions?.idempotencyKey) {
      throw new Error('OpenCode Stop original request/target mismatch')
    }
  }
  return request
}

async function handleEnvelope(
  envelope: BridgeEnvelope,
  runtimeDeadline?: OpenCodeRuntimeDeadline,
  externalSignal?: AbortSignal,
) {
  switch (envelope.command) {
    case 'opencode.handshake': {
      const expectedManifestHighWatermark = parseOptionalOpenCodeManifestHighWatermark(
        envelope.body.expectedManifestHighWatermark, 'expectedManifestHighWatermark',
      )
      const lightweightLaunchHandshake = shouldUseLightweightLaunchHandshake(envelope.body)
      let snapshot: OpenCodeProvisioningSnapshot | null = null
      let confirmedStopRuntime: ConfirmedStopRuntime | undefined
      let deliveryRuntime: ReturnType<typeof createRuntimeSnapshot> | undefined
      let groupChatRunProofs: OpenCodeGroupChatRunProof[] = []
      if (envelope.body.requiredCommand === 'opencode.stopOutcome'
        || envelope.body.requiredCommand === 'opencode.reconcileStop') {
        // Recovery negotiation must remain available after the original host exits.
        // No host acquisition/probe, and no claim of current launch authority.
      } else if (!lightweightLaunchHandshake && envelope.body.requiredCommand === 'opencode.launchTeam') {
        const selected = parseOpenCodeProviderScopedModelRef(asString(envelope.body.selectedModel))
        if (!selected) {
          throw new Error('OpenCode launch handshake requires a provider-qualified selectedModel')
        }
        if ((selected.providerId === 'kiro' || selected.providerId === 'cursor-acp')
          && !(await resolveManagedCursorLaunchSupport(selected.providerId)).supported) {
          throw new Error(`OpenCode launch handshake does not support extension-bound provider ${selected.providerId}`)
        }
        const mode = envelope.body.toolApprovalMode
        if (mode !== undefined && mode !== 'auto' && mode !== 'manual') {
          throw new Error('OpenCode launch handshake toolApprovalMode must be auto or manual')
        }
        // Read the same selected launch scope as readiness. A broad inventory
        // profile has a different config/provider identity and cannot attest it.
        const probeOptions = {
          selectedModel: selected.raw,
          toolApprovalMode: mode === 'manual' ? 'manual' as const : 'auto' as const,
        }
        const retained = runtimeDeadline
          ? await runtimeDeadline.runPhase('host_start', phaseContext =>
              openCodeProvisioningProbe.probeRetainingHost(envelope.cwd, {
                ...probeOptions,
                phaseContext,
              }))
          : await openCodeProvisioningProbe.probeRetainingHost(envelope.cwd, probeOptions)
        try {
          snapshot = retained.snapshot
          assertOpenCodeLaunchRuntimeAvailable(snapshot)
        } finally {
          await retained.release()
        }
      } else if (envelope.body.requiredCommand === 'opencode.reconcileTeam'
        || envelope.body.requiredCommand === 'opencode.stopTeam'
        || envelope.body.requiredCommand === 'opencode.sendMessage'
        || envelope.body.requiredCommand === 'opencode.observeMessageDelivery') {
        if (!runtimeDeadline) throw new Error('OpenCode lane authority deadline was not initialized')
        await withStoredLaneAuthority(envelope, envelope.body.requiredCommand as string,
          runtimeDeadline, externalSignal, async retained => {
            snapshot = retained.snapshot
            confirmedStopRuntime = retained.confirmedStopRuntime
            deliveryRuntime = retained.deliveryRuntime
            if (envelope.body.requiredCommand !== 'opencode.stopTeam') {
              groupChatRunProofs = await readLiveGroupChatRunProofs(retained.snapshot, retained.records, {
                signal: retained.signal ?? runtimeDeadline.signal,
                remainingMs: () => runtimeDeadline.remainingMs(),
                throwIfExpired: () => runtimeDeadline.throwIfExpired('mcp_preflight'),
                phase: 'mcp_preflight',
              }, retained.ownedOAuthHost)
              for (const capability of groupChatRunProofs) {
                const record = retained.records.find(row => row.memberName === capability.memberName)!
                await assertStoredDeliveryAuthority(record, retained)
              }
            }
          })
      } else if (!lightweightLaunchHandshake) {
        snapshot = await openCodeProvisioningProbe.probe(envelope.cwd, {
          disposeHostOnRelease: shouldDisposeBridgeProbeHostOnRelease(),
        })
      }
      const identity = createBridgeServerIdentity(snapshot, {
        confirmedStopRuntime, deliveryRuntime,
        groupChatRunProof: asString(envelope.body.memberName)
          ? groupChatRunProofs.find(proof => proof.memberName === asString(envelope.body.memberName))
          : groupChatRunProofs.length === 1 ? groupChatRunProofs[0] : undefined,
        // Every handshake that carries the app's manifest high watermark gets it
        // back unchanged, whatever command it negotiates.
        runtimeStoreManifestHighWatermark: expectedManifestHighWatermark,
      })
      const handshake = {
        schemaVersion: BRIDGE_SCHEMA_VERSION,
        requestId: envelope.requestId,
        client: envelope.body.client ?? identity,
        server: identity,
        agreedProtocolVersion: 1,
        acceptedCommands: SUPPORTED_COMMANDS,
        stopRecoveryContractVersion: OPENCODE_STOP_RECOVERY_CONTRACT_VERSION,
        serverTime: nowIso(),
        identityHash: '',
      }
      handshake.identityHash = hashStable({
        ...handshake,
        identityHash: undefined,
      })
      return { snapshot, confirmedStopRuntime, deliveryRuntime, data: handshake }
    }
    case 'opencode.readiness':
      if (!runtimeDeadline) {
        throw new Error('OpenCode readiness deadline was not initialized')
      }
      return runReadiness(envelope, runtimeDeadline)
    case 'opencode.reapUnleasedCursorAgentTrees':
      return runCursorAgentReap(envelope)
    case 'opencode.cleanupStartupHosts':
    case 'opencode.cleanupHosts':
      return runCleanupHosts(envelope)
    case 'opencode.launchTeam':
      if (!runtimeDeadline) {
        throw new Error('OpenCode launch preflight deadline was not initialized')
      }
      return runLaunch(envelope, runtimeDeadline, externalSignal)
    case 'opencode.reconcileTeam':
      return runReconcile(envelope)
    case 'opencode.stopOutcome': {
      const request = stopRecoveryRequest(envelope)
      return { snapshot: null, data: await openCodeSessionStore.lookupStop(request, runtimeDeadline
        ? (externalSignal ? AbortSignal.any([externalSignal, runtimeDeadline.signal]) : runtimeDeadline.signal) : externalSignal) }
    }
    case 'opencode.reconcileStop': {
      const request = stopRecoveryRequest(envelope)
      return { snapshot: null, data: await openCodeSessionStore.reconcileStop(request,
        () => readOpenCodeLegacyStopCapability({ teamsPath: getTeamsDir(), ...request.target }), runtimeDeadline
          ? (externalSignal ? AbortSignal.any([externalSignal, runtimeDeadline.signal]) : runtimeDeadline.signal) : externalSignal) }
    }
    case 'opencode.stopTeam':
      if (!runtimeDeadline) {
        throw new Error('OpenCode stop deadline was not initialized')
      }
      if (envelope.body.stopRecovery !== undefined) {
        const request = stopRecoveryRequest(envelope)
        const previous = await openCodeSessionStore.lookupStop(request, runtimeDeadline
        ? (externalSignal ? AbortSignal.any([externalSignal, runtimeDeadline.signal]) : runtimeDeadline.signal) : externalSignal)
        if (previous.status === 'completed') {
          return { snapshot: null, confirmedStopRuntime: previous.receipt.runtime, data: previous.receipt.data }
        }
        if (previous.status !== 'unknown') throw new Error(`OpenCode Stop ${previous.status}; query stopOutcome/reconcileStop`)
        return runStop(envelope, runtimeDeadline, externalSignal, request)
      }
      return runStop(envelope, runtimeDeadline, externalSignal)
    case 'opencode.sendMessage':
      if (expectedCapabilitySnapshotId(envelope.body)) {
        if (!runtimeDeadline) throw new Error('OpenCode delivery authority deadline was not initialized')
        return withStoredLaneAuthority(envelope, envelope.command, runtimeDeadline, externalSignal,
          retained => runSendMessage(envelope, retained, externalSignal ? AbortSignal.any([externalSignal, runtimeDeadline.signal]) : runtimeDeadline.signal, runtimeDeadline))
      }
      return runSendMessage(envelope, undefined, runtimeDeadline
        ? (externalSignal ? AbortSignal.any([externalSignal, runtimeDeadline.signal]) : runtimeDeadline.signal) : externalSignal, runtimeDeadline)
    case 'opencode.observeMessageDelivery': {
      const record = await openCodeSessionStore.get(asString(envelope.body.teamId) ?? asString(envelope.body.teamName) ?? '',
        asString(envelope.body.laneId) ?? '', asString(envelope.body.memberName) ?? '')
      if (record?.profileScope?.purpose === 'launch_runtime') {
        if (!runtimeDeadline) throw new Error('OpenCode observation authority deadline was not initialized')
        return withStoredLaneAuthority(envelope, envelope.command, runtimeDeadline, externalSignal,
          retained => runObserveMessageDelivery(envelope, retained,
            externalSignal ? AbortSignal.any([externalSignal, runtimeDeadline.signal]) : runtimeDeadline.signal,
            runtimeDeadline))
      }
      return runObserveMessageDelivery(envelope)
    }
    case 'opencode.answerPermission':
      return runAnswerPermission(envelope)
    case 'opencode.listRuntimePermissions':
      return runListPermissions(envelope)
    case 'opencode.getRuntimeTranscript':
      return runTranscript(envelope)
    case 'opencode.backfillTaskLedger': {
      const snapshot = await openCodeProvisioningProbe.probe(envelope.cwd)
      const result = await openCodeLedgerBridgeService.backfill({
        teamId: asString(envelope.body.teamId) ?? undefined,
        teamName: asString(envelope.body.teamName) ?? asString(envelope.body.teamId) ?? '',
        taskId: asString(envelope.body.taskId) ?? undefined,
        taskDisplayId: asString(envelope.body.taskDisplayId) ?? undefined,
        memberName: asString(envelope.body.memberName) ?? undefined,
        laneId: asString(envelope.body.laneId) ?? undefined,
        projectDir: asString(envelope.body.projectDir) ?? undefined,
        workspaceRoot: asString(envelope.body.workspaceRoot) ?? undefined,
        deliveryContextPath: asString(envelope.body.deliveryContextPath) ?? undefined,
        deliveryContextHash: asString(envelope.body.deliveryContextHash) ?? undefined,
        attributionMode: asString(envelope.body.attributionMode) === 'strict-delivery' ? 'strict-delivery' : 'compatible',
        dryRun: envelope.body.dryRun === true,
      })
      return { snapshot, data: result }
    }
    case 'opencode.commandStatus':
      return runCommandStatus(envelope)
    case 'opencode.recoverDeliveryJournal': {
      const snapshot = await openCodeProvisioningProbe.probe(envelope.cwd)
      return {
        snapshot,
        data: openCodeDeliveryJournalRecoveryData(),
      }
    }
  }
}


export async function executeOpenCodeBridgeCommandEnvelope(
  input: unknown,
  options: { signal?: AbortSignal } = {},
) {
  const startedAtMs = Date.now()
  let envelope: BridgeEnvelope
  try {
    envelope = validateEnvelope(input)
  } catch (error) {
    const fallbackEnvelope: BridgeEnvelope = {
      schemaVersion: BRIDGE_SCHEMA_VERSION,
      requestId: asString(asRecord(input)?.requestId) ?? 'invalid-request',
      command: 'opencode.readiness',
      cwd: process.cwd(),
      startedAt: nowIso(),
      timeoutMs: 0,
      body: {},
    }
    return failure(
      fallbackEnvelope,
      'invalid_input',
      error instanceof Error ? error.message : String(error),
      startedAtMs,
      false,
    )
  }

  const runtimeDeadline = (
    envelope.command === 'opencode.readiness'
    || envelope.command === 'opencode.launchTeam'
    || envelope.command === 'opencode.stopTeam'
    || envelope.command === 'opencode.stopOutcome'
    || envelope.command === 'opencode.reconcileStop'
    || envelope.command === 'opencode.observeMessageDelivery'
    || envelope.command === 'opencode.sendMessage'
    || (envelope.command === 'opencode.handshake'
      && ['opencode.launchTeam', 'opencode.reconcileTeam', 'opencode.stopTeam', 'opencode.sendMessage', 'opencode.observeMessageDelivery']
        .includes(envelope.body.requiredCommand as string)
      && !shouldUseLightweightLaunchHandshake(envelope.body))
  )
    ? new OpenCodeRuntimeDeadline(envelope.timeoutMs > 0 ? envelope.timeoutMs : 300_000)
    : undefined
  try {
    const result = await handleEnvelope(envelope, runtimeDeadline, options.signal)
    if (envelope.command === 'opencode.readiness') {
      runtimeDeadline?.throwIfExpired()
    }
    return success(envelope, result.data, startedAtMs, result.snapshot, [],
      'deliveryRuntime' in result && result.deliveryRuntime ? result.deliveryRuntime
        : 'confirmedStopRuntime' in result ? result.confirmedStopRuntime : undefined)
  } catch (error) {
    const deadlineError = isOpenCodeRuntimeDeadlineError(error) ? error : null
    const lockFailure = deadlineError ? null : safeOpenCodeLockFailure(error)
    const message = nonblankFailureMessage(lockFailure
      ? formatOpenCodeLockFailure(lockFailure)
      : error instanceof Error ? error.message : String(error))
    return failure(
      envelope,
      deadlineError ? 'timeout' : 'provider_error',
      message,
      startedAtMs,
      true,
      [diagnostic(message, 'error')],
      deadlineError?.toDetails() ?? lockFailure ?? undefined,
    )
  } finally {
    runtimeDeadline?.dispose()
  }
}
