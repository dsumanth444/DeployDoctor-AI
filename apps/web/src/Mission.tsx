import { useEffect, useId, useState, type CSSProperties } from 'react'
import {
  Activity,
  ArrowUpRight,
  Braces,
  Fingerprint,
  GitBranch,
  Layers3,
  Radar,
  ShieldCheck,
  Waypoints,
} from 'lucide-react'
import { api, message, type RecordView, type Summary } from './client'

export const agents = [
  {
    name: 'Atlas',
    role: 'Strategic planner',
    task: 'Plan',
    icon: Layers3,
    color: '#b99aff',
    detail: 'Turns the investigation goal into a plan and revises objectives when evidence changes.',
    tools: 'Plan generation · Adaptive replanning',
    boundary: 'Works from the goal and retained observations. The operator can edit the plan.',
    handoff: 'Sends investigation objectives to Scout.',
  },
  {
    name: 'Scout',
    role: 'Evidence collector',
    task: 'Collect',
    icon: Radar,
    color: '#69aaff',
    detail: 'Traces the failed job to its logs and reads source at the selected commit.',
    tools: 'List jobs · Read job log · List directory · Read source · Read upload',
    boundary:
      'Read-only tools with a bounded call budget. Each GitHub read belongs to the selected run.',
    handoff: 'Delivers source excerpts and failure logs to Doctor.',
  },
  {
    name: 'Doctor',
    role: 'Root cause analyst',
    task: 'Diagnose',
    icon: Activity,
    color: '#65dade',
    detail: 'Connects a failure to exact source lines and proposes a focused, reviewable change.',
    tools: 'Citation selection · Structured edit proposal',
    boundary: 'Proposes edits within cited source spans. Publishing requires a separate human decision.',
    handoff: 'Submits a diagnosis and proposed correction to Guardian.',
  },
  {
    name: 'Guardian',
    role: 'Independent reviewer',
    task: 'Verify',
    icon: ShieldCheck,
    color: '#6be0ad',
    detail:
      'Checks the cited evidence, challenges the diagnosis and assesses the scope and risk of the fix.',
    tools: 'Evidence review · Risk assessment',
    boundary: 'Records a verdict. CI validation applies to the exact remediation commit.',
    handoff: 'Returns a verdict for human review or sends disputed evidence back to Atlas.',
  },
] as const
const paths = [
  'M 153 80 H 246 Q 258 80 268 90 L 304 126 Q 314 136 327 136 H 361',
  'M 567 80 H 474 Q 462 80 452 90 L 416 126 Q 406 136 393 136 H 359',
  'M 153 226 H 246 Q 258 226 268 216 L 304 180 Q 314 170 327 170 H 361',
  'M 567 226 H 474 Q 462 226 452 216 L 416 180 Q 406 170 393 170 H 359',
]
export function CoreArt() {
  const id = useId().replace(/:/g, '')
  return (
    <svg className="core-art" viewBox="0 0 180 153" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'top'} x2=".8" y2="1" gradientUnits="objectBoundingBox">
          <stop stopColor="#efe7ff" />
          <stop offset=".45" stopColor="#ba99ff" />
          <stop offset="1" stopColor="#8864ec" />
        </linearGradient>
        <linearGradient id={id + 'side'}>
          <stop stopColor="#6c42a8" />
          <stop offset=".5" stopColor="#43336d" />
          <stop offset="1" stopColor="#ad89fa" />
        </linearGradient>
      </defs>
      <ellipse cx="90" cy="113" rx="85" ry="29" fill="#37255c" opacity=".45" />
      {[
        { y: 73, a: '#382b54' },
        { y: 61, a: '#564074' },
        { y: 46, a: '#8762b8' },
        { y: 29, a: 'url(#' + id + 'top)' },
      ].map(({ y, a }, n) => (
        <g key={y} strokeLinejoin="round">
          <path
            d={'M24 ' + (y + 17) + 'l66-35 66 35v8l-66 36-66-36Z'}
            fill={'url(#' + id + 'side)'}
            stroke="#8665ac"
          />
          <path
            d={'M24 ' + (y + 17) + 'l66-35 66 35-66 36Z'}
            fill={a}
            stroke={n === 3 ? '#ead9ff' : '#b394d1'}
          />
          <path d={'M90 ' + (y + 53) + 'v8'} stroke="#d8b7f9" />
          {n < 3 && (
            <path d={'M112 ' + (y + 45) + 'l7-4m4-2 7-4m4-2 7-4'} stroke="#dec4ff" strokeWidth="2" />
          )}
        </g>
      ))}
      <path d="m36 46 54-28 54 28-54 29Z" stroke="#f1ddff" />
      <path
        d="m62 46 13 7 12-15 4 18 9-20 5 8 12-6"
        stroke="#fff"
        strokeWidth="3.8"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  )
}
export function Mission({
  incident,
  studio = false,
  compact = false,
  demonstration = false,
}: {
  incident?: RecordView
  studio?: boolean
  compact?: boolean
  demonstration?: boolean
}) {
  const [pick, setPick] = useState(0)
  const a = agents[pick],
    events = incident?.events ?? []
  const currentEvents = events.filter((e) => (e.attempt ?? 0) === (incident?.attempt ?? 0))
  const live = incident?.phase === 'planning' || incident?.phase === 'investigating'
  const activity = (name: string) =>
    [...currentEvents].reverse().find((e) => e.agent === name && e.category !== 'model')
  const latest = activity(a.name)
  const m = incident?.metrics
  const revision = incident?.revisions?.at(-1)
  const replan = revision?.origin === 'Replan' && revision.attempt === incident?.attempt
  const stages = currentEvents.filter(
    (e) => e.category !== 'model' && agents.some((a) => a.name === e.agent),
  )
  const last = stages.at(-1)
  const previous = [...stages].reverse().find((e) => e.agent !== last?.agent)
  const endpoints = [
    [153, 80],
    [567, 80],
    [153, 226],
    [567, 226],
  ]
  const from = endpoints[agents.findIndex((a) => a.name === previous?.agent)]
  const to = endpoints[agents.findIndex((a) => a.name === last?.agent)]
  const transition =
    from && to ? 'M' + from.join(' ') + ' Q360 ' + from[1] + ' 360 153 T' + to.join(' ') : null
  const mode = demonstration
    ? 'Illustrative workflow'
    : incident
      ? live
        ? 'Executing'
        : 'Recorded execution'
      : 'Architecture preview'
  return (
    <section
      className={'control-room ' + (studio ? 'studio-room ' : '') + (compact ? 'compact-room' : '')}
      style={{ '--agent': a.color } as CSSProperties}
    >
      <header className="instrument-head">
        <div>
          <Waypoints />
          <h2>{demonstration ? 'Orchestration preview' : 'Agent Mission Control'}</h2>
        </div>
        <span className="mode-chip">
          <i />
          {mode}
        </span>
      </header>
      <div className="control-interior">
        <div className="scope-wrap">
          <div className="scope" aria-label="Interactive agent architecture">
            <div className="scope-rings" aria-hidden="true" />
            <svg
              className="scope-wires"
              viewBox="0 0 720 306"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              {paths.map((d, n) => {
                const running = live && activity(agents[n].name)?.status === 'running'
                const lit = incident ? running : pick === n
                return (
                  <g key={d} style={{ color: agents[n].color }} className={lit ? 'wire-lit' : ''}>
                    <path d={d} className="wire-glow" />
                    <path d={d} className="wire" />
                    {lit && <path d={d} className="packet" key={activity(agents[n].name)?.id ?? pick} />}
                  </g>
                )
              })}
              {live && transition && (
                <path key={last?.id} className="handoff-packet" d={transition} pathLength="1" />
              )}
              {!incident && (
                <path
                  className="feedback"
                  d="M567 226 V258 Q567 274 550 274 H179 Q153 274 153 258 V80"
                />
              )}
            </svg>
            <div className="core-node">
              <CoreArt />
              <span>Intelligence core</span>
            </div>
            {agents.map((item, n) => {
              const e = activity(item.name),
                active = live && e?.status === 'running'
              return (
                <button
                  key={item.name}
                  type="button"
                  aria-label={item.name}
                  aria-pressed={n === pick}
                  onClick={() => setPick(n)}
                  className={'station pos-' + n + (active ? ' executing' : '')}
                  style={{ '--ink': item.color } as CSSProperties}
                >
                  <span className="station-icon">
                    <item.icon />
                  </span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>{incident ? (e?.state ?? e?.status ?? 'Waiting') : item.task}</small>
                  </span>
                  {studio && (
                    <em>{['Editable plan', 'Pinned evidence', 'Proposed edit', 'Risk verdict'][n]}</em>
                  )}
                </button>
              )
            })}
            <span className="scope-caption">
              <GitBranch size={12} />{' '}
              {incident ? 'Attempt ' + (incident.attempt ?? 0) : 'Four-agent topology'}
            </span>
          </div>
          {!compact && (
            <div className="stage-line">
              {agents.map((item, n) => (
                <button onClick={() => setPick(n)} key={item.name} aria-pressed={pick === n}>
                  <i style={{ background: item.color }} />
                  {item.task}
                </button>
              ))}
            </div>
          )}
        </div>
        <aside className="node-inspector" aria-live="polite">
          <div className="inspector-ident">
            <span className="inspector-glyph">
              <a.icon />
            </span>
            <div>
              <small>{a.role}</small>
              <h3>{a.name}</h3>
            </div>
          </div>
          <p>{a.detail}</p>
          {studio && (
            <dl className="agent-spec">
              {[
                ['Capabilities', a.tools],
                ['Execution boundary', a.boundary],
                ['Handoff', a.handoff],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {demonstration && (
            <div className="workflow-detail">
              <Braces size={14} />
              {
                [
                  'Compare the failed assertion with the pinned configuration.',
                  'Read settings.test.mjs and settings.json.',
                  'Locate the mismatched retryLimit value.',
                  'Review the cited lines and proposed correction.',
                ][pick]
              }
            </div>
          )}
          {replan && revision && (
            <details className="cycle-detail">
              <summary>Atlas replan · revision {revision.number}</summary>
              <p>{revision.reason}</p>
            </details>
          )}
          {incident && (
            <div className="agent-log">
              <small>Latest {a.name} activity</small>
              <strong>{latest?.action ?? 'No activity in this attempt'}</strong>
              {events
                .filter((e) => e.agent === a.name && (e.category === 'tool' || e.retry || e.switched))
                .slice(-4)
                .map((e) => (
                  <details key={e.id}>
                    <summary>
                      {e.switched ? 'Model switch' : e.retry ? 'Retry' : e.action} · {e.status}
                    </summary>
                    <p>{e.retryReason ?? e.reportedModel ?? e.model}</p>
                    <pre>{[e.input, e.output].filter(Boolean).join('\n')}</pre>
                  </details>
                ))}
            </div>
          )}
          {!studio && !incident && !demonstration && (
            <a href="#/agents">
              Open Agent Studio <ArrowUpRight size={14} />
            </a>
          )}
        </aside>
      </div>
      {incident && (
        <dl className="record-counters">
          {Object.entries({
            'Active time': m?.activeMs != null ? (m.activeMs / 1000).toFixed(1) + 's' : null,
            'Tool calls': m?.toolCalls,
            Evidence: m?.evidence,
            'Verified excerpts': m?.citations,
            Replans: m?.cycles,
            Retries: m?.retries,
            Switches: m?.switches,
            Guardian: incident.review?.verdict,
          }).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
export const isActive = (r: Summary) => r.phase === 'planning' || r.phase === 'investigating'
export function WorkspaceMission({ rows, studio = false }: { rows: Summary[]; studio?: boolean }) {
  const [selection, select] = useState('auto'),
    [record, setRecord] = useState<RecordView>(),
    [error, setError] = useState('')
  const id = selection === 'auto' ? rows.find(isActive)?.id : selection
  useEffect(() => {
    setRecord(undefined)
    setError('')
    if (!id) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function update() {
      try {
        const data = await api<RecordView>('/incidents/' + id, 'GET', undefined, controller.signal)
        if (controller.signal.aborted) return
        setRecord(data)
        setError('')
        if (data.phase === 'planning' || data.phase === 'investigating') timer = setTimeout(update, 1600)
      } catch (e) {
        if (!controller.signal.aborted) {
          setError(message(e))
          timer = setTimeout(update, 10000)
        }
      }
    }
    void update()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [id])
  return (
    <div className="mission-container">
      {studio && rows.length > 0 && (
        <label className="execution-select">
          <Fingerprint size={16} /> Execution source
          <select value={selection} onChange={(e) => select(e.target.value)}>
            <option value="auto">Follow active investigation</option>
            <option value="">Architecture preview</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.goal}
              </option>
            ))}
          </select>
        </label>
      )}
      {id && record?.id === id && record && (
        <a className="mission-source" href={'#/incidents/' + id}>
          <Activity size={14} />
          {record.goal}
          <ArrowUpRight size={13} />
        </a>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {id && record?.id !== id && !error ? (
        <div className="skeleton large" aria-label="Loading execution" />
      ) : (
        <Mission studio={studio} compact={!studio} incident={record?.id === id ? record : undefined} />
      )}
    </div>
  )
}
