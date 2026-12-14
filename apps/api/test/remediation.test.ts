import test from 'node:test'
import assert from 'node:assert/strict'
import { configuration } from '../src/config.js'
import { newIncident, type Evidence, type Incident, type User } from '../src/domain.js'
import { openStore } from '../src/store.js'
import { blobId, sha256 } from '../src/source-input.js'
import { buildPatch, checkTicket, policy, ticket, type Patch } from '../src/patch.js'
import {
  canRemediate,
  monitor,
  publish,
  remote as githubRemote,
  validateCI,
  type Check,
  type Remediation,
  type Remote,
} from '../src/remediation.js'
import { run } from './providers.fixture.js'

const config = configuration({
  NODE_ENV: 'test',
  DEMO_REPOSITORY: 'example/demo',
  GITHUB_READ_TOKEN: 'test-only-read-credential',
  GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
  REMEDIATION_REPOSITORIES: 'example/demo',
  REMEDIATION_PATHS: 'src/app.ts',
  REMEDIATION_APPROVER_IDS: 'owner',
  REMEDIATION_REQUIRED_CHECKS: '17:Lint',
})
const user: User = { id: 'owner', email: 'owner@example.test', hash: 'fixture', approver: true }
const checkAt = '2026-01-02T03:04:05.000Z'
const commit = 'b'.repeat(40)

function fixture(path = 'src/app.ts', before = 'console.log(value)\n', after = 'console.log("fixed")'): Incident {
  const incident = newIncident('owner', 'Fix the reviewed build failure', 'example/demo', run)
  const source: Evidence = {
    id: 'source',
    kind: 'source',
    origin: 'Hosted GitHub',
    label: path,
    text: before,
    firstLine: 1,
    truncated: false,
    contentHash: sha256(before),
    blobSha: blobId(before),
    url: 'https://github.com/example/demo/blob/' + run.sha + '/' + path,
    runAttempt: run.attempt,
  }
  const log: Evidence = {
    id: 'log',
    kind: 'log',
    origin: 'Hosted GitHub',
    label: 'Build log',
    text: 'The build command failed.',
    firstLine: 1,
    truncated: false,
    url: run.url + '/job/3',
    runAttempt: run.attempt,
  }
  const cite = (e: Evidence) => ({
    evidenceId: e.id,
    start: 1,
    end: 1,
    quote: e.text.split('\n')[0],
  })
  incident.evidence = [source, log]
  incident.diagnosis = {
    title: 'Reviewed build correction',
    cause: 'The command is inconsistent with the build configuration.',
    recommendation: 'Apply the one-line correction.',
    citations: [cite(source), cite(log)],
    fix: { source: cite(source), replacement: after },
  }
  incident.review = {
    verdict: 'supported',
    risk: 'low',
    reason: 'The exact change is supported.',
    assessment: {
      cause: 'supported',
      alternatives: 'No unresolved alternative.',
      span: 'exact',
      scope: 'minimal',
      risks: 'The change is limited to the cited line.',
      sufficient: true,
      next: 'accept',
    },
  }
  incident.phase = 'reviewed'
  return incident
}

function provider(options: {
  targetSha?: string
  ambiguousBranch?: boolean
  ambiguousCommit?: boolean
  ambiguousPR?: boolean
  checks?: (r: Remediation, signal: AbortSignal) => Promise<{ prState: string; rows: Check[] }>
} = {}): { remote: Remote; calls: string[] } {
  const calls: string[] = []
  const heads = new Map<string, string>()
  let branchAmbiguous = false
  let commitAmbiguous = false
  let prAmbiguous = false
  let pr: { number: number; url: string } | null = null
  const remote: Remote = {
    async head(_repo, branch) {
      return branch === run.branch ? (options.targetSha ?? run.sha) : (heads.get(branch) ?? null)
    },
    async verifyBase() {
      calls.push('verify-base')
    },
    async createBranch(p) {
      calls.push('create-branch')
      heads.set(p.branch, p.sha!)
      if (options.ambiguousBranch && !branchAmbiguous) {
        branchAmbiguous = true
        throw new Error('test-only transport interruption')
      }
    },
    async commit(p) {
      calls.push('commit')
      heads.set(p.branch, commit)
      if (options.ambiguousCommit && !commitAmbiguous) {
        commitAmbiguous = true
        throw new Error('test-only transport interruption')
      }
      return commit
    },
    async verifyCommit(p, sha) {
      calls.push('verify-commit')
      assert.equal(sha, heads.get(p.branch))
    },
    async findPR() {
      calls.push('find-pr')
      return pr
    },
    async openPR(p) {
      calls.push('open-pr')
      pr = { number: 42, url: 'https://github.com/example/demo/pull/42' }
      if (options.ambiguousPR && !prAmbiguous) {
        prAmbiguous = true
        throw new Error('test-only transport interruption')
      }
    },
    async checks(r, signal) {
      calls.push('checks')
      if (options.checks) return options.checks(r, signal)
      return { prState: 'open', rows: [] }
    },
  }
  return { remote, calls }
}

function approval(i: Incident, p: Patch, resume = false) {
  return {
    ticket: ticket(config, i, user.id, 'pr', p.hash),
    workflowApproved: false,
    resume,
  }
}

test('approval ticket binds action, user, incident revision and patch hash', () => {
  const incident = fixture()
  const patch = buildPatch(incident, config)
  const token = ticket(config, incident, user.id, 'pr', patch.hash)

  assert.doesNotThrow(() => checkTicket(config, incident, user.id, 'pr', patch.hash, token))
  incident.rev++
  assert.throws(() => checkTicket(config, incident, user.id, 'pr', patch.hash, token), /Approval expired/)
})

test('repository and path allowlists plus separate workflow authorization gate remediation', () => {
  const normal = fixture()
  const patch = buildPatch(normal, config)
  assert.equal(policy(config, patch), null)
  assert.equal(canRemediate(config, user, patch), true)
  assert.equal(canRemediate(config, { ...user, approver: false }, patch), false)
  const restricted = configuration({
    NODE_ENV: 'test',
    DEMO_REPOSITORY: 'example/demo',
    GITHUB_READ_TOKEN: 'test-only-read-credential',
    GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
    REMEDIATION_REPOSITORIES: 'another/repository',
    REMEDIATION_PATHS: 'src/app.ts',
    REMEDIATION_REQUIRED_CHECKS: '17:Lint',
  })
  assert.match(policy(restricted, patch)!, /Remote remediation is disabled/)

  const workflow = fixture('.github/workflows/build.yml', '      - run: npm run build\n', '      - run: npm run build:web')
  const workflowPatch = buildPatch(workflow, configuration({
    NODE_ENV: 'test',
    DEMO_REPOSITORY: 'example/demo',
    GITHUB_READ_TOKEN: 'test-only-read-credential',
    GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
    REMEDIATION_REPOSITORIES: 'example/demo',
    REMEDIATION_PATHS: '.github/workflows/build.yml',
    REMEDIATION_APPROVER_IDS: 'owner',
    REMEDIATION_WORKFLOW_SCRIPTS: 'build:web',
    REMEDIATION_REQUIRED_CHECKS: '17:Lint',
  }))
  assert.match(policy(configuration({
    NODE_ENV: 'test',
    DEMO_REPOSITORY: 'example/demo',
    GITHUB_READ_TOKEN: 'test-only-read-credential',
    GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
    REMEDIATION_REPOSITORIES: 'example/demo',
    REMEDIATION_PATHS: '.github/workflows/build.yml',
    REMEDIATION_APPROVER_IDS: 'owner',
    REMEDIATION_WORKFLOW_SCRIPTS: 'build:web',
    REMEDIATION_REQUIRED_CHECKS: '17:Lint',
  }), workflowPatch)!, /repository-specific enablement/)

  const enabled = configuration({
    NODE_ENV: 'test',
    DEMO_REPOSITORY: 'example/demo',
    GITHUB_READ_TOKEN: 'test-only-read-credential',
    GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
    REMEDIATION_REPOSITORIES: 'example/demo',
    REMEDIATION_PATHS: '.github/workflows/build.yml',
    REMEDIATION_APPROVER_IDS: 'owner',
    REMEDIATION_WORKFLOW_REPOSITORIES: 'example/demo',
    REMEDIATION_WORKFLOW_APPROVER_IDS: 'owner',
    REMEDIATION_WORKFLOW_SCRIPTS: 'build:web',
    REMEDIATION_REQUIRED_CHECKS: '17:Lint',
  })
  assert.equal(policy(enabled, workflowPatch), null)
  assert.equal(canRemediate(enabled, user, workflowPatch), true)
  assert.equal(
    canRemediate(enabled, { ...user, id: 'other' }, workflowPatch),
    false,
  )
})

test('remediation creates only an isolated branch, approved commit and matching PR', async () => {
  const db = await openStore(config, true)
  const incident = fixture()
  const patch = buildPatch(incident, config)
  const { remote, calls } = provider()
  try {
    await db.add(incident)
    await publish(db, config, remote, incident, user, approval(incident, patch))

    assert.equal(incident.remediation?.stage, 'opened')
    assert.equal(incident.remediation?.branch, patch.branch)
    assert.equal(incident.remediation?.target, run.branch)
    assert.equal(incident.remediation?.commit, commit)
    assert.equal(incident.remediation?.url, 'https://github.com/example/demo/pull/42')
    assert.equal(incident.remediation?.revision, incident.rev)
    assert.ok(calls.indexOf('create-branch') < calls.indexOf('commit'))
    assert.ok(calls.indexOf('commit') < calls.indexOf('open-pr'))
    assert.ok(!calls.includes('merge') && !calls.includes('force-push'))
    assert.deepEqual((await db.get(incident.id))?.remediation, incident.remediation)
  } finally {
    await db.close()
  }
})

test('unauthorized users cannot reserve or start a remote remediation', async () => {
  const db = await openStore(config, true)
  const incident = fixture()
  const patch = buildPatch(incident, config)
  const { remote, calls } = provider()
  try {
    await db.add(incident)
    await assert.rejects(
      publish(db, config, remote, incident, { ...user, approver: false }, approval(incident, patch)),
      /Separate remediation authorization/,
    )
    assert.equal(incident.remediation, undefined)
    assert.deepEqual(calls, [])
  } finally {
    await db.close()
  }
})

test('workflow-file PR needs a separate explicit authorization before any remote write', async () => {
  const workflowConfig = configuration({
    NODE_ENV: 'test',
    DEMO_REPOSITORY: 'example/demo',
    GITHUB_READ_TOKEN: 'test-only-read-credential',
    GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
    REMEDIATION_REPOSITORIES: 'example/demo',
    REMEDIATION_PATHS: '.github/workflows/build.yml',
    REMEDIATION_APPROVER_IDS: 'owner',
    REMEDIATION_WORKFLOW_REPOSITORIES: 'example/demo',
    REMEDIATION_WORKFLOW_APPROVER_IDS: 'owner',
    REMEDIATION_WORKFLOW_SCRIPTS: 'build:web',
    REMEDIATION_REQUIRED_CHECKS: '17:Lint',
  })
  const incident = fixture(
    '.github/workflows/build.yml',
    '      - run: npm run build\n',
    '      - run: npm run build:web',
  )
  const patch = buildPatch(incident, workflowConfig)
  const db = await openStore(workflowConfig, true)
  const { remote, calls } = provider()
  try {
    await db.add(incident)
    const request = (workflowApproved: boolean) => ({
      ticket: ticket(workflowConfig, incident, user.id, 'pr', patch.hash),
      workflowApproved,
      resume: false,
    })
    await assert.rejects(
      publish(db, workflowConfig, remote, incident, user, request(false)),
      /Separate remediation authorization/,
    )
    assert.deepEqual(calls, [])
    await publish(db, workflowConfig, remote, incident, user, request(true))
    assert.equal(incident.remediation?.stage, 'opened')
  } finally {
    await db.close()
  }
})

test('partial branch creation is recovered only with a fresh approval and is not duplicated', async () => {
  const db = await openStore(config, true)
  const incident = fixture()
  const patch = buildPatch(incident, config)
  const { remote, calls } = provider({ ambiguousBranch: true })
  try {
    await db.add(incident)
    await assert.rejects(
      publish(db, config, remote, incident, user, approval(incident, patch)),
      /delivery is unconfirmed/,
    )
    assert.equal(incident.remediation?.stage, 'creating-branch')
    assert.equal(incident.remediation?.revision, incident.rev)
    const stale = approval({ ...incident, rev: 0 }, patch, true)
    await assert.rejects(publish(db, config, remote, incident, user, stale), /Approval expired/)

    await publish(db, config, remote, incident, user, approval(incident, patch, true))
    assert.equal(incident.remediation?.stage, 'opened')
    assert.equal(calls.filter((call) => call === 'create-branch').length, 1)

    const count = calls.length
    await assert.rejects(
      publish(db, config, remote, incident, user, approval(incident, patch, true)),
      /Publication state changed/,
    )
    assert.equal(calls.length, count)
  } finally {
    await db.close()
  }
})

test('an ambiguous commit is verified before recovery continues', async () => {
  const db = await openStore(config, true)
  const incident = fixture()
  const patch = buildPatch(incident, config)
  const { remote, calls } = provider({ ambiguousCommit: true })
  try {
    await db.add(incident)
    await assert.rejects(
      publish(db, config, remote, incident, user, approval(incident, patch)),
      /delivery is unconfirmed/,
    )
    assert.equal(incident.remediation?.stage, 'committing')
    await publish(db, config, remote, incident, user, approval(incident, patch, true))
    assert.equal(incident.remediation?.stage, 'opened')
    assert.equal(incident.remediation?.commit, commit)
    assert.equal(calls.filter((call) => call === 'commit').length, 1)
  } finally {
    await db.close()
  }
})

test('target branch movement blocks writes and a remote PR response can be reconciled', async () => {
  const db = await openStore(config, true)
  const moved = fixture()
  const movedPatch = buildPatch(moved, config)
  const staleProvider = provider({ targetSha: 'c'.repeat(40) })
  try {
    await db.add(moved)
    await assert.rejects(
      publish(db, config, staleProvider.remote, moved, user, approval(moved, movedPatch)),
      /Target branch moved/,
    )
    assert.equal(staleProvider.calls.includes('create-branch'), false)

    const incident = fixture()
    const patch = buildPatch(incident, config)
    const { remote, calls } = provider({ ambiguousPR: true })
    await db.add(incident)
    await assert.rejects(
      publish(db, config, remote, incident, user, approval(incident, patch)),
      /delivery is unconfirmed/,
    )
    assert.equal(incident.remediation?.stage, 'opening-pr')
    await publish(db, config, remote, incident, user, approval(incident, patch, true))
    assert.equal(incident.remediation?.stage, 'opened')
    assert.equal(calls.filter((call) => call === 'open-pr').length, 1)
  } finally {
    await db.close()
  }
})

function remediation(): Remediation {
  return {
    hash: 'patch-hash',
    repo: 'example/demo',
    source: run.sha,
    target: run.branch,
    branch: 'deploydoctor/fix-fixture',
    actor: user.id,
    revision: 1,
    at: checkAt,
    required: { workflows: ['build.yml'], checks: ['17:Lint'] },
    stage: 'opened',
    commit,
    pr: 42,
    url: 'https://github.com/example/demo/pull/42',
  }
}

function row(kind: Check['kind'], name: string, status = 'completed', conclusion: string | null = 'success', sha = commit): Check {
  return {
    kind,
    id: 1,
    name,
    sha,
    status,
    conclusion,
    completed: status === 'completed' ? checkAt : null,
    detail: '',
    ...(kind === 'check' ? { app: 17 } : {}),
  }
}

test('CI validation uses the exact remediation commit and reports every required state', () => {
  const r = remediation()
  const allPassed = [row('workflow', 'build.yml'), row('check', 'Lint')]
  assert.equal(validateCI(r,r.required,'open',[allPassed[0],{...allPassed[1],conclusion:null}]).state,'Validation unavailable')
  assert.equal(validateCI(r, r.required, 'open', allPassed).state, 'CI passed')
  assert.equal(
    validateCI(r, r.required, 'open', [row('workflow', 'build.yml'), row('check', 'Lint', 'queued', null)]).state,
    'CI running',
  )
  assert.equal(
    validateCI(r, r.required, 'open', [row('workflow', 'build.yml', 'completed', 'failure'), row('check', 'Lint')]).state,
    'CI failed',
  )
  assert.equal(
    validateCI(r, r.required, 'open', [row('workflow', 'build.yml'), row('check', 'Lint', 'completed', 'success', 'c'.repeat(40))]).state,
    'Checks missing',
  )
  assert.equal(
    validateCI(r, r.required, 'open', [row('workflow', 'build.yml')]).state,
    'Checks missing',
  )
  assert.equal(
    validateCI(r, r.required, 'open', [row('workflow', 'build.yml'), { ...row('check', 'Lint'), completed: null }]).state,
    'Validation unavailable',
  )
  assert.equal(
    validateCI(r, r.required, 'open', [row('workflow', 'build.yml'), row('check', 'Lint', 'unknown')]).state,
    'Validation unavailable',
  )
})

test('CI transport rejects a moved PR identity before requesting checks',async () => {
  const r = remediation()
  const calls: string[] = []
  const transport: typeof fetch = async (input, options) => {
    calls.push(String(input))
    assert.equal(options?.method,'GET')
    assert.equal(new Headers(options?.headers).get('Authorization'),'Bearer '+config.GITHUB_READ_TOKEN)
    return Response.json({number:r.pr,head:{sha:r.commit,ref:r.branch,repo:{full_name:r.repo}},
      base:{ref:r.target,repo:{full_name:'other/demo'}}})
  }
  await assert.rejects(githubRemote(config,transport).checks(r,AbortSignal.timeout(1000)),/approved remediation commit/)
  assert.equal(calls.length,1)
})

test('CI monitor persists exact-commit results, honors cancellation and enforces provider backoff', async () => {
  const db = await openStore(config, true)
  const incident = fixture()
  const r = remediation()
  incident.remediation = r
  const passed = [row('workflow', 'build.yml'), row('check', 'Lint')]
  try {
    await db.add(incident)
    const git = provider({
      checks: async () => ({ prState: 'open', rows: passed }),
    }).remote
    await monitor(db, config, git, incident, AbortSignal.timeout(1000))
    assert.equal(incident.remediation?.ci?.state, 'CI passed')
    assert.equal(incident.remediation?.ci?.sha, commit)
    assert.equal((await db.get(incident.id))?.remediation?.ci?.state, 'CI passed')

    const controller = new AbortController()
    const waiting = provider({
      checks: async (_r, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    }).remote
    const work = monitor(db, config, waiting, incident, controller.signal)
    controller.abort()
    await assert.rejects(work)
    assert.equal(incident.remediation?.ci?.state, 'CI passed')

    const limited = fixture()
    limited.remediation = remediation()
    await db.add(limited)
    let requests = 0
    const transport: typeof fetch = async () => {
      requests++
      return new Response(null, { status: 429, headers: { 'retry-after': '60' } })
    }
    const rateLimited = githubRemote(config, transport)
    await monitor(db, config, rateLimited, limited, AbortSignal.timeout(1000))
    assert.equal(limited.remediation?.ci?.state, 'Validation unavailable')
    assert.ok(limited.remediation?.ci?.retryAt && limited.remediation.ci.retryAt > Date.now())
    await assert.rejects(
      monitor(db, config, rateLimited, limited, AbortSignal.timeout(1000)),
      /rate limit to reset/,
    )
    assert.equal(requests, 1)
  } finally {
    await db.close()
  }
})
