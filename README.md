<div align="center">

# Jekel BMS

**AI-Based Battery Management System for EV Range Optimization and Thermal Runaway Prevention**

*Powered by Elvan Navil AI · Team Jekel (Jaiprakash · Jeswanth · Kavin · Elvan Parthasarathy)*

[![Windows App](https://img.shields.io/badge/Windows_x64-Electron_App-1f6feb?style=for-the-badge)](https://github.com/ElvanParthasarathy/JekelBMS/releases/latest)
[![Python 3.11+](https://img.shields.io/badge/Python-3.11+-3776ab?style=for-the-badge&logo=python&logoColor=white)](server.py)
[![ESP32 30-Pin](https://img.shields.io/badge/Hardware-ESP32_30--Pin-e7352c?style=for-the-badge&logo=espressif&logoColor=white)](firmware/BMS_Monitor/BMS_Monitor.ino)

*Windows x64 Electron workbench combining Virtual ESP32 firmware emulation (Espressif QEMU 9.2.2), Monaco C++/Arduino Firmware Studio with an integrated multi-tab PowerShell/CMD terminal (`@xterm/xterm` + ConPTY), 30-pin wiring diagnostics, ECO load-reduction range planning, 100-tree Elvan Navil AI thermal advisory, and read-only USB ESP32 monitoring.*

<br/>

<img src="docs/Bench.png" alt="Jekel BMS Workbench in Virtual ESP32 Mode" width="96%" />

</div>

---

> [!WARNING]
> **Safety & Validation Notice**
> - **Keep physical lithium cells disconnected** until bench wiring, shunt limits, DC fuse sizing, and power protection are verified by a qualified supervisor.
> - **AI is read-only & advisory:** The 100-tree Random Forest thermal model trains on synthetic trajectories, runs exclusively on the host computer, and **never actuates hardware loads** or overrides controller limits.
> - **Monitor-only firmware:** [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino) ships with `BENCH_OUTPUTS 0` and ignores serial write commands—no UI control can energize physical motors.
> - Review [`START-HERE.md`](START-HERE.md) and [`ESP32-Pin-Guide.pdf`](ESP32-Pin-Guide.pdf) before wiring any physical components.

---

## Circuit Diagram & Wiring Map

The interactive schematic in [`circuit.js`](circuit.js), [`connections.js`](connections.js), and [`src/CircuitCard.tsx`](src/CircuitCard.tsx) models a classic **30-pin ESP32 (CP2102)** wired to an **INA219** current/voltage sensor, **0.96" SSD1306 OLED**, dual **DS18B20** temperature probes, **TB6612FNG** dual motor driver, **ARM / ECO** push buttons, **8-pixel WS2812** bar, and **piezo buzzer**.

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

1. **Range Optimization under Variable Load:** High continuous current draw accelerates $I^2R$ heating and voltage sag. Switching non-essential loads to **ECO** cuts secondary motor demand (`Motor B` off) to reduce average power draw and extend estimated trip range.
2. **Early Thermal Runaway Warning:** Fixed thermal cutoffs (`45 °C`) trip only *after* a dangerous threshold is crossed. Evaluating `[V, A, cell_C, ambient_C, delta_C, slope_C_s, W]` across 100 decision trees highlights abnormal rapid heating earlier while keeping deterministic hardware cutoffs strictly isolated from ML predictions.

```mermaid
flowchart LR
    S["1S Cell & Sensors<br/>(Virtual ESP32 QEMU or USB ESP32)"] --> D["Deterministic Protection<br/>(40 °C Motor B Drop · 45 °C Fault Latch)"]
    S --> AI["100-Tree Random Forest<br/>(Read-Only Thermal Advisory)"]
    S --> R["Range & Energy Analytics<br/>(Normal vs ECO Comparison)"]
    D --> UI["Jekel BMS Studio Shell<br/>(Workbench · Build · Pins · Studio · Analysis · History)"]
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

- **Desktop Studio Workspace ([`src/StudioShell.tsx`](src/StudioShell.tsx), [`src/MonacoEditor.tsx`](src/MonacoEditor.tsx), [`src/XtermView.tsx`](src/XtermView.tsx)):** Material-inspired dark/light/system UI (`Elvan Sans`), top-bar **Virtual ESP32 / USB ESP32** picker, Monaco code editor (`BMS_Monitor.ino`), resizable bottom dock with multi-tab PowerShell/CMD terminal sessions (`desktop/TerminalManager.cjs`), Build & Flash progress, Serial Monitor, and standalone non-resizable About window.
- **Virtual Sensor Physics & AI Training Engine ([`simulator.py`](simulator.py) & [`src/forest.ts`](src/forest.ts)):** Simulates a 1S 2.5 Ah cell at 1 s steps (default `80%` SoC, `0.11 Ω` cell impedance, `0.100 Ω` shunt drop) to feed virtual sensors attached to QEMU's UART1 HAL bridge (`qemu_bridge.py`) and generate labeled runaway trajectories for the Thermal AI model.
- **Shared 100-Tree Random Forest ([`advisory.py`](advisory.py) & [`src/forestData.json`](src/forestData.json)):** Uses `[V, A, cell_C, ambient_C, delta_C, slope_C_s, W]`. Trained on 80 synthetic runs (`1,120` samples) and evaluated on 20 separate holdout runs (`280` samples: **138/140** detections, **98.6% Recall**, **99.3% Precision**, **98.9% F1**, **1** false alert vs **127/140** for `Slope > 0.15 °C/s`). Identical ensemble logic runs in Python and browser TypeScript.
- **Synthesized Bench Audio ([`src/sound.ts`](src/sound.ts)):** Web Audio DC geared-motor hum (pitch/gain scaled by active motors, load %, and speed), ~2 Hz fault piezo buzzer pulse (when the `alarm` net is connected), tactile switch clicks, and mute toggle.
- **EV Range & Energy Comparison:** Compares measured Normal vs ECO wattage and projects remaining pack SoC onto editable EV pack/trip settings (`40 kWh`, `160 Wh/km` vs `130 Wh/km`, `220 km` trip).
- **Plug-and-Play USB Hardware Monitor ([`hardware.py`](hardware.py), [`lab.py`](lab.py), [`server.py`](server.py)):** Ranks real USB-UART bridges (`CP210x`, `CH340`, `FTDI`, `USB Serial`) above Bluetooth COM ports, handles ESP32 ROM boot banners, enforces strict 115200-baud JSON frame bounds, marks stale streams after `3 s`, logs to SQLite (`data/bms.sqlite3`), and exports CSV/JSON/Print reports.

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
| **USB ESP32** | Windows Desktop App & Local Python Server | Real classic 30-pin CP2102 ESP32 over USB (`115200` baud) | Read-only monitoring (`BENCH_OUTPUTS 0`), chip verification, explicit upload confirmation, independent SQLite runs |

### Virtual ESP32 (QEMU) Provisioning & Limitations
- Inside **Firmware Studio** or **Workbench → Virtual board**, the installer ships with SHA-256 verified **Espressif QEMU `esp-develop-9.2.2-20261109`** (GPLv2) and **`esptool 5.7.0`** (GPLv2+) plus **precompiled default binaries**, so you can flash and boot Virtual ESP32 offline without downloading Arduino CLI first. See [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt) for licenses and source availability.
- Virtual flash updates write to `flash.candidate.bin` first, verify every region (`0x1000`, `0x8000`, `0xE000`, `0x10000`) byte-for-byte, and promote atomically to `flash.bin` across restarts.
- **Honest emulation boundary:** Stock Espressif QEMU emulates the Xtensa CPU, flash, timers, and UARTs, not physical INA219, DS18B20, SSD1306, or TB6612FNG silicon. Running the **Bare chip** profile genuinely reports `INA219 unavailable`; running the **Virtual sensors** profile uses an isolated UART1 peripheral bridge (`bms_qemu_hal.h`) so your compiled ESP32 firmware responds to Virtual Build/Pins wiring and simulated sensors without claiming real electrical validation.
- **Physical hardware status:** No physical ESP32 hardware was attached during automated emulator testing; real physical USB flashing and live bench sensor readings remain pending until an actual board is connected.

---

## Hardware Plug-and-Play Quick Start

1. Open **Jekel BMS**. Run the virtual checks in **Virtual Build**, then open **Firmware Studio → Prepare and compile**. The first custom compile downloads pinned Arduino CLI `1.5.1` and ESP32 core/libraries (`OneWire`, `DallasTemperature`, `Adafruit BusIO`, `GFX`, `SSD1306`) into `Jekel BMS Shared\tools`.
2. Switch the top-bar selector to **USB ESP32**, keep physical lithium cells disconnected, connect only the bare CP2102 ESP32 over USB, and leave **Auto-connect USB ESP32** enabled.
3. The monitor ranks USB serial bridges (`CP210x`, `CH340`, `FTDI`), opens `115200 baud`, and validates incoming JSON frames (`schema: 1`):

```json
{"schema":1,"source":"hardware","seq":12,"ms":12000,"valid":true,"state":"MONITOR","reason":"","v":3.948,"i":0.182,"tc":27.4,"ta":26.8,"ah":0.0012,"wh":0.0047,"bus":3.930,"shunt_mV":18.2,"warn":false,"eco":false,"motor_a":false,"motor_b":false}
```

4. **Evaluate real recordings:** Export hardware runs from **History** as JSON and follow [`RESEARCH.md`](RESEARCH.md) ([`train_hardware.py`](train_hardware.py)) to benchmark an independent local `research.json` model without mixing synthetic and hardware figures.

---

## Repository Structure

```text
ESP32-BMS-Lab/
├── Start-BMS.bat                        # Windows one-click Python workbench launcher
├── START-HERE.md                          # Hardware review walkthrough & safety notes
├── RESEARCH.md / train_hardware.py        # Real-data evaluation workflow (research.json)
├── ESP32-Pin-Guide.pdf                  # Printable 4-page wiring & pinout book
├── server.py                            # Loopback HTTP server & /api/* endpoints
├── lab.py                               # State machine, SQLite storage & CSV/JSON export
├── simulator.py                         # 1S BMS physics, ECO load, thermal & fault simulator
├── advisory.py                          # 100-tree Random Forest thermal advisory trainer/runner
├── hardware.py                          # USB COM classifier & strict 115200-baud JSON parser
├── project_check.py                     # Automated deterministic simulation check
├── qemu_runner.py / qemu_bridge.py      # Reusable QEMU 9.2.2 flash/boot runner & UART1 sensor bridge
├── qemu_check.py / Test-ESP32.bat       # Standalone bare-board QEMU flash & telemetry test
├── circuit.js / connections.js          # Interactive 30-pin SVG schematic & wire definitions
├── firmware/BMS_Monitor/BMS_Monitor.ino # Classic 30-pin ESP32 read-only USB monitor sketch
├── firmware/virtual/bms_qemu_hal.h      # Emulator-only UART1 virtual peripheral adapter
├── desktop/                             # Electron shell, TerminalManager, QemuManager, UpdateManager, build-installer.ps1 & Inno Setup
├── src/                                 # React + TypeScript UI (StudioShell, MonacoEditor, XtermView, M3 controls, Icons, BenchSound)
├── docs/                                # Workbench, CircuitDiagram, FirmwareStudio, VirtualLab, Pins, ThermalAI & History screenshots
├── archive/tamil-support/               # Archived bilingual Tamil assets (discontinued from active UI)
├── dist/                                # Prebuilt production frontend bundle
└── tests/                               # Python backend/QEMU (32 tests) + Node updater/Studio/QEMU/terminal tests (26 tests)
```

---

## Testing & Verification

```bash
# Run Python backend, simulator, serial parser, lifecycle, advisory & QEMU bridge tests (32 tests)
python -B -m unittest discover -s tests -v

# Run Node updater, Studio, QemuManager & TerminalManager tests (26 tests)
node --test tests/updater.test.cjs tests/studio.test.mjs tests/qemu_manager.test.mjs tests/terminal_manager.test.mjs

# Strict TypeScript check & production frontend bundle
npx tsc --noEmit
npm run build

# Build & smoke-test the Windows x64 installer locally
npm run desktop:installer

# Check the source hash against the virtual build
node firmware/verify.cjs

# Print synthetic holdout Random Forest evaluation
python advisory.py
```

---

## License & Third-Party Notices

Bundled notices (`react`, `react-dom`, `scheduler`, `@xterm/xterm`, `@lydell/node-pty`, `monaco-editor`, `lucide-react`) and on-demand/packaged tool notices (Espressif QEMU 9.2.2 GPLv2, esptool 5.7.0 GPLv2+, Arduino CLI 1.5.1 GPLv3 with upstream source links) are listed in [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt). Studio shell assets and Elvan Sans fonts follow [`LICENSE`](src/studio/LICENSE), [`NOTICE`](src/studio/NOTICE), and [`OFL.txt`](src/studio/fonts/OFL.txt).
