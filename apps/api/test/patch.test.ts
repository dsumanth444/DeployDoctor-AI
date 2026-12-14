import test from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { makeApp } from '../src/app.js'
import { openStore } from '../src/store.js'
import { attachSources, blobId, sha256 } from '../src/source-input.js'
import { buildPatch, patchResult, tryPatch } from '../src/patch.js'
import { newIncident, type Citation, type Evidence, type Incident } from '../src/domain.js'
import { cfg, providers, run } from './providers.fixture.js'

test('UTF-8 source limits apply to bytes and reject malformed Unicode', () => {
  const i = newIncident('owner','Inspect upload','',null)
  for (const text of ['é'.repeat(8001),String.fromCharCode(0xd800)])
    assert.throws(() => attachSources(i,[{path:'note.txt',text}]),/UTF-8/)
  attachSources(i,[{path:'note.txt',text:'é'.repeat(8000)}])
  assert.equal(Buffer.byteLength(i.evidence[0].text),16000)
})

test('a malformed JSON replacement cannot become a publishable patch', () => {
  const i = reviewed([{path:'settings.json',text:'{"retryLimit":2}\n'}],true)
  assert.throws(() => buildPatch(i,cfg),/invalid JSON/)
  i.diagnosis!.fix!.replacement = '{"retryLimit":3}'
  assert.equal(buildPatch(i,cfg).files[0].after,'{"retryLimit":3}\n')
})

test('deleting an unterminated last line preserves the preceding LF in the commit and diff', () => {
  const i = reviewed([{path:'settings.txt',text:'keep\nremove'}],true)
  const source = i.evidence[0]
  const last = citation(source,2)
  i.diagnosis!.citations[0] = last
  i.diagnosis!.fix = {source:last,replacement:''}
  const p = buildPatch(i,cfg)
  assert.equal(p.files[0].after,'keep\n')
  assert.ok(p.diff.includes(' keep\n-remove\n\\ No newline at end of file\n'))
})

function citation(evidence: Evidence, start: number, end = start): Citation {
  const lines = evidence.text.split('\n')
  return {
    evidenceId: evidence.id,
    start,
    end,
    quote: lines.slice(start - evidence.firstLine, end - evidence.firstLine + 1).join('\n'),
  }
}

function reviewed(
  sourceFiles: { path: string; text: string }[],
  hosted = false,
): Incident {
  const incident = newIncident('owner', 'Fix the reviewed build failure', hosted ? 'example/demo' : '', hosted ? run : null)
  let sources: Evidence[]
  if (hosted) {
    sources = sourceFiles.map(({ path, text }, index) => ({
      id: 'source-' + index,
      label: path,
      text,
      firstLine: 1,
      truncated: false,
      kind: 'source',
      origin: 'Hosted GitHub',
      url: 'https://github.com/example/demo/blob/' + run.sha + '/' + path,
      contentHash: sha256(text),
      blobSha: blobId(text),
      runAttempt: run.attempt,
    }))
  } else {
    attachSources(incident, sourceFiles)
    sources = incident.evidence.filter((e) => e.origin === 'Uploaded source')
  }
  const log: Evidence = {
    id: 'build-log',
    label: 'Build log',
    text: 'Build failed at the reviewed command.',
    firstLine: 1,
    truncated: false,
    kind: hosted ? 'log' : 'upload',
    origin: hosted ? 'Hosted GitHub' : 'Operator upload',
    url: hosted ? run.url + '/job/3' : undefined,
    runAttempt: hosted ? run.attempt : undefined,
  }
  incident.evidence = [...incident.evidence, ...sources, log]
  const references = [
    ...sources.map((source) => citation(source, 1)),
    citation(log, 1),
  ]
  const edits = sources.map((source) => ({
    source: citation(source, 1),
    replacement: 'updated()',
    reason: 'Apply the reviewed source change.',
  }))
  incident.diagnosis = {
    title: 'Reviewed source correction',
    cause: 'The current source command does not match the reviewed behavior.',
    recommendation: 'Apply the reviewed source change.',
    citations: references,
    fix: {
      source: edits[0].source,
      replacement: edits[0].replacement,
    },
    ...(edits.length > 1 ? { additionalEdits: edits.slice(1) } : {}),
  }
  incident.review = {
    verdict: 'supported',
    risk: 'low',
    reason: 'The exact source change is supported.',
    assessment: {
      cause: 'supported',
      alternatives: 'No unresolved alternative.',
      span: 'exact',
      scope: 'minimal',
      risks: 'The change is limited to cited lines.',
      sufficient: true,
      next: 'accept',
    },
  }
  incident.phase = 'reviewed'
  return incident
}

test('source upload preserves log evidence and binds clean LF source to its incident', () => {
  const incident = newIncident('owner', 'Review uploaded source', '', null)
  const upload: Evidence = {
    id: 'uploaded-log',
    label: 'Build log',
    text: 'Build failed.',
    firstLine: 1,
    truncated: false,
    kind: 'upload',
    origin: 'Operator upload',
  }
  incident.evidence = [upload]

  attachSources(incident, [{ path: 'src/app.ts', text: 'const x = 1\r\nconsole.log(x)\r\n' }])

  const source = incident.evidence.find((e) => e.origin === 'Uploaded source')!
  assert.equal(incident.evidence[0], upload)
  assert.equal(source.text, 'const x = 1\nconsole.log(x)\n')
  assert.equal(source.contentHash, sha256(source.text))
  assert.equal(source.incidentId, incident.id)
  assert.equal(source.truncated, false)
})

test('source upload rejects traversal, duplicate paths, secrets and oversized bundles', () => {
  const incident = newIncident('owner', 'Review uploaded source', '', null)
  for (const files of [
    [{ path: '../outside.ts', text: 'safe' }],
    [
      { path: 'src/app.ts', text: 'first' },
      { path: 'src/APP.ts', text: 'second' },
    ],
    [{ path: 'src/config.ts', text: 'TOKEN=fixture-secret-value' }],
    [{ path: 'src/app.ts', text: 'x'.repeat(16001) }],
  ]) {
    assert.throws(() => attachSources(incident, files))
  }
  assert.deepEqual(incident.evidence, [])
})

test('authenticated incident creation stores source alongside its uploaded log and reports patch blocks', async () => {
  const db = await openStore(cfg, true)
  const p = providers()
  const agent = request.agent(makeApp(cfg, db, p.gh, p.ai))
  const post = (path: string, body: object) =>
    agent.post(path).set('X-DeployDoctor', '1').send(body)
  try {
    await post('/api/auth/register', {
      email: 'patch-source@example.test',
      password: 'local-only-password',
    }).expect(201)
    const created = await post('/api/incidents', {
      goal: 'Review the uploaded build source',
      upload: 'Build failed at the reviewed command.',
      filename: 'build.log',
      sources: [{ path: 'src/app.ts', text: 'console.log("old")\n' }],
    }).expect(201)
    const stored = await db.get(created.body.id)
    assert.ok(stored?.evidence.some((e) => e.kind === 'upload' && e.origin === 'Operator upload'))
    assert.ok(stored?.evidence.some((e) => e.kind === 'source' && e.origin === 'Uploaded source'))

    stored!.phase = 'reviewed'
    await db.save(stored!)
    const result = await agent
      .get('/api/incidents/' + stored!.id)
      .set('X-DeployDoctor', '1')
      .expect(200)
    assert.equal(result.body.patch, null)
    assert.equal(
      result.body.patchBlocked,
      'A supported, source-bounded Guardian review is required.',
    )
  } finally {
    await db.close()
  }
})

test('patch uses exact reviewed source lines and is deterministic for the pinned commit', () => {
  const incident = reviewed(
    [{ path: 'src/app.ts', text: 'console.log(value)\nconst value = 1\n' }],
    true,
  )

  const first = buildPatch(incident, cfg)
  const second = buildPatch(incident, cfg)

  assert.equal(first.repo, 'example/demo')
  assert.equal(first.sha, run.sha)
  assert.equal(first.target, run.branch)
  assert.equal(first.files[0].before, 'console.log(value)\nconst value = 1\n')
  assert.equal(first.files[0].after, 'updated()\nconst value = 1\n')
  assert.equal(first.diff, second.diff)
  assert.equal(first.hash, second.hash)
  assert.match(first.diff, /@@ -1,2 \+1,2 @@/)
  assert.match(first.diff, /-console\.log\(value\)\n\+updated\(\)\n const value = 1/)
})

test('patch accepts incident-bound uploaded source but has no GitHub identity', () => {
  const incident = reviewed([{ path: 'src/app.ts', text: 'console.log("old")\n' }])
  const patch = buildPatch(incident, cfg)

  assert.equal(patch.repo, null)
  assert.equal(patch.sha, null)
  assert.equal(patch.target, null)
  assert.equal(patch.files[0].path, 'src/app.ts')
})

test('patch unavailability is explained and unexpected failures are not swallowed', () => {
  const incident = reviewed([{ path: 'src/app.ts', text: 'console.log("old")\n' }], true)
  incident.phase = 'inconclusive'
  assert.deepEqual(patchResult(incident, cfg), {
    patch: null,
    reason: 'A supported, source-bounded Guardian review is required.',
  })

  incident.phase = 'reviewed'
  const failingConfig = new Proxy(cfg, {
    get(target, property, receiver) {
      if (property === 'REMEDIATION_REQUIRED_WORKFLOWS') throw new Error('injected config read failure')
      return Reflect.get(target, property, receiver)
    },
  })
  assert.throws(() => tryPatch(incident, failingConfig), /injected config read failure/)
})

test('patch rejects invalid paths, stale source hashes and unsupported citations', () => {
  const badPath = reviewed([{ path: 'src/app.ts', text: 'console.log("old")\n' }], true)
  badPath.evidence.find((e) => e.id === 'source-0')!.label = '../outside.ts'
  assert.throws(() => buildPatch(badPath, cfg))

  const stale = reviewed([{ path: 'src/app.ts', text: 'console.log("old")\n' }], true)
  stale.evidence.find((e) => e.id === 'source-0')!.contentHash = '0'.repeat(64)
  assert.throws(() => buildPatch(stale, cfg), /complete, hash-verified/)

  const unsupported = reviewed([{ path: 'src/app.ts', text: 'console.log("old")\n' }], true)
  const log = unsupported.evidence.find((e) => e.id === 'build-log')!
  unsupported.diagnosis!.fix!.source = citation(log, 1)
  assert.throws(() => buildPatch(unsupported, cfg), /supported, source-bounded/)
})

test('patch rejects overlapping edits and a diff exceeding its review size limit', () => {
  const overlapping = reviewed([{ path: 'src/app.ts', text: 'first()\nsecond()\n' }], true)
  overlapping.diagnosis!.additionalEdits = [
    {
      source: citation(overlapping.evidence.find((e) => e.id === 'source-0')!, 1),
      replacement: 'another()',
      reason: 'Conflicting change.',
    },
  ]
  assert.throws(() => buildPatch(overlapping, cfg), /overlap/)

  const longLine = 'x'.repeat(100)
  const files = Array.from({ length: 4 }, (_, index) => ({
    path: 'src/file' + index + '.ts',
    text: Array.from({ length: 130 }, (_, line) => longLine + line).join('\n') + '\n',
  }))
  const oversized = reviewed(files, true)
  assert.throws(() => buildPatch(oversized, cfg), /review size limit/)
})
