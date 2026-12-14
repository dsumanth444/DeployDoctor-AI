import { randomUUID, createHash } from 'node:crypto'
import { z } from 'zod'

export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
const providerCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
  'UNAVAILABLE',
  'RESOURCE_EXHAUSTED',
  'PERMISSION_DENIED',
  'INVALID_ARGUMENT',
  'DEADLINE_EXCEEDED',
  'CANCELLED',
  'INTERNAL',
  'UNKNOWN',
  'ABORTED',
  'FAILED_PRECONDITION',
  'UNAUTHENTICATED',
  'NOT_FOUND',
  'UNIMPLEMENTED',
  'DATA_LOSS',
])
export function errorMetadata(error: unknown) {
  const pending: unknown[] = [error],
    visited = new Set<object>(),
    statuses: number[] = [],
    codes: string[] = [],
    names: string[] = []
  for (let index = 0; index < pending.length && index < 64; index++) {
    const value = pending[index]
    if (!value || typeof value !== 'object' || visited.has(value)) continue
    visited.add(value)
    const fields = value as Record<string, unknown>
    const status = fields.status ?? fields.statusCode
    if (typeof status === 'number' && status >= 400 && status <= 599) statuses.push(status)
    if (typeof fields.code === 'number' && fields.code >= 400 && fields.code <= 599)
      statuses.push(fields.code)
    for (const code of [fields.code, fields.status]) {
      if (typeof code === 'string' && providerCodes.has(code.toUpperCase()))
        codes.push(code.toUpperCase())
    }
    if (typeof fields.name === 'string') names.push(fields.name)
    if (fields.cause && typeof fields.cause === 'object') pending.push(fields.cause)
    for (const [key, nested] of Object.entries(fields)) {
      if (key !== 'cause' && nested && typeof nested === 'object') pending.push(nested)
    }
    if (typeof fields.message === 'string' && fields.message.length <= 8192) {
      const responseStatus = fields.message.match(
        /\b(?:HTTP(?:\s+(?:status|error))?|status(?:\s+code)?)\s*[:=]?\s*(4\d{2}|5\d{2})\b/i,
      )?.[1]
      if (responseStatus) statuses.push(Number(responseStatus))
      else if (/retryable http error:\s*not found\b/i.test(fields.message)) statuses.push(404)
      else if (/\bservice unavailable\b/i.test(fields.message)) statuses.push(503)
      else if (/\bbad gateway\b/i.test(fields.message)) statuses.push(502)
      else if (/\bgateway timeout\b/i.test(fields.message)) statuses.push(504)
      else if (/\binternal server error\b/i.test(fields.message)) statuses.push(500)
      try {
        const parsed: unknown = JSON.parse(fields.message)
        if (parsed && typeof parsed === 'object') pending.push(parsed)
      } catch {
        // Provider messages are retained only for classification, never returned to callers.
      }
    }
  }
  return {
    status: statuses[0],
    code: codes[0],
    name: names.find((name) =>
      [
        'TypeError',
        'RangeError',
        'SyntaxError',
        'ReferenceError',
        'ApiError',
        'AbortError',
        'TimeoutError',
      ].includes(name),
    ),
  }
}
export type User = { id: string; email: string; hash: string; approver: boolean }
export type Run = {
  id: number
  attempt: number
  name: string
  status: string
  sha: string
  branch: string
  workflow: string
  url: string
  created: string
}
export type Evidence = {
  id: string
  incidentId?: string
  signals?: LogSignal[]
  origin?: 'Hosted GitHub' | 'Operator upload' | 'Local execution' | 'Synthetic fixture' | 'Uploaded source'
  contentHash?: string
  blobSha?: string
  runAttempt?: number
  kind: 'source' | 'log' | 'upload' | 'jobs'
  label: string
  text: string
  firstLine: number
  url?: string
  truncated: boolean
}
export type LogSignal = {
  line: number
  lastLine: number
  count: number
  level: 'error' | 'warning'
  role: 'candidate' | 'symptom' | 'warning'
  step?: string
  message: string
}
export type LedgerState =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'retrying'
  | 'canceled'
export type Revision = {
  number: number
  attempt: number
  at: string
  origin: 'Atlas' | 'Operator' | 'Replan' | 'Saved plan'
  reason: string
  strategy: 'collect' | 'diagnose' | 'stop'
  objectives: string[]
  objectivesTracked?: {
    id: string
    text: string
    evidenceIds: string[]
    attestedBy?: 'Atlas' | 'Guardian'
  }[]
  steps: { id: string; agent: string; state: LedgerState }[]
}
export type Event = {
  stepId?: string
  state?: LedgerState
  completedAt?: string
  category?: 'model' | 'tool' | 'agent' | 'recovery'
  model?: string
  tokens?: number
  dispatched?: boolean
  reportedModel?: string
  retryReason?: string
  retry?: boolean
  switched?: boolean
  reason?: string
  evidenceIds?: string[]
  id: string
  attempt?: number
  agent: string
  action: string
  at: string
  status: 'running' | 'success' | 'error'
  duration?: number
  input?: string
  output?: string
}
export type Citation = { evidenceId: string; start: number; end: number; quote: string }
export type CitationReference = Omit<Citation, 'quote'>
export const citationSchema = z.object({
  evidenceId: z.string(),
  start: z.int().min(1),
  end: z.int().min(1),
  quote: z.string().min(1).max(4000),
})
export const citationReferenceSchema = z.object({
  evidenceId: z.string().min(1),
  start: z.int().min(1),
  end: z.int().min(1),
})
export const diagnosisProposalSchema = z.object({
  title: z.string().min(1).max(180),
  cause: z.string().min(1).max(3000),
  recommendation: z.string().min(1).max(3000),
  citations: z.array(citationReferenceSchema).max(8),
  additionalEdits: z.array(z.object({source:citationReferenceSchema,replacement:z.string().max(5000),reason:z.string().min(1).max(500)})).max(3).optional(),
  fix: z
    .object({
      source: citationReferenceSchema,
      replacement: z.string().max(5000),
    })
    .nullable(),
})
export const diagnosisSchema = z.object({
  title: z.string().min(1).max(180),
  cause: z.string().min(1).max(3000),
  recommendation: z.string().min(1).max(3000),
  citations: z.array(citationSchema).max(8),
  additionalEdits: z.array(z.object({source:citationSchema,replacement:z.string().max(5000),reason:z.string().max(500)})).max(3).optional(),
  fix: z.object({ source: citationSchema, replacement: z.string().max(5000) }).nullable(),
})
export type Diagnosis = z.infer<typeof diagnosisSchema>
export const progressSchema = z
  .array(
    z.object({
      objectiveId: z.string().max(64),
      evidenceIds: z.array(z.string().max(80)).min(1).max(8),
    }),
  )
  .max(8)
export const assessmentSchema = z.object({
  cause: z.enum(['supported', 'contradicted', 'uncertain']),
  completedObjectives: progressSchema.optional(),
  alternatives: z.string().min(1).max(800),
  span: z.enum(['exact', 'invalid', 'no_edit']),
  scope: z.enum(['minimal', 'too_broad', 'no_edit']),
  risks: z.string().min(1).max(800),
  sufficient: z.boolean(),
  next: z.enum(['accept', 'collect', 'revise', 'stop']),
})
export const reviewSchema = z.object({
  assessment: assessmentSchema.optional(),
  verdict: z.enum(['supported', 'needs_evidence']),
  risk: z.enum(['low', 'medium', 'high']),
  reason: z.string().min(1).max(2000),
})
export const guardianSchema = reviewSchema.extend({ assessment: assessmentSchema })
export type Review = z.infer<typeof reviewSchema>
export const planSchema = z.array(z.string().trim().min(3).max(350)).min(1).max(8)
export type Phase =
  | 'draft'
  | 'planning'
  | 'planned'
  | 'investigating'
  | 'reviewed'
  | 'inconclusive'
  | 'canceled'
  | 'failed'
export type Issue = {
  binding?: { revision:number; repository:string; sha:string; hash:string }

  state: 'sending' | 'created' | 'uncertain'
  actor: string
  at: string
  url?: string
}
export type Incident = {
  id: string
  owner: string
  rev: number
  goal: string
  repo: string
  run: Run | null
  created: string
  updated: string
  phase: Phase
  attempt?: number
  revisions?: Revision[]
  executions?: { attempt: number; start: string; end?: string }[]
  checkpoint?: 'scout' | 'doctor' | 'guardian'
  plan: string[]
  events: Event[]
  evidence: Evidence[]
  diagnosis: Diagnosis | null
  review: Review | null
  remediation?: import('./remediation.js').Remediation
  issue: Issue | null
  error: string | null
}
export function newIncident(owner: string, goal: string, repo: string, run: Run | null): Incident {
  const at = new Date().toISOString()
  return {
    id: randomUUID(),
    owner,
    rev: 0,
    goal,
    repo,
    run,
    created: at,
    updated: at,
    phase: 'draft',
    plan: [],
    events: [],
    evidence: [],
    diagnosis: null,
    review: null,
    issue: null,
    error: null,
  }
}
export const summary = (i: Incident) => ({
  id: i.id,
  goal: i.goal,
  repo: i.repo,
  phase: i.phase,
  updated: i.updated,
  created: i.created,
  run: i.run?.name ?? null,
  verdict: i.review?.verdict ?? null,
  remediation: i.remediation?.ci?.state ?? i.remediation?.stage ?? null,
  durationMs: i.executions?.length && i.executions.every(a => a.end)
    ? i.executions.reduce((total, a) => total + Math.max(0, Date.parse(a.end!) - Date.parse(a.start)), 0)
    : null,
})
export const busy = (i: Incident) => i.phase === 'planning' || i.phase === 'investigating'
export function citationFromReference(ref: CitationReference, evidence: Evidence[]): Citation | null {
  const item = evidence.find((entry) => entry.id === ref.evidenceId)
  if (!Number.isSafeInteger(ref.start) || !Number.isSafeInteger(ref.end) || ref.start < 1) return null
  if (!item || ref.end < ref.start || ref.end - ref.start > 100 || ref.start < item.firstLine)
    return null
  const lines = item.text.split(/\r\n|\n|\r/),
    start = ref.start - item.firstLine,
    end = ref.end - item.firstLine
  if (end >= lines.length) return null
  const quote = lines.slice(start, end + 1).join('\n')
  if (quote.length > 4000 || !quote.trim() || quote.includes('[REDACTED]') || redact(quote) !== quote)
    return null
  return { ...ref, quote }
}
export function redact(value: string) {
  return value
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/(?:github_pat_|gh[pousr]_|AIza|sk-|xox[baprs]-)[\w-]{12,}/g, '[REDACTED]')
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[REDACTED]')
    .replace(/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g, '[REDACTED]')
    .replace(/\b(\w+(?:\+srv)?:\/\/)[^/\s@]+:[^/\s@]+@/gi, '$1[REDACTED]@')
    .replace(/([?&](?:sig|x-amz-signature|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/((?:bearer|basic)\s+)[\w.+/=\-]+/gi, '$1[REDACTED]')
    .replace(
      /((?:password|api[_-]?key|token|secret)["']?\s*[:=]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi,
      '$1[REDACTED]',
    )
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
      (block) =>
        block
          .split('\n')
          .map(() => '[REDACTED]')
          .join('\n'),
    )
}
export function belongsToIncident(i: Incident, item: Evidence) {
  if (!i.evidence.includes(item) || (item.incidentId !== undefined && item.incidentId !== i.id))
    return false
  if (item.origin === 'Uploaded source') return item.kind === 'source' && !i.run && !i.repo && !item.url && item.incidentId === i.id && !!item.contentHash && createHash('sha256').update(item.text).digest('hex') === item.contentHash
  if (item.kind === 'upload') return !item.url
  const run = i.run
  if (
    !run ||
    !/^[a-f0-9]{40}$/.test(run.sha) ||
    (item.runAttempt !== undefined && item.runAttempt !== run.attempt)
  )
    return false
  const base = 'https://github.com/' + i.repo
  if (run.url.toLowerCase() !== base + '/actions/runs/' + run.id) return false
  if (item.kind === 'jobs') return item.url === run.url
  if (item.kind === 'log') {
    const prefix = run.url + '/job/'
    return !!item.url?.startsWith(prefix) && /^[1-9]\d*$/.test(item.url.slice(prefix.length))
  }
  const path = item.label.split('/')
  return (
    path.every((part) => part && part !== '.' && part !== '..') &&
    item.url === base + '/blob/' + run.sha + '/' + path.map(encodeURIComponent).join('/')
  )
}
export function verifyCitation(c: Citation, evidence: Evidence[]) {
  return citationFromReference(c, evidence)?.quote === c.quote
}
export function validFinding(i: Incident) {
  const d = i.diagnosis
  if (!d || !d.citations.length) return false
  const evidence = i.evidence.filter((e) => belongsToIncident(i, e))
  if (!d.citations.every((ref) => verifyCitation(ref, evidence))) return false
  for (const edit of d.additionalEdits ?? []) {
    if (!d.fix || !verifyCitation(edit.source,evidence) || !evidence.some(e=>e.kind==='source' && e.id===edit.source.evidenceId) ||
      !d.citations.some(c=>c.evidenceId===edit.source.evidenceId && c.start<=edit.source.start && c.end>=edit.source.end) ||
      redact(edit.replacement)!==edit.replacement || edit.replacement.includes('[REDACTED]')) return false
  }
  const fix = d.fix
  return (
    !fix ||
    (verifyCitation(fix.source, evidence) &&
      evidence.some((e) => e.id === fix.source.evidenceId && e.kind === 'source') &&
      d.citations.some(
        (c) =>
          c.evidenceId === fix.source.evidenceId &&
          c.start <= fix.source.start &&
          c.end >= fix.source.end,
      ) &&
      redact(fix.replacement) === fix.replacement &&
      !fix.replacement.includes('[REDACTED]'))
  )
}
export function reviewSupports(i: Incident) {
  const r = i.review
  if (r?.verdict !== 'supported' || r.risk === 'high' || !validFinding(i)) return false
  const kinds = new Set(
    i.diagnosis!.citations.map((c) => i.evidence.find((e) => e.id === c.evidenceId)?.kind),
  )
  if (!kinds.has('source') || (!kinds.has('upload') && !kinds.has('log'))) return false
  const a = r.assessment
  return (
    !a ||
    (a.cause === 'supported' &&
      a.sufficient &&
      a.next === 'accept' &&
      (i.diagnosis!.fix
        ? a.span === 'exact' && a.scope === 'minimal'
        : a.span !== 'invalid' && a.scope !== 'too_broad'))
  )
}
export function issueTitle(i: Incident) {
  return ('[DeployDoctor] ' + redact(i.diagnosis!.title)).slice(0, 240)
}
export function issueText(i: Incident) {
  const d = i.diagnosis
  const narrative = (text?: string) => (text && /@[\w-]/.test(text) ? quote(text) : text)
  // GitHub renders mentions inert inside fences. Size the fence to keep literal code intact.
  function quote(text: string) {
    const fence = '`'.repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), (m) => m[0].length + 1)))
    return [fence, text, fence].join('\n')
  }
  return redact(
    [
      '## Deployment investigation',
      narrative(d?.cause),
      reviewSupports(i) ? '### Supported proposal (untested)' : '### Unsupported hypothesis',
      narrative(d?.recommendation),
      '### Evidence',
      ...(d?.citations ?? []).map((c) => {
        const e = i.evidence.find((e) => e.id === c.evidenceId)!
        return (
          narrative((e?.label ?? 'Evidence unavailable') + ' (lines ' + c.start + '–' + c.end + ')') +
          (e?.url ? '\n' + e.url + (e.kind === 'source' ? '#L' + c.start + '-L' + c.end : '') : '') +
          '\n' +
          quote(c.quote)
        )
      }),
      d?.fix
        ? '### Proposed replacement\n' +
          narrative(
            (i.evidence.find((e) => e.id === d.fix!.source.evidenceId)?.label ??
              'Evidence unavailable') +
              ' (lines ' +
              d.fix.source.start +
              '–' +
              d.fix.source.end +
              ')',
          ) +
          '\n' +
          quote(d.fix.source.quote) +
          '\n\nReplace with\n' +
          quote(d.fix.replacement)
        : '',
      '### Guardian review',
      i.review ? narrative(i.review.risk + ' risk · ' + i.review.reason) : 'Review pending',
      'Investigation ID: ' + i.id,
    ]
      .filter(Boolean)
      .join('\n\n'),
  )
}
export function report(i: Incident) {
  return redact(
    [
      '# DeployDoctor AI incident report',
      i.goal,
      'Status: ' + i.phase,
      'Repository: ' + (i.repo || 'Uploaded logs'),
      i.run ? 'Run: ' + i.run.url + '\nCommit: ' + i.run.sha : '',
      '## Investigation plan',
      ...i.plan.map((s) => '- ' + s),
      i.diagnosis ? issueText(i) : '',
      i.issue ? 'Issue: ' + (i.issue.url || i.issue.state) : '',
      i.remediation ? ['## Remediation', 'Patch SHA-256: ' + i.remediation.hash,
        'Target: ' + i.remediation.repo + ' / ' + i.remediation.target,
        'Approved branch: ' + i.remediation.branch, 'Stage: ' + i.remediation.stage,
        i.remediation.url, i.remediation.commit && 'Remediation commit: ' + i.remediation.commit,
        i.remediation.ci && 'CI: ' + i.remediation.ci.state + ' at ' + i.remediation.ci.sha,
        ...(i.remediation.ci?.checks ?? []).map(check => check.name + ' · ' + (check.conclusion ?? check.status))
      ].filter(Boolean).join('\n') : '',
      '## Evidence origins',
      ...i.evidence.map(
        (e) =>
          e.label + ' — ' + (e.origin ?? (e.kind === 'upload' ? 'Operator upload' : 'Hosted GitHub')),
      ),
      '## Plan history',
      ...(i.revisions ?? []).map(
        (r) => 'Revision ' + r.number + ' · ' + r.reason + '\n' + r.objectives.join('\n'),
      ),
      '## Audit timeline',
      ...i.events.map((e) =>
        [
          e.at,
          e.attempt ? 'Attempt ' + e.attempt : '',
          e.agent,
          e.action,
          e.state ?? e.status,
          e.stepId,
          e.reportedModel ?? e.model,
          e.completedAt,
          e.duration === undefined ? '' : e.duration + 'ms',
          e.input,
          e.output,
        ]
          .filter(Boolean)
          .join(' | '),
      ),
    ]
      .filter(Boolean)
      .join('\n\n'),
  )
}
