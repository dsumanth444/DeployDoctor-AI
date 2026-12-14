import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { configuration } from '../src/config.js'
import { newIncident } from '../src/domain.js'
import { openStore } from '../src/store.js'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

test('SQLite file integrity, ownership and measured summaries survive reconnect', async () => {
  const previous = process.cwd()
  const temp = mkdtempDisposableSync(join(tmpdir(), 'deploydoctor-sqlite-'))
  const c = configuration({ STORE: 'sqlite' })
  try {
    process.chdir(temp.path)
    const i = newIncident('owner', 'Investigate a fixture', '', null)
    i.executions = [{ attempt: 1, start: '2026-01-01T00:00:00Z', end: '2026-01-01T00:00:02Z' }]
    const db = await openStore(c)
    try {
      await db.add(i)
    } finally {
      await db.close()
    }
    const again = await openStore(c)
    try {
      assert.equal((await again.list('owner'))[0].durationMs, 2000)
      assert.deepEqual(await again.list('different-owner'), [])
      assert.equal((await again.get(i.id))?.goal, i.goal)
    } finally {
      await again.close()
    }
    const file = new DatabaseSync(join(temp.path, '.local', 'deploydoctor.sqlite'), { readOnly: true })
    try {
      assert.equal(file.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
    } finally {
      file.close()
    }
  } finally {
    process.chdir(previous)
    temp.remove()
  }
})

test('the grant CLI cross-checks the intended account before granting its role', async () => {
  const previous = process.cwd()
  const temp = mkdtempDisposableSync(join(tmpdir(), 'deploydoctor-grant-'))
  const c = configuration({ STORE: 'sqlite' })
  const id = randomUUID(), other = randomUUID()
  const email = 'verified@example.test'
  try {
    process.chdir(temp.path)
    const db = await openStore(c)
    try {
      await db.addUser({id,email,hash:'fixture',approver:false})
      await db.addUser({id:other,email:'other@example.test',hash:'fixture',approver:false})
      const grant = (address:string) => spawnSync(process.execPath,[
        '--import',import.meta.resolve('tsx'),fileURLToPath(new URL('../src/grant.ts',import.meta.url)),id,address,
      ],{cwd:temp.path,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,
        TMP:process.env.TMP,NODE_ENV:'test',STORE:'sqlite'},timeout:15000})
      assert.equal(grant('other@example.test').status,1)
      assert.equal((await db.user('id',id))?.approver,false)
      assert.equal(grant(email).status,0)
      assert.equal((await db.user('id',id))?.approver,true)
      assert.equal((await db.user('id',other))?.approver,false)
    } finally {await db.close()}
  } finally {process.chdir(previous);temp.remove()}
})
