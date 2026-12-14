# DeployDoctor AI · Phase 2 results

**December 9, 2026.** DeployDoctor completed a hosted four-agent investigation of the npm demo and made genuine Gemini-driven plan revisions on two additional log investigations. The npm case reached a supported review. Both log-only cases stopped inconclusive. All automated writes used test providers.

## Live acceptance

| Input and origin | Observed execution | Outcome |
| --- | --- | --- |
| [GitHub Actions run 48011969451](https://github.com/dsumanth444/deploydoctor-demo/actions/runs/48011969451), commit `30f3f2038a8be3b9feb84940b23b9bf89826334f` | Incident `e1423a7d-6ac1-454c-a0c6-9e76c08776ad`. Atlas planned three objectives. Scout used pinned source reads, native Gemini selection, GitHub job metadata and an authenticated log download. Doctor cited the workflow, manifest and log. Guardian independently reviewed the proposed workflow edit. | **Supported, low risk.** The workflow invokes `npm run build`, the manifest provides `build:web`, and npm reports the missing script. Proposed command: `npm run build:web`. This change still needs a CI test. |
| Application assertion, actual local Node test output | Incident `ed289094-52ca-411f-856c-138b15caf30c`. The test required three retries and observed two. Scout encountered an unavailable repository read. Hosted Atlas used the gap and remaining tools to choose **stop**. | **Inconclusive.** One revision, one uploaded evidence item, two tool invocations including the rejected read, zero verified citations. No supported change. |
| Missing Docker COPY input, explicitly synthetic log | Incident `03a1c221-448d-4e31-a565-37f03845dc0b`. Hosted Atlas first chose **diagnose** using retained evidence. Doctor requested the preceding build-stage evidence. Atlas then chose **stop**. | **Inconclusive.** Two revisions, one uploaded evidence item, two tool invocations, zero verified citations. Docker was unavailable on this machine. |

All three investigations used isolated in-memory SQLite with issue-write credentials removed. These IDs belong to verification runs.

The accepted npm investigation recorded **19.228 seconds active**, five tool calls, five evidence items, three verified citations, zero provider retries, zero switches, zero replans and 31,507 provider-reported tokens. Recorded outer action time was 1.352 s for Atlas, 6.590 s for Scout, 8.795 s for Doctor and 2.479 s for Guardian. The exact citations were [workflow lines 16–17](https://github.com/dsumanth444/deploydoctor-demo/blob/30f3f2038a8be3b9feb84940b23b9bf89826334f/.github/workflows/build.yml#L16-L17), [manifest lines 5–7](https://github.com/dsumanth444/deploydoctor-demo/blob/30f3f2038a8be3b9feb84940b23b9bf89826334f/package.json#L5-L7) and authenticated log line 126.

An earlier Phase 2 run, `a542aa39-b12c-4935-8af2-d1bedbd5db82`, found the same mismatch but proposed renaming the existing package script. Guardian initially accepted it. That exposed a compatibility risk. The backend now checks whole retained package manifests for invalid replacement JSON and removed script names. A regression covers this case. The subsequent hosted run proposed the narrower workflow edit.

## Implementation and architecture

- **Adaptive investigation.** Atlas receives observed failures, previous plans, retained excerpts, review feedback and the remaining budget. Its structured decision selects another Scout collection, Doctor reconsideration or an explicit stop. Doctor can request evidence without supplying a speculative diagnosis. The server records numbered revisions, reasons, objectives, execution stages and evidence IDs for agent-attested objective completion. A semantic completion remains attributed to the agent that assessed it.
- **Bounds and recovery.** `MAX_REPLANS` defaults to two per execution attempt and accepts zero through three. Revisions share the existing limits of eight Scout turns, eight tool calls including preloads, 20 physical model requests and a three-minute deadline. Cancellation interrupts the current worker. A late reply cannot start another stage. Resume uses retained evidence and checkpoints. A terminal lack of evidence produces an inconclusive result.
- **Execution ledger.** The existing revision-checked incident payload stores action events, individual provider requests, plan stages and attempt intervals in both stores. The authenticated detail API exposes `ledger`, `revisions`, `metrics` and `graph`. Ledger rows include attempt and step identifiers, timestamps, duration, status, sanitized summary, evidence links, model information and failure or retry reasons when applicable. Undispatched work has no start time. Legacy incidents remain readable without rewriting the database.
- **Guardian.** Hosted review uses a structured contract for cause support, alternatives, exact replacement span, scope, risks, evidence sufficiency and next action. Server-side checks can reject a low-risk model verdict. A supported recommendation still goes through ownership, role, consent, revision, repository and evidence checks before publication.
- **Log analysis.** The collector normalizes ANSI controls and line endings, masks recognized secrets, classifies errors and warnings, tracks recognizable step headers, groups repeated messages and flags likely downstream failures. Large inputs retain a contiguous bounded excerpt around a candidate error, preserving source line numbers. The indicators are observations for Doctor. Their presence cannot establish causation.
- **Evidence graph.** Recorded run/job ownership, commit-pinned files, exact cited ranges, proposed replacements, hypotheses and reviews produce the nodes and edges. Solid edges show recorded relationships. Dashed edges show interpretations. Selecting a citation opens the viewer with highlighted lines. Selecting a proposed edit opens the source comparison. The graph supports zoom, pointer panning, keyboard panning, reset and tab navigation.
- **Metrics.** Elapsed time spans the recorded attempts. Active time sums their intervals. Agent durations exclude nested model rows to prevent double counting. Tool invocations include failed calls. Evidence and verified-citation counts describe the retained incident. Retries, model changes and plan revisions are counted from recorded events. Token totals include only reported usage.
- **Demo inputs.** The original npm repository remains available. Isolated Docker and application-test fixtures include reproduction instructions. Uploads support an operator-declared local or synthetic origin. Provenance is visible in the evidence viewer and downloadable report. [Scenario instructions](demo/scenarios/README.md)

## Verification and security

| Check | Result |
| --- | --- |
| `npm.cmd run typecheck` | Both TypeScript workspaces passed. |
| `npm.cmd run build` | API compilation and Vite production build passed. |
| `npm.cmd test` | **33 passed**, zero failed or skipped, including all 24 Phase 1 tests. |
| `npm.cmd run test:browser` | Both loopback journeys passed. The review journey exercised cancellation, resume, a Guardian-triggered revision, graph selection, keyboard and pointer panning, reset, highlighted source, diff navigation and explicit test-only approval. |
| `npm.cmd run test:mongo` | Isolated MongoDB reconnect preserved revisions and ledger rows. Revision conflict and account checks passed. |
| Existing local SQLite | Read-only `PRAGMA quick_check` returned `ok`. Automated investigation writes used isolated stores. |
| `node test/live-investigation.mjs` and `node test/live-scenarios.mjs` from `apps/api` | Hosted acceptance and the two additional hosted model investigations produced the outcomes above. |
| Local reproduction | `npm.cmd run build` in the original fixture failed with the expected missing script. `node --test --test-isolation=none settings.test.mjs` in the app fixture failed with `2 !== 3`. Docker, Podman and BuildKit CLIs were unavailable. |

The API regressions cover Guardian feedback leading to a real additional tool invocation against a fixture, contradictory evidence, bounded exhaustion, cancellation during replanning, SQLite ledger persistence, legacy records, large logs, graph provenance, metric arithmetic and overly broad replacements. An injection regression placed untrusted instructions in log and source content and supplied a model-selected write action. The tool boundary rejected it. This tests dispatch enforcement; model resistance to arbitrary prompt injection remains probabilistic.

The approval test rejected an investigator, a high-risk review, a contradictory assessment, a stale source SHA and missing consent. It compared the exact preview to the serialized Octokit issue request at an intercepted transport, verified redaction and rejected duplicate publication. Existing tests covered ambiguous delivery, recovery and cross-owner access. Git ignored the backend credential file and the index contained no entry for it. This phase performed no external issue creation, repository modification, push or deployment.

## Screenshots

Both screenshots show the built dashboard connected to the isolated browser-test API. The displayed incident is a fixture.

- [Evidence graph with selected citation and highlighted source](docs/phase-2/evidence-graph.png)
- [Timeline with an actual executed plan revision in the fixture journey](docs/phase-2/replanning-timeline.png)

## Files changed

| Area | Files |
| --- | --- |
| API | `apps/api/src/agents.ts`, `app.ts`, `config.ts`, `domain.ts`, `execution.ts`, `github.ts`, new `investigation.ts` and `logs.ts`, and `apps/api/.env.example` |
| Dashboard | `apps/web/src/Incident.tsx`, new `EvidenceGraph.tsx`, `app.css`, `client.ts` and `widgets.tsx` |
| Verification | `apps/api/test/adaptive.test.ts`, `providers.fixture.ts`, `sdk.test.ts`, `real-mongo.ts`, `live-investigation.mjs`, new `live-scenarios.mjs` and `tests/review-browser.mjs` |
| Fixtures and documentation | `demo/scenarios/`, `docs/phase-2/`, `README.md`, `STATUS.md` and this report |

## Remaining limitations and deferred work

- A real Docker engine run remains unverified. The checked-in Dockerfile and build context reproduce a missing input when an engine is available. The additional cases have no hosted CI run or pinned source in their upload-only investigations.
- Log triage processes the existing bounded download and retains one contiguous excerpt. A separate failure outside that excerpt can require another upload. Root-error and symptom classification is heuristic.
- Pre-upgrade incidents lack historical model usage, retry metadata and complete attempt intervals. The API can display only what was recorded. When a legacy incident resumes, detailed telemetry starts with the upgraded execution.
- Guardian support is a review outcome. No proposed patch was applied or tested in CI. Real issue publication and external deployment were outside this phase. The optional Kubernetes scenario was deferred.

