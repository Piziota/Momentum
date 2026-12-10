# Momentum on Windows (and anywhere else)

This folder is Momentum rebuilt for the browser. It exists because the Mac app
is SwiftUI and AppKit, which are Apple-only — about 87% of that codebase cannot
leave macOS. What *does* travel is the thinking: the capture parser, the data
model and the store format are ported here, and `tools/parser-parity.mjs`
checks the JavaScript parser still agrees with the Swift one case for case.

**The same `store.json`.** The browser build reads and writes the exact shape
the Mac app writes, so an export from one opens in the other with nothing lost.

## Running it on Windows today

No install, no build step, no dependencies.

1. Download or clone this repository.
2. Open a terminal in the `web` folder and serve it:

   ```
   python -m http.server 8765
   ```

3. Open `http://localhost:8765` in Edge or Chrome.

Opening `index.html` directly from the file system will not work — the app is
built from ES modules, which browsers refuse to load over `file://`. Any static
server will do; the Python one is just what Windows usually has to hand.

## Moving your Mac data across

In the Mac app: **File → Export → Full Backup (JSON)**. In the browser build,
click the **⬆** button in the sidebar footer and pick that file. The **⬇**
button exports again, in the same format, so you can carry it back.

## Where your data lives

In the browser's `localStorage`, on that machine, under the key
`momentum.store`. It is never sent anywhere — there is no server and no
account. Clearing the browser's site data clears it, so export anything you
care about.

## What is here and what is not

Today, Upcoming, Learning, All tasks, projects, tags, quick capture with the
full date parser, checkpoints, both themes, import and export.

Not yet ported: the board, calendar and timeline views, task detail pages,
reminders, and the menu-bar companion. Those need the native shell.

## The next step

This folder is meant to be wrapped by [Tauri](https://tauri.app), which turns
it into a real Windows `.exe` (and a Linux build) of about 10 MB, with a proper
file on disk instead of `localStorage`, a global hotkey and native
notifications. The UI is deliberately dependency-free so that wrapping it
changes the storage layer and nothing else.

One thing worth knowing before shipping a `.exe`: Windows SmartScreen warns on
unsigned applications exactly as macOS Gatekeeper does, and a Windows
code-signing certificate costs more per year than Apple's developer programme.
