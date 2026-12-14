import assert from 'node:assert/strict'
import { configuration } from '../src/config.js'
import { github } from '../src/github.js'
import { newIncident } from '../src/domain.js'
// Public read-only smoke check. Intentionally never loads a configured PAT into the client.
const c = configuration({ NODE_ENV: 'test', DEMO_REPOSITORY: 'vitejs/vite' }),
  gh = github(c)
const runs = await gh.runs()
assert.ok(runs.length)
const run = await gh.run(runs[0].id),
  i = newIncident('smoke', 'Verify public GitHub Actions reads', c.DEMO_REPOSITORY, run)
const jobs = await gh.tool(i, 'list_jobs', {}),
  file = await gh.tool(i, 'read_source', { path: run.workflow.split('@')[0], startLine: 1 })
assert.ok(jobs.evidence?.text.length)
assert.ok(file.evidence?.text.length)
assert.ok(file.evidence.url?.includes(run.sha))
console.log(
  'Public GitHub evidence verified',
  JSON.stringify({
    run: run.url,
    sha: run.sha,
    workflow: file.evidence.label,
    firstLine: file.evidence.firstLine,
    sourceLength: file.evidence.text.length,
  }),
)
const jobId = Number(jobs.evidence.text.match(/"id":\s*(\d+)/)?.[1])
if (jobId) {
  try {
    const output = await gh.tool(i, 'read_job_log', { jobId })
    assert.ok(output.evidence?.text.length)
    console.log(
      'Public job log received:',
      jobId,
      output.evidence.text.length,
      'characters in retained excerpt',
    )
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('GitHub log download returned HTTP'))
      throw error
    console.log('Anonymous job log availability:', error.message)
  }
}
