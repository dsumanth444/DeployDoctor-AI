import { configuration } from './config.js'
import { openStore } from './store.js'
import { makeApp, recover } from './app.js'
const config = configuration()
const db = await openStore(config).catch(() => {
  throw new Error('Could not initialize incident storage. Check STORE, database access and connectivity.')
})
await recover(db)
const server = makeApp(config, db).listen(
  config.PORT,
  config.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
  () => console.log('DeployDoctor API listening on port', config.PORT, 'with', config.STORE, 'storage'),
)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () =>
    server.close(async () => {
      await db.close()
      process.exit(0)
    }),
  )
