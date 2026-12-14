// Deterministic test-only providers. Production entry points never import this module.
import { z } from 'zod'
import { configuration } from '../src/config.js'
import { github, toolArgs } from '../src/github.js'
import type { Model } from '../src/agents.js'
import type { Evidence, Incident, Run } from '../src/domain.js'
const cfg = configuration({
  NODE_ENV: 'test',
  GEMINI_API_KEY: 'test-only',
  GITHUB_ISSUE_TOKEN: 'test-only',
  DEMO_REPOSITORY: 'example/demo',
})
const run: Run = {
  id: 8,
  sha: 'a'.repeat(40),
  attempt: 2,
  url: 'https://github.com/example/demo/actions/runs/8',
  workflow: '.github/workflows/build.yml',
  name: 'Build',
  status: 'failure',
  branch: 'test',
  created: new Date().toISOString(),
}
const source: Evidence = {
  id: 'source-1',
  label: 'package.json',
  text: '{"scripts":{"build:web":"node scripts/build.mjs"}}',
  firstLine: 12,
  truncated: true,
  kind: 'source',
  origin: 'Synthetic fixture',
  url: 'https://github.com/example/demo/blob/' + run.sha + '/package.json',
}
const log: Evidence = {
  id: 'log-1',
  label: 'Compile job',
  url: run.url + '/job/3',
  text: 'error: build script failed',
  firstLine: 25,
  truncated: true,
  kind: 'log',
  origin: 'Synthetic fixture',
}
const jobs: Evidence = {
  id: 'jobs-1',
  label: 'Job and step conclusions',
  url: run.url,
  text: '[{"id":3,"name":"Build","conclusion":"failure"}]',
  firstLine: 1,
  truncated: false,
  kind: 'jobs',
  origin: 'Synthetic fixture',
}
const workflow: Evidence = {
  id: 'workflow-1',
  label: run.workflow,
  url: 'https://github.com/example/demo/blob/' + run.sha + '/' + run.workflow,
  text: 'name: Build\njobs:\n  build:\n    steps:\n      - run: npm run build',
  firstLine: 1,
  truncated: false,
  kind: 'source',
  origin: 'Synthetic fixture',
}
const buildScript: Evidence = {
  id: 'build-script-1',
  label: 'scripts/build.mjs',
  url: 'https://github.com/example/demo/blob/' + run.sha + '/scripts/build.mjs',
  text: "console.log('build fixture')",
  firstLine: 1,
  truncated: false,
  kind: 'source',
  origin: 'Synthetic fixture',
}
const cite = (e: Evidence) => ({ evidenceId: e.id, start: e.firstLine, end: e.firstLine, quote: e.text })
const diagnosis = {
  title: 'Fixture build failure',
  cause: 'The fixture compiler command failed.',
  recommendation: 'Review the build command.',
  citations: [cite(source), cite(log)],
  fix: { source: cite(source), replacement: '  "build": "tsc -p tsconfig.build.json"' },
}
function providers(
  opts: {
    invalid?: boolean
    invalidOnce?: boolean
    onlyLog?: boolean
    ambiguous?: boolean
    endless?: boolean
  } = {},
) {
  let writes = 0,
    calls = 0,
    doctorCalls = 0
  const gh = {
    ...github(cfg),
    async runs() {
      return [run]
    },
    async run() {
      return run
    },
    async tool(_i: Incident, name: string, args: unknown) {
      calls++
      if (name === 'list_jobs') {
        toolArgs.list_jobs.parse(args)
        return { data: jobs, evidence: jobs }
      }
      if (name === 'read_job_log') {
        toolArgs.read_job_log.parse(args)
        return { data: log, evidence: log }
      }
      if (name === 'read_source') {
        const input = toolArgs.read_source.parse(args)
        const evidence =
          input.path === run.workflow
            ? workflow
            : input.path === buildScript.label
              ? buildScript
              : source
        return { data: evidence, evidence }
      }
      if (name === 'list_directory') {
        toolArgs.list_directory.parse(args)
        return { data: [] }
      }
      throw new Error('Unexpected fixture tool call.')
    },
    async createIssue() {
      writes++
      if (opts.ambiguous) throw new Error('Delivery interrupted')
      return 'https://github.com/example/demo/issues/1'
    },
  }
  const ai: Model = {
    async json<T>(instruction: string, _input: unknown, schema: z.ZodType<T>): Promise<T> {
      if (instruction.startsWith('You are Atlas revising')) return schema.parse({
        strategy: 'stop', steps: ['Request additional source evidence'], reason: 'Fixture has no additional evidence.',
      })
      if (instruction.startsWith('You are Atlas'))
        return schema.parse({ steps: ['Inspect build logs', 'Read source at failed commit'] })
      if (instruction.startsWith('You are Guardian'))
        return schema.parse({ verdict: 'supported', risk: 'low', reason: 'Fixture review.' })
      doctorCalls++
      if (opts.invalidOnce && doctorCalls === 1)
        return schema.parse({
          ...diagnosis,
          citations: [{ evidenceId: source.id, start: 999, end: 999 }],
          fix: null,
        })
      return schema.parse(
        opts.invalid
          ? {
              ...diagnosis,
              citations: [{ evidenceId: log.id, start: 999, end: 999 }],
              fix: null,
            }
          : opts.onlyLog
            ? { ...diagnosis, citations: [cite(log)], fix: null }
            : diagnosis,
      )
    },
    async scout(_history, first) {
      return {
        role: 'model',
        parts: opts.endless
          ? [{ functionCall: { name: 'list_directory', args: { path: '' } } }]
          : first
            ? [
                { functionCall: { name: 'list_jobs', args: {} } },
                { functionCall: { name: 'read_job_log', args: { jobId: 3 } } },
              ]
            : _history.some((entry) =>
                  entry.parts?.some((part) => part.functionResponse?.name === 'read_job_log'),
                )
              ? [
                  {
                    functionCall: {
                      name: 'read_source',
                      args: { path: 'package.json', startLine: 12 },
                    },
                  },
                ]
              : [{ text: 'Evidence collected' }],
      }
    },
  }
  return { ai, gh, writes: () => writes, calls: () => calls, doctorCalls: () => doctorCalls }
}

export { cfg, run, source, log, cite, diagnosis, providers }
