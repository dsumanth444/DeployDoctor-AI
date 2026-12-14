import type { Incident, Run, Event, Evidence, Diagnosis, Review } from '../../api/src/domain'
export type { Run, Event, Evidence, Diagnosis, Review }
import type { metrics, evidenceGraph } from '../../api/src/investigation'
import type { Patch } from '../../api/src/patch'
export type RecordView = Incident & {
  patch?: Patch | null
  patchBlocked?: string | null
  approval?: { issue: string; pr: string; blocked: string | null } | null
  supportedProposal?: boolean
  metrics?: ReturnType<typeof metrics>
  graph?: ReturnType<typeof evidenceGraph>
  issuePreview?: string | null
  issueTicket?: string | null
  issueTitle?: string | null
}
export type User = { id: string; email: string; approver: boolean }
export type Caps = {
  model: boolean
  modelName: string
  repository: boolean
  repo?: string
  logs: boolean
  remediation?: boolean
  issues: boolean
  storage: string
  invite: boolean
}
export type Summary = ReturnType<typeof import('../../api/src/domain').summary>
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export async function api<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    credentials: 'same-origin',
    headers: {
      'X-DeployDoctor': '1',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal
      ? AbortSignal.any([AbortSignal.timeout(45000), signal])
      : AbortSignal.timeout(45000),
  })
  if (!response.ok) {
    const json = await response.json().catch(() => null)
    throw new ApiError(response.status, json?.error ?? 'The API returned HTTP ' + response.status + '.')
  }
  return response.status === 204 ? (undefined as T) : response.json()
}
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Request failed.')
export const go = (path: string) => {
  window.location.hash = path
}
export const date = (at: string) =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at))
export async function logFile(file?: File) {
  if (!file) return null
  if (file.size > 65000) throw new Error('Choose a plain-text log under 65 KB.')
  const text = await file.text()
  if (!text.trim() || text.includes('\0')) throw new Error('Choose a nonempty plain-text log.')
  return { text, filename: file.name }
}
