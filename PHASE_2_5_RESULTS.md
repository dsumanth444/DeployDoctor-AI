# DeployDoctor AI · Phase 2.5 results

**Implementation and local verification completed December 9, 2026.** The supervised remediation flow is implemented and tested with isolated stores and test-only GitHub providers. Live GitHub writes and deployment were not performed. Owner acceptance against a real repository remains a manual release gate.

## What changed

- **Source uploads and patches:** Upload-only investigations can retain clean, bounded source bundles alongside uploaded logs. Uploaded evidence remains bound to its incident and is distinct from commit-pinned GitHub evidence. Patch generation requires a supported Guardian review, exact cited ranges, complete hash-verified source, safe paths and non-overlapping edits. Diffs and patch hashes are deterministic and bounded. Unsupported or incomplete proposals remain blocked.
- **Visible patch diagnostics:** Expected validation blocks are returned as `patchBlocked` for reviewed incidents. Unexpected patch-generation failures propagate instead of being silently converted into a missing patch.
- **Approval center:** The incident UI previews and downloads the exact patch and shows repository, target branch, source commit, patch hash, evidence IDs/ranges, Guardian risk and required checks. Issue and pull-request actions have separate confirmation dialogs. The outbound issue/PR content is shown before approval. Workflow-file changes require an additional explicit checkbox and backend allowlisting.
- **Controlled remediation:** The backend checks the dedicated remediation credential, repository and path allowlists, user authorization, exact approval ticket, source commit, target branch and source blob content. It creates only an isolated branch, verifies the commit, opens a PR and persists its identifiers. It does not merge or force-push.
- **Approval revision binding and recovery:** A remediation approval is checked against the exact incident revision, actor, repository, source SHA and patch hash. Persisted approval revisions track each compare-and-set save. A resumed partial operation requires a fresh approval. Tests cover ambiguous branch, commit and PR delivery without issuing a real remote request.
- **CI validation:** Validation reads PR and check data only. It accepts checks only for the exact remediation commit and reports `Awaiting CI`, `CI running`, `CI passed`, `CI failed`, `Checks missing` or `Validation unavailable`. Unknown provider statuses are not misreported as running. Provider backoff and cancellation are covered.
- **Frontend:** Added bounded source upload, exact patch preview/download, the human approval center, remediation progress, PR link, CI status, bounded cancellable polling, and disabled/error states using the existing components.
- **Existing behavior:** No changes were made to Doctor's quotation validation, GitHub credentials, MongoDB configuration, demo repository, or the four-agent set. The incident-history badge already had non-wrapping layout rules; no separate redesign was needed.

## Root causes found

1. `tryPatch` caught every exception and returned `null`, so the API/UI could not explain why a patch was unavailable and unexpected defects were hidden. Expected `Problem` validation failures now have explicit reasons; unexpected errors propagate.
2. The issue-approval UI did not send the signed issue ticket that the backend requires when a patch is eligible. The browser test now approves a patch-eligible issue using the current ticket.
3. Partial remediation records stored a revision but did not check it on resume. Since store saves increment the incident revision, the stored binding also needed to advance with each persisted remediation stage. The backend now checks the actor and exact current revision, persists the next revision, and requires a freshly issued human approval after a partial failure.
4. Unknown GitHub check statuses previously fell through to `CI running`. They now produce `Validation unavailable`; CI is only passed when every configured check is complete and successful on the exact remediation commit.
5. Uploaded-source Scout calls could fail when Gemini omitted the `path` argument for a root directory listing, even though an empty path already represents the root. The path now defaults to the root, while non-empty paths remain subject to the same strict path validation.
6. On inconclusive runs, final incident errors included Doctor/Atlas-generated evidence requests and stop rationales. Those unverified model statements could read like confirmed findings. Final errors now use deterministic status text; detailed requests and responses remain in the timeline, and unsupported diagnoses remain rejected.

## Actual verification

| Command | Result |
| --- | --- |
| `npm.cmd run typecheck` | Passed for API and web workspaces. |
| `npm.cmd run build` | Passed API compilation and Vite production build. |
| `npm.cmd test` | **52 passed, 0 failed.** Includes Phase 1/2 coverage plus the Stage A, remediation, and inconclusive-error regressions. |
| `npm.cmd run test:browser` | Passed all three browser journeys: existing dashboard, investigation review, and remediation approval/CI. The last uses a test-only GitHub provider and in-memory SQLite. |
| `npm.cmd run test:mongo` | Passed isolated MongoDB indexing, account, incident, revision-conflict and reconnect-persistence checks using an ephemeral MongoDB server. Production MongoDB settings/data were not accessed. |
| Focused patch tests | **8 passed, 0 failed.** |
| Focused remediation/CI tests | **10 passed, 0 failed.** |
| `docker --version` | Unavailable: PowerShell reported that `docker` is not recognized. No container or Docker build was attempted. |

The browser PR journey verified a generated diff download, the exact approval preview, explicit consent, fake isolated branch/commit/PR operations, and a passing CI result for the fake remediation SHA. Those writes existed only in the injected test provider. The issue-browser journey likewise used the test-only issue writer.

## Real failure scenarios

- The previously verified real demo workflow remains run `48011969451`, pinned to commit `30f3f2038a8be3b9feb84940b23b9bf89826334f`. Its supported root cause is that the workflow invokes `npm run build` while `package.json` defines `build:web`. No correction was pushed or tested by real CI during Phase 2.5.
- A final source-backed model run reviewed the application assertion at low risk (incident `eb3631bd-7272-4a43-8911-1340e9b8d765`). Doctor cited the **Local execution** log and `settings.json`/`settings.test.mjs`; Guardian supported the finding that the test expects `retryLimit` 3 while the configuration sets it to 2. The proposed correction changes the setting to 3. This is a fixture-backed diagnosis, not a change to the fixture or demo repository.
- A final source-backed model run reviewed the Docker COPY scenario at low risk (incident `6d4006f2-deb5-4d79-b651-07b8b7c153ec`). Doctor cited the **Synthetic fixture** log and `Dockerfile`; Guardian supported that the Dockerfile copies `dist/app.txt` while the provided build-context source is `build/app.txt`. This result is explicitly about the synthetic fixture; Docker was unavailable and no real Docker build or execution was performed.
- Both final scenario runs completed Atlas, Scout, Doctor and Guardian with three evidence items, with 3 and 2 verified citations respectively. No claim is made that either fixture reproduces an actual deployed application or Docker environment.
- No remote issue, branch, commit, pull request, CI check, deployment or repository edit was created. No live MongoDB data was modified.

## Manual GitHub remediation acceptance

Perform this only after the repository owner approves the test and configures a dedicated, least-privilege remediation credential. Do not reuse the read or issue token.

1. Configure the backend allowlists and required CI checks for the owner-approved test repository. Keep workflow-file enablement empty unless the owner explicitly approves testing that separate sensitive path.
2. Use a disposable failed run whose source commit and default target branch are current. Confirm the incident shows the selected repository, source SHA, target branch, exact evidence-backed patch and Guardian risk.
3. Verify that unrelated repositories, disallowed paths, a moved target branch, stale approval, missing required CI checks and unauthorized users are blocked.
4. As an authorized incident owner, download and inspect the patch. Separately approve the PR action in the UI after reviewing the diff, outbound title/body and branch/commit details. Do not approve a workflow edit unless separately enabled and confirmed.
5. Confirm the PR is isolated and unmerged. Verify its head SHA matches the persisted remediation commit and that each required check is reported for that exact SHA. A PR existing is not a successful fix; require `CI passed`.
6. If delivery is interrupted, inspect the persisted remediation stage and require a fresh approval before resuming. Never manually bypass the server's checks or merge automatically.

## Remaining release gates

- Owner-approved live GitHub remediation and real CI validation are still required. They were explicitly not performed in this phase.
- Docker availability is a host blocker. Re-check Docker before any local reproduction; keep the synthetic fixture labeled as synthetic.
- The source-backed fixture scenarios completed in the final live model run, but their findings are not a substitute for reproducing the application assertion in its actual environment or running a real Docker build. Docker remains unavailable on this host.
- No production MongoDB connection test was run; the passing MongoDB test uses an ephemeral isolated server.

Changed files and continuation details are recorded in [COPILOT_HANDOFF.md](COPILOT_HANDOFF.md). Current milestone status is in [STATUS.md](STATUS.md).
