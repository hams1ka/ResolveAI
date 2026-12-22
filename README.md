# ResolveAI

Investigate a checkout outage from VS Code. ResolveAI gives Codex an incident report and the active file, asks it to inspect local evidence, and opens a diff for one proposed repair.

## Try the incident

Use desktop VS Code 1.90+, Node.js 22+ and an authenticated Codex CLI on PATH. Check `codex login status` in the editor terminal. Only open trusted projects. Workspace content may be sent to the configured model provider. Remove credentials and sensitive logs first.

1. Open this repository in VS Code and press F5. In the new window open `checkout.js`.
2. Run `node verify.js` in that window's terminal. The order without a coupon triggers a TypeError.
3. Run **ResolveAI: Investigate Incident** from the Command Palette. Drag the ResolveAI view header to the secondary side bar to place it on the right.
4. Enter “POST /checkout returns 500. Check incident.log and runbook.md and explain why.” Click **Investigate active file**.
5. Review the cited evidence and diff. Click **Apply reviewed change**, save checkout.js, then click **Run demo checks**. Expect both cases to pass. Undo the edit and save to reset the demo.

## Design and limits

The extension starts an ephemeral read-only Codex CLI process. The model chooses which workspace evidence to inspect. The extension requires one unique matching snippet and checks for stale edits before applying. Verification runs in the terminal on your machine with your permissions. Inspect the test script first.

Run `npm test` from the repository root for offline tests. They use a fixed repair, without a model call. The demo source deliberately contains a bug. Real model results vary. This prototype has no persistent index, deployment automation or automatic GitHub writes.
