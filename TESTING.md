# Release checks

These checks used synthetic content on an eight-core Apple Silicon Mac with 16 GB unified memory running macOS 26.3. Results are samples, not guarantees. No private desktop windows or saved user histories were needed.

## Automated coverage

| Command | What it checks |
| --- | --- |
| `npm test` | 32 tests covering all-display consent, stale consent, changed display sets, per-screen exclusions, rollback of multi-display batches, encrypted persistence, tag failures, swapped images, unavailable keys, literal and phrase queries, Unicode, filters, deletion, retention, stale search hits, policy, cancellation, permission failures, missing vectors, time parsing, missing evidence and answer checks |
| `node tests/recall-model.cjs` | Verify a synthetic chat and re-read a generated JPEG menu using the native helper, encrypted in-memory vault and bundled Qwen model |
| `npm run smoke` | Electron main, preload, sandbox, renderer, Keychain wrapping, private temporary profile, generated OCR fixture, approval and cancellation, floating indicator, pause, resume, stop, two-screen timeline, keyword and semantic search, bookmarks, Qwen answer, citation navigation, deletion, settings, blocked outbound fetch |
| `bash scripts/display-test.sh` | Exercise the native collection loop with two generated screens, different OCR results, a change on just one display, and simulated disconnection. On macOS 14.4+, also construct ScreenCaptureKit filters for the current-process display inventory |
| `node tests/benchmark.cjs` | Generate a sample image, OCR and duplicate check, CPU embeddings, insert 1,000 synthetic rows, reopen, search, ask a question over five sources, remove everything |
| `npm run dist` | Input digests, compilation, explicit staging, Electron fuses, ad hoc signature verification, local path check, disk image integrity and checksum generation |
| `ISOLATED_SMOKE=1 bash scripts/check-bundle.sh` | Package inventory, signature, helper names, fuses, native display detection, embedded app code and packaged models in the existing Electron test runtime |

Version 1.1.2 tests include recency ordering, duplicate startup, denied access followed by fresh consent, user and assistant attribution, invented model quotes, missing evidence, deletion and filters. The Electron test exercises both recent questions through the renderer. Set `REWIND_TEST_SHORTCUT=mock` for the synthetic test when an existing production copy owns the emergency stop shortcut. This only affects the test harness.

Version 1.1.0 detected two active displays and built two ScreenCaptureKit filters. The native test uses generated images in place of physical monitor contents. The Electron test exercises the real confirmation panel with a synthetic display list, permission response and frames. Its optional preview images are confined to ignored `build/`. The isolated package test runs the release ASAR and helpers under the local Electron test runtime in a temporary profile, so the ad hoc application does not need to request access to an existing Keychain item during verification.

## Measured examples from the 1.0 baseline

| Operation | Observed |
| --- | ---: |
| Idle Electron working sets summed across five processes, empty timeline | 497 MiB |
| Synthetic native capture and OCR process, peak RSS | 79 MiB |
| Short MiniLM job, peak RSS | 60 MiB |
| Short Qwen3 0.6B CPU answer, peak RSS | 1.66 GiB |
| Insert 1,000 synthetic moments | 422 ms |
| Reopen and rebuild in-memory search | 23 ms |
| Keyword and session query | 2.1 ms |
| Vector scan with query vector prepared | 1.8 ms |
| Five-source short answer including embedding and model startup | 1.83 s |
| Delete 1,000 rows | 90 ms |
| SQLite size before and after deletion | 29,798,400 → 20,480 bytes |

The working set sum may double-count shared pages. Peak resident memory includes mapped model files. The inference runner uses CPU only. Model processes exit after a job. The smoke fixture and repeated benchmark rows are small, with far less text and visual variety than a full working day. Long histories increase memory, rebuild time and linear vector search costs. A benchmark answer initially omitted the requested year. The prompt was revised and the test checks that the year appears.

## Remaining validation

- Live pixel capture from real monitors, interactive permission prompts, upgrade access to an existing Keychain item and organizational restrictions remain unverified in 1.1.0. The automated tests do not grant permissions or alter privacy settings.
- There was no full battery run, sustained 8 GB stress test, packet-level network audit, or independent security review. The 1.1.0 smoke test checks that a renderer fetch is blocked.
- Only the tested macOS version and CPU are measured. No claim is made about Intel Macs, Windows, or every OS version allowed by the deployment target.
- A Developer ID distribution certificate and Apple notarization were unavailable. Ad hoc signatures provide local integrity checks. Rebuilding may cause macOS to request fresh Keychain or recording approval.

## Launch regression checks

A pre-release bundle failed because the Electron helper names no longer matched the app's bundle name. The packager now produces the executable and helpers together under a consistent name. The verifier checks the helper paths before launching anything.

A fixed-delay test could terminate a slow first launch while its windows were still loading, triggering an ambiguous startup error. The verifier now waits for the visible timeline to finish its first search, checks for a renderer and an empty encrypted store, and repeats the launch with the same isolated profile. Startup errors report which stage failed. Use `VERIFY_BUNDLE=1 npm run dist` to require this check before disk image creation.
