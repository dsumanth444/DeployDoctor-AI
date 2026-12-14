import { z } from 'zod'
import { configuration } from './config.js'
import { openStore } from './store.js'
const id = z.uuid().parse(process.argv[2])
const expectedEmail = z.email().optional().parse(process.argv[3])?.toLowerCase()
const db = await openStore(configuration())
try {
  if (expectedEmail && (await db.user('id',id))?.email !== expectedEmail)
    throw new Error('Account ID and expected email did not match. No role was granted.')
  if (!(await db.grant(id))) throw new Error('No account with that ID.')
  console.log('Issue approval enabled for account', id)
} finally {
  await db.close()
}
