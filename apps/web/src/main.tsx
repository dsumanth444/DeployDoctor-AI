import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useState, useEffect, useCallback } from 'react'
import { LazyMotion, domAnimation, m, useReducedMotion } from 'framer-motion'
import {
  Archive,
  ArrowRight,
  Cable,
  ChevronDown,
  ChevronRight,
  Command,
  Layers3,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Waypoints,
} from 'lucide-react'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import './base.css'
import './design.css'
import './app.css'
import './console.css'
import { BrandMark } from './Brand'
import { api, ApiError, message, go, type User, type Caps, type Summary } from './client'
import { Auth, Composer, Modal } from './widgets'
import { WorkspaceMission } from './Mission'
import { PageTitle, WorkspaceMetrics, History, Connections, Settings } from './WorkspaceOverview'
import { Landing } from './Landing'
const Incident = lazy(() => import('./Incident'))
const navigation = [
  { path: '/', label: 'Command Center', icon: LayoutDashboard },
  { path: '/history', label: 'Incident Explorer', icon: Archive },
  { path: '/agents', label: 'Agent Studio', icon: Waypoints },
  { path: '/connections', label: 'Connections', icon: Cable },
]
const getPath = () => location.hash.slice(1) || '/'
function App() {
  const [path, setPath] = useState(getPath),
    [user, setUser] = useState<User | null>(null),
    [caps, setCaps] = useState<Caps | null>(null)
  const [ready, setReady] = useState(false),
    [online, setOnline] = useState(false),
    [error, setError] = useState(''),
    [rows, setRows] = useState<Summary[] | null>(null)
  const [auth, setAuth] = useState<'login' | 'register' | null>(null),
    [menu, setMenu] = useState<'palette' | 'account' | 'nav' | null>(null)
  const [collapsed, collapse] = useState(() => localStorage.getItem('dd-sidebar') === 'compact'),
    [query, setQuery] = useState(''),
    [tick, setTick] = useState(0)
  const changed = useCallback(() => setTick((n) => n + 1), [])
  const reduce = useReducedMotion(),
    detail = path.startsWith('/incidents/'),
    label = detail ? 'Investigation' : (navigation.find((n) => n.path === path)?.label ?? 'Workspace')
  useEffect(() => {
    const onHash = () => {
      setPath(getPath())
      setMenu(null)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    let mounted = true
    async function health() {
      try {
        const c = await api<Caps>('/health')
        if (mounted) {
          setOnline(true)
          setCaps((prev) => ({ ...prev, ...c }))
        }
      } catch {
        if (mounted) setOnline(false)
      }
    }
    void health()
    api<User>('/me')
      .then((u) => {
        if (mounted) setUser(u)
      })
      .catch((e) => {
        if (mounted && !(e instanceof ApiError && e.status === 401)) setError(message(e))
      })
      .finally(() => {
        if (mounted) setReady(true)
      })
    const t = setInterval(health, 30000)
    return () => {
      mounted = false
      clearInterval(t)
    }
  }, [])
  useEffect(() => {
    if (!user) return
    let mounted = true
    async function load() {
      try {
        const [c, h] = await Promise.all([api<Caps>('/config'), api<Summary[]>('/incidents')])
        if (mounted) {
          setCaps(c)
          setRows(h)
          setError('')
        }
      } catch (e) {
        if (mounted) {
          setError(message(e))
          setRows(null)
        }
      }
    }
    void load()
    const timer = setInterval(load, 15000)
    return () => {
      mounted = false
      clearInterval(timer)
    }
  }, [user, tick, path])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (user && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setMenu((v) => (v === 'palette' ? null : 'palette'))
        setQuery('')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [user])
  async function logout() {
    try {
      await api('/auth/logout', 'POST')
      setUser(null)
      setRows(null)
      setMenu(null)
      setCaps(await api<Caps>('/health'))
      go('/')
    } catch (e) {
      setError(message(e))
    }
  }
  function start() {
    setMenu(null)
    if (!user) {
      setAuth('register')
      return
    }
    const focus = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const form = document.getElementById('composer')
          form?.querySelector('textarea')?.focus({ preventScroll: true })
          form?.scrollIntoView({ block: 'center', behavior: reduce ? 'instant' : 'smooth' })
        }),
      )
    if (getPath() !== '/') {
      window.addEventListener('hashchange', focus, { once: true })
      go('/')
    } else focus()
  }
  const links = (
    <nav className="console-nav" aria-label="Workspace navigation">
      {navigation.map((n, k) => (
        <div key={n.path}>
          {(k === 0 || k === 2) && (
            <small className="nav-group">{k === 0 ? 'Operations' : 'Workspace'}</small>
          )}
          <a
            href={'#' + n.path}
            aria-label={n.label}
            title={n.label}
            aria-current={path === n.path ? 'page' : undefined}
            onClick={() => setMenu(null)}
          >
            <n.icon />
            <span>{n.label}</span>
          </a>
        </div>
      ))}
    </nav>
  )
  const newButton = (
    <button className="btn new-action" onClick={start}>
      <Plus size={16} />
      New investigation
    </button>
  )
  const commands = [
    { text: 'New investigation', act: start },
    ...navigation.map((n) => ({ text: n.label, act: () => go(n.path) })),
    ...(rows ?? []).map((r) => ({ text: r.goal, act: () => go('/incidents/' + r.id) })),
  ]
    .filter((c) => c.text.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 15)
  const initials = user?.email.slice(0, 2).toUpperCase()
  return (
    <LazyMotion features={domAnimation}>
      {!ready ? (
        <main className="boot">
          <BrandMark />
          <div className="skeleton" />
        </main>
      ) : !user ? (
        <main>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <Landing
            online={online}
            signIn={() => setAuth('login')}
            register={() => setAuth('register')}
          />
          {detail && !auth && (
            <Modal
              title="Private investigation"
              description="Sign in to open this incident in your workspace."
              close={() => go('/')}
            >
              <button className="btn" onClick={() => setAuth('login')}>
                Sign in
              </button>
            </Modal>
          )}
        </main>
      ) : (
        <div className={'console-shell ' + (collapsed ? 'rail-only' : '')}>
          <a
            className="skip-link"
            href="#main-content"
            onClick={(e) => {
              e.preventDefault()
              document.getElementById('main-content')?.focus()
            }}
          >
            Skip to content
          </a>
          <aside className="console-rail">
            <a className="wordmark" href="#/" aria-label="DeployDoctor AI home">
              <BrandMark size={33} />
              <span>
                DeployDoctor <em>AI</em>
              </span>
            </a>
            <button
              className="workspace-switch"
              onClick={() => setMenu('account')}
              title="Workspace account"
            >
              <span className="workspace-glyph">
                <Layers3 />
              </span>
              <span>
                <strong>My workspace</strong>
                <small>Personal account</small>
              </span>
              <ChevronDown size={13} />
            </button>
            {links}
            <div className="rail-foot">
              <button
                className="api-indicator"
                onClick={() => go('/connections')}
                title="View connections"
              >
                <i className={online ? 'online' : 'offline'} />
                <span>API {online ? 'connected' : 'unavailable'}</span>
              </button>
              <button
                className="rail-collapse"
                title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={() => {
                  collapse(!collapsed)
                  localStorage.setItem('dd-sidebar', collapsed ? 'full' : 'compact')
                }}
              >
                {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
                <span>Collapse sidebar</span>
              </button>
            </div>
          </aside>
          <div className="console-body">
            <header className="console-top">
              <div>
                <button
                  className="mobile-toggle"
                  aria-label="Open navigation"
                  onClick={() => setMenu('nav')}
                >
                  <Menu />
                </button>
                <Layers3 className="crumb-icon" size={16} />
                <span className="crumb-root">Workspace</span>
                <ChevronRight size={13} />
                <b>{label}</b>
                <span
                  className="mobile-api"
                  role="img"
                  aria-label={online ? 'API connected' : 'API unavailable'}
                  title={online ? 'API connected' : 'API unavailable'}
                >
                  <i className={online ? 'online' : 'offline'} />
                </span>
              </div>
              <div>
                <button
                  className="search-trigger"
                  aria-label="Search workspace"
                  onClick={() => {
                    setQuery('')
                    setMenu('palette')
                  }}
                >
                  <Search size={16} />
                  <span>Search workspace</span>
                  <kbd>Ctrl K</kbd>
                </button>
                <button
                  className="user-trigger"
                  aria-label="Account menu"
                  title={user.email}
                  onClick={() => setMenu('account')}
                >
                  <i>{initials}</i>
                  <span>{user.email}</span>
                  <ChevronDown size={13} />
                </button>
              </div>
            </header>
            <main className="console-content" id="main-content" tabIndex={-1}>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <m.div
                key={path}
                initial={reduce ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
              >
                {path === '/' ? (
                  <>
                    <PageTitle
                      area="Workspace overview"
                      title="Incident Command Center"
                      action={newButton}
                    >
                      Investigations, agent activity and recovery across your workspace.
                    </PageTitle>
                    {rows ? (
                      <WorkspaceMetrics rows={rows} />
                    ) : (
                      !error && <div className="skeleton large" />
                    )}
                    <div className="command-layout">
                      <WorkspaceMission rows={rows ?? []} />
                      <Composer
                        user={user}
                        caps={caps}
                        signIn={() => setAuth('login')}
                        created={changed}
                      />
                      {!error && <History rows={rows ?? []} loading={!rows} start={start} />}
                      <Connections compact caps={caps} />
                    </div>
                  </>
                ) : path === '/agents' ? (
                  <>
                    <PageTitle area="Agent orchestration" title="Agent Studio">
                      Explore each specialist, its tools and the handoffs that connect an investigation.
                    </PageTitle>
                    <WorkspaceMission studio rows={rows ?? []} />
                  </>
                ) : path === '/history' ? (
                  <>
                    <PageTitle area="Workspace records" title="Incident Explorer" action={newButton}>
                      Search investigations and follow each one from failed workflow to recovery.
                    </PageTitle>
                    {!error && <History rows={rows ?? []} full loading={!rows} start={start} />}
                  </>
                ) : path === '/connections' ? (
                  <>
                    <PageTitle area="Workspace infrastructure" title="Connections">
                      Service configuration and access scopes for this workspace.
                    </PageTitle>
                    <Connections caps={caps} />
                    <Settings user={user} caps={caps} />
                  </>
                ) : detail ? (
                  <Suspense fallback={<div className="skeleton large" />}>
                    <Incident id={path.slice(11)} user={user} caps={caps} changed={changed} />
                  </Suspense>
                ) : (
                  <div className="empty">
                    <h1>Page unavailable</h1>
                    <a href="#/">Return to Command Center</a>
                  </div>
                )}
              </m.div>
            </main>
          </div>
          {menu === 'nav' && (
            <Modal
              title="Workspace navigation"
              description="Open a workspace page."
              close={() => setMenu(null)}
            >
              {links}
            </Modal>
          )}
          {menu === 'account' && (
            <Modal title="Workspace account" description={user.email} close={() => setMenu(null)}>
              <div className="account-menu">
                <span>
                  <ShieldCheck size={17} />
                  {user.approver ? 'Issue approver' : 'Investigator'}
                </span>
                <button
                  onClick={() => {
                    setMenu(null)
                    go('/connections')
                  }}
                >
                  <Settings2 />
                  Workspace settings
                </button>
                <button onClick={logout}>
                  <LogOut />
                  Sign out
                </button>
              </div>
            </Modal>
          )}
          {menu === 'palette' && (
            <Modal
              title="Command palette"
              description="Find a page, action or investigation."
              close={() => setMenu(null)}
            >
              <div className="palette-search">
                <Search />
                <input
                  autoFocus
                  aria-label="Search commands"
                  placeholder="Search workspace…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && commands[0]) {
                      setMenu(null)
                      commands[0].act()
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      document.querySelector<HTMLButtonElement>('.command-list button')?.focus()
                    }
                  }}
                />
              </div>
              <div className="command-list">
                {commands.map((c, n) => (
                  <button
                    key={n}
                    onClick={() => {
                      setMenu(null)
                      c.act()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault()
                        const next =
                          e.key === 'ArrowDown'
                            ? e.currentTarget.nextElementSibling
                            : e.currentTarget.previousElementSibling
                        ;(next as HTMLElement | null)?.focus()
                      }
                    }}
                  >
                    <Command size={15} />
                    {c.text}
                    <ArrowRight size={14} />
                  </button>
                ))}
                {!commands.length && <p>No matching commands.</p>}
              </div>
            </Modal>
          )}
        </div>
      )}
      {auth && (
        <Auth
          caps={caps}
          initialMode={auth}
          close={() => setAuth(null)}
          done={(u) => {
            setUser(u)
            setAuth(null)
            setError('')
          }}
        />
      )}
    </LazyMotion>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
