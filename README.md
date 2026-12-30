# ResolveAI

[![ResolveAI checks](https://github.com/hams1ka/ResolveAI/actions/workflows/checks.yml/badge.svg)](https://github.com/hams1ka/ResolveAI/actions/workflows/checks.yml)

**VS Code · 0.6.0** &nbsp; / &nbsp; [Release notes](CHANGELOG.md) · [Incident lab](#try-the-incident-lab) · [Live investigation](#investigate-your-code) · [Verification](#run-project-tests-in-docker) · [Draft pull requests](#github)

A VS Code incident dashboard for tracking a reported failure through evidence, diagnosis, review and verification. Try the checkout outage without an API key or use Codex on an open source file.

[Watch the 49-second demo](docs/demo.mp4) · [See validation results and reproduce the tests](docs/validation.md)

<img src="docs/incident.png" alt="ResolveAI dashboard with the webhook incident selected" width="700">

## Try the incident lab

Use Node.js 22+ on PATH and desktop VS Code 1.90+. Open the repository and press **F5**, or install the VSIX and open a trusted folder. Right-click a source editor and choose **ResolveAI: Investigate Incident**. The command is also available in the Command Palette.

Choose a scenario and click **Run simulation**. The lab runs each original and candidate in separate temporary directories with the same inputs for each pair.

| Scenario | Failure | Original | Candidate |
|---|---|---|---|
| Checkout | Missing coupon causes HTTP 500 | 3/4 | 4/4 |
| Webhooks | Retries credit the same payment twice | 2/4 | 4/4 |
| Cache | Stale entries survive the expiry boundary | 2/4 | 4/4 |
| Pagination | A partial final page disappears | 3/5 | 5/5 |
| Retry policy | An exponential delay exceeds its ceiling | 3/5 | 5/5 |
| Inventory | Zero stock incorrectly triggers a fallback | 3/5 | 5/5 |

Run `npm run test:lab` to replay all six scenarios without VS Code. For machine-readable results use `node scripts/replay.cjs --json`. The command exits unsuccessfully if an original fixture fails to reproduce a problem or a proposed repair leaves a failing check. The 27 checks use fixed repairs and do not measure model accuracy.

1. Inspect the test replay and open evidence excerpts. These are scripted scenarios with predefined diagnoses and patches. The pass counts come from executing Node.js.
2. Select **Review diff**, then **Apply to editor**. Save the temporary source file. **Test saved file** reruns the checks on disk with your approval.
3. **Draft report** opens an unsaved Markdown document with the diagnosis, cited file locations, replay table and action timestamps. Review it for sensitive details before sharing.
4. **Restore original** reverses the last applied edit in this investigation if the source still matches the repair. Save to keep the restoration. Subsequent manual edits block restoration.

The editor copy remains in your temporary directory. Replay copies are deleted after the checks. Automatic replay only executes built-in fixtures. Saved-file tests run locally with your permissions. Review scripts before running them.

<details><summary>See the webhook replay, evidence and review decision</summary>

![Webhook replay and review](docs/replay.png)

The screenshots show the webview rendered in Edge with offline fixture results. VS Code supplies the editor, diff and command palette.

</details>

## Investigate your code

Install and sign in to Codex. ResolveAI looks for the Windows x64 executable bundled with the OpenAI VS Code extension, then falls back to a Codex executable on PATH. Select a local source file, enter a redacted report and choose **Investigate with Codex**.

- **Retrieval** ranks up to 2,500 twelve-line passages using normalized BM25 (65%) and cosine similarity (35%) using the report, file name and start of the source. It scans up to 120 matching workspace files of up to 64 KB each. It sends up to six passages plus the selected source and report to Codex after confirmation.
- **Concept search** maps incident terminology onto 20 local concept dimensions. Repeated workspace words inherit some context from co-occurring terms. This lightweight vocabulary can match “duplicate” to “idempotency” without a shared keyword. It is limited to the defined topics. Displayed percentages measure similarity, not diagnosis confidence.
- **Diagnosis** identifies a possible cause and cites passage numbers. Click a passage to navigate to its source line.
- **Repair** proposes one exact replacement. Missing, unchanged and ambiguous replacements cannot be applied.
- **Review** uses a separate read-only Codex invocation to evaluate the candidate. A veto blocks the edit. Review the VS Code diff yourself before applying. Changes stay in the editor until saved.
- **Verification** runs demo checks on request. The dashboard shows up to four recent Git commits for a live workspace file when available. For other projects, review the suggested checks and run your own test suite.
- **History** keeps 12 recent file names, timestamps, modes and statuses in local workspace state.

Use only trusted, non-sensitive projects. File filtering and basic redaction are incomplete. The selected source and report go to the configured model as supplied. Read-only Codex sessions can read workspace files. Review model output and scripts before running them.

## Run project tests in Docker

After applying and saving a live repair, choose **Test in Docker**. Open a Git repository root and use a local Linux Docker engine with a preloaded image. Prepare it once with `docker pull node:22-alpine`. Review your project before running tests.

ResolveAI copies eligible tracked files from the working tree, including other saved changes, to a temporary snapshot. It mounts that snapshot read-only and invokes `node --test` as a non-root user with networking disabled, capabilities dropped, a 60-second timeout, one CPU and 512 MB memory. No host execution fallback is used for this action. The offline demo runs separately on the host.

The runner supports dependency-free Node suites. Hidden files, links, installed dependencies, untracked files and some file extensions are excluded. The limit is 1,000 eligible files or 20 MB. Treat project code as trusted. Filtering cannot guarantee that all sensitive content is excluded.

## GitHub

Install Git and GitHub CLI, run `gh auth login` and open a folder with a GitHub origin. **GitHub → Refresh from GitHub** lists up to five open PRs for the first workspace folder. **Compare pushed branch** opens GitHub for review. Commit and push your changes before comparing. For a saved live repair, click **Create draft PR**. ResolveAI checks that local HEAD matches the remote default branch, that the original source matches the remote file, and that the saved edit matches your review. Confirm the repository and file before publishing. GitHub CLI creates a unique remote branch, commits that file through the Contents API and opens a draft. It leaves your local branch and staging area alone. It never merges the PR. A partial failure can leave the new remote branch in place. Review CI before merging.

## Development

Run `npm test` with Node.js 22+. The offline suite covers retrieval, path filtering, repair validation, reviewer veto, fixture execution, dashboard script syntax and GitHub parsing. Live model calls require separate credentials. There are no runtime npm dependencies. To include the container integration test locally, set `RESOLVE_DOCKER=1` after preparing Docker. On GitHub-hosted Linux runners the integration test pulls the image automatically.

Build a VSIX with `npx @vscode/vsce package --no-dependencies --skip-license`.

### Optional live model check

With an authenticated Codex executable on PATH, run `node tests/live.cjs`. This sends the four bundled checkout files and a sample incident to your configured model in three independent calls. Usage charges may apply. The check requires a cited assessment and an approved edit. It never executes the generated candidate. This check is excluded from CI.

## Verification commands

| Command | Scope |
| --- | --- |
| `npm test` | Offline suite. GitHub-hosted Linux runners also run a Docker check. |
| `npm run test:docker` | Local Docker setup and container verification. May start Docker Desktop and download the Node image. |
| `npm run test:external -- ../resolve-cases` | Controlled checks on the [two pinned library copies](docs/validation.md). |
| `npm run test:live` | Sends the checkout fixture to Codex. Model usage charges may apply. |

## Dashboard shortcuts and browser checks

Use **Ctrl+Enter** or **Command+Enter** in a nonempty report to start the normal investigation confirmation. **Clear report** removes the input. With a navigation button focused, use the arrow keys, Home or End to switch views.

Filter replay rows by failure or repair status. Search evidence by filename or excerpt and enable **Cited only** to inspect the diagnosis. The History view supports file, status and run-mode filters.

For the optional browser check, install Edge and run `npm install --no-save --package-lock=false playwright-core`, then `node --test tests/dashboard.cjs`. Set `BROWSER_CHANNEL=chrome` for Chrome. The test exercises the actual dashboard HTML at 420 pixels wide using a simulated VS Code message bridge. It makes no model calls.
