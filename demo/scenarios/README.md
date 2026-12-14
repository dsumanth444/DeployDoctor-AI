# Isolated failure scenarios

| Fixture | Reproduce from the indicated directory | Evidence origin |
| --- | --- | --- |
| Existing npm mismatch in `../repository` | `npm run build` | Hosted GitHub on the main demo, or local execution if run in a shell |
| `docker-copy` | `docker build --network=none --progress=plain .` | A local Docker build when Docker is available. The committed `synthetic-output.txt` is an illustrative fixture. |
| `app-test` | `node --test settings.test.mjs` | Local execution. The test checks the release retry contract against the JSON configuration. |

Each command intentionally exits unsuccessfully. To investigate another scenario, upload its log and select its actual origin. An uploaded log alone cannot establish commit-pinned source provenance. A reviewer can inspect the neighboring files to reproduce each failure. The app never runs commands taken from an upload.
