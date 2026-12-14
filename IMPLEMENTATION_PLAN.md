# Implementation plan

1. Inspect the empty workspace and available runtimes.
2. Scaffold a React/Vite client and Express API with validated configuration.
3. Implement bounded Gemini agents, an allowlisted GitHub reader and server-verified evidence.
4. Persist users, investigations, evidence and audit events. Use MongoDB Atlas in production and an explicit SQLite local development mode.
5. Integrate the dashboard, editable plan, execution timeline, diff review and Markdown export.
6. Protect the write path with operator authorization, explicit approval and a durable single-attempt reservation.
7. Exercise builds, type checks and integration/negative tests. Verify the local UI and document live-provider prerequisites.
8. Prepare Vercel and Render configuration. Public deployment requires the owner's approval.
