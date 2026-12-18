# Lenovo Battery Tray

A tray app for Lenovo laptops on Windows. It sets the **charge mode** (Normal, Conservation, Rapid charge) and the **power mode** (the Fn+Q modes: Auto, Cool, Performance), from the tray menu or from global hotkeys.

It is an Electron and TypeScript shell around the PowerShell core of [lenovo-battery-tray](https://github.com/sahidhh/lenovo-battery-tray). The shell adds the menu, the hotkeys, a settings window and updates. All hardware logic stays in the PowerShell script.

- Left-click the tray icon to toggle Conservation. The icon shows the charge mode, and the tooltip shows the charge mode and the power mode.
- Right-click opens the menu at once from the last known state, then refreshes it in the background.
- The Rapid charge entry is hidden if the laptop cannot do it. The power mode section shows only the modes the laptop reports, and is hidden if there is no power mode.
- On an OS other than Windows the app starts, makes no PowerShell call, and says "Needs a Lenovo laptop on Windows".

![The tray icon and menu](docs-assets/tray.png)

*(Screenshot placeholder: `docs-assets/tray.png` is not in the repository yet.)*

## Install

1. Download `lenovo-battery-tray-electron-<version>-win-x64-setup.exe` from the [Releases](https://github.com/sahidhh/lenovo-battery-tray-electron/releases) page. `SHA256SUMS.txt` is next to it.
2. Run it. The installer is one-click and installs for the current user.
3. Windows SmartScreen will warn, because the build is not signed (see [Limits](#limits)). Choose "More info", then "Run anyway", if you accept that.

The app needs a Lenovo laptop with the Lenovo energy driver (`\\.\EnergyDrv`). Without the driver the menu says "Lenovo Energy driver not found".

## Hotkeys and settings

Open **Settings** from the tray menu. It shows the current modes, lets you change the hotkeys, switch "Start at login" on or off, and copy diagnostics to the clipboard.

| Action | Default hotkey |
|---|---|
| Toggle Conservation | `Ctrl+Alt+6` |
| Toggle Rapid charge | `Ctrl+Alt+7` |
| Next power mode | `Ctrl+Alt+8` |

- A hotkey needs Control, Alt or Super. In the settings window select a field and press the combination. Escape cancels, Backspace turns that hotkey off.
- If another program already holds a combination, the app shows one notification that lists the failed hotkeys and keeps running.
- "Start at login" works only in the installed app on Windows.

The settings are stored in `config.json` in the app's per-user data folder (under `%APPDATA%`). It looks like this, with the defaults shown:

```json
{
  "hotkeys": {
    "toggle-conservation": "Control+Alt+6",
    "toggle-rapid": "Control+Alt+7",
    "power-step": "Control+Alt+8"
  },
  "pollSeconds": 0
}
```

`pollSeconds` has no control in the settings window. Edit the file and restart the app. `0` turns background refresh off; otherwise use 10 to 3600. A missing key takes its default. If the file is not valid JSON, the app uses the defaults, shows one warning, and does not overwrite the file until you save in the settings window.

## Updates

The installed app on Windows checks GitHub Releases about 30 seconds after start, and then every 6 hours. A new version downloads in the background. The tray menu then shows "Restart to update to <version>", and nothing restarts until you choose it. If you quit without choosing it, the downloaded update installs on quit. You can also choose "Check for updates" in the menu. A failed check is only logged, with no dialog.

Updates are off in a development run, on other operating systems, and in a smoke run.

## How it works

```
 renderer (settings page)
     |  window.api   (contextBridge)
 preload
     |  ipcRenderer.invoke / ipcMain.handle
 main  --  controller, tray, hotkeys, config, updater
     |  execFile, argument array, windowsHide
 PowerShell child process   (powershell.exe -File lenovo-battery.ps1 <command>)
     |
 Lenovo energy driver / power mode service
```

Why a child process: the hardware logic is the vendored script `resources/lenovo-battery.ps1`, which is not reimplemented in TypeScript. Electron runs it as a short-lived process per command. This keeps the tested script as the single source of hardware behaviour, avoids a native addon, and means a hung call can be killed (after 15 seconds) without hanging the app. Commands run one at a time, in order.

Layers:

- `src/core/` is pure TypeScript with no `electron` import: the battery client, the output parser, the controller, the menu model, hotkey rules, the config store and the update state.
- `src/main/` holds the thin Electron adapters: tray, global shortcuts, settings window, IPC handlers, updater, and the PowerShell runner.
- `src/preload/` and `src/renderer/` are the bridge and the settings page. The window uses `contextIsolation`, `sandbox`, no Node integration, and a strict CSP. Every IPC handler checks the sender frame and validates its arguments. The renderer never sends a command line or a path.
- PowerShell arguments come only from a fixed command list, passed as an array to `execFile`, never as a shell string.

## Build and release

Needs Node 22.12 or newer.

```
npm ci
npm run check      # typecheck, unit tests, build
npm run smoke      # build, then start Electron with --smoke
npm run dist:win   # Windows installer, in release/
npm run dist:mac   # macOS dmg (arm64), in release/
```

`npm run check` needs no Electron binary, no network and no hardware.

CI (`.github/workflows/ci.yml`) runs `npm run check` on Linux and builds and smoke-tests the packaged app on Windows and macOS. To release, set the version in `package.json`, then push a tag `v<version>` that matches it. The release workflow checks the tag, builds both targets, smoke-tests them, and creates a GitHub release with the installer, `latest.yml`, the dmg and `SHA256SUMS.txt`.

## Limits

- Builds are unsigned. Windows SmartScreen warns when you run the installer.
- Updates are not signature-checked. The app does not verify who signed an update.
- The macOS build proves the build pipeline only. It has no function: it starts, and says "Needs a Lenovo laptop on Windows".
- CI cannot test hardware. Unit tests use a fake PowerShell runner. The smoke test on Windows makes one real `diag` call, but a CI runner is not a Lenovo laptop, so it proves nothing about the hardware.
- Tested on one machine: a Lenovo IdeaPad Slim 9 14ITL5 running Windows 11. Other models may behave differently.

## Remove the app

1. **Start at login:** open Settings in the app and turn "Start at login" off, before you uninstall. If you already uninstalled, open Windows Settings, Apps, Startup, and remove any leftover entry for the app.
2. **The app:** open Windows Settings, Apps, Installed apps, find "Lenovo Battery Tray" and choose Uninstall.
3. **The config folder:** the uninstaller leaves your settings. To remove them, delete the folder under `%APPDATA%` that holds `config.json` (it carries the app's name).

## Credit

`resources/lenovo-battery.ps1` is vendored, unchanged, from [sahidhh/lenovo-battery-tray](https://github.com/sahidhh/lenovo-battery-tray). That script uses the charge-mode protocol from [LenovoLegionToolkit](https://github.com/BartoszCichecki/LenovoLegionToolkit) and the power-mode service codes from OpenLenovoSettings. See `resources/NOTICE.md`.

## Licence

MIT. See `LICENSE`.
