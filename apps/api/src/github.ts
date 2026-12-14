import { checkExecution, requestSignal } from './execution.js'
import { sha256, blobId, isClean } from './source-input.js'
import { analyzeLog } from './logs.js'
import { Octokit } from '@octokit/rest'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import type { Config } from './config.js'
import {
  Problem,
  errorMetadata,
  redact,
  issueText,
  issueTitle,
  type Incident,
  type Run,
  type Evidence,
} from './domain.js'

export const safePath = z
  .string()
  .max(240)
  .regex(/^[\w@.+/-]+$/)
  .refine(
    (s) =>
      redact(s) === s &&
      !s.startsWith('/') &&
      s
        .split('/')
        .every(
          (p) =>
            p &&
            p !== '.' &&
            p !== '..' &&
            !/^(\.git|\.env(?:\..*)?|\.npmrc|\.pypirc|\.ssh|\.aws|credentials(?:\.json)?|id_rsa)$/i.test(
              p,
            ),
        ) &&
      !/(?:^|\/)(?:\.docker|\.kube|\.gnupg|\.netrc|id_(?:ed25519|ecdsa|dsa)|(?:secrets?|credentials?)(?:[._-][^/]*)?)(?:\/|$)/i.test(s) &&
      !/\.(?:pem|p12|pfx|key|kubeconfig|keystore|env|sqlite|db)$/i.test(s),
    'Use a repository-relative source path',
  )
export const toolArgs = {
  list_jobs: z.strictObject({}),
  read_job_log: z.strictObject({ jobId: z.number().int().positive() }),
  list_directory: z.strictObject({ path: z.union([z.literal(''), safePath]).default('') }),
  read_source: z.strictObject({ path: safePath, startLine: z.int().min(1).max(100000) }),
  read_upload: z.strictObject({}),
}
type ToolName = keyof typeof toolArgs
export const definitions = Object.entries(toolArgs).map(([name, schema]) => {
  const descriptions: Record<string, string> = {
    list_jobs: 'List jobs and failed steps for this exact workflow run attempt.',
    read_job_log: 'Read the log for one job returned by list_jobs.',
    list_directory: 'List repository entries at the failed commit. Empty path lists the root.',
    read_source: 'Read up to 100 numbered source lines at the failed commit.',
    read_upload: 'Read the operator-uploaded fallback log.',
  }
  const { $schema, ...parametersJsonSchema } = z.toJSONSchema(schema)
  return { name, description: descriptions[name], parametersJsonSchema }
})
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export async function readRetry<T>(fn: () => Promise<T>, maxRetries = 1): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      checkExecution()
      return await fn()
    } catch (error) {
      const { status, code } = errorMetadata(error)
      const transientCodes = new Set([
        'ECONNRESET',
        'ETIMEDOUT',
        'EAI_AGAIN',
        'UND_ERR_CONNECT_TIMEOUT',
        'UND_ERR_HEADERS_TIMEOUT',
        'UND_ERR_SOCKET',
        'UNAVAILABLE',
        'DEADLINE_EXCEEDED',
        'INTERNAL',
      ])
      const retryableStatus = [500, 502, 503, 504].includes(status ?? 0),
        retryableCode = code !== undefined && transientCodes.has(code.toUpperCase())
      if (attempt >= maxRetries || (!retryableStatus && !retryableCode)) throw error
      await wait(300 * 2 ** attempt)
    }
  }
}
export const repositoryName = z
  .string()
  .trim()
  .toLowerCase()
  .max(140)
  .regex(/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/)
  .refine((v) => !['.', '..'].includes(v.split('/')[1]), 'Invalid repository name')
function repositoryClient(c: Config, transport: typeof fetch) {
  const [owner, repo] = c.DEMO_REPOSITORY.split('/')
  const boundedFetch: typeof fetch = (input, init = {}) => {
    checkExecution()
    return transport(input, {
      ...init,
      redirect: 'error',
      signal: requestSignal(12000, init.signal),
    })
  }
  const read = new Octokit({
    auth: c.GITHUB_READ_TOKEN,
    request: { fetch: boundedFetch },
    userAgent: 'DeployDoctorAI',
  })
  const write = new Octokit({
    auth: c.GITHUB_ISSUE_TOKEN,
    request: { fetch: boundedFetch },
    userAgent: 'DeployDoctorAI',
  })
  function configured() {
    if (!repo) throw new Problem(503, 'Set DEMO_REPOSITORY on the API to connect GitHub Actions.')
  }
  function bound(i: Incident) {
    configured()
    if (
      i.repo !== c.DEMO_REPOSITORY ||
      !i.run ||
      i.run.url.toLowerCase() !== 'https://github.com/' + i.repo + '/actions/runs/' + i.run.id
    )
      throw new Problem(409, 'Select a failed run in the configured repository.')
    return i.run
  }
  type RawRun = Awaited<ReturnType<typeof read.actions.getWorkflowRun>>['data']
  const map = (r: RawRun): Run => ({
    id: r.id,
    attempt: r.run_attempt ?? 1,
    name: redact(r.name || r.display_title || 'Workflow'),
    status: r.conclusion ?? r.status ?? 'unknown',
    sha: r.head_sha,
    branch: redact(r.head_branch ?? ''),
    workflow: redact(r.path),
    url: r.html_url,
    created: r.created_at,
  })
  async function jobs(i: Incident) {
    const r = bound(i)
    return (
      await readRetry(() =>
        read.actions.listJobsForWorkflowRunAttempt({
          owner,
          repo,
          run_id: r.id,
          attempt_number: r.attempt,
          per_page: 100,
        }),
      )
    ).data.jobs.map((j) => ({
      id: j.id,
      name: j.name,
      conclusion: j.conclusion,
      failedSteps: j.steps?.filter((s) => s.conclusion === 'failure').map((s) => s.name) ?? [],
    }))
  }
  const pack = (
    kind: Evidence['kind'],
    label: string,
    text: string,
    firstLine = 1,
    truncated = false,
    url?: string,
  ): Evidence => ({ id: randomUUID(), kind, label, text, firstLine, truncated, url })
  return {
    async runs() {
      configured()
      return (
        await readRetry(() =>
          read.actions.listWorkflowRunsForRepo({ owner, repo, status: 'failure', per_page: 30 }),
        )
      ).data.workflow_runs.map(map)
    },
    async run(id: number) {
      configured()
      const r = (await readRetry(() => read.actions.getWorkflowRun({ owner, repo, run_id: id }))).data
      if (r.conclusion !== 'failure' || !/^[0-9a-f]{40}$/.test(r.head_sha))
        throw new Problem(422, 'Select a completed, failed GitHub Actions run.')
      return map(r)
    },
    async tool(
      i: Incident,
      name: string,
      args: unknown,
    ): Promise<{ data: unknown; evidence?: Evidence }> {
      if (!Object.hasOwn(toolArgs, name)) throw new Problem(400, 'Unknown investigation tool.')
      const input = toolArgs[name as ToolName].parse(args)
      if (name === 'read_upload') {
        const evidence = i.evidence.find((e) => e.kind === 'upload')
        if (!evidence) throw new Problem(404, 'No fallback log has been attached.')
        return { data: evidence }
      }
      if (!i.run && !i.repo && (name==='list_directory' || name==='read_source') && 'path' in input) {
        const files=i.evidence.filter(e=>e.origin==='Uploaded source' && e.incidentId===i.id && e.contentHash===sha256(e.text))
        if(name==='list_directory')return {data:files.filter(e=>!input.path || e.label.startsWith(input.path+'/')).map(e=>({path:e.label,type:'file'}))}
        const file=files.find(e=>e.label===input.path)
        if(!file || !('startLine' in input) || input.startLine>file.text.split('\n').length)throw new Problem(404,'Path or line is unavailable in the uploaded source bundle.')
        return {data:file}
      }
      const r = bound(i)
      if (name === 'list_jobs') {
        const data = await jobs(i)
        const e = pack(
          'jobs',
          'Job and step conclusions',
          redact(JSON.stringify(data, null, 2)).slice(0, 14000),
          1,
          JSON.stringify(data, null, 2).length > 14000,
          r.url,
        )
        return { data: e, evidence: e }
      }
      if (name === 'read_job_log' && 'jobId' in input) {
        const job = (await jobs(i)).find((j) => j.id === input.jobId)
        if (!job) throw new Problem(422, 'Job does not belong to this run attempt.')
        checkExecution()
        const signal = requestSignal(12000)
        const endpoint =
          'https://api.github.com/repos/' + c.DEMO_REPOSITORY + '/actions/jobs/' + job.id + '/logs'
        const res = await transport(endpoint, {
          redirect: 'manual',
          signal,
          headers: {
            Accept: 'application/vnd.github+json',
            ...(c.GITHUB_READ_TOKEN ? { Authorization: 'Bearer ' + c.GITHUB_READ_TOKEN } : {}),
          },
        })
        if (res.status !== 302)
          throw new Problem(
            502,
            'GitHub log download returned HTTP ' +
              res.status +
              '. Attach a fallback log if access is unavailable.',
          )
        const location = new URL(res.headers.get('location') ?? '', endpoint)
        const allowed =
          location.protocol === 'https:' &&
          !location.username &&
          !location.password &&
          !location.port &&
          /(^|\.)(actions\.githubusercontent\.com|blob\.core\.windows\.net|githubusercontent\.com|actions\.github\.com)$/.test(
            location.hostname,
          )
        if (!allowed)
          throw new Problem(502, 'Unexpected GitHub log download host. Attach the log manually.')
        checkExecution()
        const download = await transport(location, { signal, redirect: 'error' })
        if (!download.ok || !download.body)
          throw new Problem(502, 'The GitHub log download failed. Attach a fallback log.')
        const reader = download.body.getReader(),
          chunks: Buffer[] = []
        let size = 0,
          truncated = false
        try {
          while (size < 2_000_000) {
            const p = await reader.read()
            if (p.done) break
            const part = Buffer.from(p.value).subarray(0, 2_000_000 - size)
            chunks.push(part)
            size += part.length
          }
          truncated = size >= 2_000_000
        } finally {
          await reader.cancel()
        }
        const excerpt = analyzeLog(Buffer.concat(chunks).toString('utf8'), 16000, 150, truncated)
        const e: Evidence = { ...pack('log', redact(job.name) + ' · job log', excerpt.text,
          excerpt.firstLine, excerpt.truncated, r.url + '/job/' + job.id), signals: excerpt.signals, origin: 'Hosted GitHub' }
        return { data: e, evidence: e }
      }
      if (!('path' in input)) throw new Problem(400, 'Invalid file tool request.')
      if (name === 'list_directory') {
        const {data} = await readRetry(() => read.repos.getContent({owner,repo,path:input.path,ref:r.sha}))
        if (!Array.isArray(data)) throw new Problem(422, 'Choose a directory path.')
        return { data: data.filter(d => safePath.safeParse(d.path).success).slice(0, 100).map((d) => ({ path: redact(d.path), type: d.type })) }
      }
      // Contents can dereference a symlink. Resolve the exact regular blob in the selected commit first.
      const tree = await readRetry(() => read.git.getTree({owner,repo,tree_sha:r.sha,recursive:'1'}))
      const entry = tree.data.tree.find(e => e.path === input.path)
      if (entry?.type !== 'blob' || !['100644','100755'].includes(entry.mode ?? '') ||
          !entry.sha || !/^[a-f0-9]{40}$/.test(entry.sha) || entry.size === undefined || entry.size > 250000)
        throw new Problem(422,'Choose a regular source file under 250 KB in the pinned tree.')
      const blob = entry.sha
      const {data} = await readRetry(() => read.git.getBlob({owner,repo,file_sha:blob}))
      if (
        !('startLine' in input) ||
        data.sha !== blob ||
        data.encoding !== 'base64' ||
        data.size !== entry.size
      )
        throw new Problem(422, 'Choose a text file smaller than 250 KB.')
      const original = Buffer.from(data.content,'base64').toString('utf8')
      if (blobId(original) !== blob) throw new Problem(422,'The source must be a verified UTF-8 blob.')
      const raw = original.replace(/\r\n/g, '\n')
      if (raw.includes('\0') || /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(raw))
        throw new Problem(422, 'Binary or private key source is excluded.')
      const lines = raw.split('\n'),
        slice = lines
          .slice(input.startLine - 1, input.startLine + 99)
          .map((line) => (redact(line) === line ? line : '[REDACTED]'))
      if (!slice.length) throw new Problem(422, 'Start line exceeds the file length.')
      while (slice.length > 1 && slice.join('\n').length > 16000) slice.pop()
      if (slice[0].length > 16000) throw new Problem(422, 'Source line exceeds evidence size limit.')
      const path = toolArgs.read_source.parse(args).path.split('/').map(encodeURIComponent).join('/')
      const e = pack(
        'source',
        input.path,
        slice.join('\n'),
        input.startLine,
        input.startLine !== 1 || slice.length < lines.length,
        'https://github.com/' + i.repo + '/blob/' + r.sha + '/' + path,
      )
      if (!e.truncated && original===raw && isClean(raw) && data.sha===blobId(raw)) {
        e.contentHash=sha256(raw); e.blobSha=data.sha; e.origin='Hosted GitHub'
      }
      return { data: e, evidence: e }
    },
    async reconcileIssue(i: Incident, number: number) {
      bound(i)
      const { data } = await write.issues.get({ owner, repo, issue_number: number })
      if (
        data.pull_request ||
        !data.body?.includes('Investigation ID: ' + i.id) ||
        data.title !== issueTitle(i)
      )
        throw new Problem(422, 'That issue does not match this investigation.')
      return data.html_url
    },
    async createIssue(i: Incident) {
      bound(i)
      if (!c.GITHUB_ISSUE_TOKEN)
        throw new Problem(503, 'Configure the repository-scoped GitHub issue token.')
      const { data } = await write.issues.create({
        owner,
        repo,
        title: issueTitle(i),
        body: issueText(i),
      })
      return data.html_url
    },
  }
}
export function github(c: Config, transport: typeof fetch = fetch) {
  const demo = repositoryClient(c, transport)
  function reader(repository = c.DEMO_REPOSITORY) {
    if (repository === c.DEMO_REPOSITORY) return demo
    const name = repositoryName.parse(repository)
    return repositoryClient(
      { ...c, DEMO_REPOSITORY: name, GITHUB_READ_TOKEN: undefined, GITHUB_ISSUE_TOKEN: undefined },
      transport,
    )
  }
  return {
    runs: (repository?: string) => reader(repository).runs(),
    run: (id: number, repository?: string) => reader(repository).run(id),
    tool: (i: Incident, name: string, args: unknown) =>
      reader(i.repo || c.DEMO_REPOSITORY).tool(i, name, args),
    reconcileIssue: (i: Incident, n: number) => demo.reconcileIssue(i, n),
    createIssue: (i: Incident) => demo.createIssue(i),
  }
}
export type GitHub = ReturnType<typeof github>
