# Jekel BMS — Phase 2 Professional Engineering Report

## 1. Current Architecture

Jekel BMS is an offline-capable hybrid physical/virtual ESP32 battery engineering platform targeting the **classic ESP32-WROOM-32 (30-pin)**:

- **Embedded C++ Firmware (`firmware/BMS_Monitor/BMS_Monitor.ino`):** Modular namespaces (`BmsIna219`, `BmsTemp`, `BmsSocEkf`, `BmsEmbeddedAi`, `BmsStorage`, optional `BmsWifiReadOnly`), compiled both natively for `esp32:esp32:esp32@2.0.17` (`BENCH_OUTPUTS 0`, `ENABLE_WIFI_READONLY 0`) and cleanly bridged into Espressif QEMU 9.2.2 via `firmware/virtual/bms_qemu_hal.h` or compiled to browser WebAssembly (`src/monitor.json`) via `firmware/virtual/io.cpp` + `firmware/virtual/peripherals.hpp`.
- **Host Python Backend (`server.py`, `lab.py`, `hardware.py`, `analytics.py`, `twin.py`, `ai_benchmark.py`, `ev_range.py`, `simulator.py`, `qemu_runner.py`, `qemu_bridge.py`, `advisory.py`):** Source-isolated SQLite run persistence (`synthetic`, `qemu`, `hardware`), CRC-8 (`poly 0x07`) UART frame validation, host 4-state 2-RC EKF synchronization, causal thermal risk explanations, physics-based EV drive-cycle comparator, and Espressif QEMU bridge.
- **Desktop & Web UI (`desktop/*.cjs`, `desktop/package.py`, `src/*.tsx`, `src/virtual.js`):** Electron 43.2.0 desktop wrapper bundling CPython 3.11 + Vite/React/Monaco/xterm.js + prebuilt production/virtual firmware profiles + Espressif QEMU 9.2.2 + esptool 5.7.0, with Workbench, Virtual Build, Pin Guide, Firmware Studio, Analysis & AI, and History tabs using `Elvan Sans`.

---

## 2. Reference Repositories Inspected (Selective Remote Source Audits)

In addition to the 10 core repositories audited in [`ENGINEERING_UPGRADE.md`](file:///D:/Things/Padaippugal/Nadappil/Jekel%20BMS/Jekel-BMS/ENGINEERING_UPGRADE.md), 32 Phase 2 repositories were audited via `gh api` (selective metadata, LICENSE, tree, and source inspection; zero full repository clones).

| Group | Repository | HEAD Commit Inspected | License | Classification & Key Engineering Finding |
| :--- | :--- | :--- | :--- | :--- |
| **Battery Modeling** | `pybamm-team/PyBaMM` | `6cf25aae` | `BSD-3-Clause` | Implemented & tested SPMe/DFN library; heavy runtime dependency, used strictly as optional offline validation reference (`check_pybamm_available()`). |
| **Battery Modeling** | `Mihir-Patel-64/bms-soc-estimation` | `a18dc5c5` | `MIT` | 2-RC / EKF estimation concepts studied; independent 4-state implementation built for 18650 parameters. |
| **Battery Modeling** | `qw04/Battery-SOC` | `ec1756c1` | `NONE` | Simulation-only notebooks; no license file -> no code copied. |
| **Battery Modeling** | `TRustworthy-AI-Tools-for-Science/battery-oracle` | N/A | N/A | `404 Not Found` (excluded). |
| **EV Range** | `NatLabRockies/fastsim` | `6a07d4d8` | `Apache-2.0` | Implemented & tested road-load EV traction/regen physics; longitudinal dynamics + drive-cycle structure adapted independently in `ev_range.py`. |
| **EV Range** | `BalajiS61/ev-range-predictor` | `a8bbc6d2` | `MIT` | Lightweight range estimation concepts studied. |
| **Datasets & SoH** | `microsoft/BatteryML` | `2861ae3b` | `MIT` (archived) | Dataset preprocessing & cycle-ageing abstractions studied; full framework not bundled offline. |
| **Datasets & SoH** | `TRI-AMDD/beep` | `f2b984e4` | `Apache-2.0` | Cycle/throughput feature engineering concepts studied; requires multi-cycle cycling data before reporting SoH/RUL. |
| **Datasets & SoH** | `Ruifeng-Tan/BatteryLife` | `3b17bb53` | `MIT` | Multi-dataset SoH benchmarking structure studied. |
| **Datasets & SoH** | `TRI-AMDD/bye-cycle` | `162df98e` | `CC-BY-NC-ND-4.0` | Excluded due to NoDerivatives non-commercial license constraints. |
| **Datasets & SoH** | `AnkitKYadav/BatterySafety` | `02b8930c` | `Apache-2.0` | Simulated `SPM()` only; identified unweighted loss, cycle-level leakage, and per-file z-score pitfalls to avoid in `ai_benchmark.py`. |
| **Datasets & SoH** | `shiyunliu-battery/Iontech` | `d05bc7b0` | `NONE` | Documentation links to Zenodo datasets (`13715694`, `12091223`, `10656500`); no training pipeline to reuse. |
| **Datasets & SoH** | `jepegit/cellpy` | `968df783` | `MIT` | Coulomb/energy throughput & cycle-indexing architecture studied. |
| **Datasets & SoH** | `pauljgasper/awesome-battery-data` | `e1f4f1d9` | `NONE` | Public dataset catalog reference only. |
| **ESP32 & Embedded** | `Alpha107/ESP32-Based-Battery-Telemetry-Monitor` | `b935755a` | `MIT` | Basic ESP32 battery telemetry architecture inspected. |
| **ESP32 & Embedded** | `projectbin07-stack/ina219-battery-monitor` | `8ce1ea71` | `MIT` | Valuable implemented patterns: INA219 `OVF`/`CNVR`/`CAL` readback verification, CRC-8 `$BM1` integrity framing, wraparound-safe 64-bit Ah accumulation. |
| **ESP32 & Embedded** | `spandanfoldt/ESP32-Based-Battery-Analyser` | `259da24f` | `NONE` | ESP32 analyser inspected; no license -> concepts only. |
| **ESP32 & Embedded** | `RobTillaart/INA219` | `5fdca91b` | `MIT` | Register-level INA219 bitmasks (`OVF`, `CNVR`, calibration register bit-0 masking `0xFFFE`) verified against datasheet. |
| **ESP32 & Embedded** | `yo3hjv/Volt_Amp_WiFi_Logger` | `7fd4d5ea` | `NONE` | Read-only local Wi-Fi logger patterns inspected. |
| **ESP32 & Embedded** | `ardchain/esp32-battery-dashboard` | `1ac59c17` | `MIT` | Local dashboard concepts inspected; UI clutter avoided. |
| **ESP32 & Embedded** | `holoduke/JKBMS` | `270a461e` | `NONE` | Commercial JK-BMS BLE protocol parser (not applicable to INA219/DS18B20 1S architecture). |
| **ESP32 & Embedded** | `nantostars/volthub` | `49b7cba9` | `MIT` | Lightweight telemetry dashboard concepts inspected. |
| **ESP32 & Embedded** | `stuartpittaway/diyBMSv4ESP32` | `213dee3f` | `CC-BY-NC-SA-2.0 UK` | Architectural study only (watchdog/fault concepts); zero source copied due to copyleft share-alike license. |
| **Embedded ML** | `tensorflow/tflite-micro` | `eef8939b` | `Apache-2.0` | Verified runtime memory requirements exceed benefit over our 5.3 KB RO static RF-100 on WROOM-32. |
| **Embedded ML** | `emlearn/emlearn` | `310a14ce` | `MIT` | Tree-to-C static array approach confirms our packed `RfNode` (`8 B`/node) design is already optimal for 643 nodes. |
| **Embedded ML** | `espressif/esp-dl` | `e7eba238` | `MIT` | Heavy deep-learning inference library; unnecessary for 7 tabular thermal features. |
| **Embedded ML** | `ARM-software/CMSIS-DSP` | `9f64ba31` | `Apache-2.0` | ARM Cortex-M specific DSP kernels; incompatible with Xtensa LX6 (`ESP32-WROOM-32`). |
| **Simulation & QEMU** | `espressif/qemu` | `093b0c34` | `GPL-2.0` | Official Espressif QEMU 9.2.2 Xtensa target (`-M esp32`). |
| **Simulation & QEMU** | `techkush/spacebench` | `4a0006a5` | `MIT` | QMP `stop`/`cont` automation concepts noted. |
| **Simulation & QEMU** | `electronicstree/etree-esp32` | `ef4487a1` | `GPL-2.0` | ESP32 QEMU peripheral plumbing patterns studied. |
| **Simulation & QEMU** | `rvben/esprite` | `13522b7b` | `MIT` | Confirmed QEMU `-drive ...,snapshot=on` pattern for repeatable non-destructive boot runs (`qemu_runner.py`). |
| **Simulation & QEMU** | `bm-a/bms-connection-tester` | `9448766c` | `MIT` | Confirmed ESP32-S3 QEMU bootloader caveat (reinforces classic `esp32` target) and `millis()` soak testing. |

---

## 3. Feature Comparison & Engineering Decisions

| Subsystem | Adopted / Upgraded | Rejected / Avoided & Engineering Justification |
| :--- | :--- | :--- |
| **Battery Digital Twin** | 2-RC Thevenin + 2-node thermal ODE + Arrhenius scaling + optional seeded sensor quantization (`twin.py`) | Bundling PyBaMM/CasADi (`>100 MB` runtime footprint) in desktop installer; kept `check_pybamm_available()` strictly as optional offline validation check. |
| **SoC Estimator** | 4-state Bias-Augmented 2-RC EKF (`Ekf2RcBias`, `BmsSocEkf`: `[soc_pct, v1, v2, i_bias]`) in Python + C++ with Padé `[2/2]` `expNegSmall`/`expSmall` | Heavy linear-algebra libraries or UKF sigma-point loops on Xtensa without FPU speedup across large state vectors when 4×4 scalarized EKF runs in microseconds cleanly. |
| **Embedded AI** | Preserved zero-heap `rf-100-v1` (`5,344 B` RO Flash) + explicit noisy quantized holdout benchmark (`ai_benchmark.py`) + 2-frame persistence/plausibility gate | Replacing RF-100 with TFLite Micro CNN (`~30+ KB` arena + PSRAM/ESP32-S3 assumptions) when raw trees fit in 5.3 KB RO Flash and noise filtering is solved by persistence gating. |
| **EV Range Model** | Longitudinal road-load + regen + HVAC/aux + cold-capacity model across `urban`, `highway`, `mixed` profiles (`ev_range.py`), separated from 1S bench metrics | Confusing 1S 2.5 Ah bench milliwatt-hours with full-vehicle 40 kWh pack efficiency. |
| **Telemetry Integrity** | Backward-compatible CRC-8/ATM (`poly 0x07`) suffix on `txBuf[1024]` + `hardware.decode()` verification | Breaking legacy frames without `crc8` (`crc_ok = None` remains accepted) or allocating heap `String` JSON builders. |
| **Persistent Counters** | Bounded `<Preferences.h>` NVS (`PersistBlob` with `MAGIC 0x4A4B4232`, `offsetof(PersistBlob, crc32)`, immediate first-fault + `>=15s` throttle + `600s`/1 mAh periodic flush) | Continuous 1 Hz SPI flash writes (flash wear) or redundant LittleFS filesystem alongside SQLite. |
| **Wireless Telemetry** | Opt-in `#define ENABLE_WIFI_READONLY 0` read-only SoftAP `/telemetry` endpoint | Enabling Wi-Fi by default (`+485.3 KB` Flash, `+23.6 KB` static RAM) or allowing motor/safety commands over wireless links. |
| **Build Reliability** | Changed `BoardTools.cjs` `arduino-cli` compiles from `--jobs 2` to `--jobs 1` | Parallel `--jobs 2` triggered MSYS/MinGW `cc1plus.exe` pipe stalls on Windows. |

---

## 4. Mathematical Assumptions & Limitations

1. **2-RC + 2-Node Thermal Twin (`twin.py`) & 4-State EKF (`analytics.py`, `BMS_Monitor.ino`):**
   - Rated capacity `2.5 Ah`, piecewise linear OCV LUT matching `simulator.py` (`3.15–4.20 V`), reference ECM parameters (`R0 = 0.065 Ω`, `R1 = 0.025 Ω @ τ1 = 15 s`, `R2 = 0.020 Ω @ τ2 = 120 s`), Arrhenius activation factor `exp(E_a / R * (1/T - 1/298.15))`.
   - **Limitation:** Parameters reflect the educational 18650 simulation model and are **unverified** against physical HPPC cell characterization until bench testing is performed. The EKF innovation gate (`|innov| < 0.60 V`) protects against measurement spikes, but resets across >0.60 V step jumps require restarting the filter or controller.
2. **EV Drive-Cycle Physics (`ev_range.py`):**
   - Assumes `1,650 kg` reference vehicle (`Cd = 0.28`, `A = 2.25 m²`, `Crr = 0.011`, drivetrain efficiency `0.88`, peak regen recovery `0.60` faded linearly below `4.2 m/s`, auxiliary load `350 W` reduced `35%` in ECO, mild speed-cap scaling in ECO). Clearly badged `projected_ev_vehicle_physics` vs `single_cell_bench_measured`.
3. **SoH & RUL (`analytics.py`):**
   - `sohStatus` remains `'insufficient_data'` (`sohPct: null`, `rulCycles: null`) because physical multi-cycle capacity fade curves have not yet been collected. Zero health numbers are fabricated.

---

## 5. Scientific Validation & Benchmark Results (Measured)

### 5.1 4-State 2-RC EKF vs 1-State EKF vs Pure Coulomb (`1800 s` Noisy Dynamic Pulse/Rest on `BatteryDigitalTwin`, `seed=42`)
| Estimator | Clean Current (`0 mA` Bias) SoC RMSE / Max | `+20 mA` Current Bias SoC RMSE / Max | Bias Estimate Learned |
| :--- | :--- | :--- | :--- |
| **Pure Coulomb Counting** | `0.0002%` / `0.0005%` | `0.2309%` / `0.3998%` | N/A |
| **Baseline 1-State `ScalarSocEkf`** | `1.2334%` / `1.4260%` | `0.9442%` / `1.1660%` | N/A |
| **Phase 2 4-State `Ekf2RcBias`** | **`0.1452%` / `0.2002%`** | **`0.3319%` / `0.4919%`** | `2.06 mA` / `3.19 mA` |

*(Measured output from `python` benchmark run using `twin.BatteryDigitalTwin` with INA219 `4 mV`/`0.1 mA` + DS18B20 `0.0625 °C` quantization/noise).*

### 5.2 Reproducible AI Benchmark (`python ai_benchmark.py`, `80` Train / `20` Holdout Runs = `280` Samples)
| Model | Static Footprint | Clean Holdout Acc / Recall / FPR | Quantized DS18B20 (`0.0625 °C`) Noisy Holdout Acc / Recall / FPR |
| :--- | :--- | :--- | :--- |
| `slope_rule` (`>=0.18 °C/s`) | `16 B` RO / `0 B` heap | `95.36%` / `90.71%` / `0.00%` | `95.71%` / `92.86%` / `1.43%` |
| `rf_30` (30 trees) | `1,604 B` RO / `0 B` heap | `98.93%` / `98.57%` / `0.71%` | `92.86%` / `97.14%` / `11.43%` |
| `rf_100_v1` (raw baseline) | `5,344 B` RO / `0 B` heap | `98.93%` / `98.57%` / `0.71%` | `92.86%` / `97.14%` / `11.43%` (`16` FP) |
| `gbt_stumps_30` | `480 B` RO / `0 B` heap | `98.93%` / `97.86%` / `0.00%` | `92.86%` / `97.14%` / `11.43%` |
| **`rf_100_persistent` (2-frame + plausibility gate)** | **`5,344 B` RO / `0 B` heap** | **`95.00%` / `90.00%` / `0.00%` (`0` FP)** | **`92.86%` / `87.14%` / `1.43%` (`2` FP, `10/10` runs detected, `2.2` step mean)** |

### 5.3 EV Drive-Cycle Comparison (`python ev_range.py`, `40 kWh` @ `80% SoC`, `25 °C`)
- **Urban:** `151.82` -> `145.37 Wh/km` (`210.8` -> `220.1 km`, **`4.25%` saved**, `+9.3 km`)
- **Highway:** `179.57` -> `146.86 Wh/km` (`178.2` -> `217.9 km`, **`18.22%` saved**, `+39.7 km`)
- **Mixed:** `174.43` -> `146.56 Wh/km` (`183.5` -> `218.3 km`, **`15.98%` saved**, `+34.8 km`)

---

## 6. Embedded & Desktop Benchmarks

- **Production ESP32-WROOM-32 Compile (`BENCH_OUTPUTS 0`, `ENABLE_WIFI_READONLY 0`):** `321,301 bytes` (`24%`) Flash, `23,460 bytes` (`7%`) global RAM (`304,220 bytes` remaining).
- **Virtual QEMU ESP32-WROOM-32 Compile:** `314,269 bytes` (`23%`) Flash, `23,476 bytes` (`7%`) global RAM (`304,204 bytes` remaining).
- **Opt-In Read-Only Wi-Fi Overhead (`ENABLE_WIFI_READONLY 1` temporary benchmark in `%TEMP%`):** `806,653 bytes` (`61%`) Flash (`+485,340 B` / `+474.0 KB` vs `0`), `46,820 bytes` (`14%`) global RAM (`+23,624 B` vs `0`, `280,860 bytes` remaining). Confirms why `#define ENABLE_WIFI_READONLY 0` is kept as default.
- **Live Espressif QEMU 9.2.2 Runtime Telemetry:** `free_heap = 345,412 B` (`~337 KB`), `largest_blk = 114,676 B` (`~112 KB`), `jitter_ms = 0..6 ms`, `cal_ok = True`, `ina_ovf = False`, `crc_ok = True`, `ai_us = 7..103 µs` on Xtensa CPU emulation.
- **Desktop Vite Bundle:** Built cleanly (`1330 modules transformed`, `23.94s`), main renderer JS `5,020.79 kB` (`1,343.58 kB` gzip; includes Monaco & UI).
- **Electron Packaging & Startup (`desktop/package.py --smoke-test`):** Completed in `17s`; bundled QEMU 9.2.2 + esptool 5.7.0, CPython 3.11 checks, and Electron `--smoke-test` passed (`exit 0`).

---

## 7. Security & Safety Verification

- `#define BENCH_OUTPUTS 0` and `#define ENABLE_WIFI_READONLY 0` verified present in shipped `BMS_Monitor.ino` (checked independently by code reviewer subagent and `studio.test.mjs`).
- Zero `Serial.read()` or remote actuator command paths in firmware (`hardware.py` opens serial ports read-only with `dtr=False, rts=False`; `BoardTools.cjs` `upload()` enforces `/^#define\s+BENCH_OUTPUTS\s+0\s*$/m`).
- Every sensor fault (`ina`, `probe -127°C`, `por85 85°C`, `air -127°C`, `freeze >=2000ms`, INA `OVF`, failed `CAL` readback) immediately invalidates AI (`ai_valid=false`), zeros EKF confidence, sets `soc`/`v`/`i`/`tc`/`ta` to `null` on host, and trips safety outputs.
- Fixed critical/medium defects uncovered during testing & independent code review:
  1. `BmsStorage::PersistBlob` `crc32Of` size changed from `sizeof(PersistBlob)-sizeof(uint32_t)` (which accidentally included `crc32` due to `8-byte` `double` struct tail padding!) to `offsetof(PersistBlob, crc32)`, plus `faultFlushed` flag so the first fault inside 15s is persisted.
  2. `txBuf` expanded from `768` to `1024` bytes with strict `snprintf` truncation guards (`m <= 0 || m >= rem`) preventing out-of-bounds CRC reads or malformed partial JSON.
  3. Removed redundant `dt >= 2000` double EKF/AI evaluation in `loop()`, added `calOk = false` on read failure, aligned `sohStatus = 'insufficient_data'`, fixed `Sample` TypeScript nullability, and enabled embedded AI fallback display when host preview is off.

---

## 8. Automated Verification & Remaining Physical Hardware Validation

- **TypeScript (`npx tsc --noEmit`):** Passed (`0` errors).
- **Vite Production Build (`npm run build`):** Passed.
- **Python Unit & Integration Suite (`python -B -m unittest discover -s tests -v`):** `38` tests, `0` failures/errors/skips (`test_advisory`, `test_analytics`, `test_desktop`, `test_lab`, `test_project`, `test_qemu_lab`).
- **Node & WASM Parity Suite (`node --test tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs tests/updater.test.cjs`):** `27` tests, `0` failures/skips.
- **Firmware Toolchain & Prebuilt Profiles (`build.py` + `verify.cjs --prebuilt`):** Passed (`exit 0`, SHA-256 manifests verified).
- **Chromium Visual Audit (`ide_visual_audit.mjs`):** Passed across `1024..1920px` viewports, Monaco, About window, and Workbench with `0` console errors.
- **Electron Packaging Smoke Test (`desktop/package.py --smoke-test`):** Passed (`exit 0`).

### Remaining Physical Hardware Validation (`NOT TESTED ON PHYSICAL HARDWARE`)
1. Connect a physical classic **ESP32-WROOM-32** with `INA219` (`0x40`, `0.100 Ω`), dual `DS18B20`, and `SSD1306` via CP2102 USB-UART and confirm live serial CRC-8 frames, actual `INA219` `CAL 0x1000` readback accuracy vs calibrated bench multimeter/ammeter, and `DS18B20` pull-up stability.
2. Verify multi-boot `<Preferences.h>` NVS counter persistence (`nvs_boots` increment and `cum_ah` retention across physical EN/power resets — QEMU raw flash hex dumps verified Boot 1 writes `"bms_nvs"`/`"state"` with valid CRC-32 `0xee171eb4` at `0x9000..0x90c0`, while QEMU's flash/NVS emulation re-initializes the NVS sector on process termination/reboot).
3. Perform supervised, current-limited, cell-free DC bench verification for load-step internal resistance estimation and EKF bias convergence using a known physical shunt/supply before any supervised cell characterization.
