import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { configuration } from '../src/config.js'
import { makeApp, recover } from '../src/app.js'
import { openStore } from '../src/store.js'
import {
  citationFromReference,
  newIncident,
  verifyCitation,
  redact,
  type Evidence,
  type Incident,
} from '../src/domain.js'
import { github, safePath, toolArgs } from '../src/github.js'
import { diagnosisEvidenceSupported, pipeline, safeError } from '../src/agents.js'

import { cfg, run, source, log, cite, diagnosis, providers } from './providers.fixture.js'
const mutation = (r: request.Test) => r.set('X-DeployDoctor', '1')
async function until(db: Awaited<ReturnType<typeof openStore>>, id: string) {
  for (let n = 0; n < 200; n++) {
    const i = await db.get(id)
    if (i && !['planning', 'investigating'].includes(i.phase)) return i
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('Agent task did not settle')
}
test('auth, persisted plan, bounded investigation, report and exactly one human-approved issue (injected providers)', async () => {
  const db = await openStore(cfg, true),
    p = providers(),
    app = makeApp(cfg, db, p.gh, p.ai),
    agent = request.agent(app)
  try {
    await agent.get('/api/incidents').expect(401)
    await agent.post('/api/auth/register').send({}).expect(403)
    await mutation(agent.post('/api/auth/register'))
      .set('Origin', 'https://wrong.example')
      .send({})
      .expect(403)
    const registration =
      await mutation(agent.post('/api/auth/register'))
        .send({ email: 'a@example.com', password: 'test-password-123' })
        .expect(201)
    const account = registration.body
    const originalSession = registration.headers['set-cookie'][0].split(';')[0]
    assert.ok(account.id)
    assert.equal(account.hash, undefined)
    await mutation(agent.post('/api/auth/logout')).expect(204)
    await agent.get('/api/me').expect(401)
    await request(app).get('/api/me').set('Cookie',originalSession).expect(401)
    await mutation(agent.post('/api/auth/login'))
      .send({ email: 'a@example.com', password: 'test-password-123' })
      .expect(200)
    const incident = (
        await mutation(agent.post('/api/incidents'))
          .send({ goal: 'Find the failing build step', runId: 8 })
          .expect(201)
      ).body,
      path = '/api/incidents/' + incident.id
    await mutation(agent.post(path + '/agents'))
      .send({ mode: 'plan' })
      .expect(202)
    assert.equal((await until(db, incident.id)).phase, 'planned')
    await mutation(agent.put(path + '/plan'))
      .send({ steps: ['Inspect the failed job', 'Read the referenced source'] })
      .expect(200)
    await mutation(agent.post(path + '/agents'))
      .send({ mode: 'execute' })
      .expect(202)
    const done = await until(db, incident.id)
    assert.equal(done.phase, 'reviewed')
    assert.equal(done.evidence.length, 5)
    assert.ok(done.evidence.some((e) => e.kind === 'source' && e.label === run.workflow))
    assert.ok(done.evidence.some((e) => e.kind === 'jobs'))
    assert.ok(done.evidence.some((e) => e.kind === 'log'))
    assert.ok(done.evidence.some((e) => e.kind === 'source' && e.label === 'package.json'))
    assert.ok(done.evidence.some((e) => e.kind === 'source' && e.label === 'scripts/build.mjs'))
    assert.equal(p.writes(), 0)
    assert.ok(
      done.events.some(
        (e) =>
          e.agent === 'Scout' &&
          e.action === 'Read workflow-referenced build source' &&
          e.duration !== undefined &&
          e.input &&
          e.output,
      ),
    )
    const report = await agent.get(path + '/report').expect(200)
    assert.match(report.text, /package.json/)
    assert.match(report.text, /lines 12/)
    assert.match(report.headers['content-disposition'], /attachment/)
    const other = request.agent(app)
    await mutation(other.post('/api/auth/register'))
      .send({ email: 'b@example.com', password: 'other-password-123' })
      .expect(201)
    await other.get(path).expect(404)
    await other.get(path + '/report').expect(404)
    await mutation(other.post(path + '/upload'))
      .send({ filename: 'x', text: 'y' })
      .expect(404)
    const preview = (await agent.get(path).expect(200)).body
    const approve = () =>
      mutation(agent.post(path + '/approve')).send({ approved: true, revision: done.rev, ticket: preview.issueTicket })
    await approve().expect(403)
    await db.grant(account.id)
    await mutation(agent.post(path + '/approve')).send({ approved: true, revision: done.rev }).expect(409)
    await mutation(agent.post(path + '/approve'))
      .send({ approved: false, revision: done.rev })
      .expect(400)
    await mutation(agent.post(path + '/approve'))
      .send({ approved: true, revision: done.rev - 1 })
      .expect(409)
    const pair = await Promise.all([approve(), approve()])
    assert.deepEqual(pair.map((r) => r.status).sort(), [201, 409])
    assert.equal(p.writes(), 1)
    assert.equal((await db.get(done.id))?.issue?.state, 'created')
    await mutation(agent.put(path + '/plan'))
      .send({ steps: ['Change after approval'] })
      .expect(409)
    assert.equal((await agent.get('/api/incidents').expect(200)).body.length, 1)
  } finally {
    await db.close()
  }
})
test('verified citations reject invented lines and incorrect offsets', () => {
  assert.ok(verifyCitation(cite(source), [source]))
  assert.ok(!verifyCitation({ ...cite(source), end: 40 }, [source]))
  assert.ok(!verifyCitation({ ...cite(source), quote: 'different' }, [source]))
})
test('citation references derive exact BOM, timestamp, whitespace and CRLF lines from evidence', () => {
  const evidence: Evidence = {
    id: 'log-bom',
    kind: 'log',
    label: 'Build log',
    text: '\uFEFF2026-12-08T07:35:46Z npm error\r\n  npm error Missing script: "build"\r\n',
    firstLine: 98,
    truncated: true,
  }
  const citation = citationFromReference({ evidenceId: evidence.id, start: 98, end: 99 }, [evidence])
  assert.ok(citation)
  assert.equal(
    citation.quote,
    '\uFEFF2026-12-08T07:35:46Z npm error\n  npm error Missing script: "build"',
  )
  assert.ok(verifyCitation(citation, [evidence]))
  assert.equal(citationFromReference({ evidenceId: evidence.id, start: 97, end: 98 }, [evidence]), null)
  assert.equal(citationFromReference({ evidenceId: evidence.id, start: 98, end: 199 }, [evidence]), null)
  assert.equal(
    citationFromReference(
      { evidenceId: evidence.id, start: 98, end: 98 },
      [{ ...evidence, text: 'TOKEN=[REDACTED]' }],
    ),
    null,
  )
})
test('provider diagnostics classify safe network metadata without exposing raw messages', () => {
  const error = Object.assign(new Error('fetch failed with private details'), {
    cause: Object.assign(new Error('nested transport error'), { code: 'ECONNRESET' }),
  })
  assert.equal(
    safeError(error),
    'Provider network request failed (ECONNRESET). Check connectivity and retry.',
  )
  assert.ok(!safeError(error).includes('private'))
  assert.equal(safeError(new TypeError('bad provider payload')), 'Provider operation failed (TypeError). Check provider diagnostics and retry.')
  const encoded = new Error(
    JSON.stringify({ error: { code: 503, message: 'private token=should-not-be-returned' } }),
  )
  assert.equal(safeError(encoded), 'Provider request failed (HTTP 503).')
  assert.ok(!safeError(encoded).includes('private'))
  assert.equal(
    safeError(new Error('Retryable HTTP Error: Service Unavailable')),
    'Provider request failed (HTTP 503).',
  )
})
test('Doctor citations must include the actual missing-script evidence and complete workflow step', () => {
  const workflow: Evidence = {
      id: 'workflow',
      kind: 'source',
      label: '.github/workflows/build.yml',
      text: '- name: Build web\n  run: npm run build',
      firstLine: 1,
      truncated: false,
    },
    manifest: Evidence = {
      id: 'manifest',
      kind: 'source',
      label: 'package.json',
      text: '{\n  "scripts": {\n    "build:web": "node scripts/build.mjs"\n  }\n}',
      firstLine: 1,
      truncated: false,
    },
    logEvidence: Evidence = {
      id: 'failure-log',
      kind: 'log',
      label: 'Build log',
      text: 'Run npm run build\nnpm error Missing script: "build"',
      firstLine: 1,
      truncated: false,
    },
    evidence = [workflow, manifest, logEvidence],
    references = (item: Evidence, start: number, end = start) =>
      citationFromReference({ evidenceId: item.id, start, end }, evidence)!,
    unrelated = [
      references(workflow, 1),
      references(manifest, 2, 3),
      references(logEvidence, 1),
    ],
    replacement = '- name: Build web\n  run: npm run build:web',
    cause = 'The npm script build is missing and package.json defines build:web.'
  assert.equal(
    diagnosisEvidenceSupported(
      unrelated,
      { source: references(workflow, 1), replacement },
      evidence,
      cause,
    ),
    null,
  )
  const supported = [
    references(workflow, 1, 2),
    references(manifest, 2, 4),
    references(logEvidence, 1, 2),
  ]
  const resolved = diagnosisEvidenceSupported(
      supported,
      { source: references(workflow, 1, 2), replacement },
      evidence,
      cause,
    )
  assert.ok(resolved)
  assert.ok(resolved.some((citation) => citation.quote.includes('Missing script: "build"')))
  assert.equal(
    diagnosisEvidenceSupported(
      supported,
      { source: references(workflow, 1, 2), replacement },
      evidence,
      'A registry outage caused the failure.',
    ),
    null,
  )
})
test('Doctor retries invalid ranges once and server-derives verified quotations', async () => {
  const db = await openStore(cfg, true),
    p = providers({ invalidOnce: true }),
    i = newIncident('doctor-retry', 'Diagnose the failed build', cfg.DEMO_REPOSITORY, run)
  i.plan = ['Inspect the failed workflow and source']
  await db.add(i)
  try {
    await pipeline(db, p.gh, p.ai)(i, 'execute')
    const saved = await db.get(i.id)
    assert.equal(saved?.phase, 'reviewed', saved?.error ?? '')
    assert.equal(p.doctorCalls(), 2)
    assert.ok(saved?.diagnosis)
    assert.ok(saved.diagnosis.citations.every((citation) => verifyCitation(citation, saved.evidence)))
    assert.ok(saved.diagnosis.fix && verifyCitation(saved.diagnosis.fix.source, saved.evidence))
    assert.equal(p.writes(), 0)
  } finally {
    await db.close()
  }
})
test('tool scope rejects traversal, secrets and extraneous arguments', async () => {
  for (const path of [
    '../test',
    '/etc/passwd',
    '.env.local',
    '.git/config',
    'src/app.pem',
    'a//b',
    'https://outside.example/x',
  ])
    assert.equal(safePath.safeParse(path).success, false, path)
  assert.equal(toolArgs.list_jobs.safeParse({ repo: 'other/private' }).success, false)
  assert.deepEqual(toolArgs.list_directory.parse({}), { path: '' })
  const i = newIncident('u', 'Investigate this deployment', 'wrong/demo', run)
  await assert.rejects(github(cfg).tool(i, 'list_jobs', {}), /configured repository/)
  assert.ok(redact('TOKEN=super-secret').includes('[REDACTED]'))
})
for (const variant of ['invalid', 'onlyLog', 'endless'] as const)
  test('pipeline enforces ' + variant + ' boundary (injected providers)', async () => {
    const db = await openStore(cfg, true),
      p = providers({ [variant]: true }),
      i = newIncident('u', 'Review CI failure', 'example/demo', run)
    await db.add(i)
    try {
      await pipeline(db, p.gh, p.ai)(i, 'execute')
      if (variant === 'invalid') {
        assert.equal(i.phase, 'failed')
        assert.equal(i.diagnosis, null)
      } else if (variant === 'onlyLog') {
        assert.equal(i.phase, 'inconclusive')
        assert.equal(i.review?.verdict, 'needs_evidence')
      } else {
        assert.equal(p.calls(), 8)
      }
      assert.equal(p.writes(), 0)
    } finally {
      await db.close()
    }
  })
test('missing configuration, uploaded logs, crash recovery and ambiguous write lock', async () => {
  const conf = configuration({ NODE_ENV: 'test' }),
    db = await openStore(conf, true),
    app = makeApp(conf, db),
    agent = request.agent(app)
  try {
    assert.throws(() => configuration({ NODE_ENV: 'production' }), /Invalid configuration/)
    const u = (
      await mutation(agent.post('/api/auth/register'))
        .send({ email: 'c@example.com', password: 'fixture-password' })
        .expect(201)
    ).body
    await agent.get('/api/runs').expect(503)
    const res = await mutation(agent.post('/api/incidents'))
      .send({
        goal: 'Check uploaded build failure',
        upload: 'build error\nTOKEN=sensitivevalue',
        filename: 'run.log',
      })
      .expect(201)
    assert.match(res.body.evidence[0].text, /REDACTED/)
    const path = '/api/incidents/' + res.body.id
    await mutation(agent.post(path + '/agents'))
      .send({ mode: 'plan' })
      .expect(503)
    await mutation(agent.post(path + '/upload'))
      .send({ text: 'new upload', filename: 'new.log' })
      .expect(200)
    const i = (await db.get(res.body.id))!
    i.phase = 'investigating'
    i.events.push({
      id: randomUUID(),
      agent: 'Scout',
      action: 'read_source',
      at: i.created,
      status: 'running',
    })
    await db.save(i)
    await recover(db)
    const restored = (await db.get(i.id))!
    assert.equal(restored.phase, 'failed')
    assert.equal(restored.events.at(-1)?.status, 'error')
    const a = newIncident(u.id, 'Test uncertain issue delivery', 'example/demo', run)
    a.phase = 'reviewed'
    a.diagnosis = diagnosis
    a.evidence = [log, source]
    a.review = { verdict: 'supported', risk: 'low', reason: 'Fixture' }
    await db.add(a)
    await db.grant(u.id)
    const p = providers({ ambiguous: true }),
      operator = request.agent(makeApp(cfg, db, p.gh, p.ai))
    await mutation(operator.post('/api/auth/login'))
      .send({ email: 'c@example.com', password: 'fixture-password' })
      .expect(200)
    const preview = (await operator.get('/api/incidents/' + a.id).expect(200)).body
    await mutation(operator.post('/api/incidents/' + a.id + '/approve'))
      .send({ approved: true, revision: a.rev, ticket: preview.issueTicket })
      .expect(502)
    assert.equal((await db.get(a.id))?.issue?.state, 'uncertain')
    assert.equal(p.writes(), 1)
    await mutation(operator.post('/api/incidents/' + a.id + '/approve'))
      .send({ approved: true, revision: a.rev })
      .expect(409)
    assert.equal(p.writes(), 1)
  } finally {
    await db.close()
  }
})
