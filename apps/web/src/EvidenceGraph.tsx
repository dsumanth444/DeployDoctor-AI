import {
  Activity,
  Braces,
  FileCode2,
  FileText,
  GitBranch,
  GitPullRequest,
  Network,
  ScanLine,
  ShieldCheck,
  Terminal,
  Workflow,
} from 'lucide-react'
import { useRef, useState } from 'react'
import type { GraphNode } from '../../api/src/investigation'
import type { RecordView } from './client'

const glyphs: Record<string, typeof Activity> = {
  Workflow,
  jobs: Workflow,
  'Failed job': Activity,
  source: FileCode2,
  upload: FileText,
  log: Terminal,
  'Verified excerpt': ScanLine,
  Hypothesis: Braces,
  'Proposed edit': GitPullRequest,
  Guardian: ShieldCheck,
  'Supported finding': ShieldCheck,
}
const columns: Record<string, number> = {
  Workflow: 0,
  jobs: 1,
  'Failed job': 2,
  source: 2,
  upload: 2,
  log: 3,
  'Verified excerpt': 4,
  Hypothesis: 5,
  'Proposed edit': 6,
  Guardian: 6,
  'Supported finding': 7,
}

export function EvidenceGraph({
  incident,
  open,
}: {
  incident: RecordView
  open: (node: GraphNode) => void
}) {
  const [zoom, setZoom] = useState(0.85),
    [selected, select] = useState('')
  const view = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const graph = incident.graph
  if (!graph?.nodes.length)
    return <p className="empty">Collect evidence to connect workflow, source and findings.</p>
  const rows: number[] = []
  const positions = new Map(
    graph.nodes.map((node) => {
      const col = columns[node.kind] ?? 2,
        row = rows[col] ?? 0
      rows[col] = row + 1
      return [node.id, { x: 12 + col * 178, y: 12 + row * 107 + (col % 2 === 0 ? 32 : 0) }]
    }),
  )
  const width = rows.length * 178 + 12,
    height = Math.max(...rows.filter(Boolean)) * 107 + 50
  const node = graph.nodes.find((n) => n.id === selected)
  const source = node?.evidenceId ? incident.evidence.find((e) => e.id === node.evidenceId) : null
  const relations = graph.edges.filter((e) => e.from === selected || e.to === selected)
  const label = (id: string) => graph.nodes.find((n) => n.id === id)?.label ?? id
  return (
    <section className="graph-desk">
      <div className="graph-tools toolbar">
        <Network size={19} />
        <h2>Evidence graph</h2>
        <span className="zoom-level">{Math.round(zoom * 100)}%</span>
        <button aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.35, z - 0.15))}>
          −
        </button>
        <button aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(2, z + 0.15))}>
          +
        </button>
        <button
          onClick={() => {
            setZoom(0.85)
            view.current?.scrollTo(0, 0)
          }}
        >
          Reset view
        </button>
        <button
          onClick={() => {
            if (!view.current) return
            const next = Math.max(
              0.35,
              Math.min(
                1,
                (view.current.clientWidth - 16) / width,
                (view.current.clientHeight - 16) / height,
              ),
            )
            setZoom(next)
            view.current.scrollTo(0, 0)
          }}
        >
          Fit to view
        </button>
      </div>
      <small>
        Solid lines show recorded relationships. Dashed lines show agent interpretations. Drag or use
        arrow keys to pan.
      </small>
      <div className="graph-split">
        <div
          className="graph-window"
          ref={view}
          tabIndex={0}
          role="region"
          aria-label="Interactive evidence graph"
          onKeyDown={(e) => {
            const delta: Record<string, number[]> = {
              ArrowRight: [90, 0],
              ArrowLeft: [-90, 0],
              ArrowUp: [0, -65],
              ArrowDown: [0, 65],
            }
            if (delta[e.key]) {
              e.preventDefault()
              e.currentTarget.scrollBy(...(delta[e.key] as [number, number]))
            }
          }}
          onPointerDown={(e) => {
            if ((e.target as Element).closest('button')) return
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              left: e.currentTarget.scrollLeft,
              top: e.currentTarget.scrollTop,
            }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (d) e.currentTarget.scrollTo(d.left + d.x - e.clientX, d.top + d.y - e.clientY)
          }}
        >
          <div style={{ width: width * zoom, height: height * zoom, overflow: 'hidden' }}>
            <div className="graph-canvas" style={{ width, height, transform: 'scale(' + zoom + ')' }}>
              <svg aria-hidden width={width} height={height}>
                {graph.edges.map((edge, index) => {
                  const a = positions.get(edge.from)!,
                    b = positions.get(edge.to)!
                  const x = a.x + 148,
                    mid = (x + b.x) / 2
                  return (
                    <path
                      key={index}
                      d={
                        'M ' +
                        x +
                        ' ' +
                        (a.y + 32) +
                        ' C ' +
                        mid +
                        ' ' +
                        (a.y + 32) +
                        ' ' +
                        mid +
                        ' ' +
                        (b.y + 32) +
                        ' ' +
                        b.x +
                        ' ' +
                        (b.y + 32)
                      }
                      fill="none"
                      stroke={edge.inferred ? '#9f91ff' : '#22a5bd'}
                      strokeDasharray={edge.inferred ? '5 4' : undefined}
                    />
                  )
                })}
              </svg>
              {graph.nodes.map((node) => {
                const pos = positions.get(node.id)!
                const Glyph = glyphs[node.kind] ?? FileText
                return (
                  <button
                    key={node.id}
                    className="graph-node"
                    data-kind={node.kind}
                    aria-pressed={selected === node.id}
                    style={{ left: pos.x, top: pos.y }}
                    onClick={() => {
                      select(node.id)
                      open(node)
                    }}
                  >
                    <small>
                      <Glyph size={14} />
                      {node.kind}
                    </small>
                    <span>{node.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
        <aside className="graph-facts">
          <span className="ops-eyebrow">
            <i />
            Node inspector
          </span>
          <h3>{node?.kind ?? 'Evidence topology'}</h3>
          <p>{node?.label ?? 'Select a node to inspect its source and recorded relationships.'}</p>
          <dl>
            <div>
              <dt>Workflow</dt>
              <dd>{incident.run?.name ?? 'Uploaded evidence'}</dd>
            </div>
            <div>
              <dt>Source commit</dt>
              <dd>{incident.run?.sha.slice(0, 12) ?? 'Upload'}</dd>
            </div>
            {source && (
              <div>
                <dt>Source path</dt>
                <dd>{source.label}</dd>
              </div>
            )}
            {node?.start && (
              <div>
                <dt>Cited range</dt>
                <dd>
                  L{node.start}–{node.end ?? node.start}
                </dd>
              </div>
            )}
          </dl>
          <div className="edge-legend">
            <span>Recorded</span>
            <span>Interpretation</span>
          </div>
          {relations.length > 0 && (
            <ul aria-label="Selected relationships">
              {relations.map((e, n) => (
                <li key={n}>
                  {label(e.from)} → {e.relation} → {label(e.to)}
                  {e.inferred ? ' (inferred)' : ''}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </section>
  )
}
