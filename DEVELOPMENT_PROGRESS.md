# Development Progress — Jekel BMS (Powered by Elvan Navil AI)

## Current Phase
- **Native embedded development environment validation (firmware `2.0.0`):** Targets the purchased 30-pin DevKit V1-compatible ESP32-WROOM-32-type board while retaining Arduino CLI integration, the serial monitor, and Classic ESP32 QEMU.

## Completed Phase 2 & 3 Highlights
- **Battery Digital Twin & 4-State 2-RC EKF:**
  - `twin.py`: `BatteryDigitalTwin` models 2-RC polarization, Arrhenius resistance scaling, 2-node thermal energy balance, optional seeded INA219 `4 mV`/`0.1 mA` + DS18B20 `0.0625 °C` noise/quantization, and host-only optional `check_pybamm_available()`.
  - `analytics.py` + `BMS_Monitor.ino` (`BmsSocEkf`): 4-state `[soc_pct, v1, v2, i_bias]` EKF outperforms 1-state `ScalarSocEkf` on 1800 s dynamic noisy pulse/rest loads (`0.1452%` vs `1.2334%` SoC RMSE clean; `0.3319%` vs `0.9442%` under `+20 mA` current bias).
- **Reproducible AI Benchmark (`ai_benchmark.py`):**
  - Preserved `rf-100-v1` (`5,344 B` RO Flash / `0 B` heap) as baseline while demonstrating why the 2-frame persistence + plausibility gate is essential under quantized DS18B20 (`0.0625 °C`) sensor noise (`1.43%` FPR vs `11.43%` raw RF-100).
- **EV Drive-Cycle Physics (`ev_range.py`):**
  - Separates measured 1S single-cell bench power from `projected_ev_vehicle_physics` (`urban`, `highway`, `mixed` drive cycles with drag, rolling resistance, grade, drivetrain efficiency, and speed-faded regen).
- **Embedded Reliability & Virtual/Desktop Integration:**
  - `BMS_Monitor.ino` (`fw_ver: "2.0.0"`): INA219 `0x3EEF`+`0x1000` config/CAL readback + 16-tick self-heal + OVF check, CRC-8 (`poly 0x07`) frame verification in `hardware.py`, wear-bounded `<Preferences.h>` NVS (`offsetof(PersistBlob, crc32)` fix uncovered via QEMU flash inspection), opt-in `#define ENABLE_WIFI_READONLY 0`, `txBuf[1024]` strict `snprintf` bounds, `qemu_runner.py` `snapshot=on` option, `src/virtual.js` / `simulator.py` / `qemu_bridge.py` `por85` & parity fixes, and `desktop/package.py` dependency completeness.

- **Classic ESP32 DevKit V1 bring-up:**
  - The physical sketch uses UART0 at 115200 baud and the classic 30-pin GPIO map. Bare-board diagnostics retain I²C discovery and unavailable sensor values.
  - The physical build uses the DOIT ESP32 DEVKIT V1 configuration with DIO at 40 MHz, a 4 MB build layout, and bootloader offset 0x1000. Firmware queries physical flash size through the ESP-IDF flash driver.
  - Firmware Studio probes the selected USB-UART adapter with esptool before any write. Upload requires explicit confirmation, the correct classic chip, and at least 4 MB of detected flash. Unknown flash capacity blocks upload.

## Key Engineering Decisions & Constraints
- The physical controller is a 30-pin ESP32 DevKit V1-compatible board with an ESP32-WROOM-32-type module and apparent CP2102 bridge. QEMU retains the generic classic ESP32 target and its separate virtual flash image.
- Mandatory safety defaults preserved across firmware and host: `#define BENCH_OUTPUTS 0`, `#define ENABLE_WIFI_READONLY 0`, advisory-only AI, `null` sensor readings when hardware modules are absent (`bare_board: true`, `valid: false`), and explicit user confirmation before physical flashing.
- Honest SoH/RUL policy (`insufficient_data` when verified multi-cycle capacity degradation curves are unavailable).
- Keep `desktop/BoardTools.cjs` on `--jobs 1` and install Arduino tools under `%PUBLIC%\.jbms-t` (`23` chars) for reliable Windows builds.

## Verification Commands
- `python -B -m unittest discover -s tests -v` passed 40/40 tests, including selected baud, timestamped serial frames, frame preservation across reboot, and classic ESP32 diagnostics decoding.
- `node --test tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs tests/updater.test.cjs` passed 32/32 tests, including local CLI reuse, offline index search, and IPC cancellation of a running process followed by retry.
- `npx tsc --noEmit` & `npm run build`
- `python firmware/virtual/build.py --clang ...` & `node firmware/verify.cjs "C:\Users\Public\.jbms-t" --prebuilt`
- `python -B -c 'from advisory import Forest; from project_check import project_check; assert project_check(Forest())["passed"]'`
- `python desktop/package.py <electron-43.2.0> --smoke-test --out <dir>`

## Integration and validation record
- **Integration retained from changes based on `83ac654`:**
  - Local Arduino IDE read-only inspection & repository license audit (excluded AGPL-3.0 `arduino/arduino-ide` & `arduino/arduino-language-server`; `wokwi/esp32js` returned HTTP 404).
  - `desktop/ArduinoToolchain.cjs`: `discoverLocalArduino()`, `reuseLocalIndexesAndCli()`, `cleanupTempCliDirs()`, `parseCompilerDiagnostics()`, `isValidCoreSpec()`, `isValidLibSpec()`.
  - `desktop/BoardTools.cjs`: Cancelable `processRun()` (`AbortSignal`), `install(..., { reuseLocal })`, `healthCheck()`, Board Manager (`listCores`, `searchCores`, `installCore`, `upgradeCore`, `removeCore`), Library Manager (`listLibs`, `searchLibs`, `installLib`, `upgradeLib`, `removeLib`, `importLibZip`, `importLibFolder`), single-owner serial release on `probe`, compiler diagnostics extraction, and `package.py` updated to bundle `ArduinoToolchain.cjs`.
  - `firmware/BMS_Monitor/BMS_Monitor.ino` + `hardware.py` + `lab.py`: Safe `scanI2c()`, `oled_ok`, `i2c_devs`, configurable validated baud (`VALID_BAUDS`, default `115200`), and `serialEntries` timestamps alongside raw `serialLog`.
  - `src/MonacoEditor.tsx` + `src/Firmware.tsx` + `src/app.tsx`: Inline compiler markers & error click-to-jump, task Cancel button, Serial Monitor raw/JSON/reused-`<Chart>` Plotter & timestamps toggle, Baud rate picker, Toolchain `Health & Reuse | Board Manager | Library Manager` tabs, and 10-step Hardware Diagnostic Stages with explicit TB6612FNG / 1S protection confirmation gates.
  - `THIRD-PARTY-NOTICES.txt`: Added Espressif `arduino-esp32`, `OneWire`, `DallasTemperature`, Adafruit libraries, Inno Setup, and AGPL-3.0 exclusion notice.
- **Firmware builds:** The physical DevKit V1 and Classic ESP32 QEMU targets were rebuilt with the pinned Arduino ESP32 core. The builds used 321,925 and 314,897 bytes of program storage, respectively. Both profiles verified four flash regions and produced CRC-8-verified serial telemetry in QEMU. The WASM simulator was regenerated from the corrected sketch.
- **Offline search:** The existing Arduino CLI reported failed index downloads with network access blocked. Jekel returned ESP32 platform and Adafruit INA219 results from its cached indexes. Empty-cache errors prompt the user to connect and retry.
- **Browser audit:** Board Manager and Library Manager were inspected at 1,024, 1,440, and 1,920 px in light and dark themes. The audit exercised the timestamp toggle, Plotter, compiler diagnostic navigation to line 42, and the hardware stages disclosure using simulated inputs.
- **Installer outputs:** Dev and Production installers rebuilt for the classic board, and both staged applications passed the Electron startup smoke test.

## Known Limitations & Pending Physical Hardware Validation
- Live flash capacity is pending identification through the selected USB-UART port. USB flash upload, sensor calibration, and NVS retention on the purchased board remain unverified on live hardware.
