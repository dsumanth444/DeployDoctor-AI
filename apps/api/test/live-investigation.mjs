// Run from apps/api after building. All repository tools are read-only.
import assert from 'node:assert/strict'
import { configuration } from '../dist/config.js'
import { github } from '../dist/github.js'
import { gemini, pipeline, safeError } from '../dist/agents.js'
import { belongsToIncident, newIncident, verifyCitation } from '../dist/domain.js'
import { metrics } from '../dist/investigation.js'
import { openStore } from '../dist/store.js'

async function verify() {
  const c = configuration()
  assert.ok(c.GITHUB_READ_TOKEN && c.GEMINI_API_KEY && c.DEMO_REPOSITORY, 'Missing live configuration')
  const gh = github({ ...c, GITHUB_ISSUE_TOKEN: undefined })
  const [latest] = await gh.runs()
  assert.ok(latest, 'No failed Actions run found')
  const run = await gh.run(latest.id)
  const i = newIncident('local-verification', 'Identify the cause of this failed CI job and propose the smallest evidence-backed source change.', c.DEMO_REPOSITORY, run)
  const db = await openStore({ ...c, STORE: 'sqlite' }, true)
  try {
    await db.add(i)
    const execute = pipeline(db, gh, gemini(c), c.MAX_REPLANS)
    await execute(i, 'plan')
    console.log('Atlas', i.phase, 'steps', i.plan.length)
    assert.equal(i.phase, 'planned', i.error ?? undefined)
    i.attempt = 2
    await execute(i, 'execute')
    console.log(JSON.stringify({
      id: i.id, repo: i.repo, run: run.id, sha: run.sha, primary: c.GEMINI_MODEL,
      metrics: metrics(i), revisions:i.revisions?.map(r=>({number:r.number,strategy:r.strategy,origin:r.origin})),
      phase: i.phase, error: i.error, verdict: i.review?.verdict, risk: i.review?.risk,
      events: i.events.map(e => [e.agent, e.action, e.status, e.duration, e.agent === 'Recovery' ? e.output : undefined]),
      citations: i.diagnosis?.citations.map(ref => {
        const e = i.evidence.find(e => e.id === ref.evidenceId)
        return [e?.kind, e?.label, ref.start, ref.end, !!e && belongsToIncident(i, e) && verifyCitation(ref, [e])]
      }),
      proposedReplacement: i.diagnosis?.fix?.replacement,
    }))
    assert.equal(i.phase, 'reviewed', i.error ?? 'Guardian did not support this diagnosis')
    assert.ok(i.diagnosis?.fix)
    assert.ok(i.diagnosis.citations.every(c => verifyCitation(c, i.evidence.filter(e => belongsToIncident(i, e)))))
    if (c.DEMO_REPOSITORY === 'dsumanth444/deploydoctor-demo') {
      const quotes = i.diagnosis.citations.map(c => c.quote)
      assert.ok(quotes.some(q => /Missing script:\s*"build"/i.test(q)))
      assert.ok(quotes.some(q => /npm run build(?:\s|$)/m.test(q)))
      assert.ok(quotes.some(q => /"build:web"\s*:/.test(q)))
      assert.match(i.diagnosis.fix.replacement, /npm run build:web|"build"\s*:/)
    }
    console.log('Live acceptance passed.')
  } finally {
    await db.close()
  }
}
verify().catch(error => {
  console.error('Live acceptance failed:', error?.code === 'ERR_ASSERTION' ? 'Acceptance assertion failed.' : safeError(error))
  process.exitCode = 1
})
