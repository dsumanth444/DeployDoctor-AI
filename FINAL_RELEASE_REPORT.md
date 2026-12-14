# DeployDoctor AI release assessment

## Final production release status · December 15, 2026

### Publication

- Main repository: https://github.com/dsumanth444/DeployDoctor-AI
- Published commit: `5ac40aa` on `main`
- Private environment files, local databases and credentials are excluded from the repository.

### Verified locally and remotely

- The operator confirmed credential revocation and replacement.
- MongoDB connectivity, Gemini hosted execution and GitHub read access were verified.
- Hosted read-only run `48248684086` completed Atlas, Scout, Doctor and Guardian with five evidence items and three verified citations.
- Guardian supported the low-risk `settings.json` correction with the correction digest `78bddf9b60fb13c3d944430ef7316de074fc5f0987d45a94e42bfd582233ab04`.
- The selected source SHA was `b293dbba9a9ea8b89841e3effdf036a87705c879`.
- The local security/build/regression gates passed: typecheck, build, 60 API tests and all browser journeys.

### Explicitly pending human/remote gates

- No GitHub issue URL was reconciled after the issue approval prompt.
- No remediation pull request or isolated remediation commit was reconciled after the PR approval prompt.
- No exact-commit CI pass exists. The remediation PR and CI acceptance remain pending.
- No main-project GitHub remote or public deployment is active in this workspace yet.
- Render and Vercel account/provider credentials and target URLs remain outside the local workspace.

These entries are not treated as successful writes or deployments. The application must reconcile the issue/PR delivery and exact remediation SHA before final acceptance.

December 14, 2026

## Executive summary

The local release candidate supports evidence-backed investigation through human-reviewed remediation. The hosted configuration failure was investigated read-only. Publishing remains gated on credential revocation, operator configuration, separate write approvals and successful CI on the resulting commit.

## Completed functionality

The guest landing page includes an interactive four-agent example, account creation, login and the trust model. Signed-in users can open run-backed or uploaded-log investigations, inspect recent history and expand real outcome counts. Execution views show recorded agent activity, plan revisions, tool calls, timings, retries and model switches. Findings include evidence links, syntax-colored source comparisons, line numbers and exact-content downloads. The approval center shows repository, target, source SHA, patch digest, risk, outbound content, PR state and validation. Markdown exports include remediation and CI records.

## Files modified

| Area | Files changed in this review |
| --- | --- |
| API and gateway | `api/gateway.js`, `apps/api/.env.example`, and `apps/api/src/{app,config,domain,github,grant,investigation,patch,remediation,source-input,store}.ts` |
| Frontend | `apps/web/src/{main,widgets,Incident,CodeComparison,WorkspaceOverview}.tsx`, `apps/web/src/client.ts`, `apps/web/src/app.css` |
| Regression and acceptance | `apps/api/test/{adaptive,api,gateway,github,patch,remediation,sqlite}.test.ts`, `real-mongo.ts`, `release-readonly.mjs`, and `tests/{browser,review-browser,remediation-browser}.mjs` |
| Documentation and images | `README.md`, `STATUS.md`, this report and `docs/release/` |

The initial tree already contained staged and unstaged work and had no initial commit. The cleaned environment template replaced its token-bearing index entry. Previous phases' staged work and reports were preserved.

## Architecture changes

The Express API remains the sole authority for tools and approvals. Atlas plans, Scout collects evidence, Doctor diagnoses, and Guardian reviews. The model can request only read tools. A separate operator route performs approved GitHub writes. Source reads now use the pinned Git tree and blob identity. Both stores persist logout revocations and return compact duration and outcome fields to the dashboard. Prior incident payloads require no migration. The Vercel gateway forwards only the application session cookie.

## Copilot implementation audit

| Finding from source inspection | Disposition |
| --- | --- |
| Issue and PR tests used separate incidents. A created issue disabled the actual PR control. | Repaired the UI and covered the intended sequence on a single incident. Pending or ambiguous issue delivery blocks remediation. |
| Patchless issue publication accepted a revision without the signed preview ticket. | All issue approvals verify an expiring ticket. The test suite exercises a missing ticket and concurrent approval. |
| CI polling started immediately after a PR. Provider results also permitted an unchecked PR base repository and ambiguous completion conclusions. | Monitoring requires an explicit action. PR number, head and base identity are checked. Missing or unrecognized conclusions cannot pass. |
| GitHub Contents can return a symlink target. A path string alone did not establish the file actually read. | Source reads require a regular pinned tree entry, exact blob ID and verified UTF-8 content. Sensitive paths are filtered. [GitHub Contents API](https://docs.github.com/en/rest/repos/contents#get-repository-content) |
| The claimed per-file upload limit counted JavaScript characters. JSON proposal checks were largely specific to a primary package-manifest edit. | Validate UTF-8 size and representation, combined JSON replacements and retained package scripts. |
| Deleting the unterminated final line of a file could leave the proposed commit bytes inconsistent with the displayed unified diff. | The commit retains the preceding line’s LF. A regression checks both resulting bytes and the diff marker. |
| The legacy logout cleared a browser cookie while the previously issued JWT remained usable. | Revocations survive reconnects. A regression presents the original cookie after logout. |
| History lacked outcome and timing fields. Reports omitted recorded PR/CI results. | Added summary fields and export details, including the exact validation SHA. |

The review also traced run-attempt job membership, signed-log redirects, cancellation, model/tool budgets, evidence citations, graph links, revision CAS and resumable write stages. Existing workflow-file gates remain in place. The configuration below leaves all three sensitive workflow allowlists empty.

## Security defects and release gates

A GitHub-token-shaped value was present in the tracked example and the index. An initial file inspection also included it in command output. Both file copies were cleaned. **The operator must revoke the exposed credential if it exists** and replace it wherever used. Its validity was never tested. Treat the inspection transcript and old Git objects as sensitive. The candidate-source scan checked common GitHub, Google, AWS and credential-bearing MongoDB URI signatures by filename. A signature scan has limited coverage. The real API environment and local database are ignored by Git.

Credential separation, exact production HTTPS frontend origins and named remote production databases are validated at startup. The gateway drops unrelated cookies. Registration in production requires an invitation. The trusted grant command accepts an optional identity cross-check. Production secret values belong in provider secret settings.

## Automated verification

The baseline passed 52 API tests and three browser journeys on Node 24.14.0. It also passed type checks, builds and ephemeral MongoDB persistence checks.

| Final check | Observed result |
| --- | --- |
| `npm.cmd run typecheck` | API and web passed. |
| `npm.cmd run build` | API compilation and Vite production build passed. |
| `npm.cmd test` | **60 passed, 0 failed, 0 skipped**. Includes the original 52 cases, durable logout, isolated SQLite integrity/reconnect, and a real grant CLI invocation against temporary accounts. A mismatch was rejected and the matching grant left the other account untouched. |
| `npm.cmd run test:browser` | **All three journeys passed** against isolated stores and test providers. Covers login, session reload, logout, upload, run selection, cancellation/resume, plan revision, graph navigation, downloads, completed dashboard counts and separate issue/PR/CI actions. Tested page widths of 390, 768, 1024 and 1440 px and approval-dialog widths at mobile, tablet and desktop viewport sizes. |
| `npm.cmd run test:mongo` | Passed with an ephemeral MongoDB server. Verified durable accounts, role grant, revision conflict, reconnect, revocation and interrupted investigation recovery. |
| `npm.cmd audit --omit=dev --json` | Registry audit reported zero known production dependency advisories at check time. |
| Secret signatures and Git hygiene | Staged and publishable working-tree scans had zero matches after cleanup. `git diff --check` passed. Local secrets and SQLite storage are ignored. |

The Windows workspace sandbox initially blocked required child processes. The process-based suites and build ran with approval. Development reruns caught a TypeScript target mismatch, a stale test missing an issue ticket and mismatched Git blob fixture metadata. The fixes retained the stricter runtime checks.

## Hosted AI investigation

The configured reader retrieved the failed **Configuration CI** run, the **Validate configuration** job, **Run configuration tests** step, hosted log and commit check runs. The issue credential received HTTP 200 listing issues. This establishes read access for those calls. Issue publication requires a separately authorized write test. [Selected workflow run](https://github.com/dsumanth444/deploydoctor-remediation-demo/actions/runs/48248684086)

The read-only acceptance harness used an isolated in-memory incident. Atlas planned, Scout collected evidence, Doctor proposed the configuration correction and Guardian supported it. Five evidence items were retained in the first accepted investigation. The check parsed both JSON documents, compared all keys, and compared exact bytes with a single numeric-literal substitution. The accepted patch digest for that investigation was `b9cccab8d0c78ba8aea6693a9ec693f97b0bedb3ef6cc29f62cb00bdae54b35a`. Digests include review and evidence identity. The operator must review the digest on their own incident.

Earlier attempts passed Guardian review but did not complete strict acceptance. One specifically failed the byte comparison. A new investigation goal explicitly requested preservation of surrounding bytes. The acceptance assertions still require that only `settings.json` changes from 2 to 3. A CI pass on a live remediation commit remains pending.

The hardened Git-tree/blob reader passed a second hosted investigation. All four agents completed, with five evidence items, three verified citations and a low-risk supported review. The resulting byte-exact patch digest was `78805784f19e16a2e30571864e97142bc2ee3849f801f1a14af4128498996c98`. Read-only preflight also confirmed Issues enabled, default branch main and HTTP 200 from the PR list using the read credential.

## UI screenshots

Captures below use the implemented React application, local Express API and isolated browser fixtures. The dashboard and remediation state in these images are test data.

![Desktop landing page](docs/release/landing.png)
![Signed-in investigation dashboard](docs/release/dashboard.png)
![Agent mission control](docs/release/mission-control.png)
![Numbered source comparison](docs/release/source-comparison.png)
![Remediation control center after fixture CI](docs/release/remediation.png)

[Tablet landing page](docs/release/tablet.png) · [Mobile landing page](docs/release/mobile.png) · [Interactive evidence graph](docs/release/evidence-graph.png)

## Remaining manual configuration

The active API uses MongoDB. Contrary to the handoff, `GITHUB_REMEDIATION_TOKEN` is already nonempty. Its validity and identity are unverified. The active API still targets another repository, and the disposable repository, source path and operator allowlists are absent. Workflow editing is disabled. The read-only harness used a per-process repository override and explicitly removed both writer credentials from the investigation provider.

Revoke the exposed credential and replace the unverified API value with a newly provisioned, dedicated token before enabling the allowlists. Apply the following non-secret settings privately to the API, replace the account placeholder with the verified existing operator UUID and restart it. The original demo repository must stay outside the write allowlist.

```dotenv
DEMO_REPOSITORY=dsumanth444/deploydoctor-remediation-demo
REMEDIATION_REPOSITORIES=dsumanth444/deploydoctor-remediation-demo
REMEDIATION_PATHS=settings.json
REMEDIATION_APPROVER_IDS=<verified-DeployDoctor-account-UUID>
REMEDIATION_REQUIRED_WORKFLOWS=.github/workflows/ci.yml
REMEDIATION_REQUIRED_CHECKS=15368:Validate configuration
REMEDIATION_WORKFLOW_REPOSITORIES=
REMEDIATION_WORKFLOW_APPROVER_IDS=
REMEDIATION_WORKFLOW_SCRIPTS=
```

Both CI identifiers came from hosted run/check metadata. The workflow allowlist matches a file path. The check allowlist matches the provider application ID and exact job name.

A final read-only branch check returned HTTP 200 and confirmed that main still pointed to the selected source SHA. Publication rechecks the base because the branch can move after verification.

| API credential | Scope on the disposable repository |
| --- | --- |
| `GITHUB_READ_TOKEN` | Metadata, Actions read, Contents read and Pull requests read. The CI monitor reads check runs. Public check runs can be readable without extra grants. Private checks need a credential supported by that endpoint with Checks read, such as a GitHub App token. [Actions](https://docs.github.com/en/rest/actions/workflow-runs#get-a-workflow-run) · [Check runs](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference) |
| `GITHUB_ISSUE_TOKEN` | Dedicated credential with Issues write and repository access. Enable Issues. Listing issues cannot establish write capability on a public repository. [Issue creation](https://docs.github.com/en/rest/issues/issues#create-an-issue) |
| `GITHUB_REMEDIATION_TOKEN` | Separate fine-grained token restricted to this repository, with Contents write and Pull requests write. Keep workflow, administration and Actions write permissions disabled. Branch creation and the expected-head commit mutation use this credential. [Git references](https://docs.github.com/en/rest/git/refs#create-a-reference) · [Create commit on branch](https://docs.github.com/en/graphql/reference/mutations#createcommitonbranch) · [Create a PR](https://docs.github.com/en/rest/pulls/pulls#create-a-pull-request) |

Sign in to the existing DeployDoctor account and verify its email in the sidebar. Open **Connections → Workspace settings → Your account ID**. The UI obtains this UUID from the authenticated `/api/me` response. An authorized administrator should compare the identity with the intended operator and run this in a trusted PowerShell session at the project root, connected to the same database. The final command changes that single account’s role.

```powershell
$operatorId = [guid]::ParseExact((Read-Host 'Verified account ID from Connections').Trim(), 'D').ToString('D')
$operatorEmail = (Read-Host 'Verified email of this same operator').Trim()
npm.cmd run grant-approver -w '@deploydoctor/api' -- $operatorId $operatorEmail
if ($LASTEXITCODE -ne 0) { throw 'Grant failed. Verify the account and database.' }
```

Reload the workspace and confirm **Issue approver**. PR authorization additionally requires ownership of the incident, membership in `REMEDIATION_APPROVER_IDS`, an eligible Guardian-supported patch, repository/path policy, required CI configuration and a current signed PR ticket. No real account was granted privileges during this review.

## Live remediation acceptance

1. After credential revocation and configuration, sign in as the intended operator. Choose the disposable repository and failed run **48248684086**, branch **main**, commit `b293dbba9a9ea8b89841e3effdf036a87705c879`. If the base has moved, investigate a current failed run and review its evidence afresh.
2. Ask the agents to compare the failing test assertion with the pinned configuration and preserve all surrounding bytes. Generate the Atlas plan, review it and run the investigation. Confirm all four agents complete, the cited log is hosted, the test expects 3 and the source sets 2. Inspect Guardian's assessment and download the exact patch. Require a single literal correction in `settings.json`.
3. **Issue authorization.** Under **GitHub issue → Review issue**, inspect the outbound title and body. Only after a separate owner decision, check the consent box and choose **Approve and create issue**. Record the resulting URL. If delivery is ambiguous, reconcile the matching existing issue using the incident ID.
4. **Branch and PR authorization.** On the same incident choose **Review pull request**. Check the repository, base SHA, target, isolated branch, patch digest, commit message and PR body. Only on separate authorization, check consent and choose **Approve and create pull request**. Verify the PR base is main and head is the recorded remediation branch. Leave it unmerged. After ambiguous delivery, inspect the saved stage and use a fresh **Review and resume** approval.
5. **CI verification.** Record the returned remediation commit. Choose **Check CI now** or **Monitor this commit**. Require both the expected workflow path and app-qualified check to complete successfully on that exact SHA. Inspect the hosted run and PR head, save their URLs and export the report. Pending, failed, missing or unavailable validation keeps this acceptance gate open.

## Production deployment

After owner approval, configure one Render instance using the repository root and `render.yaml`. Build with `npm ci --include=dev && npm run build -w @deploydoctor/api`, start with `npm run start -w @deploydoctor/api`, and use `/api/health`. The blueprint pins Node 24.14.0 and disables automatic deploys. Set Atlas network access for Render egress and use a database-scoped account. [Render Node versions](https://render.com/docs/node-version) · [Blueprint reference](https://render.com/docs/blueprint-spec)

Use the repository root for Vercel, Node 24.x, `npm ci --include=dev`, build `npm run build -w @deploydoctor/web`, output `apps/web/dist`, and the existing `vercel.json`. Set only the server-side `API_ORIGIN` to the Render HTTPS origin. Browser requests go to same-origin `/api`. The gateway timeout is 40 seconds inside its 60-second function limit. Agent starts return HTTP 202 and run on Render while the browser polls. A timed-out PR request may have reached GitHub. Inspect persisted state before approving recovery. [Vercel Node runtimes](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)

| Location | Environment checklist |
| --- | --- |
| Render runtime | `NODE_VERSION` on the tested 24.x line, `NODE_ENV=production`, Render-assigned `PORT`, `WEB_ORIGIN` set to the exact Vercel HTTPS origin |
| Persistence and identity | `STORE=mongo`, `MONGODB_URI` with the dedicated application database, stable random `JWT_SECRET` of at least 32 characters, private `REGISTRATION_CODE` of at least 12 characters |
| AI | `GEMINI_API_KEY`, `GEMINI_MODEL=gemini-2.5-flash`, `GEMINI_FALLBACK_MODELS=gemini-3.6-flash`, `MAX_REPLANS=2` |
| GitHub evidence and issue delivery | `DEMO_REPOSITORY`, `GITHUB_READ_TOKEN`, `GITHUB_ISSUE_TOKEN` |
| Optional PR capability | Manually provision `GITHUB_REMEDIATION_TOKEN` and all eight `REMEDIATION_*` variables shown above. Add these to the backend service environment before enabling live PRs. |
| Vercel function | `API_ORIGIN` only. Keep integrations out of frontend build variables. |

After deployment, verify health directly and through Vercel, cookie flags and logout, invitation enforcement, account isolation, and persistence across one backend restart. Confirm a running attempt becomes recoverable and a pending issue delivery becomes uncertain. The configured Atlas connection answered a read-only database ping from this workstation. Hosted egress and gateway behavior require validation from the deployed services.

## Known limitations

- One backend instance owns job coordination and rate limits. Recovery retains evidence and requires operator action. Gateway traffic may share an IP rate-limit bucket.
- GitHub result pagination and execution budgets are bounded. An incomplete CI result set cannot establish success. Expired hosted logs, inaccessible source or a missing tree entry can leave an investigation inconclusive.
- Source patching requires bounded complete, clean LF files and evidence-backed ranges. Pattern-based secret masking and model review still require human judgment. Dashboard statistics cover the most recent 200 records. Older records can lack timing.
- Browser screenshots and simulated remote writes are isolated fixtures. Docker was unavailable on this host. The Docker example uses synthetic evidence. The earlier local assertion fixture and this hosted Actions investigation have distinct provenance.
- The live read-only incident was ephemeral. Approval belongs to the operator's separately reviewed incident. No hosted remediation commit or CI success has been observed.

## Release readiness

Local acceptance and hosted read-only evidence are recorded independently. Production rollout remains on hold until the exposed credential has been revoked or confirmed invalid, the operator configures scoped privileges, approves the disposable live acceptance, and verifies hosted persistence, cookies and exact-commit CI. No deployment or main-application commit or push was performed.
