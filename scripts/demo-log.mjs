import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = new URL('../', import.meta.url)
const folder = fileURLToPath(new URL('demo/repository/', root))
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  cwd: folder,
  encoding: 'utf8',
  env: { ...process.env, npm_config_logs_max: '0', npm_config_workspaces: 'false' },
})
if (
  result.error ||
  result.status !== 1 ||
  !(result.stderr + result.stdout).includes('Missing script: "build"')
)
  throw new Error('The demo command did not reproduce the expected missing-script failure.')
const out = new URL('.local/', root)
mkdirSync(out, { recursive: true })
const log = [
  'DeployDoctor demo · local reproduction',
  new Date().toISOString(),
  'Working directory: demo/repository',
  'Command: npm run build',
  result.stdout,
  result.stderr,
  'Exit code: ' + result.status,
].join('\n')
writeFileSync(new URL('demo-build.log', out), log)
console.log('Captured the real local failure in .local/demo-build.log')
