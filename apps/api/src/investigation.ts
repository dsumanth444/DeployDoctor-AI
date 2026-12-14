import {
  belongsToIncident,
  verifyCitation,
  reviewSupports,
  redact,
  type Incident,
  type Revision,
} from './domain.js'

export function replacementRisk(i: Incident): string | undefined {
  const fix = i.diagnosis?.fix
  if (!fix) return
  const edits = [fix, ...(i.diagnosis?.additionalEdits ?? [])]
  for (const item of i.evidence) {
    if (item.kind !== 'source' || item.truncated || item.firstLine !== 1 || !item.label.endsWith('.json')) continue
    const changes = edits.filter(edit => edit.source.evidenceId === item.id)
    if (!changes.length) continue
    const lines = item.text.split('\n')
    for (const edit of changes.sort((a,b) => b.source.start-a.source.start)) {
      const replacement = edit.replacement ? edit.replacement.split('\n') : []
      lines.splice(edit.source.start-1,edit.source.end-edit.source.start+1,...replacement)
    }
    let after
    try { after = JSON.parse(lines.join('\n')) }
    catch { return 'Applying the proposed span would produce invalid JSON.' }
    if (/(?:^|\/)package\.json$/.test(item.label)) {
      let before
      try { before = JSON.parse(item.text) } catch { continue }
      const lost = Object.keys(before?.scripts ?? {}).filter(name => !Object.hasOwn(after?.scripts ?? {},name))
      if (lost.length) return 'The replacement removes existing package script names: ' + redact(lost.join(', ').slice(0,350)) + '. Preserve existing entry points.'
    }
  }
}
export function addRevision(
  i: Incident,
  origin: Revision['origin'],
  reason: string,
  objectives: string[],
  strategy: Revision['strategy'] = 'collect',
) {
  const history = (i.revisions ??= [])
  const number = history.length + 1
  const agents =
    strategy === 'stop'
      ? []
      : strategy === 'diagnose'
        ? ['Doctor', 'Guardian']
        : ['Scout', 'Doctor', 'Guardian']
  const revision: Revision = {
    number,
    origin,
    attempt: i.attempt ?? 0,
    at: new Date().toISOString(),
    reason: redact(reason),
    objectives: objectives.map(redact),
    strategy,
    objectivesTracked: objectives.map((text, index) => ({
      id: 'r' + number + '-goal-' + (index + 1),
      text: redact(text),
      evidenceIds: [],
    })),
    steps: agents.map((agent) => ({
      id: 'r' + number + '-' + agent.toLowerCase(),
      agent,
      state: 'pending',
    })),
  }
  for (const step of history.at(-1)?.steps ?? []) if (step.state === 'pending') step.state = 'skipped'
  history.push(revision)
  i.plan = revision.objectives.slice()
  return revision
}
export function attestObjectives(
  i: Incident,
  claims: { objectiveId: string; evidenceIds: string[] }[] | undefined,
  by: 'Atlas' | 'Guardian',
) {
  const revision = i.revisions?.at(-1)
  for (const claim of claims ?? []) {
    const objective = revision?.objectivesTracked?.find((o) => o.id === claim.objectiveId)
    if (
      !objective ||
      !claim.evidenceIds.length ||
      !claim.evidenceIds.every((id) => i.evidence.some((e) => e.id === id && belongsToIncident(i, e)))
    )
      continue
    objective.evidenceIds = [...new Set(claim.evidenceIds)]
    objective.attestedBy = by
  }
}
export function metrics(i: Incident) {
  const timed = i.events.filter(
    (e) =>
      e.duration !== undefined &&
      ['Scout', 'Doctor', 'Guardian', 'Atlas'].includes(e.agent) &&
      e.category !== 'model',
  )
  const agentMs: Record<string, number> = {}
  for (const e of timed) agentMs[e.agent] = (agentMs[e.agent] ?? 0) + e.duration!
  const model = i.events.filter((e) => e.category === 'model')
  const evidence = i.evidence.filter((e) => belongsToIncident(i, e))
  const first = i.executions?.[0],
    last = i.executions?.at(-1)
  return {
    elapsedMs:
      first && last ? Math.max(0, Date.parse(last.end ?? i.updated) - Date.parse(first.start)) : null,
    activeMs:
      i.executions?.reduce(
        (n, a) => n + Math.max(0, Date.parse(a.end ?? i.updated) - Date.parse(a.start)),
        0,
      ) ?? null,
    agentMs,
    toolCalls: i.executions
      ? i.events.filter((e) => e.category === 'tool' && e.dispatched !== false).length
      : null,
    evidence: evidence.length,
    citations: i.diagnosis?.citations.filter((c) => verifyCitation(c, evidence)).length ?? 0,
    retries: i.executions ? model.filter((e) => e.retry).length : null,
    switches: i.executions ? model.filter((e) => e.switched).length : null,
    cycles: i.revisions?.filter((r) => r.origin === 'Replan').length ?? null,
    review: i.review?.verdict ?? null,
    reportedTokens: model.some((e) => e.tokens !== undefined)
      ? model.reduce((n, e) => n + (e.tokens ?? 0), 0)
      : null,
  }
}
// Older rows retain unknown fields as null. Undispatched planned work has no start time.
export function ledger(i: Incident) {
  const rows = i.events.map((e) => ({
    id: e.id,
    agent: e.agent,
    stepId: e.stepId ?? null,
    attempt: e.attempt ?? null,
    action: e.action,
    startedAt: e.at as string | null,
    completedAt:
      e.completedAt ??
      (e.duration === undefined ? null : new Date(Date.parse(e.at) + e.duration).toISOString()),
    durationMs: e.duration ?? null,
    state:
      e.state ?? (e.status === 'success' ? 'completed' : e.status === 'error' ? 'failed' : 'running'),
    summary: e.output?.slice(0, 500) ?? null,
    evidenceIds: e.evidenceIds ?? [],
    model: e.reportedModel ?? e.model ?? null,
    reason: e.reason ?? e.retryReason ?? null,
  }))
  const dispatched = new Set(rows.map((r) => r.stepId))
  for (const r of i.revisions ?? [])
    for (const s of r.steps) {
      if (dispatched.has(s.id) || !['pending', 'skipped'].includes(s.state)) continue
      rows.push({
        id: s.id,
        agent: s.agent,
        stepId: s.id,
        attempt: r.attempt,
        action: 'Planned ' + s.agent + ' stage',
        startedAt: null as string | null,
        completedAt: null,
        durationMs: null,
        state: s.state,
        summary: null,
        evidenceIds: [],
        model: null,
        reason: r.reason,
      })
    }
  return rows
}
export type GraphNode = {
  id: string
  label: string
  kind: string
  evidenceId?: string
  start?: number
  end?: number
}
export type GraphEdge = { from: string; to: string; relation: string; inferred: boolean }
export function evidenceGraph(i: Incident) {
  const nodes: GraphNode[] = [],
    edges: GraphEdge[] = []
  const connect = (from: string, to: string, relation: string, inferred = false) =>
    edges.push({ from, to, relation, inferred })
  if (i.run) nodes.push({ id: 'run', kind: 'Workflow', label: i.run.name })
  const evidence = i.evidence.filter((e) => belongsToIncident(i, e))
  for (const e of evidence) {
    nodes.push({ id: e.id, kind: e.kind, label: e.label, evidenceId: e.id })
    if (i.run && e.kind !== 'upload')
      connect('run', e.id, e.kind === 'source' ? 'pinned commit' : 'run evidence')
  }
  for (const e of evidence.filter((e) => e.kind === 'jobs')) {
    try {
      const jobs: unknown = JSON.parse(e.text)
      if (!Array.isArray(jobs)) continue
      for (const job of jobs.filter(
        (j) => j && Number.isSafeInteger(j.id) && j.conclusion === 'failure',
      )) {
        const id = 'job-' + job.id
        if (!nodes.some((n) => n.id === id))
          nodes.push({ id, kind: 'Failed job', label: String(job.name), evidenceId: e.id })
        connect(e.id, id, 'records')
        for (const log of evidence.filter(
          (l) => l.kind === 'log' && l.url === i.run?.url + '/job/' + job.id,
        ))
          connect(id, log.id, 'job log')
      }
    } catch {
      /* A truncated job list still has an evidence node. */
    }
  }
  if (i.diagnosis) {
    const finding = reviewSupports(i)
    nodes.push({ id: 'hypothesis', label: i.diagnosis.title, kind: 'Hypothesis' })
    for (const [index, ref] of i.diagnosis.citations.entries()) {
      if (!verifyCitation(ref, evidence)) continue
      const id = 'citation-' + index
      nodes.push({
        id,
        label: 'Lines ' + ref.start + '–' + ref.end,
        kind: 'Verified excerpt',
        evidenceId: ref.evidenceId,
        start: ref.start,
        end: ref.end,
      })
      connect(ref.evidenceId, id, 'exact lines')
      connect(id, 'hypothesis', 'interpreted by Doctor', true)
    }
    if (i.diagnosis.fix && verifyCitation(i.diagnosis.fix.source, evidence)) {
      nodes.push({ id: 'fix', kind: 'Proposed edit', label: 'Open code comparison' })
      connect(i.diagnosis.fix.source.evidenceId, 'fix', 'replacement span')
      connect('hypothesis', 'fix', 'proposed remedy', true)
    }
    if (i.review) {
      nodes.push({ id: 'review', label: i.review.verdict + ' · ' + i.review.risk, kind: 'Guardian' })
      connect('hypothesis', 'review', 'reviewed')
      if (finding) {
        nodes.push({ id: 'finding', label: i.diagnosis.title, kind: 'Supported finding' })
        connect('review', 'finding', 'supports', true)
      }
    }
  }
  return { nodes, edges }
}
