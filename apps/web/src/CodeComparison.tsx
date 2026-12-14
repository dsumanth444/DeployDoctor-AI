import { useState } from 'react'
import { Copy, Download, ExternalLink } from 'lucide-react'
import type { RecordView } from './client'

function highlight(line: string) {
  return line
    .split(
      /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:\d+(?:\.\d+)?|true|false|null|const|let|return|import|from|export)\b)/g,
    )
    .map((token, n) =>
      n % 2 ? (
        <span key={n} className={/^["']/.test(token) ? 'syntax-string' : 'syntax-value'}>
          {token}
        </span>
      ) : (
        token
      ),
    )
}

function SourcePane({
  title,
  text,
  first,
  path,
  changed,
}: {
  title: string
  text: string
  first: number
  path: string
  changed: Set<number>
}) {
  const [status, setStatus] = useState('')
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  const proposed = title === 'Proposed'
  return (
    <section className="source-pane">
      <header>
        <h4>{title}</h4>
        <div className="toolbar">
          <button
            aria-label={'Copy ' + title.toLowerCase()}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(text)
                setStatus('Copied')
              } catch {
                setStatus('Clipboard unavailable. Use Download.')
              }
            }}
          >
            <Copy size={14} />
          </button>
          <button
            aria-label={'Download ' + title.toLowerCase()}
            onClick={() => {
              const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
              const a = document.createElement('a')
              a.href = url
              a.download = title.toLowerCase() + '-' + path.split('/').at(-1)
              a.click()
              window.setTimeout(() => URL.revokeObjectURL(url), 1000)
            }}
          >
            <Download size={14} />
          </button>
        </div>
      </header>
      <pre className="source-lines" tabIndex={0} aria-label={title + ' source'}>
        {text &&
          lines.map((line, n) => (
            <span key={n} className={changed.has(n + first) ? (proposed ? 'inserted' : 'deleted') : ''}>
              <i aria-hidden="true">
                {n + first} {changed.has(n + first) ? (proposed ? '+' : '−') : ' '}
              </i>
              <code>
                {highlight(line)}
                {n < lines.length - 1 || text.endsWith('\n') ? '\n' : ''}
              </code>
            </span>
          ))}
      </pre>
      {!text && <small>Lines removed</small>}
      <small role="status">{status}</small>
    </section>
  )
}

export function CodeComparison({ i }: { i: RecordView }) {
  const [view, setView] = useState<'split' | 'unified'>('split')
  const fix = i.diagnosis?.fix
  if (!fix) return null
  const evidence = i.evidence.find((e) => e.id === fix.source.evidenceId)
  const files = i.patch?.files ?? [
    { path: evidence?.label ?? 'Source excerpt', before: fix.source.quote, after: fix.replacement },
  ]
  return (
    <div className="stack">
      <div className="code-review-head">
        <h3 id="proposed-change" tabIndex={-1}>
          Proposed code change
        </h3>
        <div className="segments code-view-toggle" aria-label="Diff view">
          <button
            type="button"
            className={view === 'split' ? 'selected' : ''}
            aria-pressed={view === 'split'}
            onClick={() => setView('split')}
          >
            Split
          </button>
          <button
            type="button"
            className={view === 'unified' ? 'selected' : ''}
            aria-pressed={view === 'unified'}
            onClick={() => setView('unified')}
          >
            Unified
          </button>
        </div>
      </div>
      {view === 'unified' && (
        <section className="code-file patch-file">
          <header>
            <strong>{i.patch ? 'Unified patch' : 'Proposed excerpt diff'}</strong>
            <small>{i.run?.sha.slice(0, 12) ?? 'Uploaded source'}</small>
            {i.patch && (
              <a download href={'/api/incidents/' + i.id + '/patch'}>
                <Download size={14} />
                Download patch
              </a>
            )}
          </header>
          <pre className="unified-lines" tabIndex={0}>
            {(
              i.patch?.diff ??
              [
                '--- ' + (evidence?.label ?? 'Source'),
                '+++ ' + (evidence?.label ?? 'Proposal'),
                '@@ -' +
                  fix.source.start +
                  ',' +
                  (fix.source.end - fix.source.start + 1) +
                  ' +' +
                  fix.source.start +
                  ',' +
                  (fix.replacement ? fix.replacement.split('\n').length : 0) +
                  ' @@',
                ...fix.source.quote.split('\n').map((l) => '-' + l),
                ...(fix.replacement ? fix.replacement.split('\n').map((l) => '+' + l) : []),
              ].join('\n')
            )
              .split(/(?<=\n)/)
              .map((line, n) => (
                <span
                  key={n}
                  className={
                    line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')
                      ? 'diff-meta'
                      : line.startsWith('+')
                        ? 'inserted'
                        : line.startsWith('-')
                          ? 'deleted'
                          : ''
                  }
                >
                  {line}
                </span>
              ))}
          </pre>
        </section>
      )}
      {view === 'split' &&
        files.map((file) => {
          const edits = i.patch?.edits
            .filter((e) => e.path === file.path)
            .sort((a, b) => a.source.start - b.source.start) ?? [fix]
          const removed = new Set<number>(),
            added = new Set<number>()
          let offset = 0
          for (const edit of edits) {
            const { start, end } = edit.source
            for (let n = start; n <= end; n++) removed.add(n)
            const count = edit.replacement ? edit.replacement.split('\n').length : 0
            for (let n = 0; n < count; n++) added.add(start + offset + n)
            offset += count - (end - start + 1)
          }
          const source = i.evidence.find((e) => e.id === edits[0].source.evidenceId)
          const first = i.patch ? 1 : fix.source.start
          return (
            <div key={file.path} className="code-file">
              <header>
                <strong>{file.path}</strong>
                <small>
                  {i.run?.sha.slice(0, 12) ?? 'Uploaded source'} ·{' '}
                  {i.patch ? 'Full file' : 'Cited excerpt'}
                </small>
                {source?.url && (
                  <a href={source.url + '#L' + edits[0].source.start} target="_blank" rel="noreferrer">
                    Pinned source <ExternalLink size={12} />
                  </a>
                )}
              </header>
              <div className="diff-grid">
                <SourcePane
                  title="Original"
                  text={file.before}
                  first={first}
                  path={file.path}
                  changed={removed}
                />
                <SourcePane
                  title="Proposed"
                  text={file.after}
                  first={first}
                  path={file.path}
                  changed={added}
                />
              </div>
            </div>
          )
        })}
    </div>
  )
}
