import { addRevision, evidenceGraph, metrics, ledger, replacementRisk } from './investigation.js'
import { analyzeLog } from './logs.js'
import { buildPatch,tryPatch,patchResult,ticket,policy,checkTicket } from './patch.js'
import { activity,canRemediate,remote,publish,monitor,type Remote } from './remediation.js'
import {attachSources,sourceInputs} from './source-input.js'
import express, { type Request, type Response, type NextFunction } from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import { rateLimit } from 'express-rate-limit'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto'
import { z } from 'zod'
import type { Config } from './config.js'
import type { Store } from './store.js'
import { github, repositoryName, type GitHub } from './github.js'
import { gemini, pipeline, safeError, type Model } from './agents.js'
import {
  Problem,
  busy,
  newIncident,
  redact,
  planSchema,
  validFinding,
  reviewSupports,
  belongsToIncident,
  issueText,
  issueTitle,
  report,
  type User,
  type Incident,
} from './domain.js'

const credentials = z.object({
  email: z
    .email()
    .max(254)
    .transform((s) => s.toLowerCase()),
  password: z
    .string()
    .min(10)
    .refine((s) => Buffer.byteLength(s) <= 72, 'Password exceeds 72 bytes'),
  code: z.string().max(256).optional(),
})
const uploadOrigin = z
  .enum(['Operator upload', 'Local execution', 'Synthetic fixture'])
  .default('Operator upload')
const identifier = z.uuid()
const stamp = () => new Date().toISOString()
const publicUser = (u: User) => ({ id: u.id, email: u.email, approver: u.approver })
function audit(i: Incident, action: string, output: string) {
  i.events.push({
    id: randomUUID(),
    agent: 'Operator',
    attempt: i.attempt,
    action,
    status: 'success',
    at: stamp(),
    output: redact(output),
  })
}
const digest = (v: string) => createHash('sha256').update(v).digest()
export async function recover(db: Store) {
  for (const i of await db.interrupted()) {
    if (busy(i)) {
      i.phase = 'failed'
      i.error = 'The API restarted during execution. Review the saved evidence and retry.'
    }
    for (const e of i.events.filter((e) => e.status === 'running')) {
      e.status = 'error'
      e.state = 'failed'
      e.completedAt = stamp()
      e.reason = 'API restart'
      e.output = 'Interrupted by API restart.'
      e.duration = Date.now() - Date.parse(e.at)
    }
    for (const a of i.executions ?? []) if (!a.end) a.end = i.updated
    for (const step of i.revisions?.at(-1)?.steps ?? [])
      if (step.state === 'running') step.state = 'failed'
    if (i.issue?.state === 'sending') i.issue.state = 'uncertain'
    await db.save(i)
  }
}
export function makeApp(c: Config, db: Store, gh: GitHub = github(c), ai: Model = gemini(c), writes: Remote=remote(c)) {
  const app = express(),
    work = pipeline(db, gh, ai, c.MAX_REPLANS,i=>{
      const p=tryPatch(i,c)
      if(p){activity(i,'Patch generated',p.hash);activity(i,'Awaiting human approval',p.files.map(f=>f.path).join(', '))}
    }),
    publishing = new Set<string>(),
    active = new Map<string, { id: string; controller: AbortController; finished?: Promise<void> }>()
  app.disable('x-powered-by')
  if (c.NODE_ENV === 'production') app.set('trust proxy', 1)
  const dev = c.NODE_ENV !== 'production'
  const origins = new Set([
    c.WEB_ORIGIN,
    ...(dev ? ['http://127.0.0.1:5173', 'http://localhost:5173'] : []),
  ])
  app.use(
    helmet(),
    cors({ origin: (o, cb) => cb(null, !o || origins.has(o)), credentials: true }),
    express.json({ limit: '220kb' }),
    cookieParser(),
  )
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  const limit = (n: number, windowMs: number) =>
    rateLimit({
      windowMs,
      limit: n,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Wait before retrying.' },
    })
  app.use('/api', limit(600, 60000))
  app.use('/api', (req, res, next) => {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      (req.get('X-DeployDoctor') !== '1' || (req.headers.origin && !origins.has(req.headers.origin)))
    ) {
      res.status(403).json({ error: 'Request origin or CSRF header rejected.' })
      return
    }
    next()
  })
  const caps = () => ({
    model: !!c.GEMINI_API_KEY,
    modelName: c.GEMINI_MODEL,
    repository: !!c.DEMO_REPOSITORY,
    logs: !!c.GITHUB_READ_TOKEN,
    issues: !!c.GITHUB_ISSUE_TOKEN,
    storage: c.STORE,
    invite: !!c.REGISTRATION_CODE,
  })
  app.get('/api/health', (_req, res) => res.json({ status: 'ok', ...caps() }))
  const cookie = { httpOnly: true, secure: !dev, sameSite: 'lax' as const, path: '/api' }
  function session(res: Response, u: User) {
    const token = jwt.sign({}, c.JWT_SECRET, {
      algorithm: 'HS256',
      issuer: 'deploydoctor',
      jwtid: randomUUID(),
      subject: u.id,
      expiresIn: '8h',
    })
    res.cookie('dd_session', token, { ...cookie, maxAge: 8 * 3600000 })
    return res.json(publicUser(u))
  }
  app.use('/api/auth', limit(35, 15 * 60000))
  app.post('/api/auth/register', async (req, res) => {
    const b = credentials.parse(req.body)
    if (c.REGISTRATION_CODE && !timingSafeEqual(digest(b.code ?? ''), digest(c.REGISTRATION_CODE)))
      throw new Problem(403, 'A valid workspace invitation code is required.')
    const u = {
      id: randomUUID(),
      email: b.email,
      hash: await bcrypt.hash(b.password, 12),
      approver: false,
    }
    await db.addUser(u)
    res.status(201)
    session(res, u)
  })
  app.post('/api/auth/login', async (req, res) => {
    const b = credentials.parse(req.body),
      u = await db.user('email', b.email)
    if (!u || !(await bcrypt.compare(b.password, u.hash)))
      throw new Problem(401, 'Email or password is incorrect.')
    session(res, u)
  })
  function claims(token: unknown) {
    if (typeof token !== 'string') return null
    try {
      const payload = jwt.verify(token,c.JWT_SECRET,{algorithms:['HS256'],issuer:'deploydoctor'})
      if (typeof payload === 'string' || typeof payload.exp !== 'number') return null
      return {id:identifier.parse(payload.sub), expires:payload.exp*1000, digest:digest(token).toString('hex')}
    } catch { return null }
  }
  app.post('/api/auth/logout', async (req, res) => {
    const session = claims(req.cookies.dd_session)
    if (session) await db.revokeSession(session.digest, session.expires)
    res.clearCookie('dd_session', cookie).sendStatus(204)
  })
  app.use('/api', async (req, res, next) => {
    const session = claims(req.cookies.dd_session)
    if (!session || await db.sessionRevoked(session.digest)) {
      throw new Problem(401, 'Sign in to access your workspace.')
    }
    const u = await db.user('id', session.id)
    if (!u) throw new Problem(401, 'Session expired. Sign in again.')
    res.locals.user = u
    next()
  })
  app.get('/api/me', (_req, res) => res.json(publicUser(res.locals.user)))
  app.get('/api/config', (_req, res) => res.json({ ...caps(), repo: c.DEMO_REPOSITORY, remediation: !!c.GITHUB_REMEDIATION_TOKEN }))
  app.get('/api/runs', async (req, res) =>
    res.json(await gh.runs(repositoryName.optional().parse(req.query.repo))),
  )
  app.get('/api/incidents', async (_req, res) => res.json(await db.list(res.locals.user.id)))
  app.post('/api/incidents', limit(30, 15 * 60000), async (req, res) => {
    const b = z
      .strictObject({
        goal: z.string().trim().min(10).max(1500),
        repo: repositoryName.optional(),
        runId: z.int().positive().nullable().default(null),
        sources: sourceInputs.optional(),
        origin: uploadOrigin,
        upload: z.string().max(65000).optional(),
        filename: z.string().max(160).optional(),
      })
      .parse(req.body)
    const repo = b.repo ?? c.DEMO_REPOSITORY
    const run = b.runId ? await gh.run(b.runId, repo) : null
    if (!run && !b.upload?.trim())
      throw new Problem(422, 'Select a failed run or attach a nonempty plain-text log.')
    const i = newIncident(res.locals.user.id, redact(b.goal), run ? repo : '', run)
    if (b.sources) attachSources(i,b.sources)
    if (b.upload) attach(i, b.upload, b.filename, b.origin)
    audit(
      i,
      'Open investigation',
      run ? 'Pinned failed run ' + run.id + ' to ' + run.sha : 'Opened from uploaded log',
    )
    await db.add(i)
    res.status(201).json(i)
  })
  app.use('/api/incidents/:id', async (req, res, next) => {
    const i = await db.get(identifier.parse(req.params.id))
    if (!i || i.owner !== res.locals.user.id) throw new Problem(404, 'Investigation not found.')
    res.locals.incident = i
    next()
  })
  const incident = (res: Response) => res.locals.incident as Incident
  function editable(i: Incident) {
    if (busy(i) || i.issue || i.remediation)
      throw new Problem(409, 'This investigation is locked during execution or issue publication.')
    if (i.events.length >= 200)
      throw new Problem(409, 'Audit event limit reached. Open a new investigation.')
  }
  const result = (res: Response) => {
    const i = incident(res)
    const outcome=patchResult(i,c),patch=outcome.patch,u=res.locals.user as User
    return {
      ...i,patch,patchBlocked:i.phase==='reviewed'&&!patch?outcome.reason:null,
      issueTicket:i.phase==='reviewed' ? ticket(c,i,u.id,'issue',patch?.hash ?? digest(issueText(i)).toString('hex')) : null,
      approval:patch?{issue:ticket(c,i,u.id,'issue',patch.hash),pr:ticket(c,i,u.id,'pr',patch.hash),
        blocked:policy(c,patch) ?? (!canRemediate(c,u,patch)?'A designated remediation approver is required.':null)}:null,
      supportedProposal: reviewSupports(i) && !replacementRisk(i),
      ledger: ledger(i),
      metrics: metrics(i),
      graph: evidenceGraph(i),
      issuePreview: i.diagnosis && i.review ? issueText(i) : null,
      issueTitle: i.diagnosis ? issueTitle(i) : null,
    }
  }
  app.get('/api/incidents/:id', (_req, res) => res.json(result(res)))
  app.get('/api/incidents/:id/report', (_req, res) => {
    const i = incident(res)
    res
      .attachment('deploydoctor-' + i.id + '.md')
      .type('text/markdown')
      .send(report(i))
  })
  app.put('/api/incidents/:id/plan', async (req, res) => {
    const i = incident(res)
    editable(i)
    const { steps } = z.strictObject({ steps: planSchema }).parse(req.body)
    if (!i.revisions?.length && i.plan.length)
      addRevision(i, 'Saved plan', 'Previously saved plan.', i.plan)
    addRevision(i, 'Operator', 'Operator saved the plan.', steps)
    i.phase = 'planned'
    i.diagnosis = null
    i.review = null
    i.error = null
    audit(i, 'Save investigation plan', i.plan.join('\n'))
    await db.save(i)
    res.json(result(res))
  })
  function attach(
    i: Incident,
    raw: string,
    filename: string | undefined,
    origin: z.infer<typeof uploadOrigin>,
  ) {
    if (raw.includes('\0') || !raw.trim()) throw new Problem(422, 'Attach a nonempty plain-text log.')
    const excerpt = analyzeLog(raw, 32000, 400)
    i.evidence = i.evidence.filter((e) => e.kind !== 'upload')
    i.evidence.push({
      id: randomUUID(),
      kind: 'upload',
      incidentId: i.id,
      label: 'Uploaded · ' + redact(filename || 'build.log').replace(/[\r\n]/g, ' '),
      ...excerpt,
      origin,
    })
  }
  app.put('/api/incidents/:id/sources',async(req,res)=>{
    const i=incident(res);editable(i)
    attachSources(i,z.strictObject({sources:sourceInputs}).parse(req.body).sources)
    i.diagnosis=null;i.review=null;i.error=null;i.checkpoint='scout';i.phase=i.plan.length?'planned':'draft'
    audit(i,'Replace uploaded source bundle','Stored '+i.evidence.filter(e=>e.origin==='Uploaded source').length+' operator-supplied files.')
    await db.save(i);res.json(result(res))
  })
  app.post('/api/incidents/:id/upload', async (req, res) => {
    const i = incident(res)
    editable(i)
    const b = z
      .strictObject({
        origin: uploadOrigin,
        text: z.string().min(1).max(65000),
        filename: z.string().max(160),
      })
      .parse(req.body)
    attach(i, b.text, b.filename, b.origin)
    i.diagnosis = null
    i.review = null
    i.error = null
    i.phase = i.plan.length ? 'planned' : 'draft'
    audit(i, 'Attach fallback log', i.evidence.find((e) => e.kind === 'upload')!.label)
    await db.save(i)
    res.json(result(res))
  })
  const agentLimit = rateLimit({
    windowMs: 3600000,
    limit: 20,
    keyGenerator: (_req, res) => res.locals.user.id,
    message: { error: 'Hourly agent execution limit reached.' },
  })
  app.post('/api/incidents/:id/agents', agentLimit, async (req, res) => {
    const i = incident(res)
    editable(i)
    const { mode } = z.strictObject({ mode: z.enum(['plan', 'execute']) }).parse(req.body)
    if (!c.GEMINI_API_KEY) throw new Problem(503, 'Set GEMINI_API_KEY on the backend to start an agent.')
    if (mode === 'execute' && !i.plan.length)
      throw new Problem(409, 'Save or generate an investigation plan first.')
    if (active.size >= 3 || active.has(i.owner))
      throw new Problem(429, 'Another investigation is executing. Try again after it finishes.')
    const task = {
      id: i.id,
      controller: new AbortController(),
      finished: undefined as Promise<void> | undefined,
    }
    active.set(i.owner, task)
    const resume = mode === 'execute' && ['failed', 'canceled', 'inconclusive'].includes(i.phase)
    if (resume && i.phase === 'inconclusive') i.checkpoint = 'scout'
    if (resume && !i.checkpoint) {
      const last = i.events.findLast((e) => ['Scout', 'Doctor', 'Guardian'].includes(e.agent))
      i.checkpoint =
        last?.agent === 'Guardian' && validFinding(i)
          ? 'guardian'
          : last?.agent === 'Doctor'
            ? 'doctor'
            : 'scout'
    }
    try {
      i.phase = mode === 'plan' ? 'planning' : 'investigating'
      i.plan = i.plan.map(redact)
      i.error = null
      i.attempt = (i.attempt ?? 0) + 1
      if (!resume || i.checkpoint !== 'guardian') i.diagnosis = null
      i.review = null
      if (!resume) {
        i.checkpoint = 'scout'
        if (mode === 'execute') i.evidence = i.evidence.filter((e) => belongsToIncident(i, e))
      }
      audit(
        i,
        resume ? 'Resume investigation' : 'Start attempt',
        mode === 'plan' ? 'Atlas' : (i.checkpoint ?? 'scout'),
      )
      await db.save(i)
      res.status(202).json(result(res))
      task.finished = work(i, mode, task.controller.signal)
        .catch(() => console.error('Could not persist investigation', i.id))
        .finally(() => active.delete(i.owner))
    } catch (error) {
      active.delete(i.owner)
      throw error
    }
  })
  app.post('/api/incidents/:id/cancel', async (_req, res) => {
    const i = incident(res),
      task = active.get(i.owner)
    if (!busy(i) || !task || task.id !== i.id || !task.finished)
      throw new Problem(409, 'This attempt is no longer running.')
    task.controller.abort(new Problem(409, 'Canceled by operator.'))
    await task.finished
    res.locals.incident = await db.get(i.id)
    res.json(result(res))
  })
  app.get('/api/incidents/:id/patch',(_req,res)=>{
    const i=incident(res),p=buildPatch(i,c)
    res.attachment('deploydoctor-'+i.id+'.patch').type('text/x-diff').send(p.diff)
  })
  app.post('/api/incidents/:id/remediate',limit(15,60000),async(req,res)=>{
    const i=incident(res),u=res.locals.user as User
    const b=z.strictObject({approved:z.literal(true),revision:z.int().nonnegative(),ticket:z.string().max(200),
      workflowApproved:z.boolean().default(false),resume:z.boolean().default(false)}).parse(req.body)
    if(publishing.has(i.id)||i.rev!==b.revision||active.get(i.owner)?.id===i.id)throw new Problem(409,'Refresh the current approval preview.')
    publishing.add(i.id)
    try{await publish(db,c,writes,i,u,b);res.status(201).json(result(res))}finally{publishing.delete(i.id)}
  })
  app.post('/api/incidents/:id/decline',async(req,res)=>{
    const i=incident(res),u=res.locals.user as User,p=buildPatch(i,c)
    const b=z.strictObject({ticket:z.string().max(200)}).parse(req.body)
    if(!canRemediate(c,u,p) || i.remediation || publishing.has(i.id))throw new Problem(403,'Cannot decline this operation.')
    checkTicket(c,i,u.id,'pr',p.hash,b.ticket)
    activity(i,'Pull request approval rejected',p.hash);await db.save(i);res.json(result(res))
  })
  app.post('/api/incidents/:id/ci',limit(12,60000),async(_req,res)=>{
    const i=incident(res),ctl=new AbortController()
    res.on('close',()=>ctl.abort())
    await monitor(db,c,writes,i,AbortSignal.any([ctl.signal,AbortSignal.timeout(15000)]));res.json(result(res))
  })
  app.post('/api/incidents/:id/approve', async (req, res) => {
    const i = incident(res),
      u = res.locals.user as User
    const b = z
      .strictObject({ approved: z.literal(true), revision: z.int().nonnegative(), ticket:z.string().max(200).optional() })
      .parse(req.body)
    if (!u.approver) throw new Problem(403, 'A designated issue approver is required.')
    if (
      i.issue || publishing.has(i.id) || (i.remediation && i.remediation.stage !== 'opened') ||
      active.get(i.owner)?.id === i.id ||
      i.rev !== b.revision ||
      i.phase !== 'reviewed' ||
      !reviewSupports(i) ||
      !!replacementRisk(i)
    )
      throw new Problem(
        409,
        'Approval requires the current, supported Guardian review and an unpublished issue.',
      )
    if (!i.run || !i.repo || i.repo !== c.DEMO_REPOSITORY || !c.GITHUB_ISSUE_TOKEN)
      throw new Problem(
        403,
        'Issue publication requires the authorized demo repository and its write token.',
      )
    i.error = null
    const patch=tryPatch(i,c)
    const hash=patch?.hash??digest(issueText(i)).toString('hex')
    checkTicket(c,i,u.id,'issue',hash,b.ticket??'')
    i.issue = { state: 'sending', actor: u.id, at: stamp(), binding:{revision:i.rev,repository:i.repo,sha:i.run.sha,hash} }
    audit(i, 'Approve GitHub issue', u.email + ' approved revision ' + b.revision + ' for ' + i.repo)
    await db.save(i)
    try {
      const url = await gh.createIssue(i)
      i.issue.state = 'created'
      i.issue.url = url
      audit(i, 'Publish GitHub issue', url)
    } catch (error) {
      if ([401, 403, 404, 410, 422, 429].includes(Number((error as { status?: number }).status))) {
        i.issue = null
        i.error =
          'GitHub rejected publication. Check the repository, permissions and quota, then review and approve again.'
      } else {
        i.issue.state = 'uncertain'
        i.error =
          'Issue delivery is unconfirmed. Find the incident ID in the repository and link the matching issue.'
      }
      i.events.push({
        id: randomUUID(),
        agent: 'GitHub',
        action: 'Publish issue',
        status: 'error',
        at: stamp(),
        output: safeError(error),
      })
    }
    await db.save(i)
    res
      .status(i.issue?.state === 'created' ? 201 : 502)
      .json(i.issue?.state === 'created' ? result(res) : { error: i.error })
  })
  app.post('/api/incidents/:id/reconcile', async (req, res) => {
    const i = incident(res),
      u = res.locals.user as User
    if (!u.approver) throw new Problem(403, 'A designated issue approver is required.')
    if (i.issue?.state !== 'uncertain' || i.repo !== c.DEMO_REPOSITORY)
      throw new Problem(409, 'Only unconfirmed delivery to the authorized repository can be reconciled.')
    const b = z.strictObject({ number: z.int().positive() }).parse(req.body),
      url = await gh.reconcileIssue(i, b.number)
    i.issue.state = 'created'
    i.issue.url = url
    i.error = null
    audit(i, 'Confirm existing GitHub issue', u.email + ' verified ' + url)
    await db.save(i)
    res.json(result(res))
  })
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown API endpoint.' }))
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) {
      res
        .status(400)
        .json({ error: err.issues.map((v) => v.path.join('.') + ' ' + v.message).join(' · ') })
      return
    }
    const status = err instanceof Problem ? err.status : Number((err as { status?: number })?.status)
    res.status(status >= 400 && status <= 599 ? status : 500).json({ error: safeError(err) })
  })
  return app
}
