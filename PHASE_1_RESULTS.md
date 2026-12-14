# DeployDoctor AI · Phase 1 results

December 9, 2026 · Evidence integrity, provider recovery, cancellation and resume

**Two fresh investigations completed all four agents against the real failed GitHub run.** Both produced a supported, low-risk proposal to change the workflow command to `npm run build:web`. The proposal still requires a CI test. All 24 automated API tests, both browser journeys, both production builds, both workspace type checks and the local MongoDB integration check passed.

## Live evidence

The acceptance harness loaded the backend environment, fetched the latest failed run, and asked for the cause and smallest supported change. It supplied no expected command or diagnosis to the agents. Demo-specific expectations run as assertions after Guardian finishes. Both investigations used the official Gemini SDK, real GitHub reads and an isolated in-memory SQLite incident store. Their IDs identify verification runs and are unavailable in the operator's MongoDB history.

| Investigation | Observed outcome |
| --- | --- |
| `4aef4037-5330-4802-8709-1b636a0624a8` | Atlas returned three steps. Scout recovered from a Gemini HTTP 504. Guardian returned `supported`, risk `low`. Verified ranges were workflow 16–17, manifest 5–7 and log 126–130. |
| `4c1d4e64-52f7-432d-b4d3-75d1d9fe9601` | Final compiled backend. Atlas returned four steps. Scout made three model selections, called `list_jobs` and `read_job_log`, and had the pinned workflow, manifest and build script available. Doctor returned verified ranges. Guardian recovered from a Gemini HTTP 504 on the primary model and returned `supported`, risk `low`. |

The failed run is [48011969451](https://github.com/dsumanth444/deploydoctor-demo/actions/runs/48011969451) in `dsumanth444/deploydoctor-demo`. Both runs used commit `30f3f2038a8be3b9feb84940b23b9bf89826334f`.

| Final evidence | Finding |
| --- | --- |
| [Workflow lines 16–17](https://github.com/dsumanth444/deploydoctor-demo/blob/30f3f2038a8be3b9feb84940b23b9bf89826334f/.github/workflows/build.yml#L16-L17) | The Build web bundle step runs `npm run build`. |
| [Manifest lines 5–7](https://github.com/dsumanth444/deploydoctor-demo/blob/30f3f2038a8be3b9feb84940b23b9bf89826334f/package.json#L5-L7) | The scripts object defines `build:web` and has no `build` entry. |
| Authenticated job log, line 126 | npm reported `Missing script: "build"`. The backend verified the selected line against its retained excerpt. |

Doctor proposed preserving the step name and replacing its command with `run: npm run build:web`. Both investigations ended at review. The harness removed the GitHub issue credential from its client configuration.

## Provider checks

- The primary was the operator-configured `gemini-2.5-flash`. It generated plans, selected tools using native function calling, diagnosed the failure and returned a Guardian review.
- The provider listed `gemini-2.5-flash-lite` as a generation model, but this account's structured-generation and tool probes returned model-not-found diagnostics. It was excluded from the fallback configuration.
- Hosted `gemini-3.6-flash` returned the requested structured JSON and a genuine `read_upload` function call on synthetic input. It is the default fallback. Earlier operator observations record a 503 on this model. Availability can vary.
- The live investigations exercised same-model recovery. A deterministic regression forced a 503-driven switch and inspected the actual request contents sent to each injected provider session. Hosted capability checks and injected failover tests are separate results.

## Implementation

| Area | Changes and protections |
| --- | --- |
| Evidence and repair | The starting checkout already supported range-only proposals. Doctor now receives individually numbered retained lines. The backend checks incident membership, bound evidence metadata, source path, pinned commit URL, run/job provenance, integer bounds, redaction and the proposed edit span. New tool evidence records the incident and run attempt. Legacy records use their incident container and original URLs. Citation repair gets one correction. The backend no longer substitutes a missing-script log citation the model did not select. |
| Diagnosis and review | The server derives the exact excerpt for display and export. Doctor can propose a replacement for a verified source span. Guardian reviews the causal explanation and replacement independently. The dashboard and report label a supported proposal as untested and identify a recommendation without support as a hypothesis. Publication revalidates the finding and its fix span. |
| Scout | Deterministic workflow and related source preloads count against the read budget. Gemini can keep choosing tools after the minimum evidence types arrive. If it stops early with evidence missing, the runner can request another tool choice within the remaining turns and calls. An attached fallback log can supply the failure excerpt. Repeated identical reads reuse the retained evidence ID. |
| Recovery | Up to three generation attempts per operation, 20 physical model requests per execution attempt, eight Scout turns, eight tool calls including preloads, and a 180-second attempt deadline. Gemini requests have a 25-second timeout. Retryable errors include 429, 500, 502, 503, 504, timeouts, invalid structured output and unavailable models. Backoff includes exponential delay and jitter. Ordinary invalid requests and authentication failures terminate immediately. A model switch rebuilds Scout context from its initial request and plain tool observations. Timeline events record sanitized failures, the next model and successful recovery. |
| Resume and cancellation | Server-owned checkpoints distinguish collection, diagnosis and review. Resume retains evidence and can run Doctor or Guardian alone. Stored attempts separate the timeline and measured durations. Cancellation signals propagate to Gemini and GitHub, stop further dispatch, and discard late responses. Serialized worker snapshots and store revision checks protect concurrent saves. Existing account limits, issue reservation, revision, owner, role, repository and explicit consent checks still apply. |
| Redaction and export | Edited plans, observations, timeline previews, findings and exports use backend redaction. Sensitive source spans and replacement text are excluded. GitHub-bound prose containing mentions is fenced. Variable-length fences preserve literal backticks, scoped npm packages, mentions, original code and replacement code. |

## Verification record

| Command or check | Result |
| --- | --- |
| `npm.cmd run typecheck` | API and web TypeScript checks passed. |
| `npm.cmd run build` | API compilation and Vite production build passed. |
| `npm.cmd test` | 24 passed, zero failed or skipped. Includes the 16 baseline tests and eight new regressions. The first sandboxed launch stopped at Windows `spawn EPERM` before test execution. The permitted child-process run completed. |
| `npm.cmd run test:browser` | Both production-frontend journeys passed on loopback. The review journey exercised cancellation, resume, attempt filtering, source links, diff preview and explicit issue approval using a test-only GitHub provider. |
| `npm.cmd run test:mongo` | Isolated MongoDB indexing, account storage, revision conflict and reconnect persistence passed. |
| `node test/live-investigation.mjs` from `apps/api` | Both hosted four-agent runs passed the demo-specific post-run assertions. |
| Local storage and services | Read-only SQLite `PRAGMA quick_check` returned `ok` and both application tables existed. The running API health endpoint on port 4000 and frontend on port 5173 each returned HTTP 200. The API reported MongoDB storage. |
| Git secret exclusion | `git check-ignore apps/api/.env` identified the file. `git ls-files -- apps/api/.env` returned no entry. The existing credential file was preserved. |

New regression coverage includes foreign-incident evidence, stale commits, bad run attempts, unknown IDs and invalid ranges, export fidelity and secret masking, signed transcript isolation, all requested transient HTTP statuses, auth and invalid-request limits, deadline-related errors, invalid structured responses, cancellation during tool selection, duplicate execution, and Doctor/Guardian resume. Existing tests exercise bounded citation repair, missing evidence, irrelevant citations, cross-account access, unauthorized writes, duplicate approval and ambiguous write delivery.

## Files changed in this phase

- `apps/api/src/agents.ts`, `domain.ts`, `github.ts`, `app.ts`, `config.ts`, and new `execution.ts` implement investigation, evidence, provider and recovery changes.
- `apps/web/src/Incident.tsx` adds cancel/resume controls, attempt selection, attempt-specific timing, and finding labels.
- `apps/api/test/providers.fixture.ts`, new `apps/api/test/recovery.test.ts`, new `apps/api/test/live-investigation.mjs` and `tests/review-browser.mjs` provide fixture, live and browser verification.
- `apps/api/.env.example`, `render.yaml` and `README.md` document model selection and the execution contract.
- `STATUS.md`, this report and the two images in `docs/phase-1/` record the results. The images show the isolated browser fixture. The live result is documented above.

[Execution timeline screenshot](docs/phase-1/timeline.png) · [Reviewed proposal screenshot](docs/phase-1/findings.png)

## Remaining verification boundaries

The demonstrated workflow has no outstanding Phase 1 blocker. The proposed CI change still needs its own approved test. Actual GitHub issue publication, a repository push and external deployment were outside this verification. Approval and duplicate delivery were tested with injected GitHub writes. The worker assumes one API process, and the hosted provider can still exhaust all bounded retries. The new run used isolated storage; the earlier operator-verified MongoDB incident remains a separate historical result.
