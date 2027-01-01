import { buildOpenCodeMessagePageCursor } from './OpenCodeMessagePageCursor.js'
import { OPEN_CODE_LOADING_TIMEOUT_MS } from './OpenCodeLoadingBudget.js'
import { readOpenCodeBoundedHttpResponse } from './OpenCodeBoundedHttpResponse.js'
import { productionOpenCodeFetch } from './native/OpenCodeNativeRequestLease.js'
import type { OpenCodeClientRequestContext } from './OpenCodeClientRequestContext.js'
export type { OpenCodeClientRequestContext } from './OpenCodeClientRequestContext.js'
import type {
  OpenCodeAgentResponse,
  OpenCodeApiAuthInput,
  OpenCodeConfigProvidersResponse,
  OpenCodeConfigResponse,
  OpenCodeMessage,
  OpenCodeMcpResponse,
  OpenCodeMcpServerConfig,
  OpenCodePendingPermission,
  OpenCodeProviderAuthMethod,
  OpenCodeProviderOAuthAuthorization,
  OpenCodeProviderOAuthAuthorizeInput,
  OpenCodeProviderOAuthCallbackInput,
  OpenCodeProviderResponse,
  OpenCodeServerDocResponse,
  OpenCodeSessionStatusInput,
  OpenCodeSessionSummary,
} from './types.js'

export type OpenCodeClient = {
  getConfig(): Promise<OpenCodeConfigResponse>
  getConfigProviders(options?: { initializeInstance?: boolean }): Promise<OpenCodeConfigProvidersResponse>
  getProviders(): Promise<OpenCodeProviderResponse>
  getProviderAuth(): Promise<Record<string, OpenCodeProviderAuthMethod[]>>
  getServerDoc(): Promise<OpenCodeServerDocResponse>
  authorizeProviderOAuth(
    providerId: string,
    body: OpenCodeProviderOAuthAuthorizeInput,
  ): Promise<OpenCodeProviderOAuthAuthorization>
  completeProviderOAuth(
    providerId: string,
    body: OpenCodeProviderOAuthCallbackInput,
  ): Promise<boolean>
  setProviderAuth(providerId: string, body: OpenCodeApiAuthInput): Promise<boolean>
  deleteProviderAuth(providerId: string): Promise<boolean>
  listAgents(): Promise<OpenCodeAgentResponse[]>
  getMcp(): Promise<OpenCodeMcpResponse>
  addMcp?(name: string, config: OpenCodeMcpServerConfig): Promise<OpenCodeMcpResponse>
  connectMcp?(name: string): Promise<OpenCodeMcpResponse>
  createSession(body?: { parentID?: string; title?: string }): Promise<OpenCodeSessionSummary>
  getSession(id: string): Promise<OpenCodeSessionSummary>
  getSessionStatus(): Promise<Record<string, OpenCodeSessionStatusInput>>
  getSessionMessages(id: string, limit?: number, before?: string): Promise<OpenCodeMessage[]>
  getSessionMessage?(id: string, messageID: string): Promise<OpenCodeMessage | null>
  getPermissions(): Promise<OpenCodePendingPermission[]>
  listExperimentalToolIds(input?: {
    directory?: string | null
    workspace?: string | null
  }): Promise<string[]>
  listExperimentalTools(input: {
    directory?: string | null
    workspace?: string | null
    provider: string
    model: string
  }): Promise<Array<{ id?: string; name?: string; parameters?: unknown }>>
  answerPermission(body: {
    requestId: string
    sessionId?: string | null
    decision: 'allow' | 'always' | 'reject'
    message?: string
  }): Promise<unknown>
  sendSessionMessage(
    id: string,
    body: {
      messageID?: string
      agent?: string
      noReply?: boolean
      system?: string
      tools?: Record<string, boolean>
      variant?: string
      model?: {
        providerID: string
        modelID: string
      }
      parts: Array<Record<string, unknown>>
    },
  ): Promise<OpenCodeMessage>
  promptSessionAsync(
    id: string,
    body: {
      messageID?: string
      agent?: string
      noReply?: boolean
      system?: string
      tools?: Record<string, boolean>
      variant?: string
      model?: {
        providerID: string
        modelID: string
      }
      parts: Array<Record<string, unknown>>
    },
  ): Promise<void>
  abortSession(id: string): Promise<boolean>
}

type OpenCodeClientFactoryDeps = {
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
}

const DEFAULT_REQUEST_TIMEOUT_MS = 15_000
// /global/health does not initialize the directory-scoped native instance.
// Give the first scoped request the same budget as native host startup.
export const OPEN_CODE_INSTANCE_INITIALIZATION_TIMEOUT_MS = OPEN_CODE_LOADING_TIMEOUT_MS
const MCP_REQUEST_TIMEOUT_MS = 35_000
const PERMISSION_REQUEST_TIMEOUT_MS = 2_500
const MESSAGE_REQUEST_TIMEOUT_MS = 120_000
const PROVIDER_OAUTH_AUTHORIZE_TIMEOUT_MS = 30_000
// GitHub device authorization codes can remain valid for up to 15 minutes.
// Keep the transport alive slightly longer so Agent Teams does not abort a
// still-valid browser flow before the provider finishes polling.
const PROVIDER_OAUTH_CALLBACK_TIMEOUT_MS = 16 * 60_000

function buildQueryPath(path: string, query: Record<string, string | null | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value && value.trim().length > 0) {
      params.set(key, value)
    }
  }
  const encoded = params.toString()
  return encoded.length > 0 ? `${path}?${encoded}` : path
}

export class OpenCodeHttpError extends Error {
  constructor(readonly status: number) { super(`OpenCode request failed (${status})`); this.name = 'OpenCodeHttpError' }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text()
  if (!response.ok) {
    throw new OpenCodeHttpError(response.status)
  }

  if (response.status === 204 || text.trim().length === 0) {
    return undefined as T
  }

  return JSON.parse(text) as T
}

function resolveRequestTimeoutMs(
  endpointTimeoutMs: number,
  context: OpenCodeClientRequestContext,
): number {
  const remainingMs = context.remainingMs?.()
  if (remainingMs === undefined || remainingMs === Number.POSITIVE_INFINITY) {
    return endpointTimeoutMs
  }
  if (!Number.isFinite(remainingMs)) {
    return 0
  }
  return Math.max(0, Math.min(endpointTimeoutMs, Math.floor(remainingMs)))
}

function resolveAbortReason(signal: AbortSignal, fallback: Error): unknown {
  return signal.reason === undefined ? fallback : signal.reason
}

export class OpenCodeClientFactory {
  constructor(private readonly deps: OpenCodeClientFactoryDeps = {}) {}

  create(baseUrl: string, context: OpenCodeClientRequestContext = {}, owner?: object): OpenCodeClient {
    const fetchImpl = this.deps.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => productionOpenCodeFetch(input, init, owner))

    const request = async <T>(
      path: string,
      init?: RequestInit,
      endpointTimeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
      maxItems?: number,
      responseKind: 'metadata' | 'transcript' = 'metadata',
    ): Promise<T> => {
      const timeoutMs = resolveRequestTimeoutMs(endpointTimeoutMs, context)
      const timeoutError = new Error(
        `OpenCode request timed out after ${timeoutMs}ms for ${path}`,
      )
      if (timeoutMs <= 0) throw timeoutError
      if (context.signal?.aborted) {
        throw resolveAbortReason(context.signal, timeoutError)
      }

      const controller = new AbortController()
      const abortFromContext = () => {
        if (!controller.signal.aborted && context.signal) {
          controller.abort(resolveAbortReason(context.signal, timeoutError))
        }
      }
      context.signal?.addEventListener('abort', abortFromContext, { once: true })
      const timeout = setTimeout(() => {
        controller.abort(timeoutError)
      }, timeoutMs)

      try {
        const response = await fetchImpl(baseUrl + path, {
          ...init,
          signal: controller.signal,
          headers: {
            'content-type': 'application/json',
            ...(init?.headers ?? {}),
          },
        })
        // Keep the timer and caller abort listener until the body is consumed.
        try {
          controller.signal.throwIfAborted()
          if (context.remainingMs && context.remainingMs() <= 0) throw timeoutError
        } catch (error) { void response.body?.cancel().catch(() => undefined); throw error }
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined)
          throw new OpenCodeHttpError(response.status)
        }
        const result = context.boundedReconciliation || maxItems !== undefined
          ? await readOpenCodeBoundedHttpResponse(response, controller.signal, maxItems ?? 256, context.remainingMs, responseKind) as T
          : await parseResponse<T>(response)
        controller.signal.throwIfAborted()
        return result
      } catch (error) {
        if (context.signal?.aborted) {
          throw resolveAbortReason(context.signal, timeoutError)
        }
        if (controller.signal.aborted) {
          throw resolveAbortReason(controller.signal, timeoutError)
        }
        throw error
      } finally {
        clearTimeout(timeout)
        context.signal?.removeEventListener('abort', abortFromContext)
      }
    }

    return {
      getConfig: () => request<OpenCodeConfigResponse>('/config'),
      getConfigProviders: options => request<OpenCodeConfigProvidersResponse>(
        '/config/providers',
        undefined,
        options?.initializeInstance
          ? OPEN_CODE_INSTANCE_INITIALIZATION_TIMEOUT_MS
          : DEFAULT_REQUEST_TIMEOUT_MS,
      ),
      getProviders: () => request<OpenCodeProviderResponse>('/provider'),
      getProviderAuth: () =>
        request<Record<string, OpenCodeProviderAuthMethod[]>>('/provider/auth'),
      getServerDoc: () => request<OpenCodeServerDocResponse>('/doc'),
      authorizeProviderOAuth: (providerId, body) =>
        request<OpenCodeProviderOAuthAuthorization>(
          `/provider/${encodeURIComponent(providerId)}/oauth/authorize`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          PROVIDER_OAUTH_AUTHORIZE_TIMEOUT_MS,
        ),
      completeProviderOAuth: (providerId, body) =>
        request<boolean>(
          `/provider/${encodeURIComponent(providerId)}/oauth/callback`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          PROVIDER_OAUTH_CALLBACK_TIMEOUT_MS,
        ),
      setProviderAuth: (providerId, body) =>
        request<boolean>(`/auth/${encodeURIComponent(providerId)}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        }),
      deleteProviderAuth: providerId =>
        request<boolean>(`/auth/${encodeURIComponent(providerId)}`, {
          method: 'DELETE',
        }),
      listAgents: () => request<OpenCodeAgentResponse[]>('/agent'),
      getMcp: () => request<OpenCodeMcpResponse>('/mcp', undefined, MCP_REQUEST_TIMEOUT_MS),
      addMcp: (name, config) =>
        request<OpenCodeMcpResponse>(
          '/mcp',
          {
            method: 'POST',
            body: JSON.stringify({
              name,
              config,
            }),
          },
          MCP_REQUEST_TIMEOUT_MS,
        ),
      connectMcp: name =>
        request<OpenCodeMcpResponse>(
          `/mcp/${encodeURIComponent(name)}/connect`,
          {
            method: 'POST',
          },
          MCP_REQUEST_TIMEOUT_MS,
        ),
      createSession: body =>
        request<OpenCodeSessionSummary>('/session', {
          method: 'POST',
          body: JSON.stringify(body ?? {}),
        }),
      getSession: id => request<OpenCodeSessionSummary>(`/session/${id}`),
      getSessionStatus: () =>
        request<Record<string, OpenCodeSessionStatusInput>>('/session/status'),
      getSessionMessages: (id, limit, before) =>
        request<OpenCodeMessage[]>(
          buildQueryPath(`/session/${id}/message`, {
            limit: typeof limit === 'number' ? String(limit) : context.boundedReconciliation ? '50' : null,
            before,
          }), undefined, DEFAULT_REQUEST_TIMEOUT_MS,
          typeof limit === 'number' ? limit : context.boundedReconciliation ? 50 : undefined,
          'transcript',
        ),
      getSessionMessage: async (id, messageID) => {
        try {
          return await request<OpenCodeMessage>(
            `/session/${encodeURIComponent(id)}/message/${encodeURIComponent(messageID)}`,
            undefined, DEFAULT_REQUEST_TIMEOUT_MS, undefined, 'transcript',
          )
        } catch (error) {
          if (error instanceof OpenCodeHttpError && error.status === 404) {
            if (context.boundedReconciliation) {
              let before: string | undefined
              for (let page = 0; page < 4; page++) {
                const messages = await request<OpenCodeMessage[]>(buildQueryPath(`/session/${encodeURIComponent(id)}/message`,
                  { limit: '50', before }), undefined, DEFAULT_REQUEST_TIMEOUT_MS, 50, 'transcript')
                const found = messages.find(message => message.info.id === messageID)
                if (found) return found
                if (messages.length < 50) return null
                const cursor = buildOpenCodeMessagePageCursor(messages[0])
                if (!cursor || cursor === before) throw new Error('Invalid native pagination boundary')
                before = cursor
              }
              throw new Error('Native message lookup pagination budget exhausted; completeness unknown')
            }
            const messages = await request<OpenCodeMessage[]>(`/session/${encodeURIComponent(id)}/message`).catch(() => [])
            return messages.find(message => message.info?.id === messageID) ?? null
          }
          throw error
        }
      },
      getPermissions: () =>
        request<OpenCodePendingPermission[]>(
          '/permission',
          undefined,
          PERMISSION_REQUEST_TIMEOUT_MS,
        ),
      listExperimentalToolIds: input =>
        request<string[]>(
          buildQueryPath('/experimental/tool/ids', {
            directory: input?.directory,
            workspace: input?.workspace,
          }),
        ),
      listExperimentalTools: input =>
        request<Array<{ id?: string; name?: string; parameters?: unknown }>>(
          buildQueryPath('/experimental/tool', {
            directory: input.directory,
            workspace: input.workspace,
            provider: input.provider,
            model: input.model,
          }),
        ),
      answerPermission: async body => {
        const reply = body.decision === 'allow' ? 'once' : body.decision
        const payload = {
          requestID: body.requestId,
          requestId: body.requestId,
          sessionID: body.sessionId ?? undefined,
          sessionId: body.sessionId ?? undefined,
          reply,
          response: body.decision,
          decision: body.decision,
          allow: body.decision === 'allow' || body.decision === 'always',
          always: body.decision === 'always',
          // With a message, OpenCode turns a reject into feedback for the model instead of
          // blocking the session, so the turn continues and can still answer in text.
          ...(body.message?.trim() ? { message: body.message.trim() } : {}),
        }
        const encodedRequestId = encodeURIComponent(body.requestId)
        const candidatePaths = [
          `/permission/${encodedRequestId}`,
          `/permission/${encodedRequestId}/reply`,
          `/permission/${encodedRequestId}/respond`,
          `/permission/reply`,
          `/permission/respond`,
        ]
        let lastError: unknown = null
        for (const path of candidatePaths) {
          try {
            return await request<unknown>(
              path,
              {
                method: 'POST',
                body: JSON.stringify(payload),
              },
              PERMISSION_REQUEST_TIMEOUT_MS,
            )
          } catch (error) {
            if (!(error instanceof OpenCodeHttpError) || (error.status !== 404 && error.status !== 405)) throw error
            lastError = error
          }
        }
        throw lastError instanceof Error
          ? lastError
          : new Error(`OpenCode permission answer failed for ${body.requestId}`)
      },
      sendSessionMessage: (id, body) =>
        request<OpenCodeMessage>(
          `/session/${id}/message`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          MESSAGE_REQUEST_TIMEOUT_MS,
        ),
      promptSessionAsync: async (id, body) => {
        await request<void>(
          `/session/${id}/prompt_async`,
          {
            method: 'POST',
            body: JSON.stringify(body),
          },
          MESSAGE_REQUEST_TIMEOUT_MS,
        )
      },
      abortSession: id =>
        request<boolean>(`/session/${id}/abort`, {
          method: 'POST',
        }),
    }
  }
}

export const openCodeClientFactory = new OpenCodeClientFactory()
