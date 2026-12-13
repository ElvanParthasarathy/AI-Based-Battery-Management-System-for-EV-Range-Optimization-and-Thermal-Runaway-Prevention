# AI-Based Battery Management System for EV Range Optimization and Thermal Runaway Prevention

**ESP32 BMS Lab** is an interactive battery telemetry, EV range optimization, circuit fault-diagnostics, and AI thermal-advisory workbench built around a classic 30-pin **ESP32 (CP2102)** hardware prototype and a matching local-first Windows / web simulation environment.

> [!WARNING]
> **Safety & Validation Notice**
> - **Keep physical lithium cells disconnected** until hardware wiring, shunt limits, fuses, and bench power protection are reviewed by a qualified supervisor.
> - **AI is advisory only:** The 100-tree Random Forest thermal model runs read-only on the laptop/browser, trains on synthetic trajectories, and **never controls physical loads** or overrides controller limits.
> - **Monitor-only firmware:** [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino) ships with `BENCH_OUTPUTS 0` and ignores incoming serial commands—no software action can energize hardware motors.
> - Review [`START-HERE.md`](START-HERE.md) before connecting physical hardware.

---

## Why This Project Exists

Electric vehicle packs face two coupled operational challenges:

1. **Range Optimization under Variable Load:** High continuous discharge draws extra current and increases $I^2R$ / voltage sag losses. Switching non-essential or secondary loads to an **ECO** profile lowers current draw and extends remaining usable driving range.
2. **Early Thermal Runaway Warning:** Static cutoffs (such as `45 °C`) trip only *after* a dangerous temperature threshold is crossed. Combining voltage, current, cell temperature, ambient temperature, thermal gap ($\Delta T = T_{\text{cell}} - T_{\text{amb}}$), causal temperature slope ($dT_{\text{cell}}/dt$), and electrical power ($V \times I$) enables earlier anomaly alerts than a fixed cutoff alone, while keeping deterministic fail-off protection strictly independent of AI.

**ESP32 BMS Lab** lets you study, test, and demonstrate every part of this system:
- **Without hardware yet:** Run the full physics + fault + 100-tree Random Forest simulation in your browser or desktop app.
- **When hardware arrives:** Plug the ESP32 in over USB for automatic COM port detection, live sensor streaming, SQLite logging, and CSV/JSON export to evaluate real-world data.

---

## Core Architecture & Features

- **1S Bench BMS Physics Simulator (`simulator.py` & browser mirror `src/browserLab.ts`)**
  - Models a 1S 2.5 Ah cell (default 80% SoC, piecewise OCV curve, 0.11 Ω internal impedance, 0.100 Ω INA219 shunt drop) at 1 s resolution.
  - Compares **Normal** (both Motor A + B active) vs **ECO** (Motor B off to cut load), plus **Heat rise** (`40 °C` `LIMITED` warning drops Motor B; `45 °C` latches `FAULT`), **Overcurrent**, **Low voltage**, **Probe loss**, and **Virtual USB disconnect**.
- **EV Range & Energy Comparison (`Analysis`)**
  - Compares measured Normal vs ECO energy and translates remaining pack SoC into virtual EV range (default 40 kWh pack, 160 Wh/km Normal vs 130 Wh/km ECO, editable trip distance).
- **100-Tree Random Forest Thermal AI (`advisory.py`, `src/forestData.json`)**
  - Uses 7 causal features: `[V, A, cell_C, ambient_C, delta_C, slope_C_s, W]`.
  - Trained deterministically on 80 whole synthetic trajectories (1,120 samples) and benchmarked on 20 separate holdout runs (280 samples: **138/140** rapid-rise detections, **1** false positive vs **127/140** for the simple `Slope > 0.15 °C/s` rule).
  - Exact same JSON tree ensemble runs identically in Python (`advisory.py`) and browser TypeScript (`src/browserLab.ts`).
- **Interactive 30-Pin Circuit & Printable Pin Guide (`circuit.js`, `connections.js`)**
  - Interactive SVG schematic for the classic 30-pin ESP32 CP2102, INA219, 0.96" OLED, dual DS18B20 probes, TB6612FNG dual motor driver, ARM/ECO push buttons, 8-pixel WS2812 strip, and buzzer.
  - Supports pan/zoom, part inspection, simulated open-wire fault injection, and A4 Print/PDF pin-book export.
- **Plug-and-Play USB Hardware Monitor (`hardware.py`, `lab.py`, `server.py`)**
  - Automatically prioritizes USB-UART bridges (`CP210x`, `CH340`, `FTDI`, `USB Serial`) ahead of Bluetooth COM ports.
  - Live port auto-scanning, optional **Auto-connect USB ESP32**, clean ESP32 ROM boot-banner handling, 115200 baud strict JSON frame validation, 3 s stale-sample detection, automatic new-run creation on board reset, SQLite logging (`data/bms.sqlite3`), and CSV/JSON/Print export.
- **Bilingual UI (English / தமிழ்) & Studio Shell**
  - Supports Light, Dark, and System themes across web, Windows desktop app, and mobile views.

---

## Ways to Run & Install

### 1. Online Browser Simulation (Zero Install)
Open the hosted web workbench (`https://finalyearproject-alpha-three.vercel.app/`) to run the full simulation, virtual range planner, 100-tree Thermal AI, and interactive pin guide directly in the browser. Choosing **Hardware** online offers the Windows desktop installer download while keeping your simulation active.

### 2. Windows Desktop App (Recommended for Hardware Mode)
1. Download **`BMS-Lab-Setup-x64.exe`** from [GitHub Releases](https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention/releases/latest).
2. Run the installer—it includes Electron and an isolated Python 3.11 monitor runtime (no Python/Node setup needed).
3. Launch **ESP32 BMS Lab**; built-in release checks keep your installation up to date automatically.

### 3. Local Python Server (From Source)
**Prerequisites:** Python 3.10+ (built-in SQLite & Windows serial support; PySerial recommended on macOS/Linux for USB mode). Node.js is not required because [`dist/`](dist/) is prebuilt.

- **Windows:** Double-click **`Start-BMS.bat`** or run:
  ```bash
  python server.py --open
  ```
- **Temporary demo mode** (in-memory database without writing to `data/bms.sqlite3`):
  ```bash
  python server.py --demo --port 8766
  ```

### 4. Dev Electron Setup (Live UI + Local Backend Without Rebuilding)
Run an isolated Dev desktop window (**ESP32 BMS Lab Dev**, separate `userData` and lock so your main installed **ESP32 BMS Lab** app is untouched) with live Vite HMR proxying `/api/*` directly to workspace `server.py`:
```bash
npm install
npm run electron:dev
```
Or launch the installed **`ESP32 BMS Lab Dev`** shortcut directly on Windows—edits in `src/` reload live inside the Dev window.

---

## Hardware Setup & Plug-and-Play Guide (When Hardware Arrives)

### 1. Proposed Bill of Materials & Pin Map
Defined in [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino) for a **classic 30-pin ESP32 (CP2102)** (not ESP32-S3):

| Module / Signal | ESP32 Pin / Address | Notes |
| --- | --- | --- |
| I²C SDA / SCL | `GPIO21` / `GPIO22` | INA219 (`0x40`, `0.100 Ω` shunt) & SSD1306 128×64 OLED (`0x3C`) |
| Cell Temp Probe (DS18B20) | `GPIO14` | OneWire (`CELL_PIN`) with 4.7 kΩ pull-up |
| Ambient Temp Probe (DS18B20) | `GPIO13` | OneWire (`AIR_PIN`) with 4.7 kΩ pull-up |
| TB6612FNG Motor Driver | `GPIO25` (`AIN1`), `GPIO26` (`BIN1`), `GPIO27` (`STBY`) | Held off when `BENCH_OUTPUTS = 0` |
| Local Push Buttons | `GPIO32` (`ARM`), `GPIO33` (`ECO`) | Debounced `INPUT_PULLUP` |

See [`ESP32-Pin-Guide.pdf`](ESP32-Pin-Guide.pdf) or the in-app **Pins** page for full net details and printable checklists.

### 2. Flash the Firmware (Once)
1. Open [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino) in **Arduino IDE**.
2. Install required libraries via Library Manager: **OneWire**, **DallasTemperature**, **Adafruit GFX Library**, **Adafruit SSD1306**.
3. Select **Board → ESP32 Dev Module** (classic ESP32, 115200 baud).
4. Connect the ESP32 over USB and click **Upload**. (If no COM port appears on Windows, install the Silicon Labs **CP210x Universal Windows Driver**.)

### 3. Plug-and-Play Live Monitoring
1. Open **ESP32 BMS Lab** (Windows app or `python server.py --open`) and switch to **Hardware**.
2. Leave **Auto-connect USB ESP32** checked and plug in the ESP32 USB data cable.
3. The lab scans COM ports every 1.5 s, filters out Bluetooth modems, detects your `CP210x / CH340 / USB Serial` port, and opens it automatically at **115200 baud**.
4. Confirm all three readiness checks turn green inside the Hardware panel:
   - **USB serial port** detected
   - **115200 baud link** connected
   - **Verified JSON frames** streaming (`Accepted frames` incrementing once per second)

### 4. Serial Frame Format (`schema: 1`)
The desktop backend (`hardware.py`) accepts newline-delimited JSON at `115200 baud` with strict sanity bounds (`-55..125 °C` excluding `85 °C` power-on reset sentinel, `0..26 V`, `|I| <= 4 A`, INA219 bus+shunt agreement within `15 mV`):

```json
{"schema":1,"source":"hardware","seq":12,"ms":12000,"valid":true,"state":"MONITOR","reason":"","v":3.948,"i":0.182,"tc":27.4,"ta":26.8,"ah":0.0012,"wh":0.0047,"bus":3.930,"shunt_mV":18.2,"warn":false,"eco":false,"motor_a":false,"motor_b":false}
```

### 5. Benchmarking With Real Hardware Data
Once you record real hardware sessions in **History**, export them as JSON and follow [`RESEARCH.md`](RESEARCH.md) (`train_hardware.py`) to train and evaluate an independent `research.json` Random Forest model locally without mixing synthetic and experimental numbers.

---

## Repository Structure

```text
ESP32-BMS-Lab/
├── Start-BMS.bat                        # Windows one-click Python workbench launcher
├── START-HERE.md                        # Hardware review walkthrough & safety notes
├── RESEARCH.md                          # Real-data evaluation workflow (research.json)
├── ESP32-Pin-Guide.pdf                  # Printable wiring & pinout diagram
├── server.py                            # Loopback HTTP server & /api/* endpoints
├── lab.py                               # Run state machine, SQLite storage & CSV/JSON export
├── simulator.py                         # BMS battery, ECO load, thermal & fault simulator
├── advisory.py                          # 100-tree Random Forest thermal advisory trainer/runner
├── hardware.py                          # USB COM classifier & validated 115200-baud JSON parser
├── project_check.py                     # Automated deterministic simulation check
├── firmware/BMS_Monitor/BMS_Monitor.ino # Classic 30-pin ESP32 read-only USB monitor sketch
├── desktop/                             # Electron main/preload, Inno Setup, updater & dev launcher
├── src/                                 # React + TypeScript UI, Studio shell, bilingual i18n, circuit
├── dist/                                # Prebuilt static frontend assets
└── tests/                               # Python backend, advisory, lifecycle & Node updater tests
```

---

## Testing & Verification

```bash
# Run Python backend, simulator, serial parser & advisory tests (26 tests)
python -m unittest discover -s tests -v

# Run Electron auto-updater security & state tests (5 tests)
node --test tests/updater.test.cjs

# Check synthetic holdout Random Forest evaluation
python advisory.py

# Rebuild production frontend bundle
npm run build
```

---

## License & Third-Party Notices

Frontend bundled dependency notices (`react`, `react-dom`, `scheduler`, `lucide-react`) are documented in [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt). Studio shell components and Elvan Sans fonts include their respective [`LICENSE`](src/studio/LICENSE), [`NOTICE`](src/studio/NOTICE), and [`OFL.txt`](src/studio/fonts/OFL.txt) notices.
