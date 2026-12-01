---
date: 2026-12-01
origin: engineering (issue #82, 2026-12-01)
status: accepted
---

# 0144 A worker job costs what its heap limit costs

## Context

[Decision 0139](0139-a-note-page-parses-its-note-once.md) measured the note page through the worker pool at about 1.4 times the same page in one process, for a 250 KB note. The targets job took about 60 ms more in a worker than in the main thread, and the cause was not found ([#82](https://github.com/Boathouse-Group/caderno/issues/82)). The issue named three candidates: the copy of the job data into and out of the worker, the worker's JIT warm-up, and the old-generation limit of 384 MB with the garbage collection it causes.

`scripts/worker-job-cost.ts` measures them. It runs the page's two jobs (targets, then render) on the generated mixed note of `render-cost.spec.ts` (`src/lib/markdown/mixed-note.ts`) in the main thread, through the app's pool, and in a probe worker (`scripts/worker-job-cost-probe.ts`) with any heap limits. The probe times each job from inside the thread, gives the trip into and out of the worker, and counts the garbage collection inside each job. With `--profile`, the script takes a CPU profile of each targets job in both threads and compares the self time by package and by function. Both threads run the same function, `runJob` (`src/lib/server/render/run-job.ts`), which the worker also uses. The script is not part of the test suite. Each run below ran alone on the development machine (Node 22.23), as medians of 20 to 30 pages after 10 to 15 pages of warm-up.

| Cause                                     | Measured, 250 KB note                                                                                                                                                                                    | Part of the gap  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Copy of the job data (structured clone)   | Targets: 0.2 ms in, 0.1 ms out. Render: 0.4 to 0.8 ms in, 0.9 ms out (1.6 MB of HTML).                                                                                                                   | Under 1 %        |
| JIT warm-up                               | The first job of a new worker takes 285 to 360 ms (the main thread's first: 240 to 310 ms). From the third job on, a worker without heap limits takes 214 to 220 ms, as the main thread (212 to 218 ms). | First pages only |
| Module load                               | Done before the first job. Not in the steady state.                                                                                                                                                      | None             |
| Young generation of 32 MB                 | A worker with only that limit: 214 ms.                                                                                                                                                                   | None             |
| Old generation of 384 MB                  | A worker with only that limit: 289 ms. With both limits, as in the pool: 277 to 292 ms (the pool itself: 260 to 280 ms).                                                                                 | All of it        |
| Trees kept for the render (decision 0139) | Both threads keep them, with the same code. The worker's heap stays at 130 to 180 MB with them.                                                                                                          | Not separate     |

The old-generation limit sets the cost step by step. The targets job takes 277 to 292 ms at 384 MB, 277 ms at 512 MB, 278 ms at 768 MB, 271 ms at 1024 MB, 248 ms at 1536 MB and 216 ms at 2048 MB, the size of the main thread's heap on this machine. With 384 MB a targets job runs 1.5 full collections on average, against 0.4 to 0.5 in the main thread. With incremental marking turned off, their pauses add up to 23 ms per job. Young collections take up to 6 ms more. The CPU profile gives 236 ms per targets job in the main thread and 289 ms in the worker: 4.5 ms more in the collector itself and the rest spread over the parser's functions that allocate the most (micromark's tokenizer, the compile step of mdast-util-from-markdown, the GFM table extension), where V8 charges its slower allocation in a heap near its limit. This matches V8's heap growing rule: the smaller the old-generation limit, the less the heap may grow between two full collections. The render job shows the same effect, smaller: 78 to 81 ms against 63 to 69 ms.

The main thread pays the same price with the same limit. Started with `--max-old-space-size=384`, it takes 254 to 257 ms per targets job and 78 to 80 ms per render, as the worker does (274 to 278 ms and 76 to 80 ms in the same runs). With 650 MB: 253 to 260 ms. The hosted service runs the main process with `--max-old-space-size` below the container's memory limit ([hosted service](../operations/hosted-service.md)), so there a page costs about the same in the worker as it would in the process. The 1.4 times of decision 0139 compares the worker with a main thread that has a heap of 2 GB.

Smaller notes, targets job: 73 ms in the main thread against 97 to 114 ms in a worker at 100 KB (without limits: 73 ms), and 13 ms against 17 to 19 ms at 20 KB (without limits: 14 ms).

## Decision

- **The workers keep their limits**: 384 MB of old generation and 32 MB of young generation each ([decision 0138](0138-notes-are-parsed-in-a-worker-too.md)). The extra time of a job in a worker is the cost of that limit: at 250 KB, about 28 % more for a targets job and 20 % more for a render than in a main thread with a heap of 2 GB. The limit stays because it bounds the memory of each worker.
- **The worker heap limits hold when the process sets its own heap size.** V8's heap size flags (`--max-old-space-size`, `--max-semi-space-size` and `--max-heap-size`, on the command line or in `NODE_OPTIONS`) hold for the whole process, and V8 prefers them to the limits a worker gets from `resourceLimits` (`Heap::ConfigureHeap` in V8; Node's documentation of `resourceLimits` says so for the first two). A pool worker then got the process's heap size: with `--max-old-space-size=1000`, a heap limit of 1048 MB instead of 432 MB, and a worker that filled its heap stopped at about 995 MB used. So before it starts a worker, `RenderPool` clears the flags that would override the limits it sets (`clearHeapFlags` in `pool.ts`, with `v8.setFlagsFromString` and the value 0). V8 reads these flags only when it creates an isolate, so the main thread keeps the heap the flags gave it: its limit stays 1048 MB, and a main thread started with 200 MB still stops at 200 MB. With the change, a pool worker gets 432 MB with the flag on the command line, in `NODE_OPTIONS`, together with `--max-semi-space-size=64`, and with `--max-heap-size`, and a worker that fills its heap stops at about 347 MB used. `pool.spec.ts` starts Node with these flags and reads the heap limit inside a pool worker. The measurement script's probe worker clears them too.
- **`runJob` is the worker's job function** (`src/lib/server/render/run-job.ts`). The worker calls it for each message, and the measurement script calls it on the main thread, so both measure the same code.
- **`scripts/worker-job-cost.ts` stays in the repository** to measure again after a change of the limits, the pool or Node. It runs only by hand: `node scripts/worker-job-cost.ts`, alone on the machine. `--only` chooses the variants (`main`, `pool`, `probe`, and `probe:<old>:<young>` with limits in MB, either empty for V8's default), `--size`, `--runs` and `--warmup` the note and the counts, and `--profile` adds the CPU profiles.

## Consequences

- A page through the pool costs about 1.25 times the same page in a process with a heap of 2 GB, and about the same as in a process with the worker's limit. `render-cost.spec.ts` measures in one process, so it does not see this cost.
- The guarantees of [decision 0135](0135-notes-render-in-a-worker-with-a-time-limit.md) and decision 0138 are unchanged: the time limit per job, the memory limit of each worker, and one slow note holds one worker.
- A worker's first two or three jobs after it starts cost up to 1.5 times more, while V8 compiles the parser. A worker that was stopped at its time limit starts cold again.
- With a different Node or V8, the factor between the limits and the time can change. The script measures it again.
- A deployment can set any heap size for the server process. The workers keep 384 MB and 32 MB each, so the deployment's memory limit must leave room for the main heap it sets and for both workers ([hosted service](../operations/hosted-service.md)).
- The fix relies on V8 reading its heap size flags only when it creates an isolate. Node's documentation warns that a flag changed after start can behave in unexpected ways, so `pool.spec.ts` checks the limits again with each Node update.

## Alternatives considered

- **An old-generation limit of 2048 MB.** It removes the gap, but each worker could then hold 2 GB, and two of them are over the deployment's memory limit. A note that is dense in memory would take the server's memory instead of stopping its worker.
- **The V8 flag `--heap-growing-percent`.** Not adopted: the limits stay as they are. At 200 the targets job took 232 ms in the worker against 220 to 225 ms in the main thread, so the gap fell from about 60 ms to 7 to 12 ms. At 300 it took 233 ms against 216 to 219 ms, with the same limits. The worker's heap for the same note then grew to 230 to 265 MB, against 130 to 180 MB. V8 flags apply to the whole process, so the flag also lets the main process's heap grow more between collections, under the container's memory limit, and Node cannot set it for the workers alone. It is also an internal V8 flag with no stability promise. Its memory cost on the hosted service is not measured.
- **A worker `execArgv` without heap flags.** Node does not take V8 options in a worker's `execArgv` (its documentation says so), and the flags stay set for the process. A pool worker with `execArgv: []` still got 1048 MB under `--max-old-space-size=1000`.
- **Giving the server its heap size another way, from `scripts/start.ts`.** V8 takes a heap size only from its flags or from the limits of a new isolate, and Node gives its main thread no such limits. Without the flag the main process would get V8's default heap, which can be larger than the container's memory limit. It would also leave out an install that starts `build/index.js` itself.
- **Leaving the heap size out of the deployment.** It has the same cost for the main process.
- **Watching each worker's heap from the main thread** instead of a hard limit. A worker can allocate hundreds of MB between two checks, so the bound would be weaker than the one V8 enforces.
- **Fewer, larger jobs per worker for the JIT.** The warm-up costs only the first pages of a worker, and the pool already keeps its workers alive.

## Related

- [Decision 0139: a note page parses its note once](0139-a-note-page-parses-its-note-once.md)
- [Decision 0138: notes are parsed in a worker too](0138-notes-are-parsed-in-a-worker-too.md)
- [Decision 0135: notes render in a worker, with a time limit](0135-notes-render-in-a-worker-with-a-time-limit.md)
- [Architecture overview](../architecture/overview.md)
