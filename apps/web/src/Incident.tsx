import { useState, useEffect, useCallback } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import {
  Activity,
  BookOpen,
  ClipboardList,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  GitBranch,
  GitPullRequest,
  Play,
  Save,
  ShieldCheck,
  Terminal,
  Upload,
  Workflow,
} from 'lucide-react'
import {
  api,
  date,
  message,
  logFile,
  type RecordView,
  type User,
  type Caps,
  type Evidence,
} from './client'
import { EvidenceGraph } from './EvidenceGraph'
import type { GraphNode } from '../../api/src/investigation'
import { Button } from './components/ui/button'
import { Modal } from './widgets'
import { Mission, agents } from './Mission'
import { Recovery } from './Recovery'
import { CodeComparison } from './CodeComparison'

const tabs = ['Plan', 'Mission', 'Timeline', 'Evidence', 'Graph', 'Findings', 'Recovery'] as const
function EvidenceCard({ e, focus }: { e: Evidence; focus?: GraphNode }) {
  const [query, setQuery] = useState('')
  const lines = e.text.split('\n'),
    term = query.trim().toLowerCase()
  const matching = lines.map((line) => !!term && line.toLowerCase().includes(term))
  return (
    <details className="evidence-card" open={focus ? true : undefined}>
      <summary>
        <span>
          {e.kind === 'source' ? <FileCode2 size={17} /> : <Terminal size={17} />} {e.label}
        </span>
        <span className="badge">{e.kind}</span>
      </summary>
      <div className="stack">
        <div className="toolbar">
          <small className="muted">
            Lines {e.firstLine}–{e.firstLine + e.text.split('\n').length - 1}
            {e.truncated ? ' · bounded excerpt' : ''} ·{' '}
            {e.origin ?? (e.kind === 'upload' ? 'Operator upload' : 'Hosted GitHub')}
          </small>
          {e.url && (
            <a href={e.url} target="_blank" rel="noreferrer">
              Open source <ExternalLink size={12} />
            </a>
          )}
        </div>
        <label className="log-search">
          Find in evidence
          <input
            type="search"
            placeholder="Search lines…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {term && (
            <small role="status">
              {matching.filter(Boolean).length} matching lines · one line of context
            </small>
          )}
        </label>
        <pre className="log" tabIndex={0}>
          {lines.map((line, index) => {
            if (term && !matching[index] && !matching[index + 1] && !matching[index - 1]) return null
            const num = e.firstLine + index,
              selected =
                focus?.start !== undefined && num >= focus.start && num <= (focus.end ?? focus.start)
            return (
              <span
                key={num}
                className={
                  selected || matching[index]
                    ? 'line-focus'
                    : /\b(?:error|failed|fatal)\b/i.test(line)
                      ? 'error-line'
                      : /\bwarn(?:ing)?\b/i.test(line)
                        ? 'warn-line'
                        : undefined
                }
              >
                {String(num).padStart(4)} {line}
                {'\n'}
              </span>
            )
          })}
        </pre>
        {!!e.signals?.length && (
          <details>
            <summary>Log indicators ({e.signals.length})</summary>
            <ul>
              {e.signals.map((s) => (
                <li key={s.line}>
                  L{s.line} · {s.role} · {s.step && s.step + ' · '}
                  {s.message}
                  {s.count > 1 ? ' × ' + s.count : ''}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </details>
  )
}
function EvidenceLibrary({ items }: { items: Evidence[] }) {
  const [kind, setKind] = useState('all')
  const kinds = ['source', 'log', 'upload', 'jobs'] as const
  const labels = { source: 'Source files', log: 'Job logs', upload: 'Uploads', jobs: 'Job metadata' }
  const counts = kinds
    .map((k) => ({ kind: k, count: items.filter((e) => e.kind === k).length }))
    .filter((x) => x.count)
  return (
    <div className="stack">
      <h2 className="section-title">
        <BookOpen />
        Evidence library
      </h2>
      {items.length ? (
        <>
          <div className="evidence-mix" aria-hidden>
            {counts.map((x) => (
              <i key={x.kind} className={'mix-' + x.kind} style={{ flexGrow: x.count }} />
            ))}
          </div>
          <div className="toolbar evidence-filters">
            {[{ kind: 'all', count: items.length }, ...counts].map((x) => (
              <button key={x.kind} aria-pressed={kind === x.kind} onClick={() => setKind(x.kind)}>
                {x.kind === 'all' ? 'All' : labels[x.kind as keyof typeof labels]} · {x.count}
              </button>
            ))}
          </div>
          {items
            .filter((e) => kind === 'all' || kind === e.kind)
            .map((e) => (
              <EvidenceCard key={e.id} e={e} />
            ))}
        </>
      ) : (
        <div className="empty">
          <FileText />
          <strong>No evidence collected yet</strong>
          <p>Run Scout or attach a fallback log.</p>
        </div>
      )}
    </div>
  )
}
function Timeline({ i }: { i: RecordView }) {
  const [selected, setSelected] = useState('latest')
  const attempts = [...new Set(i.events.map((e) => e.attempt ?? 0))]
  const current = selected === 'latest' ? (i.attempt ?? 0) : Number(selected)
  const events = i.events.filter((e) => (e.attempt ?? 0) === current)
  const eventLabel = (event: RecordView['events'][number], index: number) => {
    const state = event.state ?? event.status
    if (state === 'completed') return 'Completed'
    if (state === 'running') return 'Running'
    if (state === 'canceled') return 'Canceled'
    if (state === 'failed') {
      const recovered = events
        .slice(index + 1)
        .some((later) => later.agent === event.agent && later.status === 'success')
      if (recovered || event.retry) return 'Recovered'
      return 'Terminal failure'
    }
    return state
  }
  const newest = [...events].reverse()
  const running = newest.find((e) => e.status === 'running')
  const times = events.filter((e) => e.duration !== undefined && e.category !== 'model')
  const data = ['Atlas', 'Scout', 'Doctor', 'Guardian'].map((agent) => ({
    agent,
    seconds:
      Math.round(
        times.filter((e) => e.agent === agent).reduce((s, e) => s + (e.duration ?? 0), 0) / 100,
      ) / 10,
  }))
  return (
    <div className="stack">
      {attempts.length > 1 && (
        <label>
          Execution attempt{' '}
          <select value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="latest">Latest attempt</option>
            {attempts.map((n) => (
              <option key={n} value={n}>
                {n ? 'Attempt ' + n : 'Earlier activity'}
              </option>
            ))}
          </select>
        </label>
      )}
      <section className="mission-control">
        <header>
          <h2>Agent mission control</h2>
          <small>Attempt {current}</small>
        </header>
        <div className="mission-agents">
          {agents.map((agent) => {
            const last = newest.find((e) => e.agent === agent.name && e.category !== 'model')
            const step = i.revisions
              ?.filter((r) => r.attempt === current)
              .at(-1)
              ?.steps.find((s) => s.agent === agent.name)
            const state = step?.state ?? last?.state ?? last?.status ?? 'No activity'
            return (
              <div key={agent.name} data-state={state}>
                <agent.icon size={17} />
                <strong>{agent.name}</strong>
                <small>{state}</small>
              </div>
            )
          })}
        </div>
        {running && (
          <p role="status">
            {running.agent} · {running.action}
          </p>
        )}
      </section>
      {i.metrics && (
        <dl className="execution-metrics" aria-label="Investigation totals">
          {Object.entries({
            'Elapsed time':
              i.metrics.elapsedMs === null ? null : (i.metrics.elapsedMs / 1000).toFixed(1) + 's',
            'Active time':
              i.metrics.activeMs === null ? null : (i.metrics.activeMs / 1000).toFixed(1) + 's',
            'Tool calls': i.metrics.toolCalls,
            Evidence: i.metrics.evidence,
            'Verified excerpts': i.metrics.citations,
            'Provider retries': i.metrics.retries,
            'Model switches': i.metrics.switches,
            Replans: i.metrics.cycles,
            Review: i.metrics.review,
            'Reported tokens': i.metrics.reportedTokens,
          })
            .filter(([, v]) => v !== null)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      )}
      {!!i.revisions?.length && (
        <details className="revision-list" open>
          <summary>Plan revisions</summary>
          {i.revisions.map((r) => (
            <details key={r.number}>
              <summary>
                Revision {r.number} · {r.origin} · {r.strategy}
              </summary>
              <p>{r.reason}</p>
              <ol>
                {r.objectives.map((o, n) => (
                  <li key={n}>
                    {o}
                    {r.objectivesTracked?.[n].attestedBy &&
                      ' · completed according to ' +
                        r.objectivesTracked[n].attestedBy +
                        ' (' +
                        r.objectivesTracked[n].evidenceIds.join(', ') +
                        ')'}
                  </li>
                ))}
              </ol>
              <p>{r.steps.map((s) => s.id + ' ' + s.state).join(' · ')}</p>
            </details>
          ))}
        </details>
      )}
      {times.length > 0 && (
        <div className="chart">
          <h3>Measured execution time</h3>
          <ResponsiveContainer width="100%" height={125}>
            <BarChart data={data} margin={{ left: -22, right: 12, bottom: 0, top: 6 }}>
              <XAxis dataKey="agent" stroke="#97a4bb" tickLine={false} />
              <YAxis unit="s" stroke="#97a4bb" tickLine={false} />
              <Tooltip
                cursor={{ fill: '#22293a' }}
                contentStyle={{ background: '#131a28', border: '1px solid #354055' }}
              />
              <Bar dataKey="seconds" fill="#8784f5" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <ol className="timeline">
        {events.map((e, index) => (
          <li className="event" key={e.id}>
            <details>
              <summary>
                <b>{e.agent}</b> · {e.action}{' '}
                <span className={'badge ' + ((e.status === 'error' && eventLabel(e, index) === 'Terminal failure') ? 'error' : '')}>
                  {e.status === 'running' && <i className="pulse" />}
                  {eventLabel(e, index)}
                </span>
                <small>
                  {date(e.at)}
                  {e.duration !== undefined ? ' · ' + e.duration + ' ms' : ''}
                </small>
              </summary>
              <small>
                {[
                  e.stepId,
                  e.reportedModel ?? e.model,
                  e.retryReason,
                  e.completedAt && 'Finished ' + date(e.completedAt),
                  e.evidenceIds?.length && 'Evidence ' + e.evidenceIds.join(', '),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {e.input && (
                <>
                  <div className="minor-label">Input</div>
                  <pre className="log">{e.input}</pre>
                </>
              )}
              {e.output && (
                <>
                  <div className="minor-label">Output</div>
                  <pre className="log">{e.output}</pre>
                </>
              )}
            </details>
          </li>
        ))}
      </ol>
    </div>
  )
}
function Findings({ i }: { i: RecordView }) {
  const d = i.diagnosis
  if (!d)
    return (
      <div className="empty">
        <ShieldCheck />
        <strong>
          {i.phase === 'inconclusive' ? 'Evidence was insufficient' : 'Awaiting a diagnosis'}
        </strong>
        <p>
          {i.phase === 'inconclusive'
            ? i.error
            : 'Run the approved plan to collect evidence and request a Guardian review.'}
        </p>
      </div>
    )
  return (
    <div className="findings-desk">
      <div className="diagnosis-summary">
        <span className="ops-eyebrow">
          <i />
          Root cause analysis
        </span>
        <h3>{d.title}</h3>
        <p>{d.cause}</p>
        <h3>
          {i.supportedProposal
            ? i.remediation?.ci?.sha === i.remediation?.commit &&
              i.remediation?.ci?.state === 'CI passed'
              ? 'CI passed on the remediation commit'
              : i.remediation?.ci?.sha === i.remediation?.commit &&
                  i.remediation?.ci?.state === 'CI failed'
                ? 'CI failed on the remediation commit'
                : 'Supported proposal · untested'
            : 'Unsupported hypothesis'}
        </h3>
        <p>{d.recommendation}</p>
      </div>
      <section className="citation-list">
        <h3>Evidence citations</h3>
        {d.citations.map((c, n) => {
          const e = i.evidence.find((v) => v.id === c.evidenceId)
          const verified = i.graph?.nodes.some(
            (node) => node.id === 'citation-' + n && node.evidenceId === c.evidenceId,
          )
          return (
            <div key={n} className="citation">
              <span className="minor-label">{verified ? 'Verified excerpt' : 'Recorded citation'}</span>
              {e?.url ? (
                <a
                  href={e.url + (e.kind === 'source' ? '#L' + c.start + '-L' + c.end : '')}
                  target="_blank"
                  rel="noreferrer"
                >
                  {e.label} · L{c.start}–{c.end} <ExternalLink size={12} />
                </a>
              ) : (
                <strong>
                  {e?.label} · L{c.start}–{c.end}
                </strong>
              )}
              <pre className="log">{c.quote}</pre>
            </div>
          )
        })}
      </section>
      <div className="finding-comparison">
        <CodeComparison i={i} />
      </div>
      {i.review && (
        <div className="review-box">
          <h3>
            <ShieldCheck size={18} /> Guardian review
          </h3>
          <div className="toolbar">
            <span className="badge">{i.review.verdict.replace('_', ' ')}</span>
            <span className="badge">{i.review.risk} risk</span>
          </div>
          <p>{i.review.reason}</p>
          {i.review.assessment && (
            <dl>
              {Object.entries(i.review.assessment)
                .filter(([k]) => k !== 'completedObjectives')
                .map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
            </dl>
          )}
        </div>
      )}
    </div>
  )
}
function waitFor(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const finish = () => {
      window.clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = window.setTimeout(finish, ms)
    signal.addEventListener('abort', finish, { once: true })
  })
}
export default function Incident({
  id,
  user,
  caps,
  changed,
}: {
  id: string
  user: User
  caps: Caps | null
  changed: () => void
}) {
  const [i, setI] = useState<RecordView | null>(null),
    [error, setError] = useState(''),
    [tab, tabTo] = useState<(typeof tabs)[number]>('Plan'),
    [draft, setDraft] = useState(''),
    [graphNode, setGraphNode] = useState<GraphNode | null>(null),
    [origin, setOrigin] = useState('Operator upload'),
    [pending, setPending] = useState(false),
    [approval, setApproval] = useState(false),
    [agreed, agree] = useState(false),
    [remediationApproval, setRemediationApproval] = useState(false),
    [remediationAgreed, agreeRemediation] = useState(false),
    [workflowAgreed, agreeWorkflow] = useState(false),
    [autoCi, setAutoCi] = useState(false),
    [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 4200)
    return () => clearTimeout(timer)
  }, [notice])
  const path = '/incidents/' + id
  useEffect(() => {
    agree(false)
    agreeRemediation(false)
    agreeWorkflow(false)
  }, [i?.rev])
  const refresh = useCallback(async () => {
    const v = await api<RecordView>(path)
    setI(v)
    return v
  }, [path])
  useEffect(() => {
    let live = true
    api<RecordView>(path)
      .then((v) => {
        if (live) {
          setI(v)
          setDraft(v.plan.join('\n'))
          tabTo(v.review ? 'Findings' : v.phase === 'investigating' ? 'Timeline' : 'Plan')
        }
      })
      .catch((e) => {
        if (live) setError(message(e))
      })
    return () => {
      live = false
    }
  }, [path])
  const busy = i?.phase === 'planning' || i?.phase === 'investigating'
  useEffect(() => {
    if (!busy && i?.issue?.state !== 'sending') return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const v = await api<RecordView>(path)
        if (!live) return
        setI(v)
        setError('')
        if (v.phase === 'planned' || v.revisions?.at(-1)?.origin === 'Replan')
          setDraft(v.plan.join('\n'))
        if (v.phase !== 'investigating' && v.phase !== 'planning' && v.issue?.state !== 'sending') {
          changed()
          return
        }
      } catch (err) {
        if (live) setError(message(err))
      }
      if (live) timer = setTimeout(poll, 1300)
    }
    timer = setTimeout(poll, 750)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [busy, i?.issue?.state, path, changed])
  useEffect(() => {
    if (!autoCi || i?.remediation?.stage !== 'opened') return
    const controller = new AbortController()
    let attempts = 0
    async function poll() {
      while (!controller.signal.aborted && attempts < 12) {
        await waitFor(attempts === 0 ? 1500 : 15000, controller.signal)
        if (controller.signal.aborted) return
        attempts++
        try {
          const value = await api<RecordView>(path + '/ci', 'POST', {}, controller.signal)
          if (controller.signal.aborted) return
          setI(value)
          setError('')
          const state = value.remediation?.ci?.state
          if (state === 'CI passed' || state === 'CI failed') break
        } catch (err) {
          if (controller.signal.aborted) return
          setError(message(err))
        }
      }
      if (!controller.signal.aborted) setAutoCi(false)
    }
    void poll()
    return () => controller.abort()
  }, [autoCi, i?.remediation?.commit, i?.remediation?.stage, path])
  async function action(suffix: string, method: string, body: unknown) {
    setPending(true)
    setError('')
    try {
      const v = await api<RecordView>(path + suffix, method, body)
      setI(v)
      if (suffix === '/plan') {
        setDraft(v.plan.join('\n'))
        setNotice('Investigation plan saved.')
      }
      if (suffix === '/sources' || suffix === '/upload')
        setNotice('Evidence saved to this investigation.')
      changed()
      return true
    } catch (e) {
      const failure = message(e)
      setError(failure)
      try {
        await refresh()
        agree(false)
        agreeRemediation(false)
        agreeWorkflow(false)
      } catch (refreshError) {
        setError(failure + ' Current approval could not be refreshed: ' + message(refreshError))
      }
      return false
    } finally {
      setPending(false)
    }
  }
  if (!i)
    return error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : (
      <div className="skeleton large" aria-label="Loading investigation" />
    )
  const locked = busy || pending || !!i.issue || !!i.remediation
  return (
    <>
      <div className="page-head case-head">
        <div>
          <span className="eyebrow">
            <Workflow size={14} /> Incident {i.id.slice(0, 8)}
          </span>
          <h1>{i.run?.name ? i.run.name + ' investigation' : 'Source investigation'}</h1>
          <p>{i.goal || 'Investigation detail'}</p>
        </div>
        <a className="btn secondary" href={'/api' + path + '/report'} download>
          <Download />
          Report
        </a>
      </div>
      <div className="incident-meta">
        <span className="badge">
          {busy && <i className="pulse" />}
          {i.phase}
        </span>
        {busy && (
          <Button variant="secondary" disabled={pending} onClick={() => action('/cancel', 'POST', {})}>
            Cancel attempt
          </Button>
        )}
        <span>
          <GitBranch size={15} />
          {i.repo || 'Uploaded log'}
        </span>
        {i.run && (
          <a href={i.run.url} target="_blank" rel="noreferrer">
            {i.run.name} · {i.run.branch} · {i.run.sha.slice(0, 12)} <ExternalLink size={12} />
          </a>
        )}
      </div>
      {(error || i.error) && (
        <p className="error section-gap" role="alert">
          {error || i.error}
        </p>
      )}
      <div className={'incident-layout tab-' + tab.toLowerCase()}>
        <section className="panel detail-panel">
          <div className="tabs" aria-label="Investigation sections">
            {tabs.map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                className={t === tab ? 'active' : ''}
                onClick={() => tabTo(t)}
              >
                {t}
                {t === 'Evidence' ? ' (' + i.evidence.length + ')' : ''}
              </button>
            ))}
          </div>
          {tab === 'Plan' && (
            <div className="stack">
              <h2 className="section-title">
                <ClipboardList />
                Investigation plan
              </h2>
              <p className="muted">
                Generate a plan with Atlas or enter one step per line. Review it before starting Scout.
              </p>
              <label className="field">
                Plan steps
                <textarea
                  rows={6}
                  maxLength={2808}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  disabled={locked}
                  placeholder="Inspect the failed job and identify the first actionable error."
                />
              </label>
              <div className="toolbar">
                <Button
                  variant="secondary"
                  disabled={locked}
                  onClick={() => action('/agents', 'POST', { mode: 'plan' })}
                >
                  <Workflow />
                  Generate with Atlas
                </Button>
                <Button
                  variant="secondary"
                  disabled={locked || !draft.trim()}
                  onClick={() =>
                    action('/plan', 'PUT', {
                      steps: draft
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                >
                  <Save />
                  Save plan
                </Button>
              </div>
              <Button
                disabled={locked || !i.plan.length || draft !== i.plan.join('\n')}
                onClick={async () => {
                  if (await action('/agents', 'POST', { mode: 'execute' })) tabTo('Timeline')
                }}
              >
                <Play />
                {['failed', 'canceled', 'inconclusive'].includes(i.phase)
                  ? 'Resume investigation'
                  : 'Run investigation'}
              </Button>
            </div>
          )}
          {tab === 'Mission' && <Mission incident={i} studio />}
          {tab === 'Timeline' && <Timeline i={i} />}
          {tab === 'Evidence' && <EvidenceLibrary items={i.evidence} />}
          {tab === 'Graph' && (
            <>
              <EvidenceGraph
                incident={i}
                open={(node) => {
                  setGraphNode(node)
                  if (node.id === 'fix') {
                    tabTo('Findings')
                    requestAnimationFrame(() => document.getElementById('proposed-change')?.focus())
                  } else if (node.evidenceId)
                    requestAnimationFrame(() => document.getElementById('graph-evidence')?.focus())
                }}
              />
              {graphNode?.evidenceId && i.evidence.some((e) => e.id === graphNode.evidenceId) && (
                <section id="graph-evidence" tabIndex={-1}>
                  <EvidenceCard
                    key={graphNode.id}
                    e={i.evidence.find((e) => e.id === graphNode.evidenceId)!}
                    focus={graphNode}
                  />
                </section>
              )}
            </>
          )}
          {tab === 'Findings' && (
            <>
              <Findings i={i} />
              <button className="btn secondary recovery-jump" onClick={() => tabTo('Recovery')}>
                <ShieldCheck size={15} />
                Open recovery controls
              </button>
            </>
          )}
          {tab === 'Recovery' && (
            <>
              <Recovery i={i} />
              <div className="recovery-grid">
                {' '}
                <section className="panel stack" aria-label="Human approval center">
                  <h2 className="section-title">
                    <ShieldCheck />
                    Human approval center
                  </h2>
                  {i.patch ? (
                    <>
                      <span className="release-state">
                        {i.remediation?.stage === 'opened'
                          ? 'Pull request created'
                          : i.remediation
                            ? 'Human-approved fix'
                            : 'Guardian-supported fix · awaiting approval'}
                      </span>
                      <dl className="remediation-metadata">
                        <div>
                          <dt>Repository</dt>
                          <dd>{i.patch.repo ?? 'Local patch only'}</dd>
                        </div>
                        <div>
                          <dt>Target branch</dt>
                          <dd>{i.patch.target ?? 'Not applicable'}</dd>
                        </div>
                        <div>
                          <dt>Source commit</dt>
                          <dd className="mono">{i.patch.sha ?? 'Uploaded source'}</dd>
                        </div>
                        <div>
                          <dt>Guardian risk</dt>
                          <dd>{i.patch.review.risk}</dd>
                        </div>
                        <div>
                          <dt>Required checks</dt>
                          <dd>
                            {[...i.patch.checks.workflows, ...i.patch.checks.checks].join(', ') ||
                              'Not configured'}
                          </dd>
                        </div>
                        <div>
                          <dt>Patch SHA-256</dt>
                          <dd className="mono">{i.patch.hash}</dd>
                        </div>
                      </dl>
                      <div className="toolbar">
                        <a
                          className="btn secondary"
                          href={'/api' + path + '/patch'}
                          download
                          aria-label="Download patch"
                        >
                          <Download />
                          Download patch
                        </a>
                        {i.remediation?.stage !== 'opened' && (
                          <Button
                            variant="secondary"
                            disabled={
                              busy ||
                              pending ||
                              (!!i.issue && i.issue.state !== 'created') ||
                              !user.approver ||
                              !i.approval?.pr ||
                              !!i.approval.blocked
                            }
                            onClick={() => {
                              agreeRemediation(false)
                              agreeWorkflow(false)
                              setRemediationApproval(true)
                            }}
                          >
                            <GitPullRequest />
                            {i.remediation ? 'Review and resume' : 'Review pull request'}
                          </Button>
                        )}
                      </div>
                      {i.patch.diff && (
                        <details>
                          <summary>Exact patch preview</summary>
                          <pre className="patch-preview">{i.patch.diff}</pre>
                        </details>
                      )}
                      <details>
                        <summary>Verified evidence and source ranges</summary>
                        <ul className="ci-checks">
                          {i.patch.edits.map((edit, index) => (
                            <li key={index}>
                              {edit.path} · L{edit.source.start}–{edit.source.end} · evidence{' '}
                              {edit.source.evidenceId}
                              <small className="mono">Source SHA-256 {edit.sourceHash}</small>
                            </li>
                          ))}
                        </ul>
                      </details>
                      {i.remediation && (
                        <div className="stack">
                          <h3>Remediation progress</h3>
                          <p className="notice">
                            Stage: {i.remediation.stage}
                            {i.remediation.error ? ' · ' + i.remediation.error : ''}
                          </p>
                          {i.remediation.commit && <p className="mono">Commit {i.remediation.commit}</p>}
                          {i.remediation.url && (
                            <a href={i.remediation.url} target="_blank" rel="noreferrer">
                              View pull request <ExternalLink size={13} />
                            </a>
                          )}
                          <ol className="remediation-timeline">
                            {i.events
                              .filter((event) => event.agent === 'Remediation')
                              .map((event) => (
                                <li key={event.id}>
                                  <span className={'badge ' + (event.status === 'error' ? 'error' : '')}>
                                    {event.state ?? event.status}
                                  </span>{' '}
                                  {event.action} · {date(event.at)}
                                </li>
                              ))}
                          </ol>
                          {i.remediation.stage === 'opened' && (
                            <div className="stack">
                              <div className="toolbar">
                                <span className="badge">
                                  PR {i.remediation.ci?.prState ?? 'unknown'}
                                </span>
                                <strong>CI validation</strong>
                                <span className="badge">{i.remediation.ci?.state ?? 'Awaiting CI'}</span>
                              </div>
                              {i.remediation.ci?.details && (
                                <p className="notice">{i.remediation.ci.details}</p>
                              )}
                              {i.remediation.ci?.checks.length ? (
                                <ul className="ci-checks">
                                  {i.remediation.ci.checks.map((check) => (
                                    <li key={check.kind + check.id}>
                                      {check.name} · {check.status}
                                      {check.conclusion ? ' · ' + check.conclusion : ''}
                                      <small className="mono">{check.sha}</small>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="muted">
                                  No checks have reported for the remediation commit.
                                </p>
                              )}
                              <div className="toolbar">
                                <Button
                                  variant="secondary"
                                  disabled={pending}
                                  onClick={() => action('/ci', 'POST', {})}
                                >
                                  Check CI now
                                </Button>
                                <Button variant="ghost" onClick={() => setAutoCi((enabled) => !enabled)}>
                                  {autoCi ? 'Pause auto-checking' : 'Monitor this commit'}
                                </Button>
                              </div>
                              <small className="muted">
                                Checks are read-only and must match the exact remediation commit.
                                Automatic polling is limited to 12 requests per session.
                              </small>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="notice">
                      {i.phase === 'reviewed'
                        ? i.patchBlocked || 'A complete, verified source patch is unavailable.'
                        : 'A supported Guardian review and complete source evidence are required before a patch can be generated.'}
                    </p>
                  )}
                  {i.patch && i.approval?.blocked && (
                    <p className="notice" role="status">
                      Pull request authorization unavailable: {i.approval.blocked}
                    </p>
                  )}
                </section>
                <section className="panel stack">
                  <h2 className="section-title">
                    <GitPullRequest />
                    GitHub issue
                  </h2>
                  {i.issue ? (
                    <>
                      {i.issue.url ? (
                        <a href={i.issue.url} target="_blank" rel="noreferrer">
                          View created issue <ExternalLink size={13} />
                        </a>
                      ) : (
                        <p className="notice">
                          Delivery {i.issue.state}. Check the repository using the incident ID.
                        </p>
                      )}
                      {i.issue.state === 'uncertain' && user.approver && (
                        <form
                          className="stack"
                          onSubmit={async (e) => {
                            e.preventDefault()
                            const number = Number(new FormData(e.currentTarget).get('number'))
                            await action('/reconcile', 'POST', { number })
                          }}
                        >
                          <label className="field">
                            Existing issue number
                            <input name="number" type="number" min={1} required />
                          </label>
                          <Button variant="secondary" disabled={pending}>
                            Verify and link issue
                          </Button>
                        </form>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="muted">
                        {i.phase !== 'reviewed'
                          ? 'A supported Guardian review is required before publication.'
                          : !user.approver
                            ? 'Your account needs the issue approver role.'
                            : !caps?.issues
                              ? 'Configure the GitHub issue token on the backend.'
                              : !i.run || i.repo !== caps.repo
                                ? 'Issue publication is restricted to the configured demo repository.'
                                : 'Inspect the exact issue body before approving publication.'}
                      </p>
                      <Button
                        variant="secondary"
                        disabled={
                          busy ||
                          pending ||
                          (!!i.remediation && i.remediation.stage !== 'opened') ||
                          !user.approver ||
                          !caps?.issues ||
                          !i.run ||
                          i.repo !== caps.repo ||
                          i.phase !== 'reviewed' ||
                          !i.supportedProposal
                        }
                        onClick={() => {
                          agree(false)
                          setApproval(true)
                        }}
                      >
                        <ShieldCheck />
                        Review issue
                      </Button>
                    </>
                  )}
                </section>
              </div>
            </>
          )}
        </section>
        {(tab === 'Plan' || tab === 'Evidence') && (
          <aside className="stack dossier-side">
            <section className="panel">
              <div className="panel-head">
                <h2 className="section-title">
                  <Upload />
                  Fallback log
                </h2>
              </div>
              <label>
                Log origin{' '}
                <select disabled={locked} value={origin} onChange={(e) => setOrigin(e.target.value)}>
                  {['Operator upload', 'Local execution', 'Synthetic fixture'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Attach plain-text evidence
                <input
                  disabled={locked}
                  type="file"
                  accept=".txt,.log,text/plain"
                  onChange={async (e) => {
                    const input = e.currentTarget
                    try {
                      const file = await logFile(input.files?.[0])
                      if (file && (await action('/upload', 'POST', { ...file, origin })))
                        tabTo('Evidence')
                    } catch (err) {
                      setError(message(err))
                    }
                    input.value = ''
                  }}
                />
                <small>Up to 65 KB. Attaching new evidence clears the previous review.</small>
              </label>
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2 className="section-title">
                  <FileCode2 />
                  Source files
                </h2>
              </div>
              {i.run || i.repo ? (
                <p className="muted">
                  Uploads are available for log-only investigations. GitHub investigations use source
                  files verified at the selected commit.
                </p>
              ) : (
                <label className="field">
                  Attach source files
                  <input
                    disabled={locked}
                    type="file"
                    multiple
                    accept=".ts,.tsx,.js,.jsx,.json,.css,.md,.txt"
                    onChange={async (e) => {
                      const input = e.currentTarget
                      try {
                        const files = Array.from(input.files ?? [])
                        if (!files.length) return
                        if (
                          files.length > 8 ||
                          files.some((file) => file.size > 16000) ||
                          files.reduce((total, file) => total + file.size, 0) > 64000
                        )
                          throw new Error('Choose up to 8 source files (16 KB each, 64 KB total).')
                        const sources = await Promise.all(
                          files.map(async (file) => ({ path: file.name, text: await file.text() })),
                        )
                        if (
                          sources.some(
                            (source) =>
                              !source.text.trim() || source.text.split(/\r\n|\n|\r/).length > 500,
                          )
                        )
                          throw new Error('Each source file must be nonempty and at most 500 lines.')
                        if (await action('/sources', 'PUT', { sources })) tabTo('Evidence')
                      } catch (err) {
                        setError(message(err))
                      }
                      input.value = ''
                    }}
                  />
                  <small>
                    Up to 8 clean text files, 16 KB each and 64 KB total. New files replace the previous
                    source bundle and clear its review.
                  </small>
                </label>
              )}
            </section>
            <section className="panel">
              <h2 className="section-title">
                <Activity />
                Latest activity
              </h2>
              <p className="activity-summary">
                {i.events.at(-1)?.status === 'running' && <i className="pulse" />}{' '}
                {i.events.at(-1)?.agent} · {i.events.at(-1)?.action || 'No events'}{' '}
                <span>{date(i.updated)}</span>
              </p>
            </section>
          </aside>
        )}
      </div>
      <div className={notice ? 'console-toast' : 'sr-only'} role="status" aria-live="polite">
        {notice && (
          <>
            <ShieldCheck size={16} />
            {notice}
            <button aria-label="Dismiss notification" onClick={() => setNotice('')}>
              ×
            </button>
          </>
        )}
      </div>
      {approval && (
        <Modal
          close={() => setApproval(false)}
          title="Approve GitHub issue"
          description={'This publishes one issue to ' + i.repo + ' using the backend write credential.'}
        >
          <div className="stack">
            <strong>{i.issueTitle}</strong>
            <pre className="log">{i.issuePreview}</pre>
            <label className="check">
              <input type="checkbox" checked={agreed} onChange={(e) => agree(e.target.checked)} />I
              reviewed the evidence and approve publishing this issue.
            </label>
            <Button
              disabled={!agreed || pending}
              onClick={async () => {
                const succeeded = await action('/approve', 'POST', {
                  approved: true,
                  revision: i.rev,
                  ticket: i.issueTicket,
                })
                if (succeeded) setApproval(false)
              }}
            >
              Approve and create issue
            </Button>
          </div>
        </Modal>
      )}
      {remediationApproval && i.patch && (
        <Modal
          close={() => setRemediationApproval(false)}
          title={i.remediation ? 'Approve remediation recovery' : 'Approve pull request'}
          description={
            'This will write only the reviewed patch to an isolated branch in ' +
            (i.patch.repo ?? 'an unavailable repository') +
            ' and open a pull request against ' +
            (i.patch.target ?? 'an unavailable target') +
            '. It will not merge the pull request.'
          }
        >
          <div className="stack">
            <dl className="remediation-metadata">
              <div>
                <dt>Repository</dt>
                <dd>{i.patch.repo ?? 'Unavailable'}</dd>
              </div>
              <div>
                <dt>Target branch</dt>
                <dd>{i.patch.target ?? 'Unavailable'}</dd>
              </div>
              <div>
                <dt>Source commit</dt>
                <dd className="mono">{i.patch.sha ?? 'Uploaded source'}</dd>
              </div>
              <div>
                <dt>Risk assessment</dt>
                <dd>
                  {i.patch.review.risk} · {i.patch.review.reason}
                </dd>
              </div>
            </dl>
            <strong>Exact patch</strong>
            <p className="mono">{i.patch.branch}</p>
            <p>{i.patch.commitMessage}</p>
            <pre className="patch-preview">{i.patch.diff}</pre>
            <strong>Pull request title and outbound body</strong>
            <p>{i.patch.title}</p>
            <pre className="log">{i.patch.body}</pre>
            <label className="check">
              <input
                type="checkbox"
                checked={remediationAgreed}
                onChange={(e) => agreeRemediation(e.target.checked)}
              />
              I authorize this exact patch, source commit, target branch and pull request. I understand
              CI must pass before the fix is considered validated.
            </label>
            {i.patch.workflow && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={workflowAgreed}
                  onChange={(e) => agreeWorkflow(e.target.checked)}
                />
                I separately authorize this sensitive workflow-file change.
              </label>
            )}
            <Button
              disabled={
                !remediationAgreed ||
                (i.patch.workflow && !workflowAgreed) ||
                pending ||
                !i.approval?.pr ||
                !!i.approval.blocked
              }
              onClick={async () => {
                const succeeded = await action('/remediate', 'POST', {
                  approved: true,
                  revision: i.rev,
                  ticket: i.approval!.pr,
                  workflowApproved: i.patch!.workflow && workflowAgreed,
                  resume: !!i.remediation,
                })
                if (succeeded) {
                  setRemediationApproval(false)
                  agreeRemediation(false)
                  agreeWorkflow(false)
                }
              }}
            >
              {pending
                ? 'Processing approved request…'
                : i.remediation
                  ? 'Approve and resume remediation'
                  : 'Approve and create pull request'}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
