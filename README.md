# ResolveAI

A VS Code incident dashboard for tracking a reported failure through evidence, diagnosis, review and verification. Try the checkout outage without an API key or use Codex on an open source file.

## Run the checkout investigation

1. With Node.js 22+ and desktop VS Code 1.90+, open the repository and press **F5**. If you installed the VSIX instead, open a trusted local folder in VS Code.
2. Run **ResolveAI: Investigate Incident** from the Command Palette or select **Open dashboard** under Explorer → ResolveAI.
3. Select **Run checkout demo**. Each run copies four demo files to a fresh temporary directory. Open the cited log and runbook to see why orders without coupons fail.
4. Choose **Run checkout tests** to reproduce the TypeError. Select **Review diff**, then **Apply to editor** and save checkout.js.
5. Run the checkout tests again. Expect “Both checkout cases passed”. The second order has no coupon and the first retains its 20% discount.

The demo uses a fixed diagnosis, patch and reviewer response. Retrieval, editor changes and test execution are real. Temporary copies remain available for inspection.

## Investigate your code

Install and sign in to Codex. ResolveAI looks for the Windows x64 executable bundled with the OpenAI VS Code extension, then falls back to a Codex executable on PATH. Select a local source file, enter a redacted report and choose **Investigate with Codex**.

- **Retrieval** ranks 12-line passages with BM25 using the report, file name and start of the source. It scans up to 120 matching workspace files of up to 64 KB each. It sends up to six passages plus the selected source and report to Codex after confirmation.
- **Diagnosis** identifies a possible cause and cites passage numbers. Click a passage to navigate to its source line.
- **Repair** proposes one exact replacement. Missing, unchanged and ambiguous replacements cannot be applied.
- **Review** uses a separate read-only Codex invocation to evaluate the candidate. A veto blocks the edit. Review the VS Code diff yourself before applying. Changes stay in the editor until saved.
- **Verification** runs the bundled demo checks on request. For other projects, review the suggested checks and run your own test suite.
- **History** keeps 12 recent file names, timestamps, modes and statuses in local workspace state.

Use only trusted, non-sensitive projects. File filtering and basic redaction are incomplete. The selected source and report go to the configured model as supplied. Read-only Codex sessions can read workspace files. Review model output and scripts before running them.

## GitHub

Install Git and GitHub CLI, run `gh auth login` and open a folder with a GitHub origin. **GitHub → Refresh from GitHub** lists up to five open PRs for the first workspace folder. **Compare pushed branch** opens GitHub for review. Commit and push your changes before comparing. The dashboard never pushes or merges by itself.

## Development

Run `npm test` with Node.js 22+. The offline suite covers retrieval, path filtering, repair validation, reviewer veto, fixture execution, dashboard script syntax and GitHub parsing. Live model calls require separate credentials. There are no runtime npm dependencies.

Build a VSIX with `npx @vscode/vsce package --no-dependencies --skip-license`.
