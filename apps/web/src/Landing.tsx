import { m, useReducedMotion } from 'framer-motion'
import {
  ArrowDownRight,
  ArrowRight,
  CheckCheck,
  Database,
  FileCode2,
  Fingerprint,
  GitBranch,
  Github,
  Sparkles,
} from 'lucide-react'
import { BrandMark } from './Brand'
import { agents, Mission } from './Mission'

export function Landing({
  signIn,
  register,
  online,
}: {
  signIn: () => void
  register: () => void
  online: boolean
}) {
  const reduced = useReducedMotion()
  const explore = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' })
  const reveal = {
    initial: reduced ? false : { opacity: 0, y: 16 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: 0.1 },
    transition: { duration: 0.4 },
  }
  return (
    <div className="product-site">
      <nav className="site-nav" aria-label="Product navigation">
        <a className="wordmark" href="#/">
          <BrandMark />
          <span>
            DeployDoctor <em>AI</em>
          </span>
        </a>
        <div className="site-links">
          <button onClick={() => explore('workflow')}>Workflow</button>
          <button onClick={() => explore('architecture')}>Agents</button>
          <button onClick={() => explore('trust')}>Trust</button>
        </div>
        <div>
          <button className="btn ghost" onClick={signIn}>
            Sign in
          </button>
          <button className="btn" onClick={register}>
            Get started <ArrowRight size={14} />
          </button>
        </div>
      </nav>
      <div className="site-main">
        <section className="hero-stage">
          <m.div
            className="editorial"
            initial={reduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.48 }}
          >
            <span className="ops-eyebrow">
              <i />
              Autonomous Incident Intelligence
            </span>
            <h1>
              From broken
              <br /> pipelines to
              <br /> <em>verified fixes.</em>
            </h1>
            <p>
              Trace a failed GitHub Actions run to the exact line of code. Four specialist agents
              investigate. You review the evidence and authorize the fix.
            </p>
            <div>
              <button className="btn" onClick={register}>
                Get started <ArrowRight size={16} />
              </button>
              <button className="btn secondary" onClick={() => explore('workflow')}>
                Explore workflow <ArrowDownRight size={15} />
              </button>
            </div>
          </m.div>
          <m.div className="hero-machine" {...reveal}>
            <Mission demonstration compact />
            <div className="sample-code">
              <div>
                <FileCode2 size={15} />
                <strong>settings.json</strong>
                <small>Example patch</small>
              </div>
              <pre>
                <del>− "retryLimit": 2</del>
                <ins>+ "retryLimit": 3</ins>
              </pre>
            </div>
          </m.div>
        </section>
        <section className="provider-band" aria-label="Technology integrations">
          <span>Integrations</span>
          {[
            { icon: Github, name: 'GitHub Actions' },
            { icon: Sparkles, name: 'Gemini AI' },
            { icon: Database, name: 'MongoDB Atlas' },
          ].map((s) => (
            <div key={s.name}>
              <s.icon size={19} />
              {s.name}
            </div>
          ))}
        </section>
        <m.section id="workflow" className="story-section" {...reveal}>
          <div className="story-title">
            <span className="ops-eyebrow">
              <i />
              Investigation workflow
            </span>
            <h2>Follow the evidence.</h2>
          </div>
          <div className="story-grid">
            {[
              {
                icon: GitBranch,
                title: 'Pin the failure',
                text: 'Select a failed workflow run or attach a log. Source reads stay bound to the selected revision.',
              },
              {
                icon: FileCode2,
                title: 'Inspect the diagnosis',
                text: 'Trace each finding through its citations, then compare the proposed edit with the original source.',
              },
              {
                icon: CheckCheck,
                title: 'Validate recovery',
                text: 'Review the exact patch and check CI on the remediation commit after an authorized pull request.',
              },
            ].map((x) => (
              <article key={x.title}>
                <x.icon />
                <h3>{x.title}</h3>
                <p>{x.text}</p>
              </article>
            ))}
          </div>
        </m.section>
        <m.section id="architecture" className="story-section" {...reveal}>
          <div className="story-title">
            <span className="ops-eyebrow">
              <i />
              Agent architecture
            </span>
            <h2>Four agents. One investigation.</h2>
          </div>
          <div className="specialists">
            {agents.map((a) => (
              <article key={a.name}>
                <a.icon style={{ color: a.color }} />
                <h3>{a.name}</h3>
                <small>{a.role}</small>
                <p>{a.handoff}</p>
              </article>
            ))}
          </div>
        </m.section>
        <m.section id="trust" className="trust-section" {...reveal}>
          <Fingerprint />
          <div>
            <span className="ops-eyebrow">
              <i />
              Human-controlled remediation
            </span>
            <h2>You authorize every write.</h2>
            <p>
              Review the exact issue or pull request before approval. Credentials stay in the API
              environment. A supported diagnosis and a passing CI result are tracked separately.
            </p>
          </div>
          <button className="btn" onClick={register}>
            Start investigating <ArrowRight size={15} />
          </button>
        </m.section>
      </div>
      <footer className="site-footer">
        <a className="wordmark" href="#/">
          <BrandMark size={26} />
          <span>
            DeployDoctor <em>AI</em>
          </span>
        </a>
        <span className="landing-status">
          <i className={online ? 'online' : 'offline'} />
          API {online ? 'online' : 'unavailable'}
        </span>
      </footer>
    </div>
  )
}
