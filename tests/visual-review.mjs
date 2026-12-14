// Photograph the mounted app using the local Express API, ephemeral SQLite and isolated providers.
import express from 'express'
import { chromium, expect } from '@playwright/test'
import { once } from 'node:events'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeApp } from '../apps/api/src/app.ts'
import { openStore } from '../apps/api/src/store.ts'
import { cfg, providers, run } from '../apps/api/test/providers.fixture.ts'

const pass = process.argv[2] ?? 'final'
if (!['baseline', 'layout', 'refinement', 'final'].includes(pass)) throw Error('Unknown visual pass')
const baseline = pass === 'baseline'
const root = ['baseline', 'final'].includes(pass) ? 'docs/premium-ui/' + pass : 'test-results/' + pass
mkdirSync(root, { recursive: true })
const app = express(),
  server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const config = { ...cfg, WEB_ORIGIN: base },
  db = await openStore(config, true),
  p = providers()
app.use(makeApp(config, db, p.gh, p.ai), express.static(resolve('apps/web/dist')))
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
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.stack)
  })
  async function capture(name) {
    const sizes =
      pass === 'final'
        ? [
            [1440, 900],
            [390, 844],
            [1024, 768],
            [1920, 1080],
          ]
        : [[1440, 900]]
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await page.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo({ top: 0, behavior: 'instant' })
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      })
      if (!baseline) {
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), {
          message: name + ' at ' + width,
          timeout: 1500,
        }).toBeLessThanOrEqual(width)
      }
      for (const modal of await page.getByRole('dialog').all()) {
        const bounds = await modal.boundingBox()
        expect(bounds.x).toBeGreaterThanOrEqual(0)
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1)
      }
      await page.screenshot({ path: root + '/' + name + '-' + width + '.png', animations: 'disabled' })
    }
    await page.setViewportSize({ width: 1440, height: 900 })
  }
  await page.goto(base)
  await expect(
    page.getByRole('heading', { name: 'From broken pipelines to verified fixes.' }),
  ).toBeVisible()
  await capture('landing')
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click()
  await capture('login')
  await page.getByRole('button', { name: 'Create an account', exact: true }).click()
  await capture('registration')
  await page.getByLabel('Email', { exact: true }).fill('operator@example.test')
  await page
    .getByLabel(/^Password/)
    .first()
    .fill('visual-test-only')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.locator('#composer')).toBeVisible()
  for (const [path, name] of [
    ['/', 'command-center'],
    ['/agents', 'agent-studio'],
    ['/history', 'incident-explorer'],
    ['/connections', 'connections'],
  ]) {
    await page.goto(base + '/#' + path)
    await page.locator('main h1').first().waitFor()
    await capture(name)
    if (pass === 'final' && path === '/agents') {
      await page.getByRole('button', { name: 'Guardian', exact: true }).click()
      await expect(page.locator('.agent-spec')).toContainText('Risk assessment')
      await page.getByRole('button', { name: 'Collapse sidebar' }).click()
      await expect(page.locator('.console-shell')).toHaveClass(/rail-only/)
      await page.getByRole('button', { name: 'Expand sidebar' }).click()
      await page.keyboard.press('Control+k')
      await expect(page.getByRole('textbox', { name: 'Search commands' })).toBeFocused()
      await capture('command-palette')
      await page.getByRole('textbox', { name: 'Search commands' }).fill('Incident Explorer')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('heading', { name: 'Incident Explorer' })).toBeVisible()
      await page.setViewportSize({ width: 390, height: 844 })
      await page.getByRole('button', { name: 'Open navigation' }).click()
      await page.getByRole('dialog').screenshot({ path: root + '/mobile-navigation-390.png' })
      await page.keyboard.press('Escape')
      await expect(page.getByRole('button', { name: 'Open navigation' })).toBeFocused()
      await page.getByRole('button', { name: 'Open navigation' }).click()
      await page.getByRole('dialog').getByRole('link', { name: 'Connections' }).click()
      await expect(page.getByRole('heading', { name: 'Connections', exact: true })).toBeVisible()
      await page.setViewportSize({ width: 1440, height: 900 })
    }
  }
  if (pass !== 'layout') {
    const request = context.request
    const headers = { 'X-DeployDoctor': '1' }
    const created = await request.post(base + '/api/incidents', {
      headers,
      data: {
        goal: 'Trace the build failure to its source revision',
        repo: cfg.DEMO_REPOSITORY,
        runId: run.id,
      },
    })
    expect(created.ok()).toBeTruthy()
    const path = '/api/incidents/' + (await created.json()).id
    expect(
      (
        await request.put(base + path + '/plan', {
          headers,
          data: { steps: ['Inspect the build log', 'Compare the pinned package manifest'] },
        })
      ).ok(),
    ).toBeTruthy()
    expect(
      (await request.post(base + path + '/agents', { headers, data: { mode: 'execute' } })).ok(),
    ).toBeTruthy()
    await expect.poll(async () => (await (await request.get(base + path)).json()).phase).toBe('reviewed')
    await page.goto(base + '/#/history')
    await page.reload()
    await page.getByRole('button', { name: /Trace the build failure/ }).waitFor()
    await capture('history-populated')
    if (pass === 'final') {
      await page.getByLabel('Search investigations').fill('no matches')
      await expect(page.getByRole('heading', { name: 'No matching investigations' })).toBeVisible()
      await page.getByRole('button', { name: 'Clear filters' }).click()
      await page.getByLabel('Filter by status').selectOption('reviewed')
      await page.goto(base + '/#/')
      await expect(page.locator('.metric-strip')).toContainText('Completed')
      await capture('command-center-populated')
      await page.goto(base + '/#/history')
    }
    await page.getByRole('button', { name: /Trace the build failure/ }).click()
    for (const [tab, name] of [
      ['Plan', 'investigation'],
      ['Mission', 'mission'],
      ['Timeline', 'timeline'],
      ['Evidence', 'evidence'],
      ['Graph', 'graph'],
      ['Findings', 'findings'],
      ...(baseline ? [] : [['Recovery', 'recovery']]),
    ]) {
      await page.locator('.tabs button').filter({ hasText: tab }).click()
      if (tab === 'Evidence') await page.locator('.evidence-card summary').first().click()
      if (tab === 'Graph' && !baseline) {
        await page.getByRole('button', { name: 'Fit to view' }).click()
        await page.getByRole('button', { name: /Verified excerpt Lines 12/ }).click()
      }
      await capture(name)
      if (tab === 'Findings') {
        await page.getByRole('button', { name: 'Unified', exact: true }).click()
        await page
          .locator('.code-file')
          .first()
          .screenshot({ path: root + '/code-unified-1440.png' })
        await page.setViewportSize({ width: 390, height: 844 })
        await page
          .locator('.code-file')
          .first()
          .screenshot({ path: root + '/code-unified-390.png' })
        await page.setViewportSize({ width: 1440, height: 900 })
      }
    }
  }
  expect(errors).toEqual([])
  expect(p.writes()).toBe(0)
  console.log('Captured ' + pass + ' screenshots in ' + root)
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
  await db.close()
}
