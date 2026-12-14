import 'dotenv/config'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional())
const names = z.string().max(4000).default('').transform(v=>[...new Set(v.split(',').map(s=>s.trim()).filter(Boolean))])
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    STORE: z.enum(['sqlite', 'mongo']).default('sqlite'),
    MONGODB_URI: optional,
    JWT_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(32).optional()),
    WEB_ORIGIN: z.url().default('http://localhost:5173'),
    REGISTRATION_CODE: optional,
    DEMO_REPOSITORY: z
      .string()
      .regex(/^(?:[\w.-]+\/[\w.-]+)?$/)
      .default(''),
    MAX_REPLANS: z.coerce.number().int().min(0).max(3).default(2),
    GEMINI_API_KEY: optional,
    GEMINI_MODEL: z.string().min(1).regex(/^gemini-[a-z0-9.-]+$/).default('gemini-2.5-flash'),
    GEMINI_FALLBACK_MODELS: z.string().default('gemini-3.6-flash')
      .transform(s => [...new Set(s.split(',').map(v => v.trim()).filter(Boolean))])
      .pipe(z.array(z.enum(['gemini-2.5-flash', 'gemini-3.6-flash'])).max(2)),
    GITHUB_REMEDIATION_TOKEN: optional,
    REMEDIATION_REPOSITORIES:names,
    REMEDIATION_PATHS:names,
    REMEDIATION_APPROVER_IDS:names,
    REMEDIATION_WORKFLOW_REPOSITORIES:names,
    REMEDIATION_WORKFLOW_APPROVER_IDS:names,
    REMEDIATION_WORKFLOW_SCRIPTS:names,
    REMEDIATION_REQUIRED_WORKFLOWS:names,
    REMEDIATION_REQUIRED_CHECKS:names,
    GITHUB_READ_TOKEN: optional,
    GITHUB_ISSUE_TOKEN: optional,
  })
  .superRefine((v, ctx) => {
    const bad = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message })
    if (v.GITHUB_READ_TOKEN && v.GITHUB_READ_TOKEN === v.GITHUB_ISSUE_TOKEN)
      bad('GITHUB_ISSUE_TOKEN', 'Use a dedicated issue credential')
    if(v.GITHUB_REMEDIATION_TOKEN && [v.GITHUB_READ_TOKEN,v.GITHUB_ISSUE_TOKEN].includes(v.GITHUB_REMEDIATION_TOKEN)) bad('GITHUB_REMEDIATION_TOKEN','Use a separate dedicated credential')
    if (v.STORE === 'mongo' && !v.MONGODB_URI) bad('MONGODB_URI', 'Required for MongoDB')
    if (v.NODE_ENV === 'production') {
      if (v.STORE !== 'mongo') bad('STORE', 'Production requires mongo')
      if (v.MONGODB_URI) {
        const address = v.MONGODB_URI.match(/^mongodb(?:\+srv)?:\/\/([^/?#]+)\/[\w-]+(?:\?[^#]*)?$/)
        const hosts = address?.[1].split('@').at(-1)?.split(',') ?? []
        if (!hosts.length || hosts.some(host => /^(?:localhost(?:[.:]|$)|127\.|0\.0\.0\.0|\[::1\])/.test(host.toLowerCase())))
          bad('MONGODB_URI', 'Set a remote MongoDB connection string including the application database')
      }
      if (!v.JWT_SECRET) bad('JWT_SECRET', 'Required in production')
      if (!v.REGISTRATION_CODE || v.REGISTRATION_CODE.length < 12)
        bad('REGISTRATION_CODE', 'At least 12 characters required')
      const web = URL.parse(v.WEB_ORIGIN)
      if (!web || web.protocol !== 'https:' || web.username || web.password || web.pathname !== '/' ||
          web.search || web.hash || /^(localhost|127\.|\[::1\])/.test(web.hostname))
        bad('WEB_ORIGIN', 'Set the exact public HTTPS frontend origin')
    }
  })
export function configuration(env: NodeJS.ProcessEnv = process.env) {
  const c = schema.safeParse(env)
  if (!c.success)
    throw new Error(
      'Invalid configuration: ' +
        c.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', '),
    )
  return {
    ...c.data,
    WEB_ORIGIN: new URL(c.data.WEB_ORIGIN).origin,
    JWT_SECRET: c.data.JWT_SECRET ?? randomBytes(48).toString('hex'),
    DEMO_REPOSITORY: c.data.DEMO_REPOSITORY.toLowerCase(),
  }
}
export type Config = ReturnType<typeof configuration>
