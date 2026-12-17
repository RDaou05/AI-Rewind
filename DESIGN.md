# Privacy and architecture

## Scope

The main constraint is a usable private timeline on an ordinary laptop. Electron owns the interface and session state. A Swift helper isolates display capture and Vision OCR. A small C++ runner links llama.cpp statically for CPU inference. The design uses the available macOS APIs for one supported platform. Windows would require its own permission, capture, and OCR adapter plus independent packaging and tests.

## The recording boundary

1. The [sandboxed renderer](app/ui) shows the geometry of every active desktop before consent. No window list, previews, or pixels are needed for this step. The [main process](app/main.cjs) assigns a one-time token to the display set. The start button requests macOS Screen Recording access through the native helper. The recorder compares the complete set again before starting. Abandoned and stale requests cannot start a session.
2. [Recorder](app/recorder.cjs) runs one sample at a time. The floating control and menu bar indicate active recording. A pause invalidates pending jobs and cancels screenshot and indexing helpers. A stop, display addition or removal, sleep, lock, or restart clears approval. Sampling waits after two idle minutes or serious thermal pressure.
3. [Capture.swift](native/Capture.swift) uses a ScreenCaptureKit display filter with an empty exclusion list for each independent display. It includes the menu bar and cursor and does not record audio. Each image is scaled proportionally to at most 2,560 pixels on its longest edge. It takes the screenshots in quick succession before OCR, so the shared timestamp represents the sampling interval, not exact frame synchronization. The native helper rechecks the approved set around acquisition and OCR. Changed geometry or missing displays invalidate the interval.
4. Luminance comparison, OCR, JPEG encoding and embeddings operate independently per screen. [User exclusions](app/policy.cjs) match recognized text on each display. A matching screen is discarded before embedding or storage. OCR can miss terms, and screenshots and OCR can exist transiently in RAM. There is no browser, password manager or automatic secret filter in this mode. Any visible content may be recorded, including an open Rewind preview. A later snapshot can contain an image of an earlier moment. Pause when reviewing private content.
5. The database commits the retained display images together. Screen labels replace foreground app names on new records. The original encrypted schema remains readable. No settings enable automatic recording on startup.

## Storage and deletion

[Vault](app/vault.cjs) stores encrypted records in SQLite. A random 256-bit data key is wrapped using [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with the macOS Keychain. The wrapped key and database live under the application's user data directory in `Private/`. Missing secure storage or a missing key for an existing database stops startup. There is no recovery service.

Each screenshot and each metadata record has an independent AES-256-GCM nonce and authentication tag. Associated data binds ciphertext to its row and purpose. Protected metadata includes titles, apps, timestamps, sessions, bookmarks, OCR, and embeddings. Settings are encrypted too. SQLite schema, random identifiers, row count, ordering, file sizes and filesystem timestamps can reveal usage patterns.

A contentless FTS5 index and search vectors are rebuilt in memory. SQLite temporary storage is set to memory. The app keeps no separate thumbnail files or chat logs. An unlocked session, a compromised user account, memory inspection, OS swap, and backups remain outside this protection. The app does not add a separate biometric lock.

By default, records expire after 30 days or when encrypted payloads exceed 5 decimal GB. The cap excludes SQLite overhead, temporary transaction space, and the software itself. Cleanup runs at startup, on insertion, after settings changes and every minute while running. Bookmarks expire too. Deleting records removes the ciphertext, in-memory search entries and vectors. It clears previews and assistant results. SQLite uses secure deletion and full auto-vacuum. Deletion cannot guarantee forensic erasure on SSDs or removal from backups.

## Retrieval and generation

[Jobs](app/jobs.cjs) runs local helpers over anonymous pipes, with timeouts, bounded buffers and one live job per role. Prompts and OCR are never passed as command-line arguments. MiniLM generates normalized 384-value embeddings over the leading text, limited to 256 tokens. Semantic similarity uses a linear cosine search. Keyword search uses FTS5 with app and title weighting. The timeline and keyword index operate independently of generation. A failed embedding falls back to keyword indexing.

The assistant recognizes common English date and time phrases, ranks matches, and sends up to five short excerpts to Qwen3 0.6B Q8_0. Broad summaries sample the period. The model uses a 4,096-token context and up to 180 generated tokens. The runner exits after each job, releasing model memory. This trades repeated startup costs for low background usage. The compact model helps on smaller machines. Its context, reasoning and factual reliability are limited. Date parsing is heuristic. Retrieval may miss rare wording, short edits, non-English text or evidence beyond the excerpts. OCR is untrusted data. Model responses are rendered as text, with no tools, code execution, or automatic actions. Check source links before relying on an answer.

For recent activity questions, [recall](app/recall.cjs) looks for chronological evidence in the encrypted timeline. For app questions it checks up to 100 saved records, with a second OCR pass over the top of up to four saved images if needed. The helper receives the stored JPEG over a pipe. This works while recording is off. New captures include a higher accuracy menu bar OCR pass before exclusions. No app launch log or background window inventory is collected.

For recent prompt questions the app examines up to 80 newest keyword matches for visible chat text. It uses speaker labels and other chat cues to find candidate passages for the on-device model and checks quotes against recognized text. The result links to the source moment. Unlabelled text may be misattributed. Neither screen order nor message position proves submission order. The assistant does not open chat files or read keystrokes.

## Network and distribution

The app has no update client, analytics, remote model API, HTTP listener, or sign-in. The renderer uses an in-memory session, sandbox, context isolation, disabled Node integration, no remote navigation, and a content security policy with connections disabled. A request filter rejects network URLs. Electron background networking and component updates are disabled. Production fuses restrict Node environment flags, inspection and application loading. These application controls are not a system-wide firewall. OS services and other programs are outside the app's control.

Only the build scripts download dependencies. The release contains checksummed model weights and the [third-party license notices](THIRD_PARTY.md). The disk image is ad hoc signed at the application level. Verify distribution checksums and respect platform policy.
