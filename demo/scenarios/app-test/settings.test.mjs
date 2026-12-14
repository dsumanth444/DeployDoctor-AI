import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const settings = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'))
test('release configuration uses three retries', () => {
  assert.equal(settings.retryLimit, 3, 'release retry limit must match the deployment contract')
})
