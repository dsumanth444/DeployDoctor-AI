# DeployDoctor AI — project audit

**December 8, 2026 · Theme 5, Coding & DevOps Agents**

**Verdict: working local investigation platform, incomplete hackathon submission.** The audit verified a real failed GitHub Actions run, its failed job and step, its workflow directory, and source at the failed commit. The authenticated log download, hosted Gemini investigation, Atlas connection and actual issue publication remain unverified. The checkout provides no public submission repository, deployed URL or 3–5 minute video.

**Strongest demonstrated capability:** a finding can cite an exact source excerpt, and the server can reject a stale, unauthorized or duplicate approval. **Most important correctness defect:** exported findings can change the very code the server verified. An audit check found that an Actions reference containing `@` lost its verbatim representation in both the quoted source and proposed replacement.

The local application was already running. The audit reused it for health checks and used isolated databases for browser and integration tests. Production application files received no changes. Scores below are engineering judgments against the organizer brief supplied by the project owner.

## 1. Project and architecture

**Developer problem.** After a CI deployment fails, an engineer must connect a failing job and log message to the version of the code that actually ran. DeployDoctor narrows the investigation to one run attempt and commit, proposes a change, and lets an authorized human decide whether to publish an issue.

| Layer | Implemented technologies and responsibilities |
|---|---|
| Browser | React 19, Vite 7, TypeScript, Tailwind 4, shadcn/ui Button, Radix dialogs, Lucide, Framer Motion, Recharts, Inter and JetBrains Mono. Hash routes, forms, evidence, comparison, timeline and approval. |
| API and identity | Node 24, Express 5, Zod, bcryptjs, HS256 JWT in an HttpOnly cookie, CORS, Helmet and rate limiting. The browser calls same-origin `/api`. Vite proxies locally. A Vercel function forwards requests to Render in the deployment design. |
| Persistence | Mongoose 9 and MongoDB for production. Node SQLite for local use. Both implement accounts, incident ownership, persisted events, revision checks and issue reservations. |
| Investigation | An in-process TypeScript orchestrator invokes four roles through the official Google GenAI SDK. Scout can call five bounded read tools. Octokit reads GitHub metadata and source. A separate HTTP path streams signed job-log downloads. |
| Publication | The browser submits consent and the reviewed revision. Express validates the owner, role, verdict and repository, persists a reservation, and only then invokes Octokit’s issue writer. |

An incident stores the goal, run, plan, evidence, diagnosis, review, events and issue state. The browser polls the incident during execution. The model has no database credentials, shell tool, merge tool or issue-writing tool. The Node process controls tool dispatch and persistence.

**Relevant source tree.** Files sharing a directory are grouped on one line. Dependencies, build outputs, local databases, secret files, Git internals and generated QA artifacts are excluded.

```text
DeployDoctor-AI/
  .gitignore  .prettierignore  .prettierrc.json
  AGENTS.md  IMPLEMENTATION_PLAN.md  STATUS.md  README.md  PROJECT_AUDIT.md
  package.json  package-lock.json  render.yaml  vercel.json
  api/
    gateway.js
  apps/api/
    .env.example  package.json  tsconfig.json
    src/
      agents.ts  app.ts  config.ts  domain.ts  github.ts  grant.ts  main.ts  store.ts
    test/
      api.test.ts  gateway.test.ts  github.test.ts  providers.fixture.ts
      public-read.ts  real-mongo.ts  sdk.test.ts
  apps/web/
    components.json  index.html  package.json  tsconfig.json  vite.config.ts
    public/mark.svg
    src/
      Brand.tsx  Incident.tsx  main.tsx  widgets.tsx  client.ts
      app.css  base.css  design.css
      components/ui/button.tsx  components/ui/LICENSE.shadcn.txt
      lib/utils.ts
  demo/repository/
    .github/workflows/build.yml  package.json  scripts/build.mjs
  scripts/
    demo-log.mjs  setup-local.mjs
  tests/
    browser.mjs  review-browser.mjs
```

## 2. Feature completion

In this table **T** = **IMPLEMENTED AND TESTED**, **U** = **IMPLEMENTED BUT UNTESTED**, **P** = **PARTIALLY IMPLEMENTED**, **M** = **MOCK/SIMULATED**, and **N** = **NOT IMPLEMENTED**. For an external operation, U means the actual service outcome was untested even where the local protocol passed. M describes the provider responses in QA. The default application uses real adapters.

| Feature | Status | Evidence and boundary |
|---|---|---|
| User registration and login | T | Account creation, password login, session use and logout passed locally. |
| JWT authentication | T | Unauthenticated requests returned 401. Authorized requests and cookie clearing passed. |
| MongoDB connection | T | Real MongoDB 7.0.24, indexes, revision conflict and reconnect persistence passed on loopback. Atlas remains U. |
| Dashboard | T | Built React application rendered and responded in desktop and mobile Chrome. |
| GitHub repository integration | T | Anonymous public repository reads succeeded. Private or credentialed demo access remains U. |
| Failed Actions workflow retrieval | T | Live failed-run listing and re-fetch succeeded. The listing is capped at 30. |
| Failed job and log retrieval | P | Live run returned 10 jobs, one failed job and one failed step. Its log returned HTTP 403. Successful signed-download handling was fixture-tested. |
| Repository file reading | T | Read the workflow at the failed SHA and listed 13 workflow-directory entries. |
| Gemini API integration | U | Official SDK generated requests against a local HTTP fixture. No hosted response was obtained. |
| Actual AI function calling | U | Declarations, returned call, tool execution and function response passed a wire-protocol test. The fixture selected the call. |
| Atlas Planner | U | Planner request, plan validation and storage exist. Browser planning used a test response. |
| Scout Investigator | U | Dynamic dispatch and budget enforcement passed locally. A hosted model’s choice of evidence was unobserved. |
| Doctor Diagnostic | U | Structured diagnosis and rejection of invalid citations passed with test responses. Live reasoning quality is unknown. |
| Guardian Reviewer | U | Review schema and deterministic support override passed. Live semantic review is unknown. |
| Orchestration and handoffs | T | The actual runner passed plan and evidence through all stages with injected providers. |
| Editable investigation plan | T | Generated, edited, saved, executed and reopened in browser tests. |
| Real-time execution trace | T | Backend events are saved before and after operations and polled in the UI. A fast intermediate state may pass between polls. |
| Tool inputs, outputs and duration | T | Tests checked arguments, output, status and elapsed time. Inputs and outputs are bounded previews. |
| Root cause diagnosis | U | A real failed deployment has yet to receive a hosted, independently checked diagnosis in this project. |
| Verified file and line evidence | T | Exact range and quote validation, invalid-offset rejection and a commit-pinned source link passed. Export fidelity has a separate defect. |
| Code diff preview | T | Original and proposed spans rendered side by side with a test finding. No patch application or build validation occurs. |
| Human approval workflow | T | Explicit checkbox, role, owner, revision and concurrent approval checks passed. One test write followed two competing requests. |
| Actual GitHub issue creation | U | Real Octokit writer exists. The successful delivery in QA was simulated. No live issue was created. |
| Error handling and automatic replanning | P | Bounded retries, fallback upload, interruption recovery and uncertainty handling exist. Automatic plan revision is N. |
| Log upload fallback | T | Upload, masking, evidence display and persistence passed. An upload’s connection to a GitHub run is operator-asserted. |
| Incident history | T | Owner-scoped listing, search and reopening passed. History returns at most 200 recent records. |
| Audit logs | T | Persisted agent, operator, approval and error events passed tests. Events live inside mutable incident records. |
| Downloadable incident reports | P | Authorized Markdown download, filename and content checks passed. The exporter changes code containing `@`. |
| Responsive UI | T | Desktop and phone checks passed at the tested dimensions. |
| Animations and transitions | T | Browser sampled route opacity from 0 to 1. Reduced-motion browser journeys passed. |
| Deployment configuration | T | Both manifests parsed, frontend artifact exists, and gateway contract passed locally. Hosted deployment is N for the available submission. |

## 3. Execution record

Working directory: `C:\Users\Sumanth Dasari\DeployDoctor-AI`. Dashboard: `http://127.0.0.1:5173/`. API health: `http://127.0.0.1:4000/api/health`. These are local addresses.

| Verification command executed | Result |
|---|---|
| `node --version`, `npm.cmd --version`, `git --version` | Node 24.14.0, npm 11.9.0, Git 2.55.0.windows.3. |
| `git status --short --branch`, `git ls-files --cached --others --exclude-standard`, `git remote \| Measure-Object \| Select-Object -ExpandProperty Count` | Source present as untracked files. No commits and zero remotes. |
| `npm.cmd ls --depth=0` and `npm.cmd audit --json` | Dependency tree resolved. npm reported zero known advisories at audit time. |
| `npm.cmd run typecheck` | Both workspace type checks passed. |
| `npm.cmd run build` | Backend `tsc -p tsconfig.json` and frontend `tsc --noEmit && vite build` passed. Vite transformed 2,668 modules. |
| `npm.cmd run lint` | **Failed, exit 1.** No lint script. npm also reported that it could not write its diagnostic log in the sandbox. |
| `node node_modules/prettier/bin/prettier.cjs --check "apps/**/*.{ts,tsx,css}" "api/*.js" "tests/*.mjs"` | **Failed, exit 1.** Formatting drift in API `domain.ts`, `github.ts`, `main.ts` and `tests/browser.mjs`. |
| `npm.cmd test` | **12 passed, 0 failed, 0 skipped.** Unit and integration coverage includes auth, ownership, approval concurrency, invalid evidence, bounds, restart recovery, gateway and provider protocols. |
| `npm.cmd run test:mongo` | Passed against a real ephemeral MongoDB process. Node also emitted its experimental SQLite warning. |
| `npm.cmd run test:github` and `node test-results/audit/public.mjs` | Public run, job and file reads passed. Both log probes reported 403. The smoke command can exit successfully when log access fails. |
| `npm.cmd run test:browser` | Both headless Chrome journeys passed. One exercised uploads and missing configuration. The other exercised a complete reviewed finding with injected providers. |
| `node --import tsx test-results/audit/inspect.mjs` | Additional route, dialog, incident-tab, mobile and motion inspection passed. Recorded 13 screenshots and the Escape-key drawer defect. This inspection made zero issue-writer calls. |
| `node test-results/audit/checks.mjs` | Direct and proxied health returned 200, frontend returned 200, protected incident list returned 401. Local configuration passed. Production profile failed. Confirmed export defect and checked 15 frontend artifacts for configured secret bytes. |
| `git check-ignore apps/api/.env apps/api/.local/deploydoctor.sqlite .local/demo-build.log test-results/overview-desktop.png` | All four paths are ignored. |

The manifest check used Python’s JSON parser and PyYAML to assert one Render instance, the health route, the built Vercel entry point and gateway presence. An initial source search used Bash brace syntax in PowerShell and failed to parse. Repeating it with explicit filenames succeeded. The local audit helpers and screenshots are under the ignored `test-results/audit/` directory.

The live source read retained 3,100 characters from `.github/workflows/ci.yml` at `d86914866103d63b8b75ffe9bbc306a8bcab2be2`. This is independent of the fixture used in the browser approval test. [Observed GitHub Actions run](https://github.com/vitejs/vite/actions/runs/47996215018)

## 4. UI and UX findings

| Page or state | Browser observation |
|---|---|
| `/#/` — Overview | Clear goal entry, source selection, repository input and action. Upload, sign-in and incident creation worked. The diagram and four-agent roster are static explanatory content. Recent incidents come from stored records. |
| `/#/history` | Reopening and filtering worked, including the no-match state. The signed-out view can imply an empty account because it also says “No investigations yet.” |
| `/#/agents` | Readable role descriptions and execution limits on desktop and phone. This page describes capabilities. It does not indicate that agents have run. |
| `/#/connections` | Shows setup flags, storage, account and role. “Configured” reflects variable presence. “API online” reflects a health request. Neither establishes provider readiness. |
| `/#/incidents/:id` — Plan | Atlas generation worked with a fixture. Manual edit, Save and Run worked. Missing Gemini configuration produces an actionable error after Run. A visible action can therefore be unavailable in the current demo. |
| Same route — Timeline and Evidence | Expandable calls show observations, errors and duration. Evidence shows original line offsets and provenance. Fast fixture operations rendered a nearly empty seconds-based chart even though the timeline showed millisecond measurements. |
| Same route — Findings | Diagnosis, citations, original and proposed code, Guardian verdict and report were visible. The approval dialog clearly names the destination and requires consent. The fixture issue link was checked as a URL. |
| Authentication, approval and fallback navigation | Registration, login, logout, closing a dialog with Escape, opening mobile navigation and returning from an unknown route worked. Actual issue delivery, live external links and uncertain-delivery reconciliation were outside the successful browser journeys. |

The dark layout has a clear hierarchy, restrained motion and readable code comparisons. The screenshot checks found zero horizontal page overflow at 1,440-pixel desktop and 390-pixel phone widths on the sampled views. Skeletons exist for loading history and incident detail. Empty history, no search matches and missing-key errors were exercised. Slow-network loading, screen-reader use and cross-browser compatibility remain unverified.

**Observed usability defects.** Escape leaves the mobile drawer open. Its toggle lacks an expanded-state announcement. The incident tabs expose their selection visually without tab semantics or an accessible selected state. Evidence filters and latest activity show a literal question mark as a separator. Some status metadata is small. The issue-review button also omits the repository-match check used by the server, so an otherwise eligible review of another repository can lead to a rejected action.

No seeded incidents, invented business metrics or scripted agent activity were found in the normal application path. The review screenshots deliberately contain test evidence. [Dashboard screenshot](test-results/overview-desktop.png) · [Phone screenshot](test-results/overview-mobile.png) · [Fixture findings](test-results/audit/findings-fixture.png) · [Fixture approval dialog](test-results/audit/approval-fixture.png)

## 5. Agent behavior and evidence quality

- **Atlas** calls Gemini for structured plan steps using the goal, run metadata and upload availability. The operator can edit or supply the plan. Execution starts on a separate user action.
- **Scout** passes the plan and conversation to Gemini. Its first turn requires a function call. Later turns allow another call or a completion response. The backend validates each name and argument, executes it, and sends its result or error back into the next model turn, retaining model content and thought signatures. The order of the four roles is fixed. Scout’s choices are model-controlled in production code.
- **Tools** are `list_jobs`, `read_job_log`, `list_directory`, `read_source` and `read_upload`. Three GitHub read operations succeeded live: jobs, directory and source. The hosted log request reached GitHub and returned 403. The upload reader uses retained incident evidence. Issue creation is a separate human-authorized endpoint.
- **Doctor** receives the goal, plan and evidence and proposes a diagnosis, citations and an optional replacement. The server checks the proposed quotes against stored full lines before accepting the diagnosis. A replacement must cite source evidence. Verification occurs **after model generation and before acceptance**. It establishes textual provenance. It cannot establish causation or whether the patch builds.
- **Guardian** receives the evidence and diagnosis and calls Gemini for verdict, risk and reason. A deterministic rule downgrades a finding without both a source citation and a log or upload citation. There is no requirement for a separate source mapping for each sentence in the recommendation.
- **Bounds and recovery.** Scout has six model turns and eight tool calls per execution. GitHub fetches have 12-second deadlines and Gemini requests 25-second timeouts. The runner checks a 180-second budget between operations. Selected transient 502–504 operations receive one retry. Limits allow one active job per account, three per process and 20 agent launches per account per hour. A restart marks interrupted work failed and uncertain publication for reconciliation.
- **Trace integrity.** Backend wrappers persist start, completion or failure and wall-clock time. Tool arguments are capped at 2,200 characters and output previews at 3,500. Polling starts after 750 ms and repeats about every 1.3 seconds while active. Operator events have a different shape and may lack duration. The plan has no per-step execution ledger. Scout may adapt its next tool call to an error, but nothing automatically revises and re-executes the plan after Guardian requests more evidence.

## 6. Security findings

| Control | Verification and residual risk |
|---|---|
| Backend-only credentials | Provider clients are constructed on the API. The browser uses a same-origin HttpOnly session cookie. None of the 15 built frontend files contained the configured local secret bytes. Absent provider keys and cloud secret stores could not be tested. Git ignore checks passed. |
| Identity and ownership | bcrypt cost 12, HS256 algorithm restriction, issuer verification, eight-hour expiry and a database account lookup are implemented. Cross-account detail, report and upload tests returned 404. Cookies use SameSite=Lax and Secure in production. Logout clears the cookie. There is no server-side session revocation list. |
| External writes | The endpoint requires authenticated ownership, designated approver role, explicit true consent, current revision, supported review, pinned run and exact demo repository. A persisted compare-and-set reservation prevents racing approvals. Ambiguous delivery locks retries. Host permissions and real delivery are unverified. |
| Untrusted input and tools | System instructions mark repository content, logs, goals and plans as untrusted. The tool allowlist and Zod checks constrain actions independently of the model. Commit pinning, job membership, bounded reads, restricted paths and credential-free signed redirects are implemented. Prompt-injection resistance of the hosted model remains unmeasured. |
| Redaction | Common token forms and labeled secrets are masked in several ingestion and trace paths. A synthetic masking check passed. **Material gap:** manually edited plan steps are stored and copied into audit events and reports without passing through the redactor. Final model-authored prose and publication bodies also lack a uniform outbound redaction pass. |
| Operational controls | Request limits, origin and custom-header checks, Helmet and per-user agent quotas exist. Counters and running jobs are process-local. The Vercel gateway forwards the cookie header to its configured backend, and the health endpoint exposes capability flags without checking current dependency availability. Production proxy behavior and load limits remain unverified. |

**Data-integrity finding.** `issueText()` inserts a zero-width character after every `@` in the assembled Markdown. The audit checked a harmless Actions reference and its replacement. Both failed verbatim comparison in the publication body used by reports. This can invalidate copied workflow references and scoped package names. The exact-code promise should be repaired before a judge copies a suggested fix.

## 7. Environment configuration

Only names and status are reported. “Configured” means present and accepted by local configuration validation. Provider entitlements and hosted settings require separate checks.

| Variable | Local status | Purpose or production consequence |
|---|---|---|
| `NODE_ENV` | Configured | Local mode. |
| `PORT` | Configured | API listener. |
| `STORE` | Configured | Local SQLite selected. Production requires MongoDB. |
| `JWT_SECRET` | Configured | Passed the configured length check. |
| `WEB_ORIGIN` | Configured | Local origin. Production requires the deployed HTTPS origin. |
| `GEMINI_MODEL` | Configured | Model access unverified. |
| `GEMINI_API_KEY` | Missing | Blocks hosted agents. |
| `DEMO_REPOSITORY` | Missing | Blocks credentialed demo reads and repository writes. |
| `GITHUB_READ_TOKEN` | Missing | Authenticated log retrieval unverified. |
| `GITHUB_ISSUE_TOKEN` | Missing | Blocks GitHub issue delivery. |
| `MONGODB_URI` | Missing | Blocks Atlas use. |
| `REGISTRATION_CODE` | Missing | Optional locally and required in production. |
| `API_ORIGIN` | Missing locally | Required by the deployed Vercel gateway. |
| `NODE_VERSION` | Missing from local environment | Declared in the Render blueprint. Installed Node satisfies the project engine. |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE` | Missing | Optional test override. Installed Chrome was discovered successfully. |

The active local configuration passed. Evaluating it as production failed, as expected for the local store, origin and missing invitation configuration. No malformed configured value was identified under the development schema.

## 8. Organizer compliance

The owner-supplied brief is authoritative. The organizer permits the selected stack. No official points rubric was supplied.

| Mandatory common capability | Assessment |
|---|---|
| Goal → plan → stepwise execution → result | **Partial demonstration.** UI, handoffs and result work with fixtures. Hosted completion and correspondence between individual plan steps and completed actions remain unproven. |
| At least two real tools | **Tool implementations demonstrated.** Multiple distinct GitHub tools returned live data. A hosted model autonomously invoking two of them in one run remains unverified. |
| Visible plan, calls and observations | **Met locally.** Plan and expandable timeline expose these elements. They are on different tabs, and observations can be truncated. |
| Handle errors and uncertainty | **Met locally.** Retry, fallback upload, failed/inconclusive states and human retry are present. The organizer accepts alternatives to automatic replanning. |
| Approve risky or irreversible operations | **Met at the application boundary.** Explicit consent, authorization and duplicate protection passed with a test writer. |

| Mandatory Theme 5 requirement | Assessment |
|---|---|
| Real code source | **Met.** GitHub source was fetched at the failed commit. |
| Specific actionable code analysis | **Partial demonstration.** The interface supports a concrete source replacement. The audit has no live model-generated fix for a real failed pipeline. |
| No automatic execution or merge of proposed changes; approve writes | **Met for repository actions in the inspected code.** Scout is read-only; issue publication has a separate approval gate. |
| Show files and lines for each suggestion | **Partial.** Verified citations and optional fix spans exist. General recommendations lack enforced per-suggestion mapping. Export can alter quoted code. |
| Keep user and AI credentials on the backend | **Met for application-configured provider credentials in the inspected design.** Accidental credentials in operator-authored content remain a separate redaction risk. |

| Mandatory submission item | Evidence |
|---|---|
| Problem statement | **Partial.** The use case is recognizable in the README. A submission-ready statement of the developer pain, audience and impact is missing from the existing submission materials. |
| Solution description | **Present.** README covers agents, tools, AI integration and features. |
| Public GitHub repository with frontend and backend | **Missing from submission evidence.** Both are local, with zero commits, zero remotes and no verified public project URL. |
| README with setup, execution and architecture diagram or description | **Present.** The description satisfies the organizer’s diagram-or-description option. |
| Publicly accessible deployed application | **Missing.** Only loopback endpoints were verified. |
| Three-to-five-minute demo video | **Missing from submission evidence.** A walkthrough exists. No video file or submission link was found. |

Multi-agent specialization, visualized evidence, incident history, audit events, animation and reports are implemented competitive enhancements. Automatic replanning is an absent **optional** enhancement. Atlas is part of this project’s chosen deployment architecture, rather than an organizer-mandated database brand.

## 9. Independent scores

| Dimension | /10 | Basis |
|---|---:|---|
| UI/UX | 7.5 | Usable responsive workflow, readable evidence and explicit consent. Keyboard navigation and readiness feedback need work. |
| Backend functionality | 8 | Ownership, persistence, bounded jobs, conflict handling and reporting passed. Hosted write and cloud storage remain unverified. |
| AI agent intelligence | 5 | Genuine tool-selection architecture and evidence checks. No observed hosted-model behavior or measured diagnosis accuracy. |
| Real-world usefulness | 7 | Addresses a concrete CI problem and reads real code. The complete incident-to-fix outcome has yet to be demonstrated live. |
| Innovation | 6.5 | Combining commit-pinned evidence, independent review and human approval adds value. Role separation alone establishes little differentiation. |
| Security | 7 | Strong ownership and write boundaries. Edited-plan and outbound redaction gaps matter for a developer tool handling logs. |
| Code quality | 7 | Typed domains, schemas, separable adapters and focused tests. Missing lint, four formatting failures and a shared export transformation defect. |
| Reliability | 6.5 | Retry bounds, restart recovery and durable reservations are strengths. In-process jobs, coarse health and limited provider-failure coverage constrain confidence. |
| Deployment readiness | 4.5 | Builds and manifests exist. Production environment, public repository, provider connectivity and hosted routing still need acceptance. |
| Hackathon demonstration readiness | 4 | Local UI is presentable. Public access, video and a genuine model-driven incident are decisive missing evidence. |

## 10. Implementation priorities after the audit

- **P0 — Critical blockers.** Configure the authorized demo repository and backend credentials. Run a real failed pipeline through authenticated logs, two model-selected tools, a verified source citation, Doctor and Guardian. Check the diagnosis against the actual cause. Verify Atlas connectivity for the chosen production configuration. Obtain owner approval for public repository publication and deployment, then verify both URLs from outside the workspace. A real test issue requires explicit operator consent.
- **P1 — Before submission.** Preserve exact code and citations in exports. Apply consistent redaction to edited plans, logs and outbound material. Make each actionable suggestion traceable to its evidence or label it unsupported. Add the concise problem statement and record the required 3–5 minute video using the genuine run. Verify hosted login, secure cookies, report download, cold start and approval gating.
- **P2 — Competitive quality.** Link plan steps to tool calls and observations. Improve unavailable-action explanations, readiness feedback, keyboard navigation, tab semantics, small labels and malformed separators. Add lint and formatting gates, plus regression coverage for export fidelity and publication recovery.
- **P3 — Optional enhancements.** Add bounded automatic replanning after an inconclusive review, a durable queue for multiple workers, and a labeled incident evaluation set to measure diagnostic accuracy.

**Submission decision:** retain the UI and approval architecture. The next milestone is one reviewer-verifiable live investigation and the three missing public deliverables: repository, application and video.
