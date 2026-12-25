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
click **Import** (the arrow into the tray) in the sidebar footer and pick that
file. **Export**, next to it, writes the same format, so you can carry it back.

## Where your data lives

In the browser's `localStorage`, on that machine, under the key
`momentum.store`. It is never sent anywhere — there is no server and no
account. Clearing the browser's site data clears it, so export anything you
care about.

## What is here and what is not

Today, Calendar (drag a task to another day to reschedule it), a List /
Timeline switch on every task list (the Mac app's Gantt chart, showing what
that list shows: drag bars and their ends), Documents
(notes, each optionally encrypted with a 4-digit PIN; see vault.js), Upcoming,
Learning, All tasks, projects, tags, quick capture with the full date parser
and a category for each item (project, learning, event or task),
checkpoints, both themes, import and export.

Not yet ported: the board view, task detail pages,
reminders, and the menu-bar companion. Those need the native shell.

## The native Windows app

`src-tauri/` wraps this folder as a real desktop app. The difference that
matters is storage: the native build keeps a plain `store.json` in the OS
app-data directory instead of `localStorage`, so your data survives clearing a
browser and sits somewhere you can back up.

| | Browser | Native |
|---|---|---|
| Data | `localStorage` | `%APPDATA%\com.piyush.momentum\store.json` |
| Import / export | File picker and download | Real open and save panels |
| Quick capture | `Ctrl K` in the window | `Ctrl + Shift + Space` anywhere, unless another app already uses it |
| Links | New tab | Your actual default browser |

`web/platform.js` is the only file that knows which of the two it is in.
Everything else calls the same functions and never finds out.

### Getting the installer

Builds run on a Windows runner in GitHub Actions, because a Windows `.exe`
cannot sensibly be cross-compiled from a Mac.

- **Actions → Desktop build → Run workflow** gives you `.msi` and `.exe`
  installers as downloadable artifacts.
- **Pushing a tag** like `v1.1` attaches them to a *draft* release, for you to
  check and publish yourself.

### Building it yourself

Needs [Rust](https://rustup.rs) and, on Windows, the Microsoft C++ build tools.

```
cargo install tauri-cli --version "^2"
cargo tauri build
```

Run `cargo tauri dev` for a live window while editing `web/`.

### Signing

The installers are unsigned, so Windows SmartScreen shows "Windows protected
your PC" the first time: **More info → Run anyway**. This is the same wall
macOS Gatekeeper puts up, and the fix is the same kind of money — a Windows
code-signing certificate costs more per year than Apple's $99 programme.
Nothing is wrong with the app; Microsoft has simply never seen it before.
