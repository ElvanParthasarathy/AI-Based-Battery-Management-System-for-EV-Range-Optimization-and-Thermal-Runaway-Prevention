# Development Progress — Jekel BMS (Powered by Elvan Navil AI)

## Current Phase
- **Phase 2 — Scientific BMS, Embedded Integrity & Physics Upgrade (`v2.0.0` firmware):** Completed full remote audit across 32 external repositories (0 repo clones), upgraded the battery digital twin (`twin.py`), deployed the 4-state Bias-Augmented 2-RC EKF (`Ekf2RcBias` on ESP32 & host), built the reproducible AI noise/persistence benchmark (`ai_benchmark.py`), added road-load EV drive-cycle physics (`ev_range.py`), hardened INA219 calibration readback + CRC-8 (`0x07`) serial framing + bounded `<Preferences.h>` NVS state (`BMS_Monitor.ino`), fixed Windows `arduino-cli` parallel `--jobs 2` hang (`BoardTools.cjs` `--jobs 1`), and integrated diagnostics cleanly into React UI + standalone Antigravity rule (`.agents/rules/jekel-bms.md`).

## Completed Phase 2 Highlights
- **Battery Digital Twin & 4-State 2-RC EKF:**
  - `twin.py`: `BatteryDigitalTwin` models 2-RC polarization, Arrhenius resistance scaling, 2-node thermal energy balance, optional seeded INA219 `4 mV`/`0.1 mA` + DS18B20 `0.0625 °C` noise/quantization, and host-only optional `check_pybamm_available()`.
  - `analytics.py` + `BMS_Monitor.ino` (`BmsSocEkf`): 4-state `[soc_pct, v1, v2, i_bias]` EKF outperforms 1-state `ScalarSocEkf` on 1800 s dynamic noisy pulse/rest loads (`0.1452%` vs `1.2334%` SoC RMSE clean; `0.3319%` vs `0.9442%` under `+20 mA` current bias).
- **Reproducible AI Benchmark (`ai_benchmark.py`):**
  - Preserved `rf-100-v1` (`5,344 B` RO Flash / `0 B` heap) as baseline while demonstrating why the 2-frame persistence + plausibility gate is essential under quantized DS18B20 (`0.0625 °C`) sensor noise (`1.43%` FPR vs `11.43%` raw RF-100).
- **EV Drive-Cycle Physics (`ev_range.py`):**
  - Separates measured 1S single-cell bench power from `projected_ev_vehicle_physics` (`urban`, `highway`, `mixed` drive cycles with drag, rolling resistance, grade, drivetrain efficiency, and speed-faded regen).
- **Embedded Reliability & Virtual/Desktop Integration:**
  - `BMS_Monitor.ino` (`fw_ver: "2.0.0"`): INA219 `0x3EEF`+`0x1000` config/CAL readback + 16-tick self-heal + OVF check, CRC-8 (`poly 0x07`) frame verification in `hardware.py`, wear-bounded `<Preferences.h>` NVS (`offsetof(PersistBlob, crc32)` fix uncovered via QEMU flash inspection), opt-in `#define ENABLE_WIFI_READONLY 0`, `txBuf[1024]` strict `snprintf` bounds, `qemu_runner.py` `snapshot=on` option, `src/virtual.js` / `simulator.py` / `qemu_bridge.py` `por85` & parity fixes, and `desktop/package.py` dependency completeness.

## Key Engineering Decisions & Constraints
- Classic **ESP32-WROOM-32 (30-pin)** with fixed GPIO assignments, `#define BENCH_OUTPUTS 0` default, read-only USB/opt-in Wi-Fi, and advisory-only AI enforced across firmware, host backend, Electron uploader, and `.agents/rules/jekel-bms.md`.
- Honest SoH/RUL policy (`insufficient_data` when verified multi-cycle capacity degradation curves are unavailable).
- Keep `desktop/BoardTools.cjs` on `--jobs 1` so `arduino-cli` compiles reliably on Windows without `cc1plus` pipe contention.

## Verification Commands
- `python -B -m unittest discover -s tests -v`
- `node --test tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs tests/updater.test.cjs`
- `npx tsc --noEmit` & `npm run build`
- `python firmware/virtual/build.py --clang ...` & `node firmware/verify.cjs "$env:APPDATA\Jekel BMS Shared\tools" --prebuilt`
- `python desktop/package.py <electron-43.2.0> --smoke-test --out <dir>`

## Known Limitations & Pending Physical Hardware Validation
- Physical ESP32-WROOM-32 USB bring-up, INA219/DS18B20/SSD1306 bench calibration, and NVS multi-boot retention on real SPI NOR flash (`NOT TESTED` over physical USB hardware; QEMU Boot 1 flash hex dump verified valid `"bms_nvs"`/`"state"` NVS layout and CRC-32 `0xee171eb4`, whereas Espressif QEMU process exit re-initializes NVS page bitmap on Boot 2).
