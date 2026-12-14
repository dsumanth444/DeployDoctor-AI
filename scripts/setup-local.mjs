import { open, readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
const envFile = new URL('../apps/api/.env', import.meta.url)
const example = await readFile(new URL('../apps/api/.env.example', import.meta.url), 'utf8')
try {
  const file = await open(envFile, 'wx', 0o600)
  try {
    await file.writeFile(
      example.replace(/^JWT_SECRET=$/m, 'JWT_SECRET=' + randomBytes(48).toString('hex')),
    )
  } finally {
    await file.close()
  }
  console.log('Created ignored apps/api/.env with a local session secret.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.log('Existing apps/api/.env preserved.')
}
