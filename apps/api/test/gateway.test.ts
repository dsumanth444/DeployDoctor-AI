import assert from 'node:assert/strict'
import test from 'node:test'
import handler from '../../../api/gateway.js'
test('same-origin gateway forwards only approved headers and repository query to its configured backend', async () => {
  const before = process.env.API_ORIGIN,
    oldFetch = globalThis.fetch
  process.env.API_ORIGIN = 'https://backend.example.test'
  let fetched = 0
  globalThis.fetch = async (target, options) => {
    fetched++
    assert.equal(String(target), 'https://backend.example.test/api/runs?repo=owner%2Fdemo')
    assert.deepEqual(options?.headers, {
      cookie: 'dd_session=fixture',
      origin: 'https://demo.example.test',
      'x-deploydoctor': '1',
    })
    const response = Response.json([])
    response.headers.append('Set-Cookie', 'dd_session=test; HttpOnly; Path=/api')
    return response
  }
  const headers = new Map(),
    response = {
      code: 0,
      body: undefined,
      status(n: number) {
        this.code = n
        return this
      },
      setHeader(k: string, v: unknown) {
        headers.set(k, v)
      },
      send(body: unknown) {
        this.body = body
      },
      json(body: unknown) {
        this.body = body
      },
    }
  const req = {
    method: 'GET',
    query: { route: 'runs', repo: 'owner/demo' },
    headers: {
      cookie: 'other_private_session=unused; dd_session=fixture',
      origin: 'https://demo.example.test',
      'x-deploydoctor': '1',
      authorization: 'ignored',
    },
  }
  try {
    await handler(req, response)
    assert.equal(response.code, 200)
    assert.ok(headers.get('set-cookie')[0].includes('HttpOnly'))
    req.query.route = '../outside'
    await handler(req, response)
    assert.equal(response.code, 400)
    assert.equal(fetched, 1)
  } finally {
    globalThis.fetch = oldFetch
    if (before === undefined) delete process.env.API_ORIGIN
    else process.env.API_ORIGIN = before
  }
})
