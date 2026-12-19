# Changelog

## 0.1.1

- Fix: holding a hotkey down switched the mode again and again. It now runs once per press.

## 0.1.0

First version.

- Tray icon and menu for charge mode (Normal, Conservation, Rapid charge) and power mode (Auto, Cool, Performance), built from the cached state and refreshed on hover and on menu open.
- Left-click toggles Conservation. The icon shows the charge mode; the tooltip shows both modes.
- Three global hotkeys (defaults `Ctrl+Alt+6`, `7`, `8`), editable in the settings window.
- Settings window: current modes, hotkey editor, start at login, copy diagnostics.
- Config in `config.json` with defaults merged in, atomic writes, and safe handling of bad JSON.
- Auto-update from GitHub Releases on the installed Windows app. The user starts the restart.
- Off Windows the app starts, makes no PowerShell call, and says "Needs a Lenovo laptop on Windows".

### Known gaps

- Builds are unsigned and updates are not signature-checked.
- The macOS build has no function. It proves the build pipeline only.
- Hardware is not tested in CI. Tested by hand on one machine only (IdeaPad Slim 9 14ITL5, Windows 11).
- `pollSeconds` can only be changed by editing `config.json`; the settings window has no control for it.
