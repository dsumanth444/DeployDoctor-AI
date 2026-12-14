# DeployDoctor AI

Investigate failed GitHub Actions runs, trace a diagnosis to its source lines and review a proposed change before publishing it.

## Problem statement

After a failed deployment, engineers must match the first actionable error in a noisy CI log to the source revision the runner actually used. DeployDoctor AI collects that evidence into one investigation and gives the engineer a proposed fix with file and line references to review.

DeployDoctor investigates failed GitHub Actions runs. Atlas drafts a plan, Scout chooses read-only GitHub tools through Gemini function calling, Doctor proposes a diagnosis and Guardian reviews the evidence. A designated operator can publish a reviewed issue or authorize a constrained patch branch and pull request. CI validation is read-only and applies only to the exact remediation commit.

## Run locally

![DeployDoctor AI landing page with the interactive four-agent workflow](docs/release/landing.png)

Use Node 24 and npm. From the repository root:

```sh
npm ci
npm run setup:local
npm run dev
```

Open [the local dashboard](http://127.0.0.1:5173). The API listens on loopback port 4000. The development server proxies requests so the session cookie stays on the dashboard origin. Setup creates an ignored `apps/api/.env` with a random session secret and preserves existing configuration.

Choose **Sign in → Create an account**. Local SQLite persists accounts, incidents, evidence and audit events in `apps/api/.local/`. You can load public failed runs, upload a log, edit a plan, reopen history and download a report before configuring Gemini. Restart the API after editing its environment.

## Configure the backend

| Variable | Purpose |
| --- | --- |
| `MAX_REPLANS` | Automatic plan revisions per execution attempt. Defaults to 2, with a range of 0–3. Revisions share the attempt’s deadline and provider/tool budgets. |
| `GEMINI_API_KEY` | Server-side Gemini key for all four agents. |
| `GEMINI_FALLBACK_MODELS` | Ordered comma-separated fallback list. Accepts the verified Gemini 2.5 Flash and 3.6 Flash models. Defaults to `gemini-3.6-flash`. An empty value disables failover. |
| `GEMINI_MODEL` | A model available to your key with function calling and structured output. Defaults to `gemini-2.5-flash`. |
| `DEMO_REPOSITORY` | Authorized GitHub repository in `owner/name` form. This is the only credentialed read and write target. Other repository names use anonymous GitHub reads. |
| `GITHUB_READ_TOKEN` | Repository-scoped reader for Actions logs and Contents. Exact-commit CI also reads pull requests and check runs. See the release report for private-repository permissions. |
| `GITHUB_ISSUE_TOKEN` | Separate fine-grained token restricted to the same demo repository with Issues write. Enable Issues in that repository. |
| `GITHUB_REMEDIATION_TOKEN` | Separate, restricted GitHub credential used only for approved remediation branches, commits and pull requests. Never reuse the read or issue token. |
| `REMEDIATION_REPOSITORIES`, `REMEDIATION_PATHS` | Comma-separated repository and source-path allowlists for remediation. The current writer also requires the repository to equal `DEMO_REPOSITORY`; remote writes are disabled unless the repository and every changed file are allowed. |
| `REMEDIATION_APPROVER_IDS` | Account IDs allowed to authorize remediation pull requests. The incident owner must also be an authorized approver. |
| `REMEDIATION_REQUIRED_WORKFLOWS`, `REMEDIATION_REQUIRED_CHECKS` | CI workflows and checks that must pass on the exact remediation commit before validation is reported as successful. Check identifiers use `app-id:name`. |
| `REMEDIATION_WORKFLOW_REPOSITORIES`, `REMEDIATION_WORKFLOW_APPROVER_IDS`, `REMEDIATION_WORKFLOW_SCRIPTS` | Optional additional repository, approver and literal npm-script allowlists for sensitive workflow edits. Workflow changes remain disabled unless each gate is configured and separately approved in the UI. |
| `STORE`, `MONGODB_URI` | Use `STORE=mongo` with an Atlas connection string that includes the application database. Use a database-scoped account and allow the backend's egress addresses. Production requires MongoDB. |
| `JWT_SECRET` | At least 32 characters. Keep stable across restarts. Local setup generates it. |
| `REGISTRATION_CODE` | Private registration invitation. Required in production with at least 12 characters. Share only with people authorized to inspect the configured repository. |
| `WEB_ORIGIN` | Exact dashboard origin, including scheme. Production requires HTTPS. |
| `PORT`, `NODE_ENV` | API port and environment. Render supplies its port. |

Store provider secrets in the API service. The Vercel gateway needs only the backend's HTTPS origin. Selected repository excerpts and uploaded logs are sent to Gemini when running an investigation. Use demo data suitable for that service. The API masks common credential formats and excludes sensitive file paths.

### Designate an issue approver

Register the actual operator, verify the account identity, and copy its account ID from **Connections → Workspace settings**. Run the following in the trusted backend environment connected to the same database:

```sh
npm run grant-approver -w @deploydoctor/api -- ACCOUNT_UUID VERIFIED_ACCOUNT_EMAIL
```

Reload the dashboard after granting the role. Approval is scoped to an investigation the approver owns. The submitted email address alone cannot grant this permission.

## Hackathon demonstration

For the disposable configuration failure, use run **48248684086** in **dsumanth444/deploydoctor-remediation-demo**. The read-only acceptance check completed Atlas, Scout, Doctor and Guardian and checked the one-file change from `retryLimit` 2 to 3. The operator runbook includes the repository-specific settings, ID verification and separate approval steps. [Final release report](FINAL_RELEASE_REPORT.md#live-remediation-acceptance)

1. Use a real failed run in your authorized demo repository. The files in `demo/repository/` form a small reproducible project for a separate repository you control. Its workflow calls `npm run build` and its package defines `build:web`. Publishing those files or starting a GitHub run requires the repository owner's decision. The nested workflow is inactive in DeployDoctor's own repository.
2. Sign in as the operator. Enter the repository and choose **Load runs**. Select the failed **Build demo web** run. Try the goal *Why did the web build fail, and what is the smallest change that fixes it?*
3. Open the incident and select **Generate with Atlas**. Review the plan, make an edit, save it and choose **Run investigation**. Open **Timeline** and expand Scout's tool calls to inspect their arguments, response previews and durations.
4. Open **Evidence** to read line-numbered logs and source. **Findings** shows the diagnosis, immutable source links, original and proposed code, and Guardian's risk assessment. Upload-only investigations can attach a bounded source bundle alongside their log. If support is insufficient, attach relevant evidence and rerun the plan.
5. In **Human approval center**, inspect or download the exact deterministic patch, repository, source commit, target branch, evidence ranges, risk assessment and required checks. A designated approver can separately review the exact issue body or authorize an isolated remediation branch and pull request. Workflow edits require a second explicit authorization. Pull requests are never merged automatically.
6. CI status is read-only and tied to the exact remediation commit. A pull request alone does not mean the fix passed. Download the Markdown report and reopen the incident from history to inspect its evidence and audit trail.

### Fallback demonstration

```sh
npm run demo:log
```

This runs the deliberately failing npm command locally and records its actual output in `.local/demo-build.log`. Upload it using **Upload log**. For a run whose hosted logs expired, attach a log from that same run in the incident sidebar. Upload-only investigations retain their log provenance. A supported review requires both an exact source citation and an exact failure-log citation. The local reproduction alone cannot unlock issue publication.

## Adaptive investigation

Open **Timeline** to inspect the original objectives, Atlas revisions, evidence-backed completion reports and measured attempts. A missing tool result, a Doctor evidence request or a disputed Guardian conclusion can send the investigation back to Atlas. Atlas can request another read, reconsider retained evidence or stop. **Graph** opens the recorded relationships. Select a cited range for its highlighted excerpt or a proposed edit for its source comparison.

The authenticated incident detail includes `ledger`, `revisions`, `graph` and `metrics`. Elapsed time spans the first and last recorded attempts. Active time sums the attempt intervals. Provider tokens appear only when reported. Legacy records retain their original evidence and events.

The [isolated scenario instructions](demo/scenarios/README.md) cover npm, a missing Docker build input and an application assertion failure. Select the origin when uploading a log.

## Execution and recovery

- The API re-fetches the selected failed run and pins its commit and run attempt. Scout can list jobs, fetch a member job's log, list a directory, read source lines or read the operator's upload. Repository content is data. Tools cannot execute shell commands or modify files.
- Each planning or investigation attempt has a three-minute deadline and up to 20 Gemini requests including retries. Scout has eight turns and eight read-tool calls including source preloads. GitHub requests have 12-second deadlines and model requests have 25-second deadlines. A transient provider error or invalid structured response can trigger up to two retries per operation with exponential backoff and jitter. On a model switch Scout starts a fresh conversation with the goal and retained observations.
- Doctor selects evidence IDs and absolute line ranges. The backend derives the displayed quotes, checks source URLs against the pinned commit, and can request one citation correction. Guardian evaluates the proposed change against these ranges. A supported proposal still needs testing.
- One active job is allowed per account and three per API instance. **Cancel attempt** stops further reads and model work. **Resume investigation** reuses the saved evidence and the most recent completed stage. The timeline selector filters events and elapsed times by attempt. The API marks interrupted jobs recoverable on startup.
- The issue endpoint checks the session, owner, approver role, allowlisted repository, Guardian verdict, user consent and reviewed revision. A durable compare-and-set reserves delivery before GitHub is called. A rejected write can be reviewed again. An ambiguous response locks publication. Search GitHub for the incident UUID and use **Verify and link issue** to reconcile an existing issue.
- Run one API instance for this version. The job coordinator and rate-limit counters run in process. Account data and approval reservations use the persistent store. Reports and exports belong to their authenticated owner.

## Verification

```sh
npm run typecheck
npm run build
npm test
npm run test:browser
npm run test:mongo
npm run test:github
```

The API suite uses isolated data, local HTTP fixtures and injected providers. It exercises the official Gemini SDK request/response protocol, patch validation, approval binding, partial-write recovery and exact-commit CI handling. Browser journeys exercise the built dashboard and API, including test-only issue and remediation providers; they do not create real GitHub resources. Use installed Chrome/Edge on Windows, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE`, or install Playwright Chromium with `npx playwright install chromium`. Run the production build before browser verification.

The MongoDB check downloads an official binary once, starts an ephemeral loopback database and verifies persistence across Mongoose reconnections. The GitHub smoke check uses anonymous public reads. The recorded outcomes and outstanding live checks are in [STATUS.md](STATUS.md).

To repeat the hosted investigation after building, run the following from the project root. It uses the configured read and issue credentials for GitHub GET requests, calls Gemini, and uses a private in-memory SQLite store.

```powershell
Push-Location apps/api
try { node test/release-readonly.mjs } finally { Pop-Location }
```

### Workspace and evidence

The overview summarizes up to 200 of the signed-in user's latest investigations. Mean active time sums recorded execution intervals for completed investigations. Expand the breakdown for lifecycle and remediation counts. Mission control, the timeline and the evidence graph use the incident's stored events, revisions and citations.

![Signed-in dashboard with an isolated browser-test investigation](docs/release/dashboard.png)

The findings view links to pinned source and provides a numbered comparison with copy and download controls. Use **Download patch** for the exact unified diff. After a PR is opened, **Check CI now** performs one read. **Monitor this commit** starts a bounded monitoring session.

### Security and operating limits

Passwords use bcrypt. Sessions use issuer-checked HS256 JWTs, HttpOnly cookies, SameSite=Lax and Secure in production. Logout revokes the session digest in persistent storage. The API checks incident ownership, requires the mutation header and validates browser origins. Each approval ticket expires after five minutes and binds the actor, action, revision and reviewed content. Scout resolves regular blobs in the pinned Git tree before reading source.

The API sends selected evidence to Gemini. Pattern-based masking cannot guarantee removal of every sensitive value. Use data approved for the configured providers. One API instance owns in-flight work and rate limits. A restart preserves records and marks interrupted work for operator recovery. Model output can be inconclusive or require another review. A supported patch still requires exact-commit CI and human review.

The screenshots show the implemented interface with isolated browser-test data. Hosted Actions logs in the configuration investigation came from GitHub. The application-assertion fixture log came from local execution. The Docker COPY log is synthetic. Docker execution and live PR/CI acceptance remain unverified.

## Deployment after owner approval

1. Prepare an Atlas database and backend secrets. Build the API using the root `render.yaml` blueprint, with a single Render instance and Node 24. Set `WEB_ORIGIN` to the final Vercel origin. Choose hosting capacity and any paid plan with the owner's approval.
2. Set the Vercel project root to this repository. The root `vercel.json` builds the Vite workspace into `apps/web/dist`. Set the **server-side** Vercel variable `API_ORIGIN` to the actual Render HTTPS origin. The gateway forwards the approved API routes and preserves secure HttpOnly cookies on the Vercel origin.
3. Verify `/api/health` through both services, register the invited operator, grant its approver role, and test with a failed run. Confirm cookie-backed history survives reload and that report downloads work. Creating a real issue requires a separate human approval inside the application.

No provider URL is hard-coded into the deployment gateway. See the [Render blueprint reference](https://render.com/docs/blueprint-spec) and [Vercel configuration reference](https://vercel.com/docs/project-configuration/vercel-json).

## Project layout

| Path | Contents |
| --- | --- |
| `apps/api/src` | Express API, environment validation, GitHub tools, Gemini orchestration, Mongoose/SQLite persistence and operator role utility |
| `apps/web/src` | React, TypeScript, Tailwind, shadcn/ui and Radix components, Framer Motion, Lucide and Recharts |
| `apps/api/test`, `tests` | API, SDK protocol, persistence, public-read and browser checks |
| `api/gateway.js` | Same-origin Vercel function forwarding to the configured Render service |
| `demo/repository` | Reproducible failing-build project for an owner-controlled demo repository |

Integration references include the [GitHub Actions jobs API](https://docs.github.com/en/rest/actions/workflow-jobs), [repository contents API](https://docs.github.com/en/rest/repos/contents#get-repository-content) and [Gemini function calling documentation](https://ai.google.dev/gemini-api/docs/function-calling).
