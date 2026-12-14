import { chromium, expect } from '@playwright/test'
import express from 'express'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeApp } from '../apps/api/src/app.ts'
import { openStore } from '../apps/api/src/store.ts'
import { cfg, providers } from '../apps/api/test/providers.fixture.ts'
const host = express(),
  server = host.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port,
  c = { ...cfg, WEB_ORIGIN: base },
  db = await openStore(c, true),
  p = providers()
// Pause the first Scout response to exercise cancellation through the real UI.
let releaseScout
const held = new Promise((resolve) => {
  releaseScout = resolve
})
let holdFirst = true
let reviews = 0
const ai = {
  ...p.ai,
  async json(instruction, input, schema) {
    if (instruction.startsWith('You are Guardian') && !reviews++)
      return schema.parse({
        verdict: 'needs_evidence',
        risk: 'medium',
        reason: 'Compare the proposed compiler target with the saved manifest.',
      })
    if (instruction.includes('Atlas revising'))
      return schema.parse({
        strategy: 'diagnose',
        reason: 'A narrower compiler target needs review.',
        steps: ['Reconsider the compiler target using the retained package manifest.'],
      })
    return p.ai.json(instruction, input, schema)
  },
  async scout(...args) {
    if (holdFirst) {
      holdFirst = false
      await held
    }
    return p.ai.scout(...args)
  },
}
host.use(makeApp(c, db, p.gh, ai), express.static(resolve('apps/web/dist')))
const chrome =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ??
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].find(existsSync)
let browser
try {
  browser = await chromium.launch({ headless: true, ...(chrome ? { executablePath: chrome } : {}) })
  const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      reducedMotion: 'reduce',
    }),
    page = await context.newPage(),
    errors = []
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(e.message))
  const account = await context.request.post(base + '/api/auth/register', {
    headers: { 'X-DeployDoctor': '1' },
    data: { email: 'review-browser@example.test', password: 'browser-test-only' },
  })
  expect(account.status()).toBe(201)
  await db.grant((await account.json()).id)
  await page.goto(base)
  await expect(page.getByText('review-browser@example.test')).toBeVisible()
  await page.getByLabel('Investigation goal').fill('Find the failing build step in this QA fixture.')
  await page.getByRole('button', { name: 'Load runs' }).click()
  await expect(page.getByRole('group', { name: 'Failed workflow run' })).toBeVisible()
  await page.getByRole('radio').check()
  await page.getByRole('button', { name: 'Open investigation' }).click()
  await page.getByRole('button', { name: 'Generate with Atlas' }).click()
  await expect(page.getByLabel('Plan steps')).toContainText('Inspect build logs')
  await page.getByLabel('Plan steps').fill('Inspect the build log\nIdentify the relevant source')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await page.getByRole('button', { name: 'Run investigation' }).click()
  await page.getByRole('button', { name: 'Cancel attempt' }).click()
  await expect(page.locator('.incident-meta .badge')).toHaveText('canceled')
  releaseScout()
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByRole('button', { name: 'Resume investigation' }).click()
  await expect(page.locator('.incident-meta .badge')).toHaveText('reviewed')
  await page.getByRole('button', { name: 'Timeline', exact: true }).click()
  const attempts = page.getByLabel('Execution attempt')
  await attempts.selectOption('1')
  await expect(page.locator('.timeline')).toContainText('Generate investigation plan')
  await expect(page.locator('.timeline')).not.toContainText('Diagnose deployment failure')
  await attempts.selectOption('latest')
  await expect(page.getByRole('heading',{ name:'Agent mission control'})).toBeVisible()
  await page.locator('.mission-control').screenshot({path:'test-results/mission-control.png'})
  await expect(page.locator('.timeline')).toContainText('Diagnose deployment failure')
  await expect(page.locator('.timeline')).toContainText('Revise investigation plan')
  await page.locator('.revision-list summary').filter({ hasText: 'Replan' }).click()
  await page.screenshot({ path: 'test-results/phase-2-replanning.png', fullPage: true })
  await page.getByRole('button', { name: 'Graph', exact: true }).click()
  const graph = page.getByRole('region', { name: 'Interactive evidence graph' })
  await expect(graph).toBeVisible()
  await graph.focus()
  await graph.press('ArrowRight')
  expect(await graph.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Reset view' }).click()
  expect(await graph.evaluate((el) => el.scrollLeft)).toBe(0)
  const box = await graph.boundingBox()
  await page.mouse.move(box.x + box.width - 40, box.y + 69)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 160, box.y + 69, { steps: 4 })
  await page.mouse.up()
  expect(await graph.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await page.getByRole('button', { name: 'Zoom out' }).click()
  await graph.getByRole('button', { name: /Verified excerpt Lines 12/ }).click()
  await expect(page.locator('#graph-evidence .line-focus')).toContainText('build:web')
  await page.screenshot({ path: 'test-results/phase-2-graph.png', fullPage: true })
  await graph.getByRole('button', { name: /Proposed edit/ }).click()
  await expect(page.locator('#proposed-change')).toBeFocused()
  await page.getByRole('button', { name: 'Findings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Supported proposal · untested' })).toBeVisible()
  await page.screenshot({ path: 'test-results/phase-1-findings.png', fullPage: true })
  await expect(page.getByRole('heading', { name: 'Proposed code change' })).toBeVisible()
  const code = page.locator('.code-file').first()
  const sourceDownload = page.waitForEvent('download')
  await code.getByRole('button',{name:'Download proposed'}).click()
  expect((await sourceDownload).suggestedFilename()).toBe('proposed-package.json')
  await code.screenshot({path:'test-results/source-comparison.png'})
  await expect(page.getByRole('link', { name: /package.json · L12/ })).toHaveAttribute(
    'href',
    /#L12-L12$/,
  )
  expect(p.writes()).toBe(0)
  await page.getByRole('button',{name:'Recovery',exact:true}).click()
  await page.getByRole('button', { name: 'Review issue', exact: true }).click()
  const publish = page.getByRole('button', { name: 'Approve and create issue' })
  await expect(publish).toBeDisabled()
  await page.getByRole('checkbox').check()
  await publish.click()
  await expect(page.getByRole('link', { name: 'View created issue' })).toHaveAttribute(
    'href',
    'https://github.com/example/demo/issues/1',
  )
  expect(p.writes()).toBe(1)
  await page.getByRole('link',{name:'Command Center',exact:true}).click()
  const totals = page.getByRole('region',{name:'Investigation metrics'})
  await expect(totals.locator('.metric-strip > div').filter({hasText:'Guardian supported'}).locator('strong')).toHaveText('1')
  await expect(totals.locator('.metric-strip > div').filter({hasText:'Completed'}).locator('strong')).toHaveText('1')
  await page.screenshot({path:'test-results/completed-dashboard.png'})
  expect(errors).toEqual([])
  console.log(
    'Browser review flow passed against test-only providers: run selection, Atlas plan, edit, execution, adaptive revision, graph panning and citation selection, verified source link, code diff, explicit consent and one recorded test write.',
  )
} finally {
  releaseScout()
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
  await db.close()
}
