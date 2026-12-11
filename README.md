# Study for Windows (v2.1.15)

An offline, sleep-safe Windows port of **Study** built with **Tauri v2** (Rust + React/TypeScript + SQLite).

## Highlights

- **Single authoritative Rust timer** shared between the window and Windows System Tray.
- **Sleep, lid-closure, display-off, and lock safety**:
  - Dual monotonic clocks: `QueryUnbiasedInterruptTime` (excludes sleep) + `QueryInterruptTime` (catches wake gaps > 1.5s).
  - Win32 `WM_POWERBROADCAST` (`PBT_APMSUSPEND`, `GUID_LIDSWITCH_STATE_CHANGE`, `GUID_CONSOLE_DISPLAY_STATE`) and `WM_WTSSESSION_CHANGE` (`WTS_SESSION_LOCK`, `WTS_CONSOLE_DISCONNECT`).
  - Distinguishes desktop PCs (no lid) from laptops where lid monitoring fails to initialize.
  - Opening the lid, waking, or unlocking never auto-resumes a paused session.
- **Privacy-first inactivity check**: Reads only idle duration via Win32 `GetLastInputInfo` — no keylogging, camera, screen recording, or network calls.
- **Local SQLite persistence** (`%APPDATA%\Study\study.db`) with WAL mode, atomic commits, `.recovery` backups for unreadable sections, and 5-second active checkpoints.
- **Full Study 2.1.15 feature set**: Stopwatch, Focus, Break (countdown & stopwatch), Pomodoro auto-balanced & fixed blocks, editable subject & session details while running, Next-session notes, Daily & Weekly goals, 10-minute daily minimum rule, 2-hour rest overnight study-day rollover, Progress bar/line charts, Day Scene labels, To-do + period/tomorrow notes, Personal Tips, synthesized WAV chimes, and Windows Toast notifications.

## Download & Install

Push to `main` (or trigger the **Build Study for Windows** workflow in GitHub Actions) to get two artifacts:
1. **`Study-Windows-Installer`** (`Study_2.1.15_x64-setup.exe`) — **Recommended** so Start Menu shortcuts and Windows Toast notifications work reliably.
2. **`Study-Windows-Portable`** (`Study-Windows-Portable.zip`) — Optional standalone `Study.exe` for Windows 10/11 PCs that already have Edge WebView2.

*(Note: Unsigned builds trigger Windows SmartScreen on first launch — click **More info → Run anyway** once.)*

## Windows Laptop Acceptance Checklist

1. **Lid closure test (primary)**: Start a timer, study for 2 minutes, close the laptop lid for 1–10 minutes, then reopen. The timer must still be paused near 2 minutes and never auto-resume.
2. **Lid closed while awake**: Repeat with an external display or Windows lid action set to *"Do nothing"*.
3. **Sleep, display off, and Win+L lock**: Verify each pauses tracking and never auto-resumes on unlock/wake.
4. **System tray keep-alive**: Close the window while tracking; reopen from the System Tray and confirm tracking continued.
5. **Notifications & chimes**: Verify a silent completion toast appears when chimes are Off, and clicking it brings Study to the front without resuming the timer.
