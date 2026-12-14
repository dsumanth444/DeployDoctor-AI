import test from 'node:test'
import assert from 'node:assert/strict'
import { configuration } from '../src/config.js'
import { blobId } from '../src/source-input.js'
import { github, readRetry, repositoryName, safePath } from '../src/github.js'
import { newIncident, verifyCitation, type Run } from '../src/domain.js'
const c = configuration({
  NODE_ENV: 'test',
  DEMO_REPOSITORY: 'owner/demo',
  GITHUB_READ_TOKEN: 'read-fixture',
  GITHUB_ISSUE_TOKEN: 'issue-fixture',
})
const run: Run = {
  id: 42,
  attempt: 2,
  name: 'Fixture',
  status: 'failure',
  branch: 'main',
  sha: 'a'.repeat(40),
  created: '',
  workflow: 'ci.yml',
  url: 'https://github.com/owner/demo/actions/runs/42',
}
const i = newIncident('fixture', 'Check a failed build', c.DEMO_REPOSITORY, run)
test('credentialed source reads exclude private config and key paths', () => {
  for (const path of ['.docker/config.json','.kube/config','keys/id_ed25519','src/secrets.local.json','.netrc'])
    assert.equal(safePath.safeParse(path).success,false)
  assert.ok(safePath.safeParse('.github/workflows/ci.yml').success)
})
test('credential separation and production origin and database validation', () => {
  assert.throws(() => configuration({GITHUB_ISSUE_TOKEN:'fixture',GITHUB_READ_TOKEN:'fixture'}),/dedicated/)
  const production = {NODE_ENV:'production', STORE:'mongo', JWT_SECRET:'x'.repeat(32),REGISTRATION_CODE:'x'.repeat(12),
    WEB_ORIGIN:'https://console.example.test',MONGODB_URI:'mongodb+srv://cluster.example.test/incident'}
  assert.equal(configuration(production).STORE,'mongo')
  for (const WEB_ORIGIN of ['https://localhost','https://console.example.test/insecure','http://console.example.test'])
    assert.throws(() => configuration({...production, WEB_ORIGIN}),/WEB_ORIGIN/)
  assert.throws(() => configuration({...production,MONGODB_URI:'mongodb+srv://cluster.example.test/'}),/MONGODB_URI/)
})
const json = (obj: unknown) =>
  new Response(JSON.stringify(obj), { status: 200, headers: { 'content-type': 'application/json' } })
test('log download is scoped to the run attempt; signed redirect receives no token', async () => {
  const requests: { url: URL; auth: string | null }[] = []
  let destination = 'https://fixture.blob.core.windows.net/log?sig=test'
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input)),
      auth = new Headers(init?.headers).get('authorization')
    requests.push({ url, auth })
    assert.ok(init?.signal)
    if (url.pathname.endsWith('/attempts/2/jobs'))
      return json({ jobs: [{ id: 91, name: 'Build', conclusion: 'failure', steps: [] }] })
    if (url.pathname.endsWith('/jobs/91/logs'))
      return new Response(null, { status: 302, headers: { location: destination } })
    if (url.hostname === 'fixture.blob.core.windows.net')
      return new Response('compile\r\nTOKEN=not-a-real-credential\r\nexit 1')
    throw new Error('Unexpected request')
  }
  const gh = github(c, transport),
    out = await gh.tool(i, 'read_job_log', { jobId: 91 })
  assert.equal(out.evidence?.text, 'compile\nTOKEN=[REDACTED]\nexit 1')
  assert.ok(requests[0].auth?.includes('read-fixture'))
  assert.equal(requests.at(-1)?.auth, null)
  assert.ok(!JSON.stringify(out).includes('sig=test'))
  await assert.rejects(gh.tool(i, 'read_job_log', { jobId: 92 }), /belong/)
  destination = 'https://example.org/log'
  await assert.rejects(gh.tool(i, 'read_job_log', { jobId: 91 }), /host/)
  assert.ok(!requests.some((r) => r.url.hostname === 'example.org'))
})
test('public requests use no token, reads pin the SHA, and redacted source cannot be cited', async () => {
  const requests: { url: URL; auth: string | null }[] = []
  const content = 'line one\nTOKEN=sensitive\nline three'
  const blob = blobId(content)
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    requests.push({ url, auth: new Headers(init?.headers).get('authorization') })
    if (url.pathname.endsWith('/actions/runs')) return json({ workflow_runs: [] })
    if (url.pathname.includes('/git/trees/')) return json({tree:[
      {path:'build.txt',type:'blob',mode:'100644',size:content.length,sha:blob},
      {path:'alias.txt',type:'blob',mode:'120000',size:10,sha:blob},
    ]})
    return json({
      type: 'file',
      path: 'build.txt',
      size: Buffer.byteLength(content),
      encoding: 'base64',
      sha:blob,content: Buffer.from(content).toString('base64'),
    })
  }
  const gh = github(c, transport)
  await gh.runs('other/public')
  assert.equal(requests[0].auth, null)
  const data = await gh.tool(i, 'read_source', { path: 'build.txt', startLine: 2 })
  assert.ok(requests.at(-2)?.url.pathname.endsWith('/git/trees/' + run.sha))
  assert.ok(requests.at(-1)?.url.pathname.endsWith('/git/blobs/' + blob))
  await assert.rejects(gh.tool(i,'read_source',{path:'alias.txt',startLine:1}),/regular source/)
  assert.ok(requests.at(-1)?.url.pathname.endsWith('/git/trees/' + run.sha))
  assert.equal(data.evidence?.text, '[REDACTED]\nline three')
  assert.equal(
    verifyCitation({ evidenceId: data.evidence!.id, start: 2, end: 2, quote: '[REDACTED]' }, [
      data.evidence!,
    ]),
    false,
  )
  for (const bad of ['https://example.com/a', 'me/..', 'me/demo/else'])
    assert.equal(repositoryName.safeParse(bad).success, false)
  await assert.rejects(gh.createIssue({ ...i, repo: 'other/public' }), /configured repository/)
})
test('only transient read failures are retried and retries are bounded', async () => {
  let count = 0
  assert.equal(
    await readRetry(async () => {
      if (count++ === 0) throw { status: 503 }
      return 4
    }),
    4,
  )
  assert.equal(count, 2)
  count = 0
  assert.equal(
    await readRetry(async () => {
      if (count++ === 0)
        throw new Error(JSON.stringify({ error: { code: 503, message: 'temporary outage' } }))
      return 8
    }),
    8,
  )
  assert.equal(count, 2)
  count = 0
  assert.equal(
    await readRetry(async () => {
      if (count++ === 0) throw new Error('Retryable HTTP Error: Service Unavailable')
      return 9
    }),
    9,
  )
  assert.equal(count, 2)
  count = 0
  assert.equal(
    await readRetry(async () => {
      if (count++ < 2) throw new Error('Retryable HTTP Error: Service Unavailable')
      return 10
    }, 2),
    10,
  )
  assert.equal(count, 3)
  count = 0
  await assert.rejects(
    readRetry(async () => {
      count++
      throw Object.assign(new Error('rate limited'), { status: 429 })
    }),
    /rate limited/,
  )
  assert.equal(count, 1)
  count = 0
  assert.equal(
    await readRetry(async () => {
      if (count++ === 0)
        throw { cause: Object.assign(new Error('connection reset'), { code: 'ECONNRESET' }) }
      return 7
    }),
    7,
  )
  assert.equal(count, 2)
})
