import { AsyncLocalStorage } from 'node:async_hooks'
import { Problem } from './domain.js'

export type Execution = {
  signal: AbortSignal
  calls: number
  agent?: string
  stepId?: string
  toolCalls?: number
  turns?: number
  lastTokens?: number
  reportedModel?: string
  lastModel?: string
  provider?: (event: import('./domain.js').Event) => Promise<void>
  model?: string
  observe: (action: string, detail: string, status?: 'success' | 'error') => Promise<void>
}
export const execution = new AsyncLocalStorage<Execution>()

export function checkExecution() {
  execution.getStore()?.signal.throwIfAborted()
}

export async function interruptible<T>(work: () => Promise<T>): Promise<T> {
  checkExecution()
  const signal = execution.getStore()?.signal
  if (!signal) return work()
  let interrupted!: () => void
  const stop = new Promise<never>((_, reject) => {
    interrupted = () => reject(signal.reason)
    signal.addEventListener('abort', interrupted, { once: true })
  })
  try {
    return await Promise.race([work(), stop])
  } finally {
    signal.removeEventListener('abort', interrupted)
  }
}

export function requestSignal(timeout: number, existing?: AbortSignal | null) {
  const signals = [AbortSignal.timeout(timeout)]
  const attempt = execution.getStore()?.signal
  if (attempt) signals.push(attempt)
  if (existing) signals.push(existing)
  return AbortSignal.any(signals)
}

export function countModelCall() {
  checkExecution()
  const task = execution.getStore()
  if (task && ++task.calls > 20) throw new Problem(422, 'Model call budget exhausted for this attempt.')
}
