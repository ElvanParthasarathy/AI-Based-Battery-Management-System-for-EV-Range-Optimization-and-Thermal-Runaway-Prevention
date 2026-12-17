# Development Progress — Jekel BMS (Powered by Elvan AI)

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

## Physical Hardware Test Log
- **Bare ESP32 non-destructive USB & chip probe (PASSED on live hardware):**
  - Windows USB PnP & driver: `Silicon Labs CP210x USB to UART Bridge (COM6)` (`USB\VID_10C4&PID_EA60\0001`, status `OK`).
  - Jekel `hardware.ports()`: detected `COM6` (`kind: "usb"`, `usb: true`, `label: "CP210x USB-UART"`).
  - Non-destructive `esptool v4.5.1` (`--chip auto --port COM6 flash_id`, read-only): identified `Chip is ESP32-D0WD-V3 (revision v3.1)`, `40MHz` crystal, `MAC: b4:a6:4a:72:16:20`, manufacturer `68` device `4016`, **Detected flash size: `4MB`** (`>= 4 MB` minimum satisfied).
  - Local Jekel compiler & core (`C:\Users\Public\.jbms-t`): `arduino-cli.exe` + `esp32:esp32@2.0.17` + `esptool.exe` present; matches `ESP32 DevKit V1 (30-pin)` (`esp32:esp32:esp32doit-devkit-v1:FlashFreq=40,UploadSpeed=115200`, `0x1000` bootloader).
  - Original full 4 MB flash backup saved at `release\oled-diagnostic\esp32-original-20261216-142734.bin`.
- **SSD1306 0.96" I²C OLED diagnostic test (PASSED on live hardware):**
  - Verified wiring by printed labels: OLED `VCC` -> ESP32 `3V3` (gray), `GND` -> `GND` (purple), `SCL` -> `D22/GPIO22` (white), `SDA` -> `D21/GPIO21` (black). (Initial scan failed when `SCL` was on `RX0`; moving to `D22` resolved I²C communication.)
  - OLED responded at I²C address `0x3C` and reported `display init OK`.
  - Uploaded verified diagnostic sketch (`release\oled-diagnostic\TamilOled\TamilOled.ino`) displaying centered Tamil bitmap `"ஜெய்"`; user visually confirmed the text on the physical OLED screen.
- **Active Buzzer Module (`High Level`) diagnostic test (PASSED on live hardware):**
  - Verified wiring: `VCC` -> `3V3` (gray), `GND` -> `GND` (purple), `I/O` -> `D23/GPIO23` (black).
  - Uploaded `release\buzzer-diagnostic\BuzzerTest\BuzzerTest.ino` (`263,773 B`); user confirmed 3 audible beeps on live hardware.
- **ARM & ECO Push Buttons diagnostic test (PASSED on live hardware):**
  - Verified wiring on breadboard: `ARM` (`D32/GPIO32` -> `GND`), `ECO` (`D33/GPIO33` -> `GND`).
  - Uploaded `release\button-diagnostic\ButtonTest\ButtonTest.ino` (`263,905 B`); verified live `ARM pressed (D32)` and `ECO pressed (D33)` events on `COM6` at `115200` baud.

- **7SEMI INA219 I²C detection (PASSED):** Four consecutive replies at `0x40` on `COM6`. The module was powered from `3V3`, with `VIN+` and `VIN−` open.
- **First DS18B20 probe on `D14` (PASSED):** Four initial readings of `29.31 °C`. The temperature rose from `32.75 °C` to `33.88 °C` while the user held the metal tip. The probe used a `4.7 kΩ` pull-up from data to `3V3`.

- **Eight-LED WS2812 strip on `D18` (PASSED):** `COM6` confirmed the low-brightness Blue → Green → Amber → Red sequence, and the user confirmed the physical LEDs worked. [Test sketch](docs/diagnostics/WS2812_Test/WS2812_Test.ino)

## Known Limitations & Pending Physical Hardware Validation

- INA219 voltage/current measurement under load, the second DS18B20 on `D13`, probe calibration, TB6612FNG/motors, 1S battery protection wiring/calibration, final `BMS_Monitor.ino` upload, and NVS retention remain unverified on live hardware.
