# AI Rewind

AI Rewind is an Electron desktop app for finding past work across all your displays. It saves periodic snapshots, recognizes text, and answers questions from a private timeline. Everything needed for capture, search, and inference ships in the app. There is no account, model download at first launch, server, or API key.

[Download for Apple Silicon](https://github.com/RDaou05/AI-Rewind/releases/latest) · [Privacy and architecture](DESIGN.md) · [Test results](TESTING.md) · [Third-party notices](THIRD_PARTY.md)

## Install

Requires an Apple Silicon Mac running macOS 14.2 or newer. The application takes about 1 GB plus history. The default history limit is 5 GB. Leave additional free space for database transactions. Tested on a Mac with 16 GB of unified memory. No dedicated GPU is required.

1. Download the DMG and `SHA256SUMS.txt` from the same release. From their folder, run `shasum -a 256 -c SHA256SUMS.txt` and check for `OK`.
2. Open the disk image and drag AI Rewind into Applications.
3. Launch AI Rewind. This build is ad hoc signed and has no Apple notarization. Gatekeeper may block it. Follow your device's software policy. If your organization requires notarized apps, ask your administrator about approved deployment.
4. Choose **New session**. Check the display count and dimensions, then explicitly start recording. macOS may request Screen Recording access. If macOS asks for a restart, reopen AI Rewind and start a new session. Permission alone never starts a recording.

Upgrading from 1.0 preserves the existing storage format. The updated ad hoc signature may trigger a macOS Keychain authorization prompt. Keep your original history and key files together. No security setting changes are part of the build or tests.

### If macOS asks again after an update

An enabled Screen Recording entry can still refer to a previous [ad hoc signature](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements). If recording fails after an update, quit with **⌘Q**. In **System Settings → Privacy & Security → Screen & System Audio Recording**, select the old AIRewind entry and remove it with **−**. Use **+** to add the exact app you plan to open, then enable it. Launch that copy directly from Finder and confirm the displays again. If access is managed by your organization, contact your administrator. Leave the Keychain item and history files in place.

## Record all displays

**Everything visible on every active screen can be saved**, including private browsing, authentication prompts, notifications, and previously viewed history. Only record content you are authorized to retain. Pause before opening anything sensitive. There is no automatic app or sensitive-word blocklist in all-display mode. Any explicit exclusions saved in Settings still apply, subject to OCR accuracy.

- Choose **Record all displays…** and confirm the listed screens with one start button. No individual window selection is required. The main screen is Display 1. Mirrored outputs share a desktop. Connecting or removing a display ends the session. Check the new list before starting again.
- Look for the floating **Recording all screens** indicator and the menu bar **REC** label. Click **Pause** to suspend recording. Use **Resume** in the app or menu bar. Click **Stop** or press **⌘ ⇧ F8** to end the session and clear approval. If the shortcut cannot be registered, recording stays unavailable.
- Closing the timeline leaves the menu bar app running. Hiding the app pauses it. Locking or sleeping ends the session. After two idle minutes or during serious thermal pressure sampling waits until conditions improve.
- Rewind saves periodic snapshots, without audio or continuous video. Each display gets a separate timeline entry at the same sample time. Unchanged displays are skipped independently. The interval defaults to ten seconds after each sample and doubles on battery by default. macOS can withhold protected content.
- Use **⌘ K** to search. Keyword mode matches all words. Add double quotes for exact phrases. Semantic mode finds related English text. Filter by date, time, session or source. Sources are display numbers for new moments and app names for older window recordings.
- Drag the scrubber or use the arrow keys. Click a screenshot to enlarge it, switch to **Extracted text** to inspect OCR, or bookmark a moment.
- Ask a question such as “What did I work on yesterday afternoon?” in **Ask Rewind**. The assistant links to matching moments. Check important details against the original images.
- Delete individual moments or sessions in the timeline. **Settings** can delete a period or all history, skip screens containing custom OCR terms, and change capture and storage limits. Each display's image is separate. Delete the whole session or period to remove both screens together.

This release targets Apple Silicon macOS. There is no Windows or Intel Mac binary.

## Ask about recent activity

Ask “Which app was I using most recently?” or “What was my most recent AI prompt to Codex?” The assistant checks newer matches first and links to the saved screen. It uses the bundled local model and text from recorded screens. It has no connection to Codex, browser databases or chat history files.

The menu bar can show which app was active. It cannot establish when a process launched. A visible chat may be an old thread that you reopened. Rewind labels possible requests when the speaker is unclear. Check the linked screen to verify the text and context. A prompt that disappeared between samples may be absent from history.

## Build locally

Use a recent Node.js with `node:sqlite` and npm (tested with Node 25), Apple development tools with the macOS SDK, Swift, Python 3, and CMake. If CMake is missing, the setup script installs it into a project-local Python environment. Prepare and package require internet access to fetch build dependencies. Model revisions, hashes, and the llama.cpp source archive are pinned in [prepare.sh](scripts/prepare.sh).

```sh
npm ci
npm run prepare:local
npm start
```

Quit the development app before running UI tests. Use `npm test`, `npm run smoke`, `bash scripts/display-test.sh`, and `node tests/benchmark.cjs`. Run `npm run dist` to create the application bundle, DMG, and SHA-256 file in `dist/`. Run `ISOLATED_SMOKE=1 bash scripts/check-bundle.sh` to test the packaged code with synthetic screens. Without that flag the verifier opens the native application twice using a temporary profile, which may prompt for Keychain access.

For a fully cached build, set `OFFLINE_BUILD=1` and `ELECTRON_ZIP_DIR` to the directory containing the exact Electron ZIP for this version. The build verifies the archive and local model digests and fails on missing dependencies.

The build copies a fixed list of files into an empty staging directory. Keep real recordings, local profiles, signing material, and private files outside the project. Do not attach screenshots, OCR text, or vaults to public issues.
