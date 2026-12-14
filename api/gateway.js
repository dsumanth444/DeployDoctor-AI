// Same-origin Vercel gateway. The public browser never needs a cross-site session cookie.
export default async function handler(req, res) {
  const origin = process.env.API_ORIGIN
  if (!origin) {
    res.status(503).json({ error: 'Set API_ORIGIN in the Vercel project environment.' })
    return
  }
  let target
  try {
    const base = new URL(origin)
    if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' ||
        base.search || base.hash || /^(localhost$|127\.|\[::1\]$)/.test(base.hostname))
      throw new Error()
    const route = req.query.route
    if (typeof route !== 'string' || !/^([a-z0-9-]+\/)*[a-z0-9-]+$/.test(route)) throw new Error()
    target = new URL('/api/' + route, base)
    if (route === 'runs' && typeof req.query.repo === 'string')
      target.searchParams.set('repo', req.query.repo)
  } catch {
    res.status(400).json({ error: 'Invalid API gateway configuration or path.' })
    return
  }
  const headers = {}
  for (const key of ['content-type', 'origin', 'x-deploydoctor'])
    if (typeof req.headers[key] === 'string') headers[key] = req.headers[key]
  const session = req.headers.cookie?.split(';').map(value => value.trim()).find(value => value.startsWith('dd_session='))
  if (session) headers.cookie = session
  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body:
        ['GET', 'HEAD'].includes(req.method) || !req.body
          ? undefined
          : typeof req.body === 'string'
            ? req.body
            : JSON.stringify(req.body),
      redirect: 'error',
      signal: AbortSignal.timeout(40000),
    })
    for (const key of ['content-type', 'content-disposition', 'retry-after', 'cache-control']) {
      const v = upstream.headers.get(key)
      if (v) res.setHeader(key, v)
    }
    const cookies = upstream.headers.getSetCookie()
    if (cookies.length) res.setHeader('set-cookie', cookies)
    res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()))
  } catch {
    res.status(502).json({ error: 'The backend is unavailable. Check the Render service and retry.' })
  }
}
