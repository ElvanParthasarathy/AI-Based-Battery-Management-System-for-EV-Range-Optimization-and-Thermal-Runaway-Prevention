# Development Progress — ESP32 BMS Lab (QEMU + Virtual Workbench + Studio)

## Current Phase
- **Phase 16 (Completed):** Published verified Windows release `v1.1.20` from commit `2cdf466`, verified standalone Vercel deployment (`HTTP 200`), and upgraded the installed local Windows app to `v1.1.20`.

## Completed Phases
- **Phase 1 & 2 (Inspection & Baseline):** Verified Git `c8c35c2`, baseline tests (27 Python, 15 Node, `verify.cjs`, `npm run build`, `Test-ESP32.bat --quiet`), QEMU `-M esp32` QOM tree, and GPLv2 compliance.
- **Phase 3 (Reusable QEMU Service):** Created `qemu_runner.py` and refactored `qemu_check.py`.
- **Phase 4 (Portable QEMU Manager):** Created `desktop/QemuManager.cjs` with runtime discovery (`userData/qemu-runtime` -> `resources/qemu-runtime` -> dev fallback), SHA-256 verified downloads for Espressif QEMU 9.2.2 and esptool 5.7.0, atomic 4 MB `flash.bin` updates via `flash.candidate.bin`, loopback-only ports, and cleanup. Updated `THIRD-PARTY-NOTICES.txt`.
- **Phase 5 (Virtual Compile, Flash, Verify, Boot):** Created `firmware/virtual/bms_qemu_hal.h` and extended `desktop/BoardTools.cjs`, `desktop/preload.cjs`, `desktop/main.cjs`, `desktop/UpdateManager.cjs`, and `desktop/package.py`.
- **Phase 6 (Telemetry & Bridge Integration):** Created `qemu_bridge.py` (`QemuSerialStream` + `QemuVirtualBridge`) and updated `lab.py` and `server.py` for independent `synthetic`, `qemu`, and `hardware` sessions.
- **Phase 7-9 (Hardware Selector, Workbench Sync, AI & History Separation):** Updated `src/i18n.ts` and `src/app.tsx` with `Virtual ESP32 | USB ESP32` selector, `VirtualHardware` controls, `Pins`/`Circuit` live QEMU interaction, and separated `Analysis`/`History` source labels and filters.
- **Phase 10-11 (Studio IDE, Guides & Responsive UI):** Upgraded `src/Firmware.tsx` (6-card Studio, multi-line syntax highlighting, line gutter, `.ino` import/export, dual-target compile/flash, serial monitor, troubleshooting) and `src/Workshop.tsx` (12-step Virtual ESP32 & 10-step Physical ESP32 guides + QEMU workbench sync), plus `src/style.css`, `src/workshop.css`, `tsconfig.json`, and `src/vite-env.d.ts`.
- **Phase 12 (Automated, E2E QEMU, & UI Responsive Testing):**
  - `npx tsc --noEmit`: **PASS (0 errors)**
  - `npm run build`: **PASS**
  - `python -B -m unittest discover -s tests -v`: **32/32 PASS**
  - `node --test tests/updater.test.cjs tests/studio.test.mjs tests/qemu_manager.test.mjs`: **19/19 PASS**
  - `node firmware/verify.cjs`: **PASS**
  - Live E2E `QemuManager` + `server.py` test: **PASS** (hybrid compile, atomic flash + byte-for-byte verify, interrupted-flash recovery, Normal -> ECO -> 45°C thermal fault -> restore & fault clear, QEMU restart & shutdown)
  - UI & Static Vercel audit (`ui_audit.mjs`): **PASS** across all 8 static routes (0 `/api/*` requests), all 11 viewport widths (`320..1920px`), Light & Dark themes, 0 runtime console errors, and inspected desktop/mobile screenshots.
- **Phase 14-15 (Static Browser & Docs):** Verified static Vercel build and updated `README.md` and `.github/workflows/windows.yml`.

## Completed Packaging & Release Tasks
- Verified `release\v1.1.20-local\BMS-Lab-Setup-x64.exe` (`--smoke-test` PASS, Inno Setup upgrade exit `0`, installed `BMS Lab.exe --smoke-test` exit `0`, `userData` preserved, packaged `QemuManager.discoverRuntime()` verified).
- GitHub Actions `Windows release` run `49119800093` on commit `2cdf466` passed in `3m33s` and published `v1.1.20` (`BMS-Lab-Setup-x64.exe`, `SHA256SUMS.txt`).
- Re-verified `Test-ESP32.bat --quiet` (`PASS  Flash, boot and telemetry verified.`), 32 Python tests, 19 Node tests, `firmware/verify.cjs`, `npx tsc --noEmit`, and `npm run build`.

## Remaining Physical Hardware Validation
- Physical USB ESP32 board flashing and live physical sensor telemetry remain `NOT TESTED` until a physical classic ESP32 and sensors are attached over USB.
