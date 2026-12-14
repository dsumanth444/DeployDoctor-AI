import { useState, type ReactNode } from 'react'
import {
  Archive,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  Braces,
  CheckCheck,
  CircleCheck,
  Clock3,
  FileSearch,
  FileText,
  Github,
  GitPullRequest,
  KeyRound,
  ListFilter,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Workflow,
} from 'lucide-react'
import { date, go, type Caps, type Summary, type User } from './client'
import { isActive } from './Mission'

export function PageTitle({
  area,
  title,
  children,
  action,
}: {
  area: string
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <header className="page-title">
      <div>
        <span className="ops-eyebrow">
          <i />
          {area}
        </span>
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
      {action}
    </header>
  )
}
export function WorkspaceMetrics({ rows }: { rows: Summary[] }) {
  const completed = rows.filter((r) => r.phase === 'reviewed' || r.phase === 'inconclusive')
  const values = [
    {
      label: 'Active investigations',
      value: rows.filter(isActive).length,
      icon: AudioLines,
      color: 'violet',
    },
    { label: 'Completed', value: completed.length, icon: CircleCheck, color: 'blue' },
    {
      label: 'Guardian supported',
      value: completed.filter((r) => r.phase === 'reviewed' && r.verdict === 'supported').length,
      icon: ShieldCheck,
      color: 'aqua',
    },
    {
      label: 'CI-verified fixes',
      value: rows.filter((r) => r.remediation === 'CI passed').length,
      icon: CheckCheck,
      color: 'mint',
    },
  ]
  return (
    <section className="metric-band" aria-label="Investigation metrics">
      <div className="metric-strip">
        {values.map((v) => (
          <div key={v.label} className={'metric ' + v.color}>
            <span className="metric-icon">
              <v.icon size={19} />
            </span>
            <div>
              <span>{v.label}</span>
              <strong>{v.value}</strong>
            </div>
          </div>
        ))}
      </div>
      <details>
        <summary>Status breakdown · {rows.length} recent investigations</summary>
        <p>Counts cover up to 200 recent investigations.</p>
        <dl>
          {Object.entries(
            rows.reduce<Record<string, number>>((counts, r) => {
              counts[r.phase] = (counts[r.phase] ?? 0) + 1
              return counts
            }, {}),
          ).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {!!completed.length && (
          <p>
            Mean active time ·{' '}
            {(() => {
              const durations = completed.flatMap((r) =>
                typeof r.durationMs === 'number' ? [r.durationMs] : [],
              )
              return durations.length
                ? Math.round(durations.reduce((total, n) => total + n, 0) / durations.length / 1000) +
                    's'
                : 'Unavailable'
            })()}
          </p>
        )}
      </details>
    </section>
  )
}
function ArchiveArt() {
  return (
    <svg className="archive-art" viewBox="0 0 190 134" fill="none" aria-hidden="true">
      <path d="m4 94 86-50 90 50-86 36Z" fill="#221e3b" stroke="#4d426a" strokeDasharray="3 5" />
      {[27, 16, 5].map((y, n) => (
        <g key={y} transform={'translate(0 ' + y + ')'}>
          <path
            d="m23 58 70-40 75 39v8l-70 41-75-39Z"
            fill={['#28253e', '#35304f', '#564970'][n]}
            stroke="#9082b1"
          />
          <path
            d="m23 58 70-40 75 39-70 41Z"
            fill={['#353047', '#464059', '#75668f'][n]}
            stroke="#b09ac7"
          />
        </g>
      ))}
      <g stroke="#e2d2f2" strokeWidth="2">
        <path d="m59 57 27-16m-15 23 43-25m-30 32 34-20" />
      </g>
    </svg>
  )
}
export function History({
  rows,
  loading,
  full = false,
  start,
}: {
  rows: Summary[]
  loading: boolean
  full?: boolean
  start: () => void
}) {
  const [query, setQuery] = useState(''),
    [status, setStatus] = useState('all')
  const filtered = rows.filter(
    (r) =>
      (status === 'all' || r.phase === status) &&
      [r.goal, r.repo, r.run, r.phase, r.verdict, r.remediation]
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  return (
    <section className={'archive ' + (!full ? 'recent' : '')}>
      <header className="instrument-head">
        <div>
          <Archive />
          <h2>{full ? 'Investigation index' : 'Recent activity'}</h2>
        </div>
        {full ? (
          <span className="count-tag">{rows.length} records</span>
        ) : (
          <a href="#/history">
            View history <ArrowUpRight size={13} />
          </a>
        )}
      </header>
      {full && (
        <div className="archive-tools">
          <label>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search investigations"
              placeholder="Search by goal, repository or workflow"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            <ListFilter size={16} />
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="all">All statuses</option>
              {[...new Set(rows.map((r) => r.phase))].sort().map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {loading ? (
        <div className="skeleton large" />
      ) : filtered.length === 0 ? (
        <div className={'archive-empty ' + (full ? 'onboarding' : '')}>
          {full ? (
            <ArchiveArt />
          ) : (
            <span className="empty-symbol">
              <FileSearch />
            </span>
          )}
          <div>
            <h3>
              {query || status !== 'all'
                ? 'No matching investigations'
                : full
                  ? 'Your first investigation starts here'
                  : 'No recent investigations'}
            </h3>
            <p>
              {query || status !== 'all'
                ? 'Adjust the search or status filter.'
                : 'Choose a failed workflow or attach a log to begin.'}
            </p>
            {full &&
              (query || status !== 'all' ? (
                <button
                  className="text-btn"
                  onClick={() => {
                    setQuery('')
                    setStatus('all')
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <button className="btn secondary" onClick={start}>
                  <Plus size={15} /> Start investigation
                </button>
              ))}
          </div>
        </div>
      ) : full ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Investigation', 'Repository / workflow', 'Updated', 'Guardian', 'Recovery', ''].map(
                  (x, n) => (
                    <th key={n}>{x}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id}>
                  <td>
                    <button className="record-link" onClick={() => go('/incidents/' + r.id)}>
                      {r.goal}
                    </button>
                    <small className="phase-label">{r.phase}</small>
                  </td>
                  <td data-label="Repository / workflow">
                    {r.repo || 'Upload'}
                    <small>{r.run || 'Log investigation'}</small>
                  </td>
                  <td data-label="Updated">
                    <time dateTime={r.updated}>{date(r.updated)}</time>
                    <small>Opened {date(r.created)}</small>
                  </td>
                  <td data-label="Guardian">{r.verdict ?? 'Pending'}</td>
                  <td data-label="Recovery">{r.remediation ?? '—'}</td>
                  <td>
                    <a aria-label={'Open ' + r.goal} href={'#/incidents/' + r.id}>
                      <ArrowUpRight size={16} />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        filtered.slice(0, 4).map((r) => (
          <button className="recent-line" key={r.id} onClick={() => go('/incidents/' + r.id)}>
            <Clock3 size={16} />
            <span>
              <strong>{r.goal}</strong>
              <small>
                {r.repo || 'Upload'} · {date(r.updated)}
              </small>
            </span>
            <em>{r.phase}</em>
            <ArrowRight size={14} />
          </button>
        ))
      )}
    </section>
  )
}
function MongoLeaf() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 1c-.9 3.1-6.5 6-6.5 12 0 4.3 2.6 7 6.4 8 3.8-2.3 6.5-5 6.5-9.8C18.4 7 14 3.5 12 1Z"
        fill="currentColor"
      />
      <path d="m12 5 .4 12-.6 6" stroke="#284b3e" strokeWidth="1.4" />
    </svg>
  )
}
function GeminiMark() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 1c1.2 6.6 4.7 10 11 11-6.4 1.3-9.8 4.8-11 11C10.7 16.6 7.4 13.1 1 12 7.7 10.8 10.9 7.4 12 1Z"
        fill="currentColor"
      />
    </svg>
  )
}
function integrations(c: Caps | null) {
  return [
    {
      name: 'GitHub Actions',
      icon: Github,
      color: 'silver',
      purpose: 'Select a failed workflow and pin the investigation to its commit.',
      scope: c?.repo || 'Public repositories',
      state: c?.repository ? 'Repository set' : 'Public reads',
    },
    {
      name: 'Gemini AI',
      icon: GeminiMark,
      color: 'violet',
      purpose: 'Coordinate planning, tool selection, diagnosis and independent review.',
      scope: c?.modelName || 'Model runtime',
      state: c?.model ? 'Configured' : 'Setup needed',
    },
    {
      name: 'MongoDB Atlas',
      icon: MongoLeaf,
      color: 'mint',
      purpose: 'Persist private investigations, source evidence and approval records.',
      scope: c
        ? c.storage === 'mongo'
          ? 'MongoDB storage'
          : 'SQLite selected'
        : 'Storage driver unknown',
      state: c?.storage === 'mongo' ? 'Selected' : 'Inactive',
    },
    {
      name: 'GitHub log access',
      icon: FileText,
      color: 'blue',
      purpose: 'Collect job logs and repository contents at the pinned revision.',
      scope: 'Actions / Contents · read',
      state: c?.logs ? 'Configured' : 'Setup needed',
    },
    {
      name: 'Issue publishing',
      icon: KeyRound,
      color: 'amber',
      purpose: 'Publish a reviewed issue under the designated operator’s explicit consent.',
      scope: 'Issues · write',
      state: c?.issues ? 'Configured' : 'Setup needed',
    },
    {
      name: 'Pull request remediation',
      icon: GitPullRequest,
      color: 'aqua',
      purpose: 'Propose a restricted branch and pull request after human approval.',
      scope: 'Contents / Pull requests · write',
      state:
        c?.remediation === undefined
          ? 'Per-incident checks'
          : c.remediation
            ? 'Credential set'
            : 'Setup needed',
    },
  ]
}
export function Connections({ caps, compact = false }: { caps: Caps | null; compact?: boolean }) {
  const cards = integrations(caps)
  if (compact)
    return (
      <section className="connection-dock">
        <header className="instrument-head">
          <div>
            <Workflow />
            <h2>Connections</h2>
          </div>
          <a href="#/connections" aria-label="View connections">
            <ArrowUpRight size={16} />
          </a>
        </header>
        <div className="dock-list">
          {cards.slice(0, 3).map((c) => (
            <div key={c.name} className={c.color}>
              <c.icon />
              <span>{c.name}</span>
              <small>{caps ? c.state : 'Unknown'}</small>
            </div>
          ))}
        </div>
      </section>
    )
  return (
    <div className="integration-grid">
      {cards.map((c) => (
        <article className={'integration ' + c.color} key={c.name}>
          <header>
            <span className="integration-logo">
              <c.icon />
            </span>
            <span className="config-state">{caps ? c.state : 'Unknown'}</span>
          </header>
          <h2>{c.name}</h2>
          <p>{c.purpose}</p>
          <footer>
            <Braces size={14} />
            <code>{c.scope}</code>
          </footer>
        </article>
      ))}
    </div>
  )
}
export function Settings({ user, caps }: { user: User; caps: Caps | null }) {
  return (
    <section className="settings-panel">
      <div>
        <Settings2 />
        <h2>Workspace settings</h2>
      </div>
      <dl>
        <div>
          <dt>Your account ID</dt>
          <dd>{user.id}</dd>
        </div>
        <div>
          <dt>Account role</dt>
          <dd>{user.approver ? 'Issue approver' : 'Investigator'}</dd>
        </div>
        <div>
          <dt>Storage driver</dt>
          <dd>{caps?.storage ?? 'Unknown'}</dd>
        </div>
      </dl>
      <p>
        Credentials are managed in the API environment. Provider access is checked when a request runs.
      </p>
    </section>
  )
}
