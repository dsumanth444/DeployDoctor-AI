import { chromium, expect } from '@playwright/test'
import express from 'express'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeApp } from '../apps/api/src/app.ts'
import { newIncident } from '../apps/api/src/domain.ts'
import { openStore } from '../apps/api/src/store.ts'
import { blobId, sha256 } from '../apps/api/src/source-input.ts'
import { cfg, providers, run } from '../apps/api/test/providers.fixture.ts'

const host = express()
const server = host.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const c = {
  ...cfg,
  WEB_ORIGIN: base,
  GITHUB_READ_TOKEN: 'test-only-read-credential',
  GITHUB_REMEDIATION_TOKEN: 'test-only-write-credential',
  REMEDIATION_REPOSITORIES: ['example/demo'],
  REMEDIATION_PATHS: ['src/app.ts'],
  REMEDIATION_APPROVER_IDS: [],
  REMEDIATION_REQUIRED_CHECKS: ['17:Lint'],
}
const db = await openStore(c, true)
const p = providers()
const commit = 'd'.repeat(40)
const heads = new Map()
const writes = []
let pullRequest
function reviewedIncident(owner, goal) {
  const incident = newIncident(owner, goal, 'example/demo', run)
  const text = 'console.log("build command")\n'
  const source = {
    id: 'browser-source-' + incident.id,
    kind: 'source',
    origin: 'Hosted GitHub',
    label: 'src/app.ts',
    text,
    firstLine: 1,
    truncated: false,
    contentHash: sha256(text),
    blobSha: blobId(text),
    url: 'https://github.com/example/demo/blob/' + run.sha + '/src/app.ts',
    runAttempt: run.attempt,
  }
  const log = {
    id: 'browser-log-' + incident.id,
    kind: 'log',
    origin: 'Hosted GitHub',
    label: 'Build log',
    text: 'The build command failed.',
    firstLine: 1,
    truncated: false,
    url: run.url + '/job/3',
    runAttempt: run.attempt,
  }
  const cite = (evidence) => ({
    evidenceId: evidence.id,
    start: 1,
    end: 1,
    quote: evidence.text.split('\n')[0],
  })
  incident.evidence = [source, log]
  incident.diagnosis = {
    title: 'Reviewed test correction',
    cause: 'The source command requires a focused correction.',
    recommendation: 'Update the reviewed command.',
    citations: [cite(source), cite(log)],
    fix: { source: cite(source), replacement: 'console.log("reviewed command")' },
  }
  incident.review = {
    verdict: 'supported',
    risk: 'low',
    reason: 'The exact source line and proposed replacement were reviewed.',
    assessment: {
      cause: 'supported',
      alternatives: 'No unresolved alternative.',
      span: 'exact',
      scope: 'minimal',
      risks: 'The edit is limited to one cited line.',
      sufficient: true,
      next: 'accept',
    },
  }
  incident.phase = 'reviewed'
  return incident
}
const remote = {
  async head(_repo, branch) {
    return branch === run.branch ? run.sha : heads.get(branch) ?? null
  },
  async verifyBase() {
    writes.push('verify-base')
  },
  async createBranch(patch) {
    writes.push('create-branch')
    heads.set(patch.branch, patch.sha)
  },
  async commit(patch) {
    writes.push('commit')
    heads.set(patch.branch, commit)
    return commit
  },
  async verifyCommit() {
    writes.push('verify-commit')
  },
  async findPR() {
    writes.push('find-pr')
    return pullRequest ?? null
  },
  async openPR(patch) {
    writes.push('open-pr')
    pullRequest = {
      number: 42,
      url: 'https://github.com/example/demo/pull/42',
      branch: patch.branch,
    }
  },
  async checks(remediation) {
    writes.push('read-checks')
    return {
      prState: 'open',
      rows: [
        {
          kind: 'check',
          id: 7001,
          name: 'Lint',
          app: 17,
          sha: remediation.commit,
          status: 'completed',
          conclusion: 'success',
          completed: new Date().toISOString(),
          detail: 'test provider passed',
        },
      ],
    }
  },
}
host.use(makeApp(c, db, p.gh, p.ai, remote), express.static(resolve('apps/web/dist')))
const chrome =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync)
let browser
try {
  browser = await chromium.launch({ headless: true, ...(chrome ? { executablePath: chrome } : {}) })
  const context = await browser.newContext({ acceptDownloads: true, reducedMotion: 'reduce' })
  const account = await context.request.post(base + '/api/auth/register', {
    headers: { 'X-DeployDoctor': '1' },
    data: { email: 'remediation-browser@example.test', password: 'browser-test-only' },
  })
  expect(account.status()).toBe(201)
  const user = await account.json()
  await db.grant(user.id)
  c.REMEDIATION_APPROVER_IDS.push(user.id)

  const incident = reviewedIncident(user.id, 'Review and authorize the isolated test patch')
  await db.add(incident)

  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base + '/#/incidents/' + incident.id)
  await page.getByRole('button', {name:'Recovery',exact:true}).click()
  await page.getByRole('button', { name: 'Review issue', exact: true }).click()
  const issueDialog = page.getByRole('dialog')
  await issueDialog.getByRole('checkbox').check()
  await issueDialog.getByRole('button', { name: 'Approve and create issue' }).click()
  await expect(page.getByRole('link', { name: 'View created issue' })).toHaveAttribute(
    'href',
    'https://github.com/example/demo/issues/1',
  )

  expect(writes).toEqual([])
  const center = page.getByRole('region', { name: 'Human approval center' })
  await expect(center.getByRole('heading', { name: 'Human approval center' })).toBeVisible()
  await expect(center.getByText('example/demo', { exact: true })).toBeVisible()
  await expect(center.getByText(run.branch, { exact: true })).toBeVisible()
  await center.getByText('Exact patch preview').click()
  await expect(center.locator('.patch-preview').first()).toContainText('-console.log("build command")')
  const download = page.waitForEvent('download')
  await center.getByRole('link', { name: 'Download patch' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.patch$/)

  await center.getByRole('button', { name: 'Review pull request' }).click()
  const dialog = page.getByRole('dialog')
  for (const width of [390,768,1280]) {
    await page.setViewportSize({width,height:850})
    await expect.poll(async () => {
      const bounds = await dialog.boundingBox()
      return bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1
    }).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
  await expect(dialog.getByText('Pull request title and outbound body')).toBeVisible()
  const approve = dialog.getByRole('button', { name: 'Approve and create pull request' })
  await expect(approve).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await expect(approve).toBeEnabled()
  await approve.click()
  await expect(page.getByRole('link', { name: 'View pull request' })).toHaveAttribute(
    'href',
    'https://github.com/example/demo/pull/42',
  )
  await expect(center.getByText('Awaiting CI', { exact: true })).toBeVisible()
  expect(writes).not.toContain('read-checks')
  await page.getByRole('button', {name:'Check CI now'}).click()
  await expect(center.getByText('CI passed', { exact: true })).toBeVisible({ timeout: 10000 })
  for(const [width,height] of [[1440,900],[390,844],[1024,768],[1920,1080]]){
    await page.setViewportSize({width,height})
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)){
      console.log(width,await page.evaluate(()=>[...document.querySelectorAll('main *')].map(el=>({tag:el.tagName,cls:el.getAttribute('class')?.slice(0,50),right:Math.round(el.getBoundingClientRect().right)})).filter(b=>b.right>innerWidth+1).slice(0,18)))
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy()
    await page.screenshot({path:'test-results/recovery-validated-'+width+'.png'})
  }
  await center.screenshot({path:'test-results/remediation-center.png'})
  expect(writes).toContain('create-branch')
  expect(writes).toContain('commit')
  expect(writes).toContain('open-pr')
  expect(writes).toContain('read-checks')
  expect(writes).not.toContain('merge')
  expect(writes).not.toContain('force-push')
  expect(errors).toEqual([])
  console.log(
    'Remediation browser flow passed with an isolated in-memory store and test-only GitHub provider: exact patch/download, explicit approval, isolated branch/commit/PR, and exact-commit CI pass.',
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await db.close()
}
