# DeployDoctor AI · Phase 2.5 handoff

Updated: December 9, 2026

## Current state

Phase 1 and Phase 2 are present in this workspace. Phase 2.5 implementation and isolated local verification are complete. Owner-approved live GitHub remediation and real CI validation remain release gates. Do not initialize a new project, reset the repository, overwrite untracked files, or run real GitHub writes/deployments.

The worktree is intentionally dirty. The project source is staged as added files, multiple existing files have unstaged changes, and Phase 2/2.5 additions are untracked. In particular, preserve `apps/api/src/execution.ts`, `investigation.ts`, `logs.ts`, `patch.ts`, `remediation.ts`, `source-input.ts`, the two Phase 2 reports, scenario fixtures, screenshots, and all user database files. Do not inspect or print `.env` values.

## Completed this takeover

- Read `AGENTS.md`, `README.md`, `IMPLEMENTATION_PLAN.md`, `PROJECT_AUDIT.md`, `STATUS.md`, `PHASE_1_RESULTS.md`, and `PHASE_2_RESULTS.md`.
- Checked Git status and reviewed the three interrupted files plus API/frontend integration points.
- Baseline `npm.cmd run typecheck`: passed for API and web.
- Baseline `npm.cmd test`: passed all 33 API tests.
- Confirmed the API already imported source bundle, patch download, PR remediation, decline and CI monitoring routes.
- No source file, environment value, database record, or remote repository was changed in this audit.
- Added focused Stage A tests for source provenance, preserving logs, invalid paths, secret/size rejection, commit-pinned deterministic diffs, stale hashes, unsupported citations, overlapping edits and oversized patches.
- Changed `patch.ts` and `app.ts` so expected patch blocks have explicit `patchBlocked` reasons and unexpected patch errors propagate.
- Added focused test-only remediation and CI providers. Fixed the issue approval ticket omission, strict revision-bound recovery and unknown CI statuses incorrectly labeled as running.
- Added a browser approval center with source upload, patch download/preview, separate issue/PR consent, additional workflow consent, PR progress/link and bounded cancellable CI polling.
- Added a browser journey that confirms the signed issue ticket, isolated PR actions and exact-SHA CI status using test-only writers.
- Docker availability was checked and is unavailable. A final source-backed model run completed both supplied scenarios; the Docker result is explicitly limited to the synthetic fixture.
- The final inconclusive-error regression found that Doctor/Atlas model text could be copied into an incident's final error, making unsupported statements look conclusive. The final error now uses deterministic status text while retaining agent details in the timeline.
- Scout's uploaded-source root directory tool now defaults an omitted path to `''`; non-root paths remain strictly validated.
- No source file, environment value, user database, demo repository, real GitHub resource or deployment was changed.

## Interrupted implementation audit

### `apps/api/src/source-input.ts`

- Defines path and text schemas, UTF-8/control/secret checks, 8-file/64-KiB/500-line limits, SHA-256 provenance, and upload-only source attachment.
- Source files are explicitly labeled `Uploaded source` and bound to the incident ID; `belongsToIncident` distinguishes these from SHA-pinned `Hosted GitHub` evidence.
- The incident create API accepts a source bundle alongside an uploaded log, and `PUT /api/incidents/:id/sources` replaces the bundle.
- `attachSources` rejects run-backed or repository-backed incidents. The UI now explains this and uses commit-pinned GitHub evidence for selected runs.
- The source bundle control enforces file-count and size bounds client-side; the API independently validates paths, text, provenance and limits.

### `apps/api/src/patch.ts`

- `buildPatch` requires a reviewed, supported, source-bounded fix; exact full-file hash/provenance; clean content; allowed paths; cited source spans; and bounded edits/diff size.
- It constructs a deterministic whole-file unified diff, patch hash, branch name, issue body and required-check metadata. Workflow changes are gated by repository and script allowlists.
- `patchResult` exposes expected `Problem` reasons; `tryPatch` still returns a nullable patch for existing internal callers but does not hide unexpected errors.
- `patch.test.ts` exercises generation, diff exactness, overlapping edits, source hashes, path policy, size limits and the authenticated source-plus-log upload route.

### `apps/api/src/remediation.ts`

- Uses `GITHUB_REMEDIATION_TOKEN` for branch/commit/PR writes and `GITHUB_READ_TOKEN` for read-only validation. It checks repository/path/workflow allowlists, approver identity, source SHA, default branch, file hashes, commit contents, and matching PR details.
- Persisted stages (`approved` through `opened`) support reconciliation after ambiguous branch, commit or PR delivery. Recovery requires a fresh revision-bound ticket. Remote behavior was tested only with injected writers.
- `validateCI` filters checks by remediation commit SHA and produces the six required states. The UI performs at most 12 automatic checks per session and aborts in-flight polling on pause/unmount.
- `remediation.test.ts` covers allowlists, authorization, workflow restrictions, duplicate prevention, stale tickets, partial recovery, exact-commit states, missing/failed checks, cancellation and rate-limit backoff.

## Architecture and constraints

- Four agents only: Atlas, Scout, Doctor and Guardian. The in-process API orchestrator owns GitHub tool execution and persistence.
- MongoDB and SQLite store serialized incident payloads with revision CAS. Avoid schema migrations unless tests prove they are needed; never delete existing records.
- `apps/api/src/app.ts` authenticates and ownership-checks all incident routes before dispatch. The shared frontend type now includes patch, approval, remediation and CI payloads.
- GitHub write operations must remain behind separate, explicit issue/PR authorization. Workflow PRs require their own explicit approval plus repository enablement. Never merge, force-push, or write the default branch.
- The existing demo source is not to be modified. Do not run repository-supplied scripts. `docker --version` reported that Docker was not recognized; no build was attempted.

## Files changed during this takeover

- `apps/api/src/patch.ts`, `apps/api/src/app.ts` — explicit patch-block reasons and response field.
- `apps/api/src/remediation.ts` — actor/revision binding, persisted post-save revision, and unknown CI status classification.
- `apps/api/src/agents.ts`, `apps/api/src/github.ts` — deterministic inconclusive errors and root-directory defaults for uploaded-source Scout listings; retained strict evidence validation.
- `apps/api/test/patch.test.ts`, `apps/api/test/remediation.test.ts` — patch, provenance, authorization, recovery and CI regressions.
- `apps/api/test/adaptive.test.ts`, `apps/api/test/api.test.ts` — prevent model-generated stop/evidence text from becoming final findings and verify the uploaded-source root path default.
- `apps/api/test/live-scenarios.mjs` — structured, redacted reporting of scenario origin, diagnosis, citations and Guardian review.
- `apps/web/src/Incident.tsx`, `apps/web/src/client.ts`, `apps/web/src/app.css` — source upload, approval center, patch preview/download, progress, PR link and bounded CI polling.
- `tests/browser.mjs`, `tests/remediation-browser.mjs`, `package.json` — source-upload and approval browser checks; expanded `test:browser` command.
- `README.md`, `STATUS.md`, `PHASE_2_5_RESULTS.md`, `COPILOT_HANDOFF.md` — configuration, actual checks, results, limitations and handoff.

## Tests run and actual results

- `npm.cmd run typecheck` — passed for API and web.
- `npm.cmd run build` — passed API compilation and Vite production build.
- `npm.cmd test` — 52 passed, 0 failed.
- `npm.cmd run test:browser` — all three journeys passed, including signed issue approval, patch download, test-only PR, and exact-commit CI.
- `npm.cmd run test:mongo` — isolated ephemeral MongoDB persistence/reconnect check passed; no production DB was used.
- Focused Stage A: 8 passed. Focused remediation/CI: 10 passed.
- Final `apps/api/test/live-scenarios.mjs` run: application assertion fixture reached `reviewed`, low risk, Guardian supported, 3 verified citations; diagnosis was `settings.json` retryLimit 2 versus `settings.test.mjs` expectation 3. The synthetic Docker COPY fixture reached `reviewed`, low risk, Guardian supported, 2 verified citations; its supplied Dockerfile copies `dist/app.txt` while the fixture source is `build/app.txt`. No fixture files were changed. Docker was unavailable, so no Docker execution occurred.
- Docker availability check — unavailable (`docker` command not recognized).
- No live GitHub write, CI validation, deployment or production MongoDB connection test was performed.

## Remaining work

1. **Implementation stages A–E and G:** implemented and locally/regression/browser tested as summarized above.
2. **Stage F:** the final fixture-backed model run supported both scenarios. Application and synthetic Docker findings must not be presented as reproductions of real deployment/build environments. Docker is unavailable on this host.
3. **Manual release acceptance:** the repository owner must approve a disposable test target, configure separate least-privilege credentials and allowlists, then verify a real isolated PR and exact-commit CI. Do not execute this without explicit owner approval.
4. **Remaining validation:** production MongoDB connectivity and live CI acceptance remain unverified. No code change should claim those as passed.
5. `STATUS.md` and `PHASE_2_5_RESULTS.md` have been updated with actual results and manual acceptance steps.

## Exact next step

Stop implementation here. Hand the workspace to the owner for manual review of `PHASE_2_5_RESULTS.md`. The next external action, if approved, is the documented live GitHub remediation acceptance; no real branch, commit, PR, issue, CI run or deployment is authorized by this handoff.
