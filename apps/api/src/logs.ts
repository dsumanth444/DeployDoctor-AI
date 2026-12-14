import { stripVTControlCharacters } from 'node:util'
import { Problem, redact, type LogSignal } from './domain.js'

// Keep a single contiguous excerpt: evidence offsets are coordinates in the original log.
export function analyzeLog(raw: string, maxChars: number, maxLines: number, clipped = false) {
  const lines = redact(
    raw.replace(/\r\n?/g, '\n').split('\n').map(stripVTControlCharacters).join('\n'),
  ).split('\n')
  if (clipped) lines.pop()
  const signals = new Map<string, LogSignal>()
  let step: string | undefined
  let anchor = -1
  for (const [index, line] of lines.entries()) {
    const header = line.match(/(?:##\[group\]|::group::|\bStep \d+\/\d+\s*:\s*)(.{1,200})/)
    if (header) step = header[1]
    const message = line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z\s*/, '').trim()
    const error =
      /(?:\b(?:error|fatal|failed|failure|exception|assertionerror|enoent)\b|##\[error\])/i.test(message)
    const warning = /\bwarn(?:ing)?\b/i.test(message)
    if (!error && !warning) continue
    const symptom =
      /process completed with exit code|lifecycle script.*failed|job failed|tests? failed:|failed to solve/i.test(
        message,
      )
    const role = error ? (symptom ? 'symptom' : 'candidate') : 'warning'
    if (anchor < 0 && role === 'candidate' && line.length <= maxChars) anchor = index
    const key = (step ?? '') + '|' + message.slice(0, 260)
    const previous = signals.get(key)
    if (previous) {
      previous.count++
      previous.lastLine = index + 1
    } else if (signals.size < 64)
      signals.set(key, {
        line: index + 1,
        lastLine: index + 1,
        count: 1,
        level: error ? 'error' : 'warning',
        role,
        step,
        message: message.slice(0, 260),
      })
  }
  if (!lines.length) throw new Problem(422, 'No complete log lines were available.')
  if (lines.length <= maxLines && lines.join('\n').length <= maxChars)
    return { text: lines.join('\n'), firstLine: 1, truncated: clipped, signals: [...signals.values()] }
  if (anchor < 0) anchor = lines.findLastIndex((line) => !!line.trim() && line.length <= maxChars)
  if (anchor < 0) throw new Problem(422, 'No complete log lines fit the excerpt. Attach a shorter log.')
  let start = anchor,
    end = anchor + 1,
    size = lines[anchor].length
  while (
    start > 0 &&
    anchor - start < Math.floor(maxLines / 3) &&
    size + lines[start - 1].length + 1 <= maxChars
  )
    size += lines[--start].length + 1
  while (end < lines.length && end - start < maxLines && size + lines[end].length + 1 <= maxChars)
    size += lines[end++].length + 1
  return {
    text: lines.slice(start, end).join('\n'),
    firstLine: start + 1,
    truncated: true,
    signals: [...signals.values()].filter((s) => s.line > start && s.line <= end),
  }
}
