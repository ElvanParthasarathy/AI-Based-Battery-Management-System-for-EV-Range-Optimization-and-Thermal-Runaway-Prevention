# AI-Based Battery Management System for EV Range Optimization and Thermal Runaway Prevention

An interactive **ESP32 BMS Lab** workbench for exploring battery telemetry, load-reduction ("ECO") EV range modeling, thermal runaway advisory patterns, circuit wiring diagnostics, and optional USB serial monitoring from a classic ESP32.

> **Important Safety Notice**
> - **Keep physical lithium cells disconnected.** The circuit diagram and Arduino sketch are unverified prototypes and do not constitute certified battery protection.
> - **Advisory only:** The included Random Forest thermal model trains on fictional trajectories and **never controls hardware loads** or diagnoses real thermal runaway.
> - **Monitor-only firmware:** `BENCH_OUTPUTS` defaults to `0` in [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino), and no commands are accepted from the laptop.
> - Read [`START-HERE.md`](START-HERE.md) carefully before connecting any physical hardware.

---

## Open the lab

The website runs the simulation entirely in the browser. Choose **Hardware** for the [Windows x64 installer](https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention/releases/latest). In the installed app, open **Hardware** to select an ESP32. The Python monitor is bundled. The About page shows the installed version and lets you check for updates.

Open **Analysis → Thermal AI** to inspect the trend, vote count, temperature slope, missed cases and false alerts. The live monitor requires opt-in for the experimental preview. The range planner uses energy divided by consumption and remains a virtual EV example.

[Releasing the desktop app and updating existing installations](desktop/README.md) · [Evaluating new data locally](RESEARCH.md)

## Features

- **Interactive BMS Simulator (`simulator.py`)**
  - Models a 1S 2.5 Ah cell (starting at 80% SoC, piecewise voltage approximation with 0.11 Ω source resistance, 0.100 Ω INA219 shunt model) with 1-second simulated ticks.
  - Supports **Normal**, **ECO** (disables Motor B to demonstrate load reduction), **Heat rise** (warns / drops Motor B at 40 °C and latches a fault at 45 °C), **Wiring faults** (interactive pin disconnect/re-route), and **Virtual USB unplug/restore**.
  - **Analysis** compares estimated range against an editable trip distance. The default example uses a 40 kWh pack, 160 vs. 130 Wh/km and a 220 km trip. The browser remembers your settings.
- **AI Thermal Advisory (`advisory.py`)**
  - Shared **100-tree Random Forest** trained with fixed seeds on 80 fictional temperature trajectories and evaluated on 20 holdout runs.
  - Uses 7 inputs (`[V, I, T_cell, T_ambient, T_cell - T_ambient, dT_cell, V * I]`) to surface rising thermal pattern votes without controlling loads.
- **Interactive Circuit & Pin Guide (`circuit.js`, `connections.js`)**
  - Interactive SVG schematic for a 30-pin classic ESP32 CP2102, two DS18B20 probes, INA219, 128×64 OLED, TB6612FNG driver, dual 300 RPM BO motors, rocker/push buttons, 8-pixel WS2812 strip, and visual alarm.
  - Select a connection to inspect it or test a simulated disconnection. Bench and Pins share the same circuit viewport. Use the zoom controls, drag to pan, select the percentage to reset or expand the view. The pin guide also supports printing.
- **Session Recording & Analysis (`lab.py`, `server.py`)**
  - Loopback-only Python HTTP server (`127.0.0.1:8765`) serving the prebuilt React/TypeScript UI (`dist/`).
  - Persists runs and telemetry in SQLite (`data/bms.sqlite3`) with **Analysis**, **History**, **CSV**, **JSON**, and **Print / PDF** export.
- **USB Hardware Monitor Mode (`hardware.py`, `firmware/BMS_Monitor/BMS_Monitor.ino`)**
  - Reads validated newline-delimited JSON over serial at **115200 baud** (uses Windows built-in serial support when PySerial is absent; other OSes use PySerial).
  - Rejects malformed frames, clears stale values after 3 seconds, and opens a fresh run on board reset without substituting simulated values.

---

## Quick Start

### Prerequisites
- **Python 3.10+** with SQLite (no external Python packages required for simulation mode on Windows; PySerial recommended for non-Windows USB hardware mode).
- **Node.js** is **not** required to run the app—the compiled frontend is already included in [`dist/`](dist/).

### Run on Windows
1. Double-click **`Start-BMS.bat`** (or run `python server.py --open` from the repository root).
2. Keep the console window open and visit `http://127.0.0.1:8765/` if your browser does not open automatically.
3. Press `Ctrl+C` in the console window when finished.

### Run in Temporary Demo Mode
Run without writing persistent records to `data/bms.sqlite3`:

```bash
python server.py --demo --port 8766
```

---

## Hardware Pin Map (Proposed Prototype)

Defined in [`firmware/BMS_Monitor/BMS_Monitor.ino`](firmware/BMS_Monitor/BMS_Monitor.ino) for a **classic 30-pin ESP32 (CP2102)** (not ESP32-S3):

| Function | ESP32 Pin / Address | Notes |
| --- | --- | --- |
| I²C SDA / SCL | `GPIO21` / `GPIO22` | INA219 (`0x40`, 0.100 Ω shunt) & SSD1306 128×64 OLED |
| Cell Temp Probe (DS18B20) | `GPIO14` | OneWire bus (`CELL_PIN`) |
| Ambient Temp Probe (DS18B20) | `GPIO13` | OneWire bus (`AIR_PIN`) |
| TB6612FNG Control | `GPIO25` (`AIN1`), `GPIO26` (`BIN1`), `GPIO27` (`STBY`) | Gated by `BENCH_OUTPUTS` (`0` by default) |
| Local Push Buttons | `GPIO32` (`ARM`), `GPIO33` (`ECO`) | Debounced input buttons |

> See [`ESP32-Pin-Guide.pdf`](ESP32-Pin-Guide.pdf) and [`START-HERE.md`](START-HERE.md) for wiring review steps before uploading firmware.

---

## Repository Structure

```text
ESP32-BMS-Lab/
├── Start-BMS.bat                        # Windows one-click launcher
├── START-HERE.md                        # Detailed walkthrough, assumptions & safety notes
├── ESP32-Pin-Guide.pdf                  # Hardware pin and wiring reference diagram
├── server.py                            # Loopback HTTP server & /api/* endpoints
├── lab.py                               # Session state, SQLite storage & CSV/JSON export
├── simulator.py                         # BMS battery, load, thermal & fault simulator
├── advisory.py                          # 100-tree Random Forest thermal advisory model
├── hardware.py                          # Validated USB serial JSON telemetry reader
├── firmware/BMS_Monitor/BMS_Monitor.ino # Classic ESP32 Arduino monitor sketch
├── src/                                 # React + TypeScript UI source (app.tsx, style.css)
├── circuit.js & connections.js          # SVG circuit graphics & proposed net definitions
├── dist/                                # Prebuilt production frontend bundle
├── project_check.py                     # Independent power and thermal demonstration
├── tests/test_project.py                # Mode, advisory, fault and wire regression checks
├── tests/test_lab.py                    # Unit tests for simulator, persistence & serial parser
├── package.json & build.mjs             # Frontend build configuration (Vite + TypeScript)
└── THIRD-PARTY-NOTICES.txt              # Bundled frontend dependency licenses
```

---

## Testing & Development

Open **About → Run simulation check** for a repeatable test of Normal and ECO power, the thermal advisory, motor cutoff and recovery. It runs on its own simulator without affecting stored runs or hardware.

### Run Unit Tests
```bash
python -m unittest discover -s tests -v
```

### Run Thermal Advisory Holdout Check
```bash
python advisory.py
```

### Rebuild the Frontend UI (Optional)
```bash
npm install
npm run build
```

---

## License & Third-Party Notices

Bundled frontend dependency licenses (`react`, `react-dom`, `scheduler`, `lucide-react`) are documented in [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt).
