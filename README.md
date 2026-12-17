# AI Rewind

AI Rewind is an Electron desktop app for finding past work in windows you choose. It saves periodic snapshots, recognizes text, and answers questions from a private timeline. Everything needed for capture, search, and inference ships in the app. There is no account, model download at first launch, server, or API key.

[Download for Apple Silicon](https://github.com/RDaou05/AI-Rewind/releases/latest) · [Privacy and architecture](DESIGN.md) · [Test results](TESTING.md) · [Third-party notices](THIRD_PARTY.md)

## Install

Requires an Apple Silicon Mac running macOS 14.2 or newer. The application takes about 1 GB plus history. The default history limit is 5 GB. Leave additional free space for database transactions. Tested on a Mac with 16 GB of unified memory. No dedicated GPU is required.

1. Download the DMG and `SHA256SUMS.txt` from the same release. From their folder, run `shasum -a 256 -c SHA256SUMS.txt` and check for `OK`.
2. Open the disk image and drag AI Rewind into Applications.
3. Launch AI Rewind. This build is ad hoc signed and has no Apple notarization. Gatekeeper may block it. Follow your device's software policy. If your organization requires notarized apps, ask your administrator about approved deployment.
4. Choose **New session** to request the macOS Screen Recording permission. If macOS requests a restart, reopen the app. Permission alone never starts a recording.

Only record content you are authorized to retain. Check work or school policy first. Avoid windows that contain secrets, financial information, or sensitive documents.

## Record and recall

- Open a named document in a supported app. Choose its window, then select **Start recording**. Each approval lasts for the current session only. Switch back to the approved window. The first snapshot may take a few seconds.
- Look for the floating **Recording** panel and the menu bar **REC** label. Click **Pause** on the panel or in the app. **⌘ ⇧ F8** ends the session and clears approvals. If the shortcut cannot be registered, recording is unavailable.
- Closing the timeline leaves the menu bar app running. Use the square stop button, the global shortcut, or Quit to end capture. Locking or sleeping ends the session. Hiding the app pauses it.
- Use **⌘ K** to search. Keyword mode matches all words, including app names and titles. Add double quotes for exact phrases. Semantic mode finds related English text. Filter by date, time, app, or session.
- Drag the timeline scrubber or use the arrow keys. Click a screenshot to enlarge it. Switch to **Extracted text** to inspect OCR, or bookmark a moment to find it again.
- In **Ask Rewind**, try “What did I work on yesterday afternoon?” or “Find the error in my project last Tuesday.” The assistant searches the full history and links back to its evidence. It can miss context or give a wrong answer. Verify important details in the original snapshots.
- Delete individual moments and sessions in the timeline. Use **Settings** to delete a period or all history, set additional exclusions, and change the interval, image quality, retention, storage cap, battery behavior, and answer CPU threads. Saving settings ends the current session.

## Supported windows

Eligible apps include TextEdit, Preview, Pages, Numbers, Keynote, Xcode, VS Code, Word, Excel, PowerPoint, Sublime Text 4, BBEdit, Typora, Freeform, and Obsidian. See [the bundle ID allowlist](app/policy.cjs). Windows need a nonempty title. A window is eligible only while its owner, process ID, window ID, and title match the approval and it is frontmost. Switching tabs, renaming a document, or an editor changing the title can interrupt capture. End the session and reselect the window to approve a changed title.

Browsers, password managers, terminals, and other unlisted apps are excluded. Private tabs and financial sites cannot reliably be distinguished by a generic window title. The app never requests a full display, microphone, camera, keystroke, or clipboard recording. Embedded content inside an approved editor may still be visible. **Automated exclusions cannot guarantee protection.**

This release targets Apple Silicon macOS. There is no Windows or Intel Mac binary.

## Build locally

Use a recent Node.js with `node:sqlite` and npm (tested with Node 25), Apple development tools with the macOS SDK, Swift, Python 3, and CMake. If CMake is missing, the setup script installs it into a project-local Python environment. Prepare and package require internet access to fetch build dependencies. Model revisions, hashes, and the llama.cpp source archive are pinned in [prepare.sh](scripts/prepare.sh).

```sh
npm ci
npm run prepare:local
npm start
```

Quit the development app before running UI tests. Use `npm test`, `npm run smoke`, `bash scripts/window-test.sh` (macOS 14.4+), and `node tests/benchmark.cjs`. Run `npm run dist` to create the application bundle, DMG, and SHA-256 file in `dist/`. Run `bash scripts/check-bundle.sh` to verify the package.

The build copies a fixed list of files into an empty staging directory. Keep real recordings, local profiles, signing material, and private files outside the project. Do not attach screenshots, OCR text, or vaults to public issues.
