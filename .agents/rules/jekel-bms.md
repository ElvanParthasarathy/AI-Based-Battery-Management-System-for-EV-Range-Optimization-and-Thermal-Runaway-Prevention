# Jekel BMS — Engineering & Safety Rules

## Fixed Hardware Constraints
- The physical controller is a **30-pin ESP32 DevKit V1-compatible board** with an ESP32-WROOM-32-type module. The USB-UART bridge appears to be CP2102. The bridge ID identifies the serial adapter only.
  - Use the DOIT ESP32 DEVKIT V1 target with DIO flash at 40 MHz and the default 4 MB build layout. Measure installed flash with the read-only chip and flash probe. Upload requires measured capacity of at least 4 MB and explicit confirmation.
  - INA219 and SSD1306 use SDA GPIO21 and SCL GPIO22.
  - DS18B20 cell and ambient probes use GPIO14 and GPIO13.
  - TB6612FNG AIN1, BIN1, and STBY use GPIO25, GPIO26, and GPIO27.
  - ARM and ECO use GPIO32 and GPIO33. The LED and alarm use GPIO18 and GPIO23.
  - QEMU uses the generic classic ESP32 target and a separate 4 MB virtual flash image.
- Single-cell 18650 (`3.7 V`, `2.5 Ah`, `1S`) hardware-protected bench architecture. Never require STM32, CAN hardware, or multi-cell packs; keep Virtual QEMU mapped to Classic ESP32 only.
- Keep reusing the existing short Windows tool cache at `%PUBLIC%\.jbms-t`.

## Mandatory Safety Boundaries
- Retain `#define BENCH_OUTPUTS 0` as the shipped default physical firmware configuration.
- Keep USB serial strictly read-only (`ENABLE_WIFI_READONLY 0` by default; no remote motor/load commands over USB, Wi-Fi, BLE, or AI).
- Keep the 100-tree Random Forest (`rf-100-v1`) advisory-only. Sensor faults (`ina_ok=false`, `cell_ok=false`, `air_ok=false`, `valid=false`, `por85` 85 °C sentinel, `-127 °C`, frozen timestamps) MUST invalidate AI predictions (`ai_valid=false`) and EKF updates.
- Never auto-flash physical hardware or conduct unsafe battery overheating/short-circuit experiments.

## Architecture & Scientific Discipline
- Separate scopes cleanly: `1S bench measured` vs `projected EV vehicle physics` vs `synthetic/digital twin` vs `pending live physical hardware validation`.
- Never fabricate SoH/RUL percentages without multi-cycle capacity history (`insufficient_data` when history is unavailable).
- Maintain isolated histories per source (`synthetic`, `qemu`, `hardware`) in SQLite.
- Preserve C++ / Python / JS / WASM prediction and CRC-8 (`poly 0x07`) telemetry parity whenever modifying firmware or host models (`python firmware/virtual/build.py` must precede `node firmware/verify.cjs`).

## Key Verification Commands
- Python suite: `python -B -m unittest discover -s tests -v`
- Node/WASM suite: `node --test tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs tests/updater.test.cjs`
- TypeScript & Vite build: `npx tsc --noEmit` & `npm run build`
- Classic firmware and QEMU prebuilt verification: `python firmware/virtual/build.py --clang ...` then `node firmware/verify.cjs "C:\Users\Public\.jbms-t" --prebuilt`
- Packaging verification: `python desktop/package.py --smoke-test`
