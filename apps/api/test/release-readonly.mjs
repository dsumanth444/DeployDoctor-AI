// Run from apps/api after building. No write provider or persistent store is used.
import assert from 'node:assert/strict'
import { configuration } from '../dist/config.js'
import { github } from '../dist/github.js'
import { gemini, pipeline } from '../dist/agents.js'
import { newIncident } from '../dist/domain.js'
import { buildPatch } from '../dist/patch.js'
import { openStore } from '../dist/store.js'

const repo = 'dsumanth444/deploydoctor-remediation-demo'
const id = 48248684086
const sha = 'b293dbba9a9ea8b89841e3effdf036a87705c879'
const c = configuration()
async function probe(label, path, token) {
  if (!token) {
    console.log(label, 'credential absent')
    return null
  }
  try {
    const response = await fetch('https://api.github.com/repos/' + repo + path, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
    console.log(label, 'HTTP', response.status)
    return response.ok ? await response.json() : null
  } catch {
    console.log(label, 'connection unavailable')
    return null
  }
}
async function inspect() {
  await probe('Issue list with issue credential', '/issues?per_page=1', c.GITHUB_ISSUE_TOKEN)
  const repository = await probe('Repository metadata with read credential', '', c.GITHUB_READ_TOKEN)
  console.log(
    'Issues enabled',
    repository?.has_issues === true,
    'default main',
    repository?.default_branch === 'main',
  )
  await probe('PR list with read credential', '/pulls?per_page=1', c.GITHUB_READ_TOKEN)
  const metadata = await probe(
    'Workflow run with read credential',
    '/actions/runs/' + id,
    c.GITHUB_READ_TOKEN,
  )
  assert.ok(metadata?.head_sha === sha && metadata?.path?.match(/^\.github\/workflows\/[\w-]+\.ya?ml$/))
  console.log('Required workflow path', metadata.path)
  const checks = await probe('Commit check runs', '/commits/' + sha + '/check-runs', c.GITHUB_READ_TOKEN)
  for (const check of checks?.check_runs ?? []) {
    if (
      check.head_sha === sha &&
      check.name === 'Validate configuration' &&
      Number.isSafeInteger(check.app?.id)
    )
      console.log('Required check identifier', check.app.id + ':Validate configuration')
  }
  const readOnly = {
    ...c,
    DEMO_REPOSITORY: repo,
    GITHUB_REMEDIATION_TOKEN: undefined,
    GITHUB_ISSUE_TOKEN: undefined,
  }
  const gh = github(readOnly)
  const run = await gh.run(id)
  assert.ok(
    run.id === id &&
      run.sha === sha &&
      run.branch === 'main' &&
      run.name === 'Configuration CI' &&
      run.status === 'failure',
  )
  const i = newIncident(
    'release-verification',
    'Investigate the failed configuration test. Compare the pinned settings and test assertion. If supported by the hosted job log, change only the incorrect value in settings.json. Preserve all surrounding bytes including existing indentation and keys.',
    repo,
    run,
  )
  const jobs = await gh.tool(i, 'list_jobs', {})
  const job = JSON.parse(jobs.evidence.text).find(
    (j) => j.name === 'Validate configuration' && j.failedSteps.includes('Run configuration tests'),
  )
  assert.ok(job)
  const log = await gh.tool(i, 'read_job_log', { jobId: job.id })
  assert.ok(log.evidence?.origin === 'Hosted GitHub')
  console.log('Selected attempt, failed step and hosted log verified')
  assert.ok(c.GEMINI_API_KEY)
  const db = await openStore({ ...readOnly, STORE: 'sqlite' }, true)
  try {
    await db.add(i)
    const work = pipeline(db, gh, gemini(readOnly), c.MAX_REPLANS)
    i.attempt = 1
    await work(i, 'plan')
    assert.equal(i.phase, 'planned')
    i.attempt = 2
    await work(i, 'execute')
    console.log(
      'Phase',
      i.phase,
      'review',
      i.review?.verdict ?? 'absent',
      'evidence count',
      i.evidence.length,
    )
    for (const agent of ['Atlas', 'Scout', 'Doctor', 'Guardian']) {
      assert.ok(i.events.some((e) => e.agent === agent && e.status === 'success'))
      console.log(agent, 'completed an event')
    }
    console.log(
      'Fix provided',
      Boolean(i.diagnosis?.fix),
      'complete hosted source files',
      i.evidence.filter((e) => e.kind === 'source' && e.blobSha).length,
    )
    const patch = buildPatch(i, readOnly)
    console.log(
      'Patch files',
      patch.files.length,
      'settings only',
      patch.files.every((f) => f.path === 'settings.json'),
    )
    assert.equal(patch.files.length, 1)
    const [file] = patch.files
    assert.equal(file.path, 'settings.json')
    assert.equal(JSON.parse(file.before).retryLimit, 2)
    assert.equal(JSON.parse(file.after).retryLimit, 3)
    assert.deepEqual(JSON.parse(file.after), { ...JSON.parse(file.before), retryLimit: 3 })
    assert.equal(
      file.after,
      file.before.replace(/("retryLimit"\s*:\s*)2\b/, (_, prefix) => prefix + '3'),
    )
    assert.ok(
      i.diagnosis.citations.some((ref) =>
        i.evidence.some(
          (e) => e.id === ref.evidenceId && e.kind === 'log' && e.origin === 'Hosted GitHub',
        ),
      ),
    )
    console.log('Verified citations', i.diagnosis.citations.length, 'Guardian risk', i.review.risk)
    console.log('Guardian-supported settings.json correction verified', patch.hash)
  } finally {
    await db.close()
  }
}
inspect().catch((error) => {
  if (error?.name === 'AssertionError')
    console.error('Assertion at', error.stack?.match(/release-readonly\.mjs:(\d+)/)?.[1])
  else if (error?.status === 422) console.error('Source or review policy rejected this proposal.')
  console.error('Read-only acceptance incomplete. Review the last successful check.')
  process.exitCode = 1
})
