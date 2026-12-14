import {
  Activity,
  FileCode2,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  ListChecks,
  ScanLine,
  ShieldCheck,
} from 'lucide-react'
import type { RecordView } from './client'
export function Recovery({ i }: { i: RecordView }) {
  const r = i.remediation,
    s = r?.stage
  const branch = !!s && ['branch', 'committing', 'commit', 'opening-pr', 'opened'].includes(s)
  const ci = r?.commit && r.ci?.sha === r.commit ? r.ci : null
  const steps = [
    { title: 'Investigation', icon: ScanLine, state: i.phase, done: true },
    {
      title: 'Diagnosis',
      icon: FileCode2,
      state: i.diagnosis ? 'Recorded' : 'Pending',
      done: !!i.diagnosis,
    },
    {
      title: 'Guardian review',
      icon: ShieldCheck,
      state: i.review?.verdict ?? 'Pending',
      done: !!i.review,
    },
    { title: 'Human approval', icon: ListChecks, state: r ? 'Authorized' : 'Pending', done: !!r },
    {
      title: 'Fix branch',
      icon: GitBranch,
      state: branch ? 'Confirmed' : s === 'creating-branch' ? 'Requested' : 'Pending',
      done: branch,
    },
    {
      title: 'Commit',
      icon: GitCommitHorizontal,
      state: r?.commit?.slice(0, 8) ?? (s === 'committing' ? 'Requested' : 'Pending'),
      done: !!r?.commit,
    },
    {
      title: 'Pull request',
      icon: GitPullRequest,
      state: r?.pr ? '#' + r.pr : s === 'opening-pr' ? 'Requested' : 'Pending',
      done: !!r?.pr,
    },
    {
      title: 'CI validation',
      icon: Activity,
      state: ci?.state ?? 'Pending',
      done: ci?.state === 'CI passed',
    },
  ]
  return (
    <section className="recovery-track">
      <header>
        <div>
          <span className="ops-eyebrow">
            <i />
            Supervised remediation
          </span>
          <h2>Recovery Control Center</h2>
        </div>
        {i.review && <span className="badge">{i.review.risk} risk</span>}
      </header>
      <ol>
        {steps.map((x) => (
          <li key={x.title} className={x.done ? 'recorded' : ''}>
            <x.icon />
            <strong>{x.title}</strong>
            <small>{x.state}</small>
          </li>
        ))}
      </ol>
      {i.review && (
        <p>
          <ShieldCheck size={15} />
          {i.review.reason}
        </p>
      )}
    </section>
  )
}
