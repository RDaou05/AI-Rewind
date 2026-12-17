# Release checks

These checks used synthetic content on an eight-core Apple Silicon Mac with 16 GB unified memory running macOS 26.3. Results are samples, not guarantees. No private desktop windows or saved user histories were needed.

## Automated coverage

| Command | What it checks |
| --- | --- |
| `npm test` | 16 tests covering encrypted persistence, tag failures, swapped images, unavailable keys, literal and phrase queries, Unicode, filters, deletion, retention, stale search hits, policy, cancellation, permission failures, missing vectors, time parsing, missing evidence and answer checks |
| `npm run smoke` | Electron main, preload, sandbox, renderer, Keychain wrapping, private temporary profile, generated OCR fixture, approval, floating indicator, pause, keyword and semantic search, bookmarks, Qwen answer, citation navigation, deletion, settings, blocked outbound fetch |
| `bash scripts/window-test.sh` | On macOS 14.4+, show a labeled synthetic window, select only that process's own window, check foreground identity, capture it using ScreenCaptureKit, run Vision and verify that a renamed window no longer matches |
| `node tests/benchmark.cjs` | Generate a sample image, OCR and duplicate check, CPU embeddings, insert 1,000 synthetic rows, reopen, search, ask a question over five sources, remove everything |
| `npm run dist` | Input digests, compilation, explicit staging, Electron fuses, ad hoc signature verification, local path check, disk image integrity and checksum generation |
| `bash scripts/check-bundle.sh` | Package inventory, signature, fuses, first launch and restart of an isolated profile, empty vault, main-process socket spot check, packaged OCR and MiniLM |

The smoke test substitutes the picker and frame source, with the rest of the pipeline running locally. The separate native test uses a real window belonging to the test program. The test driver may create UI previews only under ignored `build/`. The bundle check opens the actual app with a temporary user-data directory. A Keychain prompt can occur when launching a differently signed rebuild.

## Measured examples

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

- An approved third-party window under a real macOS Screen Recording grant, plus interactive denial, revocation and organizational restrictions, require a consenting device owner. The automated tests do not grant permissions or alter privacy settings.
- There was no full battery run, sustained 8 GB stress test, packet-level network audit, or independent security review. The network checks cover an attempted renderer fetch and a snapshot of the packaged main process's open sockets.
- Only the tested macOS version and CPU are measured. No claim is made about Intel Macs, Windows, or every OS version allowed by the deployment target.
- A Developer ID distribution certificate and Apple notarization were unavailable. Ad hoc signatures provide local integrity checks. Rebuilding may cause macOS to request fresh Keychain or recording approval.

## Launch regression checks

A pre-release bundle failed because the Electron helper names no longer matched the app's bundle name. The packager now produces the executable and helpers together under a consistent name. The verifier checks the helper paths before launching anything.

A fixed-delay test could terminate a slow first launch while its windows were still loading, triggering an ambiguous startup error. The verifier now waits for the visible timeline to finish its first search, checks for a renderer and an empty encrypted store, and repeats the launch with the same isolated profile. Startup errors report which stage failed. Use `VERIFY_BUNDLE=1 npm run dist` to require this check before disk image creation.
