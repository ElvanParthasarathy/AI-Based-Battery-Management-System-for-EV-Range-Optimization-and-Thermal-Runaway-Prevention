<div align="center">

# Jekel BMS

**AI-Based Battery Management System for EV Range Optimization and Thermal Runaway Prevention**

*Powered by Elvan Navil AI · Team Jekel (Jaiprakash · Jeswanth · Kavin · Elvan Parthasarathy)*

[![Windows App](https://img.shields.io/badge/Windows_x64-Electron_App-1f6feb?style=for-the-badge)](https://github.com/ElvanParthasarathy/JekelBMS/releases/latest)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11+-3776ab?style=for-the-badge&logo=python&logoColor=white)](server.py)
[![ESP32 30-Pin](https://img.shields.io/badge/Hardware-ESP32_30--Pin-e7352c?style=for-the-badge&logo=espressif&logoColor=white)](firmware/BMS_Monitor/BMS_Monitor.ino)

*Windows x64 Electron engineering workbench combining classic ESP32-WROOM-32 emulation (Espressif QEMU 9.2.2), an embedded 100-tree Elvan Navil AI thermal model (`5.3 KB` RO Flash / `0 B` heap), a 4-state bias-augmented 2-RC Extended Kalman Filter, road-load EV drive-cycle physics, Monaco Firmware Studio with integrated PowerShell/CMD terminal (`@xterm/xterm` + ConPTY), 30-pin wiring diagnostics, CRC-8 + NVS telemetry hardening, and read-only USB ESP32 monitoring.*

<br/>

<img src="docs/Bench.png" alt="Jekel BMS Workbench in Virtual ESP32 Mode" width="96%" />

</div>

---

> [!WARNING]
> [!WARNING]
> **Safety & Validation Notice**
> - **Keep physical lithium cells disconnected** until bench wiring, shunt limits, DC fuse sizing, and power protection are verified by a qualified supervisor.
> - **AI is read-only & advisory:** The 100-tree Random Forest (`rf-100-v1`) runs on both the classic ESP32 (`5,344 B` RO Flash / `0 B` heap) and host Python/TypeScript, is trained on synthetic trajectories, automatically suspends on any sensor fault (`valid = false`), and **never actuates hardware loads** or overrides controller limits.
> - **Monitor-only firmware:** [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino) ships with `BENCH_OUTPUTS 0` and `ENABLE_WIFI_READONLY 0`, and parses zero serial/wireless motor commands—no UI or AI control can energize physical motors.
> - Review [`START-HERE.md`](START-HERE.md), [`ENGINEERING_UPGRADE.md`](ENGINEERING_UPGRADE.md), [`PHASE2_ENGINEERING.md`](PHASE2_ENGINEERING.md), and [`ESP32-Pin-Guide.pdf`](ESP32-Pin-Guide.pdf) before wiring any physical components.

---

## Circuit Diagram & Wiring Map

The interactive schematic in [`circuit.js`](circuit.js), [`connections.js`](connections.js), and [`src/CircuitCard.tsx`](src/CircuitCard.tsx) models a classic **30-pin ESP32 DevKit V1-compatible board** wired to an **INA219** current/voltage sensor, **0.96" SSD1306 OLED**, dual **DS18B20** temperature probes, **TB6612FNG** dual motor driver, **ARM / ECO** push buttons, **8-pixel WS2812** bar, and **piezo buzzer**.

<div align="center">
  <img src="docs/CircuitDiagram.png" alt="ESP32 30-Pin BMS Circuit Schematic" width="96%" />
</div>

### Signal & GPIO Allocation

| Wire Group | Module / Signal | ESP32 Pin / Address | Role & Hardware Review Note |
| :--- | :--- | :--- | :--- |
| **I²C Bus** | INA219 + 0.96" OLED | `GPIO21` (`SDA`) · `GPIO22` (`SCL`) | Shared 3.3 V bus · INA219 at `0x40` (`0.100 Ω` shunt), OLED at `0x3C` |
| **Probes** | Cell DS18B20 (`CELL_PIN`) | `GPIO14` | 1-Wire surface temperature probe + external `4.7 kΩ` pull-up to `3V3` |
| **Probes** | Ambient DS18B20 (`AIR_PIN`) | `GPIO13` | 1-Wire ambient air probe + external `4.7 kΩ` pull-up to `3V3` |
| **Motors** | TB6612FNG Driver | `GPIO25` (`AIN1`) · `GPIO26` (`BIN1`) · `GPIO27` (`STBY`) | `AIN2/BIN2 → GND`, `PWMA/PWMB → 3V3`; stays off when `BENCH_OUTPUTS = 0` |
| **Control** | ARM & ECO Switches | `GPIO32` (`ARM`) · `GPIO33` (`ECO`) | Tactile push buttons wired to `GND` with `INPUT_PULLUP` |
| **Reserved** | WS2812 Strip & Buzzer | `GPIO18` (`LED DIN`) · `GPIO23` (`Alarm`) | Simulated & inspected on bench; verify 5 V level shifting before physical hookup |
| **Power** | 1S 18650 Pack Path | `1S BMS → Rocker Switch → INA219 VIN+/VIN− → VM` | Schematic test path only (no physical cell / DC fuse fitted) |

---

## Why This Project Exists & System Flow

Electric vehicle battery packs face two coupled operational challenges:

1. **Range Optimization under Variable Load:** High continuous current draw accelerates $I^2R$ heating and voltage sag. Switching non-essential loads to **ECO** cuts secondary motor demand (`Motor B` off) on the 1S bench while [`ev_range.py`](ev_range.py) models longitudinal road-load physics (`urban`, `highway`, and `mixed` EV drive cycles) separately from measured bench milliwatt-hours.
2. **Early Thermal Anomaly Advisory & State Estimation:** Fixed thermal cutoffs (`45 °C`) trip only *after* a limit is crossed. On classic ESP32 and host Python/TS, a packed static 100-tree Random Forest (`rf-100-v1`) + 2-frame persistence/plausibility gate flags abnormal heating earlier alongside causal reasons (`TTE to 45 °C`, temperature slope, cell-above-ambient ΔT) and a **4-state bias-augmented 2-RC EKF** (`[SoC, V1, V2, I_bias]`) while deterministic limits stay isolated from AI outputs.

```mermaid
flowchart LR
    S["1S Cell & Sensors<br/>(Virtual ESP32 QEMU or USB ESP32)"] --> D["Deterministic Protection & Integrity<br/>(40 °C Warning · 45 °C Fault Latch · INA219 CAL/OVF · CRC-8)"]
    S --> EKF["4-State 2-RC EKF + NVS<br/>(SoC, Polarization, Current Bias & Fault Log)"]
    S --> AI["Embedded RF-100 AI (5.3 KB Flash)<br/>(Read-Only Advisory · Persistence Gated)"]
    S --> R["Range & EV Physics Engine<br/>(1S Bench Measured vs Drive-Cycle Model)"]
    D --> UI["Jekel BMS Studio Shell<br/>(Workbench · Build · Pins · Studio · Analysis · History)"]
    EKF --> UI
    AI --> UI
    R --> UI
```

---

## App Views

<table>
  <tr>
    <td width="50%" align="center">
      <strong>Firmware Studio (Monaco &amp; Integrated Shell)</strong><br/>
      <sub>Edit <code>BMS_Monitor.ino</code> in Monaco, compile with Arduino CLI, flash Virtual/USB targets, and run multi-tab PowerShell/CMD terminals via ConPTY.</sub>
      <br/><br/>
      <img src="docs/FirmwareStudio.png" alt="Jekel BMS Firmware Studio" />
    </td>
    <td width="50%" align="center">
      <strong>Virtual Build &amp; Six-Check Verification</strong><br/>
      <sub>Wire all 41 bench connections manually or inspect the example harness and verify the bundled sketch across six simulated safety checks.</sub>
      <br/><br/>
      <img src="docs/VirtualLab.png" alt="Virtual Build and Six Checks" />
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <strong>Interactive Pin Guide</strong><br/>
      <sub>Inspect every pin and net per component, highlight live circuit traces, and export the printable 4-page PDF pin guide.</sub>
      <br/><br/>
      <img src="docs/Pins.png" alt="Interactive Pin Guide" />
    </td>
    <td width="50%" align="center">
      <strong>Thermal AI &amp; Holdout Benchmark</strong><br/>
      <sub>100-tree voting bar, causal heating slope, live temperature trend, and deterministic holdout metrics (98.6% Recall · 99.3% Precision · 98.9% F1).</sub>
      <br/><br/>
      <img src="docs/ThermalAI.png" alt="Thermal AI Analytics" />
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <strong>Session History &amp; Telemetry Export</strong><br/>
      <sub>Filter Virtual and USB recordings stored in SQLite, inspect 60 s temperature windows and controller events, and export CSV, JSON, or Print/PDF reports.</sub>
      <br/><br/>
      <img src="docs/History.png" alt="Session History and Telemetry Export" width="82%" />
    </td>
  </tr>
</table>

---

## Core Capabilities

- **Desktop Studio Workspace ([`src/StudioShell.tsx`](src/StudioShell.tsx), [`src/MonacoEditor.tsx`](src/MonacoEditor.tsx), [`src/XtermView.tsx`](src/XtermView.tsx)):** Material-inspired dark/light/system UI (`Elvan Sans`), top-bar **Virtual ESP32 / USB ESP32** picker, Monaco code editor (`BMS_Monitor.ino`), live **Board details** (`fw_ver`, INA219 `CAL ok`, `CRC-8`, `NVS` boots/faults, heap fragmentation), resizable bottom dock with multi-tab PowerShell/CMD terminal sessions (`desktop/TerminalManager.cjs`), Build & Flash progress, Serial Monitor, and standalone non-resizable About window.
- **2-RC Battery Digital Twin & 4-State EKF ([`twin.py`](twin.py), [`analytics.py`](analytics.py), [`simulator.py`](simulator.py)):** Models 2-RC Thevenin polarization, Arrhenius resistance scaling, 2-node thermal balance, seeded `INA219`/`DS18B20` quantization noise (`0.0625 °C`), and optional offline `check_pybamm_available()` validation. Across 1800 s noisy dynamic pulse loads, the 4-state `[SoC, V1, V2, I_bias]` EKF cuts SoC RMSE to **`0.145%`** (`0 mA` bias) and **`0.332%`** (`+20 mA` bias) vs `1.233%` / `0.944%` for the baseline 1-state EKF.
- **Embedded 100-Tree Random Forest & Noise Benchmark ([`advisory.py`](advisory.py), [`ai_benchmark.py`](ai_benchmark.py), [`src/forestData.json`](src/forestData.json)):** Compiles all 643 decision-tree nodes directly into `BMS_Monitor.ino` (`5,344 B` RO Flash / `0 B` heap, `7–103 µs` inference latency in QEMU) with identical Python/TypeScript/WASM parity. On quantized `DS18B20` (`0.0625 °C`) noisy holdout runs, the firmware's 2-frame persistence + plausibility gate reduces false alerts from `11.43%` (`16` FP) down to **`1.43%` (`2` FP)** while detecting **`10/10`** heating runs (`98.9%` F1 on clean holdout).
- **Hardened ESP32-WROOM-32 Firmware (`fw_ver: "2.0.0"`):** Adds `INA219` `0x3EEF` 32-sample hardware averaging + `0x1000` CAL register readback/self-heal & `OVF` gating, `85 °C` POR / `-127 °C` disconnect probe guards, 8 s ESP-IDF `esp_task_wdt`, dirty-checked OLED rendering, CRC-8 (`poly 0x07`) UART frame integrity verified in [`hardware.py`](hardware.py), wear-bounded `<Preferences.h>` NVS persistence, and compile-time opt-in `#define ENABLE_WIFI_READONLY 0` (keeps `485.3 KB` Flash & `23.6 KB` static RAM headroom when off).
- **Honest Battery Analytics & Road-Load EV Range ([`ev_range.py`](ev_range.py), [`lab.py`](lab.py)):** Tracks source-isolated cumulative Ah/Wh, equivalent cycles, load-step internal resistance (`|dI| >= 50 mA`), and strictly reports `insufficient_data` for SoH/RUL without calibrated multi-cycle capacity history. Separately models vehicle traction, drag, rolling resistance, grade, auxiliary load, and speed-faded regen across `urban` (`4.25%` saved), `highway` (`18.22%`), and `mixed` (`15.98%`) drive cycles.
- **Synthesized Bench Audio ([`src/sound.ts`](src/sound.ts)):** Web Audio DC geared-motor hum (pitch/gain scaled by active motors, load %, and speed), ~2 Hz fault piezo buzzer pulse (when the `alarm` net is connected), tactile switch clicks, and mute toggle.
- **Plug-and-Play USB Hardware Monitor ([`hardware.py`](hardware.py), [`lab.py`](lab.py), [`server.py`](server.py)):** Ranks real USB-UART bridges (`CP210x`, `CH340`, `FTDI`, `USB Serial`) above Bluetooth COM ports, verifies CRC-8 (`crc_ok: true`) while preserving backward compatibility for unframed packets, marks stale streams after `3 s`, logs to SQLite (`data/bms.sqlite3`), and exports CSV/JSON/Print reports.

---

## Ways to Run & Install

### 1. Windows Desktop App (Primary Distribution)
1. Download **`BMS-Lab-Setup-x64.exe`** from [GitHub Releases](https://github.com/ElvanParthasarathy/JekelBMS/releases/latest).
2. Run the Inno Setup installer—it bundles Electron 43.2.0, CPython 3.11, Espressif QEMU 9.2.2 (`esptool 5.7.0`), Windows PTY support (`@lydell/node-pty`), and precompiled default Virtual ESP32 firmware for instant offline flash & boot.
3. Launch **Jekel BMS**; built-in release checks keep your desktop install updated automatically. The Arduino ESP32 compiler downloads only once into `Jekel BMS Shared\tools` if you compile custom C++ sketches.

### 2. Automated Local Windows Installer Build (One Command)
Build a verified **`release/BMS-Lab-Setup-x64.exe`** + `SHA256SUMS.txt` automatically on Windows (auto-installs Inno Setup 6 via `winget` if missing, caches verified Electron 43.2.0 & QEMU 9.2.2 runtimes, runs the full test suite, and smoke-tests the packaged app):

```powershell
npm run desktop:installer
```

Or pass flags directly to [`desktop/build-installer.ps1`](desktop/build-installer.ps1) (e.g., `-Version 1.1.31`, `-SkipChecks`, or `-Publish`).

### 3. Local Python Server (From Source)
Requires **Python 3.11+** (Node is optional because [`dist/`](dist/) is prebuilt):

```bash
# Launch directly in Virtual ESP32 mode
python server.py --default-source qemu --open

# Temporary in-memory demo (leaves data/bms.sqlite3 untouched)
python server.py --default-source qemu --demo --port 8766
```

### 4. Dev Electron Workspace (Live Vite HMR + Local Python)
Run an isolated Dev window (**Jekel BMS Dev**) wired to your workspace source without touching the main installed app or duplicating the compiler (`Jekel BMS Shared`):

```bash
npm install
npm run electron:dev
```

---

## Virtual ESP32 & Hardware Modes

| Mode | Where It Runs | Firmware & Telemetry | Purpose |
| :--- | :--- | :--- | :--- |
| **Virtual ESP32 (QEMU)** | Windows Desktop App | Real `esp32:esp32:esp32` binaries compiled by Arduino CLI, flashed to 4 MB virtual SPI flash via `esptool 5.7.0`, executed in Espressif QEMU 9.2.2 | Default mode: compile, flash, verify byte-for-byte, boot, and monitor real Xtensa firmware with either **Virtual sensors** (UART1 sensor bridge synced with Virtual Build/Pins) or **Bare chip** (unmodified `BMS_Monitor.ino`) |
| **USB ESP32** | Windows Desktop App & Local Python Server | Classic 30-pin ESP32 DevKit V1 over USB-UART (`115200` baud) | Read-only monitoring (`BENCH_OUTPUTS 0`), chip verification, explicit upload confirmation, independent SQLite runs |

The physical target in Firmware Studio is **DOIT ESP32 DEVKIT V1** with DIO flash at 40 MHz and the default 4 MB build layout. That layout describes the build. Disconnect the serial monitor, select the USB-UART COM port, and use **Detect chip and flash capacity** to measure the installed flash. The upload preflight requires a classic ESP32 and at least 4 MB of measured capacity before writing. The serial monitor defaults to 115200 baud.

### Virtual ESP32 (QEMU) Provisioning & Limitations
- Inside **Firmware Studio** or **Workbench → Virtual board**, the installer ships with SHA-256 verified **Espressif QEMU `esp-develop-9.2.2-20261109`** (GPLv2) and **`esptool 5.7.0`** (GPLv2+) plus **precompiled default binaries**, so you can flash and boot Virtual ESP32 offline without downloading Arduino CLI first. See [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt) for licenses and source availability.
- Virtual flash updates write to `flash.candidate.bin` first, verify every region (`0x1000`, `0x8000`, `0xE000`, `0x10000`) byte-for-byte, and promote atomically to `flash.bin` across restarts.
- **Honest emulation boundary:** Stock Espressif QEMU emulates the Xtensa CPU, flash, timers, and UARTs, not physical INA219, DS18B20, SSD1306, or TB6612FNG silicon. Running the **Bare chip** profile genuinely reports `INA219 unavailable`; running the **Virtual sensors** profile uses an isolated UART1 peripheral bridge (`bms_qemu_hal.h`) so your compiled ESP32 firmware responds to Virtual Build/Pins wiring and simulated sensors without claiming real electrical validation.
- **Physical hardware status:** No physical ESP32 hardware was attached during automated emulator testing; real physical USB flashing and live bench sensor readings remain pending until an actual board is connected.

---

## Hardware Plug-and-Play Quick Start

1. Open **Jekel BMS**. Run the virtual checks in **Virtual Build**, then open **Firmware Studio → Prepare and compile**. The first custom compile downloads pinned Arduino CLI `1.5.1` and ESP32 core/libraries (`OneWire`, `DallasTemperature`, `Adafruit BusIO`, `GFX`, `SSD1306`) into `Jekel BMS Shared\tools`.
2. Switch the top-bar selector to **USB ESP32**, keep physical lithium cells disconnected, connect only the bare ESP32 DevKit V1 over USB, and leave **Auto-connect USB ESP32** enabled.
3. The monitor ranks USB serial bridges (`CP210x`, `CH340`, `FTDI`), opens `115200 baud`, and validates incoming JSON frames (`schema: 1`):

```json
{"schema":1,"fw_ver":"2.0.0","source":"hardware","seq":12,"ms":12000,"valid":true,"state":"MONITOR","reason":"","eco":false,"warn":false,"motor_a":false,"motor_b":false,"ina_ok":true,"ina_ovf":false,"cal_ok":true,"cell_ok":true,"air_ok":true,"ai_ver":"rf-100-v1","ai_valid":true,"ai_votes":1,"ai_trees":100,"ai_us":14,"v":3.94800,"i":0.18200,"tc":27.400,"ta":26.800,"ah":0.0012,"wh":0.0047,"bus":3.9298,"shunt_mV":18.2,"soc_ekf":80.02,"soc_conf":68.4,"ekf_bias":0.0,"crc8":"A3"}
```

4. **Evaluate real recordings:** Export hardware runs from **History** as JSON and follow [`RESEARCH.md`](RESEARCH.md) ([`train_hardware.py`](train_hardware.py)) to benchmark an independent local `research.json` model without mixing synthetic and hardware figures.

---

## Repository Structure

```text
ESP32-BMS-Lab/
├── Start-BMS.bat                        # Windows one-click Python workbench launcher
├── START-HERE.md                          # Hardware review walkthrough & safety notes
├── ENGINEERING_UPGRADE.md                 # Phase 1 engineering audit, feature matrix & benchmarks
├── PHASE2_ENGINEERING.md                  # Phase 2 scientific transformation & 32-repo audit report
├── DEVELOPMENT_PROGRESS.md                # Concise workspace status & verification log
├── RESEARCH.md / train_hardware.py        # Real-data evaluation workflow (research.json)
├── ESP32-Pin-Guide.pdf                  # Printable 4-page wiring & pinout book
├── server.py                            # Loopback HTTP server & /api/* endpoints
├── lab.py                               # State machine, 4-state EKF sync, SQLite & CSV/JSON export
├── twin.py                              # 2-RC Thevenin + 2-node thermal digital twin & noise model
├── analytics.py                         # 4-state 2-RC EKF, step R_int, causal risk & SoH/range math
├── ai_benchmark.py                      # Reproducible clean vs quantized noisy holdout AI benchmark
├── ev_range.py                          # Road-load EV traction/regen/grade drive-cycle physics
├── simulator.py                         # 1S bench physics, ECO load, thermal & fault simulator
├── advisory.py                          # 100-tree Random Forest thermal advisory trainer/runner
├── hardware.py                          # USB COM classifier, CRC-8 checker & strict JSON decoder
├── project_check.py                     # Automated deterministic simulation check
├── qemu_runner.py / qemu_bridge.py      # Reusable QEMU 9.2.2 flash/boot runner & UART1 sensor bridge
├── qemu_check.py / Test-ESP32.bat       # Standalone bare-board QEMU flash & telemetry test
├── circuit.js / connections.js          # Interactive 30-pin SVG schematic & wire definitions
├── firmware/BMS_Monitor/BMS_Monitor.ino # Classic ESP32-WROOM-32 v2.0.0 monitor, EKF, RF-100 & NVS sketch
├── firmware/virtual/bms_qemu_hal.h      # Emulator-only UART1 virtual peripheral adapter
├── .agents/rules/jekel-bms.md           # Project engineering constraints & safety rules
├── desktop/                             # Electron shell, TerminalManager, QemuManager, UpdateManager, build-installer.ps1 & Inno Setup
├── src/                                 # React + TypeScript UI (StudioShell, MonacoEditor, XtermView, M3 controls, Icons, BenchSound)
├── docs/                                # Workbench, CircuitDiagram, FirmwareStudio, VirtualLab, Pins, ThermalAI & History screenshots
├── archive/tamil-support/               # Archived bilingual Tamil assets (discontinued from active UI)
├── dist/                                # Prebuilt production frontend bundle
└── tests/                               # Python backend/analytics/QEMU (38 tests) + Node updater/Studio/QEMU/terminal tests (27 tests)
```

---

## Testing & Verification

```bash
# Run Python backend, EKF/twin analytics, serial CRC-8 parser, advisory & QEMU bridge tests (38 tests)
python -B -m unittest discover -s tests -v

# Run Node updater, Studio, WASM, QemuManager & TerminalManager tests (27 tests)
node --test tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs tests/updater.test.cjs

# Strict TypeScript check & production frontend bundle
npx tsc --noEmit
npm run build

# Build & smoke-test the Windows x64 installer locally
npm run desktop:installer

# Check the source hash against prebuilt ESP32 & virtual binaries
node firmware/verify.cjs

# Scientific & model benchmarks (digital twin, holdout AI noise test, EV physics)
python ai_benchmark.py
python ev_range.py
python advisory.py
python project_check.py
```

---

## License & Third-Party Notices

Bundled notices (`react`, `react-dom`, `scheduler`, `@xterm/xterm`, `@lydell/node-pty`, `monaco-editor`, `lucide-react`) and on-demand/packaged tool notices (Espressif QEMU 9.2.2 GPLv2, esptool 5.7.0 GPLv2+, Arduino CLI 1.5.1 GPLv3 with upstream source links) are listed in [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt). Studio shell assets and Elvan Sans fonts follow [`LICENSE`](src/studio/LICENSE), [`NOTICE`](src/studio/NOTICE), and [`OFL.txt`](src/studio/fonts/OFL.txt).
