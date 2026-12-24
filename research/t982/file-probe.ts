// t982: logs each test file's process, timing and memory at afterAll to $T982_FILES.
import { appendFileSync } from 'node:fs'
import { threadId } from 'node:worker_threads'

const started = Date.now()
afterAll(() => {
  const out = process.env.T982_FILES
  if (!out) return
  const m = process.memoryUsage()
  appendFileSync(out, `${JSON.stringify({ pid: process.pid, tid: threadId, file: expect.getState().testPath, start: started, end: Date.now(), rss_mb: Math.round(m.rss / 1048576), heap_mb: Math.round(m.heapUsed / 1048576) })}\n`)
})
