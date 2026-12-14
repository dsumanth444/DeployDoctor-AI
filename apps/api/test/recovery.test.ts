import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import request from 'supertest'
import { z } from 'zod'
import type { Content, GoogleGenAI } from '@google/genai'
import { gemini, pipeline } from '../src/agents.js'
import { makeApp } from '../src/app.js'
import { configuration } from '../src/config.js'
import { belongsToIncident, citationFromReference, issueText, newIncident, report, validFinding } from '../src/domain.js'
import { execution } from '../src/execution.js'
import { openStore } from '../src/store.js'
import { cfg, run, source, log, diagnosis, providers } from './providers.fixture.js'

test('evidence binds the incident, job, repository, commit and source span', () => {
  const i = newIncident('owner', 'Read failed workflow', cfg.DEMO_REPOSITORY, run)
  i.evidence = [source, log]
  i.diagnosis = structuredClone(diagnosis)
  assert.ok(validFinding(i))
  assert.equal(citationFromReference({ evidenceId: 'invented', start: 1, end: 1 }, i.evidence), null)
  assert.equal(citationFromReference({ evidenceId: source.id, start: NaN, end: 12 }, i.evidence), null)
  for (const bad of [{ ...source, incidentId: 'another' }, { ...source, runAttempt: 55 },
    { ...source, url: source.url!.replace(run.sha, 'b'.repeat(40)) },
    { ...log, url: run.url + '/job/3?extra=1' }]) {
    i.evidence = [bad]
    assert.equal(belongsToIncident(i, bad), false)
  }
  i.evidence = [log, source]
  i.diagnosis.fix!.source = { ...diagnosis.citations[1] }
  assert.equal(validFinding(i), false)
})

test('exports preserve fenced code, scoped packages, mention text and redact sensitive fields', () => {
  const i = newIncident('owner', 'Investigate build', cfg.DEMO_REPOSITORY, run)
  const snippet = 'import x from "@scope/tool" // @owner\n// ```'
  const e = { ...source, text: snippet }
  i.evidence = [e]
  const ref = citationFromReference({ evidenceId: e.id, start: 12, end: 13 }, i.evidence)!
  i.diagnosis = { ...diagnosis, cause: 'Ask @owner about @scope/tool', recommendation: 'TOKEN=fixture-secret',
    citations: [ref], fix: { source: ref, replacement: snippet + '\nx()' } }
  i.plan = ['API_KEY=fixture-secret']
  i.events = [{ id: 'e', agent: 'Operator', at: i.created, action: 'Plan', status: 'success', output: 'TOKEN=fixture-secret' }]
  for (const text of [issueText(i), report(i)]) {
    assert.ok(text.includes('````\n' + snippet + '\n````'))
    assert.ok(text.includes(snippet + '\nx()'))
    assert.ok(text.includes('```\nAsk @owner about @scope/tool\n```'))
    assert.ok(!text.includes('fixture-secret'))
    assert.match(text, /Unsupported hypothesis/)
  }
})

test('a different Scout model receives observations without the previous signed transcript', async () => {
  const requests: { model: string; contents: Content[] }[] = []
  const messages: string[] = []
  const model = gemini(cfg, { models: { async generateContent(req: typeof requests[number]) {
    requests.push(req)
    if (requests.length === 2 || requests.length === 3) throw { status: 503 }
    return { candidates: [{ content: { role: 'model', parts: requests.length === 1 ?
      [{ functionCall: { name: 'read_upload', args: {}, id: 'prior-call-id' }, thoughtSignature: 'private-signature' }] :
      [{ text: 'Done' }] } }] }
  } } } as unknown as GoogleGenAI)
  await execution.run({ signal: AbortSignal.timeout(10000), calls: 0,
    observe: async (_, detail) => { messages.push(detail) } }, async () => {
    const history: Content[] = [{ role: 'user', parts: [{ text: 'Find the cause' }] }]
    history.push(await model.scout(history, true), { role: 'user', parts: [{
      functionResponse: { name: 'read_upload', id: 'prior-call-id', response: { result: 'retained evidence' } },
    }] })
    await model.scout(history, false)
  })
  assert.equal(requests.length, 4)
  assert.ok(JSON.stringify(requests[1]).includes('private-signature'))
  assert.equal(requests[3].model, 'gemini-3.6-flash')
  assert.match(JSON.stringify(requests[3].contents), /retained evidence/)
  assert.doesNotMatch(JSON.stringify(requests[3].contents), /prior-call-id|private-signature|thoughtSignature/)
  assert.ok(messages.some(m => m.includes('503') && m.includes('gemini-3.6-flash')))
})

test('Gemini caps transient retries, skips auth and invalid requests, and enforces the attempt budget', async () => {
  assert.throws(() => configuration({ GEMINI_FALLBACK_MODELS: 'unverified-model' }))
  for (const [status, expected] of [[400, 1], [401, 1], [403, 1], [429, 3], [500, 3], [502, 3], [503, 3], [504, 3], [404, 2]]) {
    let calls = 0
    const ai = gemini(cfg, { models: { async generateContent() { calls++; throw { status } } } } as unknown as GoogleGenAI)
    await assert.rejects(ai.json('Plan', {}, z.object({})))
    assert.equal(calls, expected, 'HTTP ' + status)
    await execution.run({ signal: AbortSignal.timeout(1000), calls: 20, observe: async () => {} }, async () => {
      await assert.rejects(ai.json('Plan', {}, z.object({})), /budget exhausted/)
    })
    assert.equal(calls, expected)
  }
})

test('cancel rejects duplicate execution and prevents late tools; resume continues Doctor using retained evidence', async () => {
  const db = await openStore(cfg, true), p = providers()
  let release!: () => void, started!: () => void
  const waiting = new Promise<void>(resolve => { started = resolve })
  const blocked = new Promise<void>(resolve => { release = resolve })
  let first = true
  const ai: typeof p.ai = { ...p.ai, async json(instruction, input, schema) {
    if (first && instruction.startsWith('You are Doctor')) { first = false; started(); await blocked }
    return p.ai.json(instruction, input, schema)
  } }
  try {
    const agent = request.agent(makeApp(cfg, db, p.gh, ai))
    const post = (path: string, body: object) => agent.post(path).set('X-DeployDoctor', '1').send(body)
    await post('/api/auth/register', { email: 'resume@example.test', password: 'local-only-password' }).expect(201)
    const created = await post('/api/incidents', { goal: 'Investigate CI failure', runId: run.id }).expect(201)
    const path = '/api/incidents/' + created.body.id
    await agent.put(path + '/plan').set('X-DeployDoctor', '1').send({ steps: ['Check TOKEN=fixture-secret'] }).expect(200)
    await post(path + '/agents', { mode: 'execute' }).expect(202)
    await waiting
    await post(path + '/agents', { mode: 'execute' }).expect(409)
    const canceled = await post(path + '/cancel', {}).expect(200)
    assert.equal(canceled.body.phase, 'canceled')
    assert.ok(!JSON.stringify(canceled.body).includes('fixture-secret'))
    const ids = canceled.body.evidence.map((e: { id: string }) => e.id)
    const reads = p.calls()
    await post(path + '/approve', { approved: true, revision: canceled.body.rev }).expect(403)
    await post(path + '/agents', { mode: 'execute' }).expect(202)
    release()
    for (let n = 0; n < 200 && (await db.get(created.body.id))?.phase === 'investigating'; n++) await delay(5)
    const done = (await db.get(created.body.id))!
    assert.equal(done.phase, 'reviewed')
    assert.equal(done.attempt, 2)
    assert.deepEqual(done.evidence.map(e => e.id), ids)
    assert.equal(p.calls(), reads)
    assert.equal(done.events.filter(e => e.attempt === 2 && e.agent === 'Guardian').length, 1)
    assert.equal(done.events.filter(e => e.attempt === 1 && e.agent === 'Guardian').length, 0)
    assert.equal(p.writes(), 0)
  } finally { release(); await db.close() }
})

test('timeout and invalid structured responses recover within the same request budget', async () => {
  const models: string[] = [], events: string[] = []
  const ai = gemini(cfg, { models: { async generateContent({ model }: { model: string }) {
    models.push(model)
    if (models.length === 1) throw new Error('request timed out TOKEN=fixture-secret')
    return { text: models.length === 2 ? '{"unexpected":true}' : '{"ok":true}' }
  } } } as unknown as GoogleGenAI)
  await execution.run({ signal: AbortSignal.timeout(7000), calls: 0,
    observe: async (action, detail) => { events.push(action + ' ' + detail) } }, async () => {
    assert.deepEqual(await ai.json('Check status', {}, z.object({ ok: z.boolean() })), { ok: true })
  })
  assert.deepEqual(models, [cfg.GEMINI_MODEL, cfg.GEMINI_MODEL, cfg.GEMINI_FALLBACK_MODELS[0]])
  assert.ok(events.some(e => e.includes('Invalid structured')))
  assert.ok(events.some(e => e.includes('recovered')))
  assert.ok(events.every(e => !e.includes('fixture-secret')))
})

test('cancellation during tool selection discards late calls before any new GitHub read', async () => {
  const p = providers(), db = await openStore(cfg, true)
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const stop = new AbortController()
  try {
    const i = newIncident('owner', 'Inspect failure', cfg.DEMO_REPOSITORY, run)
    await db.add(i)
    const work = pipeline(db, p.gh, { ...p.ai, async scout(history, first) {
      started.resolve()
      await release.promise
      return p.ai.scout(history, first)
    } })(i, 'execute', stop.signal)
    await started.promise
    const count = p.calls()
    stop.abort()
    await work
    assert.equal(i.phase, 'canceled')
    release.resolve()
    await delay(5)
    assert.equal(p.calls(), count)
    assert.equal(p.writes(), 0)
    assert.equal(i.diagnosis, null)
  } finally { release.resolve(); await db.close() }
})

test('Guardian failure resumes only the review and can reject a line-valid recommendation', async () => {
  const db = await openStore(cfg, true), p = providers()
  let reviews = 0
  const ai: typeof p.ai = { ...p.ai, async json(instruction, input, schema) {
    if (instruction.startsWith('You are Guardian')) {
      if (!reviews++) throw { status: 503 }
      return schema.parse({ verdict: 'needs_evidence', risk: 'high', reason: 'Replacement lacks evidence.' })
    }
    return p.ai.json(instruction, input, schema)
  } }
  try {
    const i = newIncident('owner', 'Investigate CI failure', cfg.DEMO_REPOSITORY, run)
    await db.add(i)
    const execute = pipeline(db, p.gh, ai)
    await execute(i, 'execute')
    assert.equal(i.phase, 'failed')
    assert.equal(i.checkpoint, 'guardian')
    const reads = p.calls(), diagnoses = p.doctorCalls()
    i.attempt = 2
    await execute(i, 'execute')
    assert.equal(i.phase, 'inconclusive')
    assert.match(issueText(i), /Unsupported hypothesis/)
    assert.equal(p.calls(), reads)
    assert.equal(p.doctorCalls(), diagnoses)
    assert.equal(p.writes(), 0)
  } finally { await db.close() }
})
