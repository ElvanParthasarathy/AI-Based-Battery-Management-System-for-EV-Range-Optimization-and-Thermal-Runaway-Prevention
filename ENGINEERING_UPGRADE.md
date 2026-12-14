# Jekel BMS — Engineering Upgrade Report

## 1. Objective & Hardware Constraints

This upgrade hardens **Jekel BMS** around its existing purchased classic hardware without adding unverified boards, extra sensors, PSRAM, CAN hardware, cooling fans, or multi-cell assumptions:

- **Controller:** Classic ESP32-WROOM-32, 30-pin (`CP2102` USB-UART)
- **Fixed GPIOs:** `GPIO21` (`SDA`), `GPIO22` (`SCL`), `GPIO14` (`CELL_PIN` DS18B20), `GPIO13` (`AIR_PIN` DS18B20), `GPIO25` (`AIN1`), `GPIO26` (`BIN1`), `GPIO27` (`STBY`), `GPIO32` (`ARM`), `GPIO33` (`ECO`), reserved `GPIO18` (`WS2812`) & `GPIO23` (`Alarm`)
- **Peripherals & Pack Model:** INA219 at `0x40` (`0.100 Ω` shunt), SSD1306 128×64 OLED (`0x3C`/`0x3D`), two DS18B20 probes (external `4.7 kΩ` pull-ups to `3V3`), TB6612FNG dual motor driver, 1S `3.7 V` `2.5 Ah` 18650 protection architecture
- **Safety Default Preserved:** `#define BENCH_OUTPUTS 0` remains mandatory for physical firmware compilation and USB upload (`desktop/BoardTools.cjs`), with read-only USB monitoring (`115200 baud`).

---

## 2. Reference Repository Audit & Licenses

All 10 reference repositories were cloned at the commits below and audited directly at source-code level (not from READMEs).

| # | Repository | Commit Studied | License Found | Code Reality vs Claims | Key Source Files Studied |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `Shanmukh-patnala/IoT-Smart-Battery-BMS` | `07ca96a` | **MIT** (`LICENSE`) | Implemented for Wokwi simulation (custom `ina219.chip.c`); linear V→SoC; no hardware cutoff/FreeRTOS/WDT | `sketch.ino`, `ina219.chip.c`, `python/rul_predictor.py` |
| 2 | `exorev07/CyphEV-Edge-BMS` | `02de30e` | None found | Genuine static inline C decision-tree headers (`model_soc.h`, `model_range.h`) zero heap; **however**, CSV replay only (no sensors), ground-truth target leakage into Range/RUL, BMW i3 / NASA weights | `esp32_firmware/main/main.ino`, `05 Edge Deployment/train_and_export.py`, `models/model_soc.h` |
| 3 | `Gray6002/SmartBMS-EKF-ESP32` | `1794297` | None found | 1D scalar Kalman voltage/current smoother + dual-core FreeRTOS; **no EKF and no SoC** in code despite README; unused `LittleFS.h`, NTC divide-by-zero edge case | `Firmware/SMARTBMSFINAL.ino` |
| 4 | `Gowtham-engineer21/EV-Battery-Management-System` | `2b85cdd` | README states MIT (no `LICENSE` file) | Basic ESP32 `WebServer` polling INA219 + blocking DS18B20 on strapping `GPIO2`; fake `(V/12)*3500` RPM | `Ev battery management system/code/coder.ino` |
| 5 | `adityaatil/Real-Time-Li-Ion-SOC-EKF` | `b22ac12` | None found | **Genuine 1D scalar EKF** (Coulomb predict, `P += Q`, 201-pt OCV LUT + finite-diff `H`, `V_est = OCV - I*R_int`, Kalman gain `K`); uncalibrated GPIO34 ADC (`* 1.10` factor) | `code/esp_ekf_soc.ino` |
| 6 | `Yokhithaa/Battery-Thermal-Management-System-BTMS-` | `5c3ab0e` | None found | Host-PC `GradientBoostingRegressor`; ESP32 fabricates `T2`/`T3` via `random()` around 1 DS18B20; step-down hysteresis bug | `final_code.ino`, `realtime_pre_rt.py`, `train_model.py` |
| 7 | `MD-AYAAN/automotive-bms-edge-ai` | `c690829` | None found | TFLite Micro quantized 1D CNN (`32 KB` arena, `29.6 KB` flatbuffer) on ESP32-S3; persistence filter + EMA thermal gate; missing training code, PA1 dead calibration, scrambled ROM index bug in `runInference()` | `stm32_safety_layer/main.c`, `esp32_intelligence_layer/esp32_bms_v29_edge_ai.ino`, `bms_cnn_model.h` |
| 8 | `Aditya5441/SecureCell` | `e1551d5` | None (vendor CMSIS only) | STM32 FreeRTOS skeleton + int8 MLP (synthetic weights); missing `bms_baremetal.h` & FreeRTOS middleware, empty `custom_chacha.c`, ADC scaling bug (`* 4.0f` trips OV) | `Application/AI/ai_model.c`, `Application/Tasks/protection_task.c`, `Bootloader/Src/bootloader_main.c` |
| 9 | `shriyachoksi/Battery-Management-System` | `abd87c9` | None found | Clean 1 Hz hardware-timer ISR + jitter counter, strict sensor plausibility validation before fault/SoC update, OCV + Coulomb complementary blend; stubbed Blynk writes, `4.20 V` max plausible bug | `code/smart_bms/smart_bms.ino` |
| 10 | `MehediEEE45/Battery_Management_System` | `08eabd0` | README states MIT (DS18B20 dir, no root `LICENSE`) | Dual `TwoWire` buses, 2-point DS18B20 calibration, `-127°C` disconnect protection; static `19.3%` SoH constant, missing INA219 closes relay bug, incomplete WDT registration | `esp32 code .../src/main.cpp`, `ina219_sensor.cpp`, `temperature.cpp`, `relay_control.cpp` |

**Licensing compliance:** Because 9 of the 10 repositories omit a valid top-level `LICENSE` file, no code was copied verbatim. Every algorithm adopted into Jekel BMS was independently re-implemented cleanly in C++, Python, and TypeScript.

---

## 3. Feature Comparison Matrix (Adopted vs Rejected)

| Engineering Area | Adopted into Jekel BMS | Rejected & Reason |
| :--- | :--- | :--- |
| **INA219 Measurement & Bus Reliability** | `0x3EEF` 32-sample continuous hardware ADC averaging (`~17 ms`), calibration register `0x1000` (`0.100 Ω` shunt), 9-clock I²C SCL bus recovery without `while(1)` hang | Halting `while(1)` on missing INA219 (#01, #04, #09), uncalibrated ADC voltage dividers (#05) |
| **DS18B20 & Sensor Diagnostics** | Preserved non-blocking `setWaitForConversion(false)` async reads; per-probe health (`ina_ok`, `cell_ok`, `air_ok`); explicit `-127°C`, `85°C` POR, `NaN` rejection; sampling `dt_ms` & `jitter_ms` telemetry (#09, #10) | Blocking 750 ms `requestTemperatures()` (#01, #04, #06), falling back to `25°C` on `-127°C` (#01), simulated `T2`/`T3` (#06) |
| **Watchdog & Fault Integrity** | ESP-IDF `esp_task_wdt` (`8 s` panic watchdog on loop task); cold-start sensor validity barrier before SoC/AI/arming (#08); `free_heap` telemetry | Watchdog task that doesn't supervise sensor loop (#10), missing WDT (#01, #02, #04, #09) |
| **Embedded AI on WROOM-32** | **100% preserved existing 100-tree Random Forest (`rf-100-v1`)** compiled into packed static Flash table (`643` nodes × `8 B` + `100` roots × `2 B` = **`5,344 B` RO Flash**, **`0 B` heap**) + post-inference physical plausibility gate & persistence streak (#02, #07) | 600-sample `61 KB` ring buffer & BMW i3 weights with target leakage (#02), `32 KB` TFLite CNN requiring ESP32-S3 (#07), host-only PC GBR (#06) |
| **SoC Estimation** | **1-state Scalar EKF (`BmsSocEkf` + `analytics.ScalarSocEkf`)**: Coulomb prediction (`dt_hr`, `2.5 Ah`), piecewise OCV LUT & `H = dOCV/dSOC` matching `simulator.py`, ohmic `I*R_int` (`0.11 Ω`) sag, outlier rejection (`|innov| < 0.6 V`), uncertainty `ekf_p` & confidence `soc_conf` (#05, #09) | Linear V-only SoC (#01), open-loop Coulomb counting starting at `100%` (#10), uncalibrated ADC fudge factor (`* 1.10`) (#05) |
| **SoH, Resistance & RUL** | Source-isolated SQLite cumulative Ah, Wh, equivalent cycles; step-load $R_{\text{int}} = -\Delta V/\Delta I$ (requires `|dI| >= 50 mA`); **honest `insufficient_data` status** when `< 2` verified full capacity benchmarks exist | Static `19.3%` SoH (#10), linear `100 - 20*(cyc/400)` SoH (#01), NASA EIS/RUL features unavailable on INA219 (#02) |
| **Thermal Runaway Advisory & EV ECO** | Human-readable causal explanation reasons (`delta_c`, `slope`, RF votes, streak), severity tiers (`NORMAL`/`WATCH`/`ELEVATED`/`HIGH_RISK`), Time-to-40/45°C projections (`slope > 0.02 °C/s`), measured 1S bench remaining Wh/runtime separated from configurable EV pack math | Mixing AI outputs with relay/MOSFET trip authority, assuming fan/Peltier actuators (#06) |

---

## 4. Architecture & Changes Made

1. **Firmware (`firmware/BMS_Monitor/BMS_Monitor.ino`, `firmware/virtual/peripherals.hpp`, `io.cpp`, `bms_qemu_hal.h`):**
   - Modularized into `BmsIna219`, `BmsTemp`, `BmsSocEkf`, `BmsEmbeddedAi`, dirty-checked OLED rendering, `esp_task_wdt` supervision, and zero-heap single-line JSON telemetry (`~515 B` frames, strict `schema: 1` compatibility).
   - Preserved `BENCH_OUTPUTS 0` and exact GPIO assignments.
2. **Backend (`analytics.py`, `hardware.py`, `lab.py`):**
   - Added `analytics.py` (`ScalarSocEkf`, `estimate_step_resistance`, `explain_thermal_risk`, `compute_battery_analytics`, `compute_range_analytics`).
   - Extended `hardware.decode()` with strict range validation for `soc_ekf`, `soc_conf`, `ekf_p`, `diag` (`ina_ok`, `cell_ok`, `air_ok`, `dt_ms`, `jitter_ms`, `free_heap`), and `hw_ai` (`ver`, `valid`, `votes`, `trees`, `us`, `risk`, `streak`, `slope`), always invalidating AI & SoC on `!valid`.
   - Wired source-isolated caching into `lab.py` so `synthetic`, `qemu`, and `hardware` records never mix.
3. **Frontend (`src/virtual.js`, `src/forest.ts`, `src/app.tsx`, `src/Firmware.tsx`, `src/studio/ide-shell.css`):**
   - Exposed WASM EKF & RF-100 outputs (`output(16..22)`), integrated EKF confidence, bench runtime, embedded latency (`µs`), causal thermal reasons, thermal history, cumulative cycles, step resistance, honest SoH/RUL, and free-heap/jitter into existing Workbench, Analysis & AI, Firmware Studio, and History panels.

---

## 5. Measured Firmware & Embedded AI Benchmarks

Measured directly with `arduino-cli` (`esp32:esp32@2.0.17`, target `esp32:esp32:esp32`), `firmware/virtual/build.py` (WASM), and **Espressif QEMU 9.2.2**:

- **Production Binary (`BENCH_OUTPUTS 0`):** `310,353` bytes Flash (`23%` of `1,310,720 B`), `22,244` bytes static RAM (`6%` of `327,680 B`, `305,436 B` free).
- **Virtual QEMU Binary:** `303,153` bytes Flash (`23%`), `22,244` bytes static RAM (`6%`).
- **Embedded 100-Tree Random Forest (`rf-100-v1`):** `5,344` bytes static `.rodata` Flash (`643` nodes × `8 B` + `100` roots × `2 B`), `0` bytes dynamic heap.
- **QEMU Xtensa Live Execution (10-frame heat test):**
  - Steady `free_heap`: **`347,208 B`** (`0 B` leak across frames)
  - Embedded RF-100 latency (`esp_timer_get_time`): `599 µs` cold first inference, **`6–21 µs`** steady state
  - Heat anomaly detection: flagged **`98/100` votes (`ELEVATED`)** on the very first heat-rise frame (`29.78 °C`, `14 µs`), escalating to **`99–100/100` (`HIGH_RISK`)** well before `40 °C` warning & `45 °C` cutoff
- **Python / TypeScript / Embedded C Parity:** **`0` mismatches across all `1,400` trajectory vectors** (`advisory.py`) and **`0` mismatches across all `8` WASM heat-rise steps** (`tests/studio.test.mjs`).

---

## 6. Automated Test Results

- **TypeScript & Vite Build:** `npx tsc --noEmit` & `npm run build` — passed.
- **Node Test Suite:** `node --test tests/updater.test.cjs tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs` — **`27 / 27` passed** (includes `embedded C Random Forest and EKF SoC match host model and suspend cleanly on sensor faults`).
- **Python Test Suite:** `python -B -m unittest discover -s tests -v` — **`36 / 36` passed** (includes new `tests/test_analytics.py` covering INA219 mismatch, `85°C`/`-127°C` sensor faults, EKF SoC convergence, step $R_{\text{int}}$, source-isolated honest SoH/RUL, and thermal/range calculations).
- **Toolchain & Prebuilt Verification:** `node firmware/verify.cjs` (`--prebuilt` + `src/monitor.json` hash verification) — passed.

---

## 7. Remaining Physical Hardware Validation Requirements

No physical ESP32 hardware was attached during these automated builds and QEMU tests. Before field or battery demonstration, complete these bench steps with **lithium cells disconnected**:

1. Connect a bare classic 30-pin ESP32 (`CP2102`) over USB, compile & flash in Firmware Studio (`BENCH_OUTPUTS 0`), and verify clean JSON telemetry + `"INA219 unavailable"` diagnostic reporting.
2. Wire INA219 (`GPIO21`/`GPIO22`, inspect physical shunt marking to confirm `R100 = 0.100 Ω`) and both DS18B20 probes (`GPIO14`/`GPIO13` with `4.7 kΩ` pull-ups to `3V3`), and verify valid `1 Hz` telemetry, hardware averaging stability, and real `ai_us` / `jitter_ms` / `free_heap` values.
3. Verify no physical COM port hangs `esptool chip_id` / `upload` (confirming DTR/RTS auto-reset behavior and CP210x driver enumeration).
4. Record multi-cycle constant/step load traces on a supervised current-limited bench supply before using `research.json` or claiming real-cell SoH calibration.
