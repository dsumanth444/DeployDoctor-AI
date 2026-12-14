// Exercise the built React app and Express API together using isolated in-memory storage.
import { chromium, expect } from '@playwright/test'
import express from 'express'
import { once } from 'node:events'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeApp } from '../apps/api/dist/app.js'
import { configuration } from '../apps/api/dist/config.js'
import { openStore } from '../apps/api/dist/store.js'
const host = express()
const server = host.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port
const c = configuration({ NODE_ENV: 'test', WEB_ORIGIN: base }),
  db = await openStore(c, true),
  app = makeApp(c, db)
host.use(app, express.static(resolve('apps/web/dist')))
// This test server uses an ephemeral loopback origin.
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
      acceptDownloads: true,
    }),
    page = await context.newPage(),
    errors = []
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base)
  await expect(page.getByRole('heading', { name: 'From broken pipelines to verified fixes.' })).toBeVisible()
  await page.getByRole('button', {name:'Scout',exact:true}).click()
  await expect(page.locator('.workflow-detail')).toContainText('settings.test.mjs')
  await expect(page.locator('.landing-status')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  mkdirSync('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/overview-desktop.png', fullPage: true })
  await page.setViewportSize({width:768,height:1024})
  await page.screenshot({path:'test-results/overview-tablet.png'})
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await page.getByRole('button',{name:'Start investigating'}).first().click()
  await expect(page.getByRole('dialog')).toContainText('Create your workspace account')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.setViewportSize({width:1440,height:960})
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'Create an account', exact: true }).click()
  await page.getByLabel('Email', { exact: true }).fill('browser@example.test')
  await page.getByLabel(/^Password/).fill('browser-fixture-123')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByText('browser@example.test')).toBeVisible()
  await page.reload()
  await expect(page.getByText('browser@example.test')).toBeVisible()
  await page.getByLabel('Investigation goal').fill('Find the cause of the uploaded build failure.')
  await page.getByRole('button', { name: 'Upload log', exact: true }).click()
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'fixture.log',
      mimeType: 'text/plain',
      buffer: Buffer.from('Browser test fixture\nBuild exited with code 1\n'),
    })
  await page.getByRole('button', { name: 'Open investigation' }).click()
  await expect(page.getByRole('heading', { name: 'Source investigation' })).toBeVisible()
  await expect(page.getByText('Find the cause of the uploaded build failure.', { exact: true })).toBeVisible()
  await page.getByLabel('Attach source files').setInputFiles({
    name: 'browser-source.ts',
    mimeType: 'text/plain',
    buffer: Buffer.from('console.log("uploaded browser source")\n'),
  })
  await expect(page.getByRole('button', { name: 'Evidence (2)' })).toBeVisible()
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByLabel('Plan steps').fill('Check the failed build command\nInspect its configuration')
  await page.getByRole('button', { name: 'Save plan' }).click()
  await expect(page.getByRole('button', { name: 'Run investigation' })).toBeEnabled()
  await page.getByRole('button', { name: 'Run investigation' }).click()
  await expect(page.getByRole('alert')).toContainText('GEMINI_API_KEY')
  await page.getByRole('button', { name: 'Evidence (2)' }).click()
  const uploadedLog = page.locator('.evidence-card').filter({ hasText: 'Uploaded · fixture.log' })
  await uploadedLog.locator('summary').click()
  await expect(uploadedLog.locator('pre.log')).toContainText('Build exited with code 1')
  const uploadedSource = page.locator('.evidence-card').filter({ hasText: 'browser-source.ts' })
  await uploadedSource.locator('summary').click()
  await expect(uploadedSource.locator('pre.log')).toContainText('uploaded browser source')
  await page.getByRole('button', { name: 'Timeline', exact: true }).click()
  await expect(page.getByText('Save investigation plan', { exact: false }).first()).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Report' }).click()
  expect((await download).suggestedFilename()).toMatch(/\.md$/)
  await page.getByRole('link', { name: 'Incident Explorer' }).click()
  await page.getByRole('button', { name: /Find the cause/ }).click()
  await expect(page.getByLabel('Plan steps')).toHaveValue(
    'Check the failed build command\nInspect its configuration',
  )
  for (const width of [390,768,1024,1440]) {
    await page.setViewportSize({width,height:900})
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  }
  await page.getByRole('link', {name:'Command Center',exact:true}).click()
  await expect(page.getByText('Status breakdown · 1 recent investigations')).toBeVisible()
  await page.screenshot({path:'test-results/workspace-dashboard.png'})
  await page.getByRole('link', { name: 'Connections', exact:true }).click()
  await expect(page.getByText('Your account ID')).toBeVisible()
  await page.getByRole('button',{name:'Account menu'}).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('button',{name:'Sign in',exact:true}).first()).toBeVisible()
  await page.getByRole('button', {name:'Sign in',exact:true}).first().click()
  await page.getByLabel('Email', {exact:true}).fill('browser@example.test')
  await page.getByLabel(/^Password/).fill('browser-fixture-123')
  await page.getByRole('dialog').getByRole('button',{name:'Sign in',exact:true}).click()
  await expect(page.getByText('browser@example.test')).toBeVisible()
  await page.getByRole('button',{name:'Account menu'}).click()
  await page.getByRole('button', {name:'Sign out',exact:true}).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/overview-mobile.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy()
  await expect(page.getByRole('heading', { name: 'From broken pipelines to verified fixes.' })).toBeVisible()
  expect(errors).toEqual([])
  console.log(
    'Browser verification passed: desktop, registration, upload, plan edit, configuration error, evidence, timeline, history, report download, logout and mobile navigation.',
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
  await db.close()
}
