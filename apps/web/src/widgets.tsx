import { useRef, useState, type ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { ShieldCheck, X, FolderGit2, Plus, UploadCloud, Eye, EyeOff } from 'lucide-react'
import { Button } from './components/ui/button'
import { api, date, go, message, logFile, type Caps, type Run, type User } from './client'
import { BrandMark, AgentBlueprint } from './Brand'

export function Modal({
  title,
  children,
  close,
  description,
}: {
  title: string
  children: ReactNode
  close: () => void
  description: string
}) {
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop" />
        <Dialog.Content
          className="modal dialog-content"
          onOpenAutoFocus={(e) => {
            const input =
              e.currentTarget instanceof HTMLElement
                ? e.currentTarget.querySelector<HTMLInputElement>('input:not([type="checkbox"])')
                : null
            if (input) {
              e.preventDefault()
              input.focus()
            }
          }}
          onCloseAutoFocus={(e) => {
            if (opener.current?.isConnected) {
              e.preventDefault()
              opener.current.focus({ preventScroll: true })
            }
          }}
        >
          <div className="panel-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <button className="icon-btn" aria-label="Close dialog">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="dialog-desc">{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Auth({
  caps,
  initialMode = 'login',
  close,
  done,
}: {
  caps: Caps | null
  initialMode?: 'login' | 'register'
  close: () => void
  done: (u: User) => void
}) {
  const [mode, setMode] = useState<'login' | 'register'>(initialMode),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [visible, setVisible] = useState(false)
  return (
    <Modal
      title={mode === 'login' ? 'Sign in to your workspace' : 'Create your workspace account'}
      description="Your investigations, evidence and reports are private to your account."
      close={close}
    >
      <div className="auth-split">
        <aside className="auth-visual" aria-hidden="true">
          <BrandMark size={42} />
          <div>
            <span>DeployDoctor AI</span>
            <h3>
              Incident
              <br /> intelligence.
            </h3>
            <AgentBlueprint className="auth-blueprint" />
          </div>
          <small>Atlas / Scout / Doctor / Guardian</small>
        </aside>
        <form
          className="stack auth-form"
          onSubmit={async (e) => {
            e.preventDefault()
            const data = Object.fromEntries(new FormData(e.currentTarget))
            setError('')
            setBusy(true)
            try {
              done(await api<User>('/auth/' + mode, 'POST', data))
            } catch (err) {
              setError(message(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <label className="field">
            Email
            <input name="email" type="email" autoComplete="email" required />
          </label>
          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <div className="password-field">
              <input
                id="auth-password"
                name="password"
                type={visible ? 'text' : 'password'}
                minLength={10}
                maxLength={72}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
              <button
                type="button"
                aria-label={visible ? 'Hide password' : 'Show password'}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {mode === 'register' && <small>Use at least 10 characters.</small>}
          </div>
          {mode === 'register' && caps?.invite && (
            <label className="field">
              Workspace invitation code
              <input type="password" name="code" required autoComplete="off" />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <Button disabled={busy}>
            {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setError('')
              setMode(mode === 'login' ? 'register' : 'login')
            }}
          >
            {mode === 'login' ? 'Create an account' : 'Use an existing account'}
          </Button>
        </form>
      </div>
    </Modal>
  )
}
export function Composer({
  user,
  caps,
  signIn,
  created,
}: {
  user: User | null
  caps: Caps | null
  signIn: () => void
  created: () => void
}) {
  const [goal, setGoal] = useState(''),
    [mode, setMode] = useState<'github' | 'upload'>('github'),
    [runs, setRuns] = useState<Run[] | null>(null),
    [runId, setRunId] = useState(''),
    [origin, setOrigin] = useState('Operator upload'),
    [file, setFile] = useState<{ text: string; filename: string } | null>(null),
    [busy, setBusy] = useState(false),
    [loadingRuns, setLoadingRuns] = useState(false),
    [error, setError] = useState('')
  const [repository, setRepository] = useState<string | null>(null)
  const selectedRepo = (repository ?? caps?.repo ?? '').trim().toLowerCase()
  async function load() {
    if (!selectedRepo) {
      setError('Enter the GitHub repository as owner/name.')
      return
    }
    if (!user) {
      signIn()
      return
    }
    setBusy(true)
    setLoadingRuns(true)
    setError('')
    setRuns(null)
    setRunId('')
    try {
      const data = await api<Run[]>('/runs?repo=' + encodeURIComponent(selectedRepo))
      if (!Array.isArray(data)) throw new Error('The API returned an invalid workflow run list.')
      const failedRuns = data.filter((run) => run.status === 'failure')
      setRuns(failedRuns)
      setRunId(String(failedRuns[0]?.id ?? ''))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      setLoadingRuns(false)
    }
  }
  return (
    <section className="panel composer" id="composer">
      <div className="panel-head">
        <div>
          <h2 className="section-title">
            <Plus />
            New investigation
          </h2>
          <p>Choose a failure and tell Atlas what to investigate.</p>
        </div>
      </div>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!user) {
            signIn()
            return
          }
          setError('')
          if (mode === 'github' && !runId) {
            await load()
            return
          }
          if (mode === 'upload' && !file) {
            setError('Attach a plain-text log to continue.')
            return
          }
          setBusy(true)
          try {
            const i = await api<{ id: string }>('/incidents', 'POST', {
              goal,
              runId: mode === 'github' ? Number(runId) : null,
              ...(mode === 'github' ? { repo: selectedRepo } : {}),
              ...(mode === 'upload' ? { upload: file!.text, filename: file!.filename, origin } : {}),
            })
            created()
            go('/incidents/' + i.id)
          } catch (err) {
            setError(message(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <label className="field">
          Investigation goal
          <textarea
            placeholder="Why did the latest deployment fail, and what change would fix it?"
            minLength={10}
            maxLength={1500}
            required
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
          />
        </label>
        <div className="field">
          Evidence source
          <div className="segments">
            {(['github', 'upload'] as const).map((m) => (
              <button
                type="button"
                aria-pressed={m === mode}
                className={m === mode ? 'selected' : ''}
                key={m}
                onClick={() => {
                  setMode(m)
                  setError('')
                }}
              >
                {m === 'github' ? <FolderGit2 size={15} /> : <UploadCloud size={15} />}{' '}
                {m === 'github' ? 'GitHub Actions' : 'Upload log'}
              </button>
            ))}
          </div>
        </div>
        {mode === 'github' ? (
          <div className="run-picker">
            <label className="field repo-field">
              Repository
              <input
                placeholder="owner/repository"
                value={repository ?? caps?.repo ?? ''}
                disabled={busy}
                required
                onChange={(e) => {
                  setRepository(e.target.value)
                  setRuns(null)
                  setRunId('')
                  setError('')
                }}
              />
            </label>
            <Button type="button" variant="secondary" disabled={busy} onClick={load}>
              {busy ? 'Loading…' : 'Load runs'}
            </Button>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="new-fallback">Fallback log</label>
            <input
              id="new-fallback"
              type="file"
              accept=".log,.txt,text/plain"
              onChange={async (e) => {
                try {
                  setFile(await logFile(e.target.files?.[0]))
                  setError('')
                } catch (err) {
                  setFile(null)
                  setError(message(err))
                }
              }}
            />
            <label>
              Log origin{' '}
              <select aria-label="Log origin" value={origin} onChange={(e) => setOrigin(e.target.value)}>
                {['Operator upload', 'Local execution', 'Synthetic fixture'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <small>Plain text, up to 65 KB. Remove credentials before uploading.</small>
          </div>
        )}
        {mode === 'github' && loadingRuns && (
          <p className="notice" role="status">
            Loading failed workflow runs…
          </p>
        )}
        {mode === 'github' &&
          runs !== null &&
          (runs.length ? (
            <fieldset className="field run-options">
              <legend>Failed workflow run</legend>
              {runs.map((r) => (
                <label className="run-option" key={r.id}>
                  <input
                    type="radio"
                    name="workflowRun"
                    value={r.id}
                    checked={runId === String(r.id)}
                    onChange={() => setRunId(String(r.id))}
                  />
                  <span className="run-option-details">
                    <span className="run-option-heading">
                      <strong>{r.name}</strong>
                      <span className="badge">{r.status}</span>
                    </span>
                    <small>
                      {r.branch || 'Branch unavailable'} · Run #{r.id} · {date(r.created)}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="notice" role="status">
              GitHub returned no failed runs for this repository.
            </p>
          ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="composer-foot">
          <span>
            <ShieldCheck size={14} /> Read-only investigation
          </span>
          <Button disabled={busy}>
            <Plus />
            Open investigation
          </Button>
        </div>
      </form>
    </section>
  )
}
