# Jekel BMS — Engineering & Safety Rules

## Fixed Hardware Constraints
- Target MCU is **classic ESP32-WROOM-32 (30-pin)** (`esp32:esp32:esp32`), NEVER ESP32-S3, PSRAM, STM32, CAN hardware, or multi-cell packs.
- Fixed pins (`firmware/BMS_Monitor/BMS_Monitor.ino`):
  - `INA219 @ 0x40` (`R_SHUNT = 0.100f` ohm), `SDA=GPIO21`, `SCL=GPIO22`
  - `DS18B20` cell `GPIO14`, ambient `GPIO13`
  - `SSD1306` 128x64 OLED on I2C (`0x3C`)
  - `TB6612FNG` `AIN1=25`, `BIN1=26`, `STBY=27`
  - `ARM=GPIO32`, `ECO=GPIO33`, reserved `GPIO18` (LED), `GPIO23` (buzzer)
- Single-cell 18650 (`3.7 V`, `2.5 Ah`, `1S`) hardware-protected bench architecture.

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
- Firmware prebuilt regeneration: `python firmware/virtual/build.py --clang ...` then `node firmware/verify.cjs "$env:APPDATA\Jekel BMS Shared\tools" --prebuilt`
- Packaging verification: `python desktop/package.py --smoke-test`
