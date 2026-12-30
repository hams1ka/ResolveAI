# ResolveAI release notes

## 0.6.0 · 2026-12-31

- Added pagination, retry and inventory incidents to the offline lab.
- Added terminal replay, JSON output and regression counts in reports.
- Reject missing or mismatched case results and require each simulation to reproduce the failure before offering the edit.

## 0.5.0 · 2026-12-28

- Search React, CommonJS and ES module files, including words inside camelCase and snake_case names.
- Exclude binary data and redirected files from evidence collection. Filter more credential patterns in logs. Check the selected source and incident text yourself before sending them to Codex.
- Hold a proposed repair when evidence citations are missing, the review has no rationale, or the patch lacks a verification plan.
- Preserve local line endings when applying multiline model suggestions.
- Use **History → Clear history** to remove saved workspace entries. The current investigation remains open.
- [Replay the webhook demo](docs/demo.mp4) or [run the external validation cases](docs/validation.md).
