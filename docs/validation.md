# Incident validation

[Watch the 49-second offline walkthrough](demo.mp4) · [Project overview](../README.md)

## Two controlled regressions

These experiments use copies of public JavaScript libraries. The upstream projects did **not** ship the faults described below. Each case changes one constant in memory, keeping the original checkout intact.

| Source snapshot | Introduced change | Symptom | Baseline | Fault present | Restored |
|---|---|---|---:|---:|---:|
| [ms 2.1.3](https://github.com/vercel/ms/tree/1c6264b795492e8fdecbc82cb8802fcfbfc08d26) | Minute multiplier 60 → 6 | 2m produced 12,000 instead of 120,000 ms | 4/4 | 1/4 | 4/4 |
| [bytes 3.1.2](https://github.com/visionmedia/bytes.js/tree/9ddc13b6c66e0cb293616fba246e05db4b6cef4d) | KB shift 10 → 9 | 2KB produced 1,024 instead of 2,048 bytes | 4/4 | 2/4 | 4/4 |

The first case probes 1s, 2m, 1h and 1d. The second probes 1KB, 2KB, 1MB and 512B. The local run exercised ranked passage retrieval, exact snippet replacement and regression checks. It used known repairs and did not measure AI repair accuracy. The eight probes are not the upstream test suites.

## Reproduce

Run from the repository root in a trusted environment with Git and Node.js 22+. Use a new directory for the two public copies.

```sh
git clone --depth 1 --branch 2.1.3 https://github.com/vercel/ms.git ../resolve-cases/ms
git clone --depth 1 --branch 3.1.2 https://github.com/visionmedia/bytes.js.git ../resolve-cases/bytes
node tests/external.cjs ../resolve-cases
```

The harness checks each entry file’s SHA-256 digest after line-ending normalization before running probes. Do not substitute untrusted code. Node’s VM is not a security boundary.

**Optional live evaluation.** With Codex authenticated on PATH, append `--live`. Two investigations use up to six model calls and can incur usage charges. The model receives public source excerpts and the simulated incidents. The harness compares reviewed candidates against the pinned originals. It only runs a candidate when its text exactly matches that original. Alternative valid repairs can fail this strict comparison.

## Docker on Windows

Run `node scripts/check-docker.cjs` from a terminal under the same Windows account as Docker Desktop. It checks the local context, requests startup when needed, pulls the Linux Node 22 Alpine image if missing, and runs the container integration test. A passing CI job confirms the hosted runner, not the local Docker installation.

## What was independently verified

- A [GitHub Actions run](https://github.com/hams1ka/ResolveAI/actions/runs/52126398662) passed 23 tests, including the real Docker integration check.
- ResolveAI’s GitHub publishing module opened [PR #5](https://github.com/hams1ka/ResolveAI/pull/5) for a line-ending fix. The PR was later merged.
- A separate live checkout check returned a reviewer-approved edit with four evidence references. No generated checkout code ran during that check.
- The silent walkthrough uses rendered dashboard panels, explanatory captions and real test outputs from the predefined webhook example.
