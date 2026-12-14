import { readFile } from 'node:fs/promises'
import { configuration } from '../dist/config.js'
import { gemini, pipeline, safeError } from '../dist/agents.js'
import { github } from '../dist/github.js'
import { newIncident, redact } from '../dist/domain.js'
import { analyzeLog } from '../dist/logs.js'
import { attachSources } from '../dist/source-input.js'
import { metrics } from '../dist/investigation.js'
import { openStore } from '../dist/store.js'

async function run() {
  const c = configuration()
  const db = await openStore({ ...c, STORE: 'sqlite' }, true)
  try {
    for (const [file, origin] of [
      ['app-test/local-output.txt', 'Local execution'],
      ['docker-copy/synthetic-output.txt', 'Synthetic fixture'],
    ]) {
      const raw = await readFile(new URL('../../../demo/scenarios/' + file, import.meta.url), 'utf8')
      const i = newIncident(
        'isolated-local-check',
        'Investigate this failure and identify any missing evidence.',
        '',
        null,
      )
      i.evidence.push({
        id: 'input',
        incidentId: i.id,
        kind: 'upload',
        origin,
        label: file,
        ...analyzeLog(raw, 32000, 400),
      })
      const paths=file.startsWith('app-test/')?['settings.json','settings.test.mjs']:['Dockerfile','build/app.txt']
      const dir=file.split('/')[0]
      attachSources(i,await Promise.all(paths.map(async path=>({path,text:await readFile(new URL('../../../demo/scenarios/'+dir+'/'+path,import.meta.url),'utf8')}))))
      await db.add(i)
      const agent = pipeline(
        db,
        github({ ...c, GITHUB_ISSUE_TOKEN: undefined, GITHUB_READ_TOKEN: undefined }),
        gemini(c),
        c.MAX_REPLANS,
      )
      await agent(i, 'plan')
      if (i.phase === 'planned') {
        i.attempt = 2
        await agent(i, 'execute')
      }
      console.log(
        JSON.stringify({
          scenario: file,
          origin,
          id: i.id,
          phase: i.phase,
          metrics: metrics(i),
          stages: [...new Set(i.events.map((e) => e.agent))],
          revisionStrategies: i.revisions?.map((r) => r.strategy),
          diagnosis: i.diagnosis && {
            title: redact(i.diagnosis.title),
            cause: redact(i.diagnosis.cause),
            recommendation: redact(i.diagnosis.recommendation),
            citations: i.diagnosis.citations.map(ref => {
              const e=i.evidence.find(item=>item.id===ref.evidenceId)
              return {label:redact(e?.label??'Unknown evidence'),start:ref.start,end:ref.end,quote:redact(ref.quote)}
            }),
            fix: i.diagnosis.fix && {
              source: redact(i.evidence.find(e=>e.id===i.diagnosis.fix.source.evidenceId)?.label??'Unknown evidence'),
              start: i.diagnosis.fix.source.start,
              end: i.diagnosis.fix.source.end,
              original: redact(i.diagnosis.fix.source.quote),
              replacement: redact(i.diagnosis.fix.replacement),
            },
          },
          guardian: i.review && {
            verdict: i.review.verdict,
            risk: i.review.risk,
            reason: redact(i.review.reason),
          },
          error: i.error,
        }),
      )
      if (!['reviewed','inconclusive'].includes(i.phase) || i.issue) process.exitCode = 1
    }
  } finally {
    await db.close()
  }
}
run().catch((e) => {
  console.error(safeError(e))
  process.exitCode = 1
})
