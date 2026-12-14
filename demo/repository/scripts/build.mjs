import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await writeFile(
  'dist/index.html',
  '<!doctype html><title>DeployDoctor demo</title><h1>Build complete</h1>',
)
console.log('Wrote dist/index.html')
