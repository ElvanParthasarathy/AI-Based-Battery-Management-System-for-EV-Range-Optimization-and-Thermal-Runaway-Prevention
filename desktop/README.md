# BMS Lab for Windows

Use **Hardware** on the website to find the latest Windows x64 release. Download `BMS-Lab-Setup-x64.exe` from Assets. The Inno Setup installer is per user. It includes Electron 43.2.0, a private Python 3.11 runtime and the built website. It does not need Python on the user's PATH.

## Publish a new build

Push a change to the application on `main`. The Windows release workflow builds the web assets and runs the Node and Python tests. It verifies the official Electron ZIP, tests the packaged application, then publishes the installer and SHA256SUMS.txt on GitHub Releases. The release version is the major and minor version from desktop/package.json followed by the workflow run number. Keep that workflow name and numbering stable. Increase the minor version if you reset the workflow counter. A documentation-only push skips the release.

The installer's AppId, per-user directory and the app data directory must stay stable for upgrades. Releases are unsigned. Restrict release privileges to trusted maintainers. The client requires GitHub's SHA-256 digest on the matching stable release asset and verifies the file again before installation. This integrity check cannot protect against someone controlling the release account.

## What users see

The desktop app checks the public GitHub Releases API eight seconds after startup and again on focus after at least 15 minutes. **About → Check for updates** runs a manual check. The browser simulator never runs this updater. No sensor readings are sent to GitHub.

- **Update Now** downloads the verified installer. Progress appears on the taskbar and in About.
- **Later** before download dismisses the offer for this version during this session.
- **Restart & Install** closes the Python monitor, applies the update and reopens BMS Lab.
- **Later** after download waits for a normal exit, then installs and leaves the app closed.

This follows the GitHub Releases and Inno Setup route used by Nammil. It consumes the actual Inno installer, with no dependency on NSIS-specific update metadata. It never terminates unrelated applications. Runs and optional local research data stay in `%APPDATA%\ESP32 BMS Lab`, outside the application directory.

## Reproduce on Windows x64

Install Python 3.11 x64, Node 22 and Inno Setup 6. Extract the official Electron 43.2.0 win32-x64 ZIP to a clean directory. Its SHA-256 is pinned in the workflow. From the repository root in PowerShell run

```powershell
npm install
npm run build
node --test tests/updater.test.cjs
python -B -m unittest discover -s tests
python -B desktop/package.py C:\path\to\electron --smoke-test --iscc 'C:\Program Files (x86)\Inno Setup 6\ISCC.exe'
```

Use a fresh output directory with `--out` for each build. Never publish a local build without the startup test. The smoke test runs with in-memory data. It makes no USB connection and never downloads an update.
