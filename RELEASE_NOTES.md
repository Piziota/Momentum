Momentum is a personal manager for people running several things at once —
built around one problem: things get forgotten, and deadlines slip past.

**New in 1.1: Momentum runs on Windows.** There is also a full export, so your
data can leave the app whenever you want it to.

## Install on macOS

1. Download `Momentum-1.1-macos.zip` below, unzip it, drag **Momentum.app** to
   your **Applications** folder.
2. Double-click it. macOS will say it *can't be opened because Apple cannot
   check it for malicious software* — click **Done**.
3. Open **System Settings → Privacy & Security**, scroll to **Security** at the
   bottom, and click **Open Anyway**.

That third step is a one-time thing. The app is signed, but not *notarized* —
notarization needs a paid Apple Developer account. Everything here is open
source if you would rather build it yourself: `./build.sh` needs only the
Command Line Tools and takes about a minute.

Universal binary — runs natively on both Apple Silicon and Intel.
Requires macOS 13 (Ventura) or later.

## Install on Windows

Download `Momentum_1.1.0_x64-setup.exe` below and run it. Windows will say
**"Windows protected your PC"** — click **More info**, then **Run anyway**.

That warning is SmartScreen, and it appears because the installer is not signed
with a certificate, not because anything is wrong with it. A Windows
code-signing certificate costs several hundred dollars a year, which is the
same reason the Mac build is not notarized. `.msi` is there too if you prefer
it or need to deploy it.

Requires Windows 10 or later, 64-bit. About 1.3 MB.

The Windows app is the same product built on a different foundation: the
capture parser, the data model and the file format are shared, so an export
from the Mac app opens in it with nothing lost, and the other way round.
Reminders, the menu bar counter and the board, calendar and timeline views are
macOS-only for now.

## What it does

- **Tasks that break into checkpoints**, with progress derived from what's
  actually done rather than a number you type
- **Four views over the same data** — today's list, a kanban board, a month
  calendar, and a Gantt timeline you can drag
- **Categories** — a project, something you're learning and a one-day event
  each behave differently
- **A Learning shelf** for topics and the links you collect under them
- **Pages, tags, custom fields and dependencies**
- **A menu bar counter**, so the number is visible without opening anything
- **Reminders** the evening before, the morning of, and an hour before a timed
  deadline
- **⌃⌥Space from any app** to capture in about two seconds — type
  `Data Viz exam on 20 Nov #uni !high` and it files itself, or pick the date
  and time from the capture box
- **Bright and dark themes**, or follow the system
- **Export everything** — a full JSON backup, a readable Markdown copy, or CSV
  for a spreadsheet (⇧⌘E)

## Your data

One JSON file in `~/Library/Application Support/Momentum/`. No account, no
cloud, no telemetry, nothing to sign up for. Deleting the app never touches it.

## Known limits

- Single user, single Mac — no sync and no sharing
- No recurring tasks yet
- Not notarized, hence the one-time step above
