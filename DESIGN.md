# Privacy and architecture

## Scope

The main constraint is a usable private timeline on an ordinary laptop. Electron owns the interface and session state. A Swift helper isolates window capture and Vision OCR. A small C++ runner links llama.cpp statically for CPU inference. The design uses the available macOS APIs for one supported platform. Windows would require its own permission, foreground, and OCR adapter plus independent packaging and tests.

## The recording boundary

1. The [sandboxed renderer](app/ui) asks for eligible windows only when the user opens the picker. A narrow [preload](app/preload.cjs) sends commands to the main process. The renderer can submit only IDs from a freshly enumerated list. The main process filters the list and retains selected sources in memory.
2. [Recorder](app/recorder.cjs) requires a separate start action. Capture runs serially. Defaults are a ten-second delay after processing and double that on battery. Idle time of two minutes or serious thermal pressure suspends sampling. A pause invalidates unfinished work and stops the capture and embedding helpers. No approval survives a restart, lock, sleep, or end of session.
3. [Capture.swift](native/Capture.swift) uses the system Screen Recording permission. It checks frontmost app, window order and approved identity before requesting a ScreenCaptureKit screenshot of one window. It checks again afterward. A small grayscale comparison skips similar frames before OCR. The longest edge is capped at 1,920 pixels. Vision recognizes text locally and ImageIO encodes JPEG.
4. The [policy](app/policy.cjs) excludes unlisted apps, sensitive title patterns and user-entered terms. It scans recognized text before persistence or AI processing. A rejected image and OCR result can exist transiently in RAM. No filter can reliably detect everything. Rapid content changes, embedded tabs, misleading titles and missed OCR can defeat these checks. Changed content under an unchanged title remains in scope. Do not approve sensitive windows.

## Storage and deletion

[Vault](app/vault.cjs) stores encrypted records in SQLite. A random 256-bit data key is wrapped using [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with the macOS Keychain. The wrapped key and database live under the application's user data directory in `Private/`. Missing secure storage or a missing key for an existing database stops startup. There is no recovery service.

Each screenshot and each metadata record has an independent AES-256-GCM nonce and authentication tag. Associated data binds ciphertext to its row and purpose. Protected metadata includes titles, apps, timestamps, sessions, bookmarks, OCR, and embeddings. Settings are encrypted too. SQLite schema, random identifiers, row count, ordering, file sizes and filesystem timestamps can reveal usage patterns.

A contentless FTS5 index and search vectors are rebuilt in memory. SQLite temporary storage is set to memory. The app keeps no separate thumbnail files or chat logs. An unlocked session, a compromised user account, memory inspection, OS swap, and backups remain outside this protection. The app does not add a separate biometric lock.

By default, records expire after 30 days or when encrypted payloads exceed 5 decimal GB. The cap excludes SQLite overhead, temporary transaction space, and the software itself. Cleanup runs at startup, on insertion, after settings changes and every minute while running. Bookmarks expire too. Deleting records removes the ciphertext, in-memory search entries and vectors. It clears previews and assistant results. SQLite uses secure deletion and full auto-vacuum. Deletion cannot guarantee forensic erasure on SSDs or removal from backups.

## Retrieval and generation

[Jobs](app/jobs.cjs) runs local helpers over anonymous pipes, with timeouts, bounded buffers and one live job per role. Prompts and OCR are never passed as command-line arguments. MiniLM generates normalized 384-value embeddings over the leading text, limited to 256 tokens. Semantic similarity uses a linear cosine search. Keyword search uses FTS5 with app and title weighting. The timeline and keyword index operate independently of generation. A failed embedding falls back to keyword indexing.

The assistant recognizes common English date and time phrases, ranks matches, and sends up to five short excerpts to Qwen3 0.6B Q8_0. Broad summaries sample the period. The model uses a 4,096-token context and up to 180 generated tokens. The runner exits after each job, releasing model memory. This trades repeated startup costs for low background usage. The compact model helps on smaller machines. Its context, reasoning and factual reliability are limited. Date parsing is heuristic. Retrieval may miss rare wording, short edits, non-English text or evidence beyond the excerpts. OCR is untrusted data. Model responses are rendered as text, with no tools, code execution, or automatic actions. Check source links before relying on an answer.

## Network and distribution

The app has no update client, analytics, remote model API, HTTP listener, or sign-in. The renderer uses an in-memory session, sandbox, context isolation, disabled Node integration, no remote navigation, and a content security policy with connections disabled. A request filter rejects network URLs. Electron background networking and component updates are disabled. Production fuses restrict Node environment flags, inspection and application loading. These application controls are not a system-wide firewall. OS services and other programs are outside the app's control.

Only the build scripts download dependencies. The release contains checksummed model weights and the [third-party license notices](THIRD_PARTY.md). The disk image is ad hoc signed at the application level. Verify distribution checksums and respect platform policy.
