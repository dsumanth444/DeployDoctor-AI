import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MongoMemoryServer } from 'mongodb-memory-server-core'
import { configuration } from '../src/config.js'
import { openStore } from '../src/store.js'
import { recover } from '../src/app.js'
import { newIncident } from '../src/domain.js'
const local = await MongoMemoryServer.create({ binary: { version: '7.0.24' } })
try {
  const c = configuration({ STORE: 'mongo', MONGODB_URI: local.getUri('deploydoctor_test') }),
    id = randomUUID()
  const s = await openStore(c)
  const i = newIncident(id, 'Verify incident survives reconnect', '', null)
  try {
    await s.addUser({ id, email: 'fixture@example.test', hash: 'fixture', approver: false })
    await s.add(i)
    await s.revokeSession('fixture-session-digest', Date.now()+60000)
    i.plan = ['Check persistence']
    i.events.push({ id:'event', at:i.created, agent:'Scout', action:'read_source', attempt:1, stepId:'r1-scout',
      state:'completed', status:'success', category:'tool', completedAt:i.created, duration:0, evidenceIds:[], output:'Empty fixture result' })
    i.revisions=[{number:1,attempt:1,at:i.created,origin:'Operator',reason:'Storage test',strategy:'collect',objectives:i.plan,
      steps:[{id:'r1-scout',agent:'Scout',state:'completed'}]}]
    await s.save(i)
    const stale = { ...i, rev: 0 }
    await assert.rejects(s.save(stale), /changed/)
  } finally {
    await s.close()
  }
  const again = await openStore(c)
  try {
    const restored = await again.get(i.id)
    assert.equal(await again.sessionRevoked('fixture-session-digest'),true)
    assert.deepEqual(restored?.plan, i.plan)
    assert.deepEqual(restored?.revisions, i.revisions)
    assert.deepEqual(restored?.events, i.events)
    assert.equal((await again.list(id)).length, 1)
    assert.ok(await again.grant(id))
    assert.ok((await again.user('id', id))?.approver)
    restored!.phase = 'investigating'
    restored!.executions = [{attempt:1,start:restored!.created}]
    await again.save(restored!)
    await recover(again)
    const recovered = await again.get(i.id)
    assert.equal(recovered?.phase,'failed')
    assert.ok(recovered?.executions?.[0].end)
    assert.equal((await again.list(id))[0].phase,'failed')
    assert.equal((await again.list(randomUUID())).length,0)
    console.log(
      'MongoDB verified: indexing, account, incident, revision conflict and reconnect persistence.',
    )
  } finally {
    await again.close()
  }
} finally {
  await local.stop()
}
