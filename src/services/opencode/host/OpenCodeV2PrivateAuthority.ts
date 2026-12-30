import { isDeepStrictEqual } from 'node:util'
import { assertOpenCodeLocalAuthorityDescriptor, assertOpenCodeLocalAuthorityMatchesKey } from '../OpenCodeLocalAuthorityDescriptor.js'
import { executionAssert } from '../execution/OpenCodeV2ExecutionContracts.js'
import { readOpenCodeV2SelectedAuth } from './OpenCodeV2ExecutionOAuth.js'
import type { SelectedExecutionProfile } from './OpenCodeV2ExecutionBinding.js'

const privateAuthorityFailures = new WeakSet<Error>()
/** Only this process can recognize its original selected-source refusal. */
export function isOpenCodeV2PrivateAuthorityFailure(error: unknown): boolean {
  return error instanceof Error && privateAuthorityFailures.has(error)
}

/** Revalidate the original selected configuration, original key and exact
 * private native-store key after crossing the run owner's IPC boundary. */
export async function assertOpenCodeV2PrivateAuthority(profile: SelectedExecutionProfile,
  deadline: number, signal?: AbortSignal): Promise<void> {
  const authority = profile.privateAuth
  if (!authority) return
  try {
    signal?.throwIfAborted()
    executionAssert(deadline > Date.now() && authority.source.providerId === profile.selection.model.providerID
      && authority.source.projectPath === profile.directory
      && isDeepStrictEqual(authority.kdf, authority.source.kdf), 'execution_selected_auth_changed')
    await assertOpenCodeLocalAuthorityDescriptor(authority.source)
    const selected = await readOpenCodeV2SelectedAuth(profile, deadline, signal)
    executionAssert(selected.credential.type === 'api', 'execution_selected_auth_changed')
    await assertOpenCodeLocalAuthorityMatchesKey(authority.source, selected.credential.key)
    await selected.check()
    await assertOpenCodeLocalAuthorityDescriptor(authority.source)
    signal?.throwIfAborted()
    executionAssert(deadline > Date.now(), 'execution_timeout')
  } catch {
    signal?.throwIfAborted()
    executionAssert(Number.isFinite(deadline) && deadline > Date.now(), 'execution_timeout')
    const failure = new Error('execution_selected_auth_changed')
    privateAuthorityFailures.add(failure)
    throw failure
  }
}
