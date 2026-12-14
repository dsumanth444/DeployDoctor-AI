import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { GoogleGenAI } from '@google/genai'
import { configuration } from '../src/config.js'
import { gemini, pipeline } from '../src/agents.js'
import { newIncident } from '../src/domain.js'
import { github } from '../src/github.js'
import { openStore } from '../src/store.js'

test('official Gemini SDK sends tool declarations and round-trips signed function calls against a local HTTP fixture', async () => {
  const requests: Record<string, any>[] = []
  let doctorCalls = 0
  const cfg = configuration({ NODE_ENV: 'test', GEMINI_API_KEY: 'local-protocol-fixture' })
  const db = await openStore(cfg, true)
  const incident = newIncident('fixture', 'Investigate a locally supplied log', '', null)
  incident.plan = ['Read the operator log']
  incident.evidence.push({
    id: 'upload-1',
    kind: 'upload',
    firstLine: 1,
    truncated: false,
    label: 'Fixture',
    text: 'Build command exited 1',
  })
  await db.add(incident)
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const payload = JSON.parse(Buffer.concat(chunks).toString())
    requests.push(payload)
    const system = JSON.stringify(payload.systemInstruction)
    let parts
    if (payload.tools) {
      parts =
        payload.contents.length === 1
          ? [
              {
                functionCall: { name: 'read_upload', args: {} },
                thoughtSignature: 'dGVzdC1zaWduYXR1cmU=',
              },
            ]
          : [{ text: 'Collected upload.' }]
    } else if (system.includes('You are Doctor')) {
      doctorCalls++
      if (doctorCalls === 1) parts = [{ text: '{invalid JSON' }]
      else
      parts = [
        {
          text: JSON.stringify({
            title: 'Fixture failure',
            cause: 'The build failed.',
            recommendation: 'Collect source evidence.',
            citations: [{ evidenceId: 'upload-1', start: 1, end: 1, quote: incident.evidence[0].text }],
            fix: null,
          }),
        },
      ]
    } else {
      parts = [
        {
          text: JSON.stringify({
            verdict: 'needs_evidence',
            risk: 'medium',
            reason: 'Only a log is available.',
            assessment: { cause: 'uncertain', alternatives: 'Source unavailable', span: 'no_edit', scope: 'no_edit', risks: 'Unknown', sufficient: false, next: 'stop' },
          }),
        },
      ]
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }] }),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const addr = server.address()
    assert.ok(addr && typeof addr !== 'string')
    const client = new GoogleGenAI({
      apiKey: 'local-protocol-fixture',
      httpOptions: { baseUrl: 'http://127.0.0.1:' + addr.port, retryOptions: { attempts: 1 } },
    })
    await pipeline(db, github(cfg), gemini(cfg, client))(incident, 'execute')
    assert.equal(incident.phase, 'inconclusive', incident.error ?? '')
    assert.equal(requests.length, 5)
    assert.equal(requests[0].toolConfig.functionCallingConfig.mode, 'ANY')
    assert.ok(
      requests[0].tools[0].functionDeclarations.some((d: { name: string }) => d.name === 'read_source'),
    )
    assert.equal(requests[1].contents[1].parts[0].thoughtSignature, 'dGVzdC1zaWduYXR1cmU=')
    assert.equal(requests[1].contents[2].parts[0].functionResponse.response.result.id, 'upload-1')
    assert.ok(requests[2].generationConfig.responseJsonSchema)
    assert.ok(JSON.stringify(requests[3].systemInstruction).includes('previous response was invalid'))
    assert.equal(doctorCalls, 2)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((r) => server.close(() => r()))
    await db.close()
  }
})
