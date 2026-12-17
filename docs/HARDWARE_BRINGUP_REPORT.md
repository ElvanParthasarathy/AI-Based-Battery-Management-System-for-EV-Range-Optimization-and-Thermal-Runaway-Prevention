# Jekel BMS — Physical Hardware Bring-Up Report

**Project:** Jekel BMS (AI-Based Battery Management, EV Range Optimisation & Thermal Runaway Prevention)  
**Repository:** `D:\Things\Padaippugal\Nadappil\Jekel BMS\Jekel-BMS`  
**Status:** Active Hardware Bring-Up. INA219 communication, the D14 temperature probe, and the D18 LED strip are verified.

---

## 1. Verified Controller Specifications
- **Board:** Classic 30-pin ESP32 DevKit V1-compatible
- **Chip:** `ESP32-D0WD-V3 (revision v3.1)` (Dual Core, 240 MHz, 40 MHz Crystal, WiFi/BT)
- **Measured Flash:** `4 MB` (Manufacturer `68`, Device `4016`)
- **MAC Address:** `b4:a6:4a:72:16:20`
- **USB-to-UART Bridge:** Silicon Labs CP210x (`VID_10C4`, `PID_EA60`) on **`COM6`**
- **Arduino Target & Baud:** `DOIT ESP32 DEVKIT V1` (`esp32:esp32:esp32doit-devkit-v1:FlashFreq=40,UploadSpeed=115200`) at **`115200 baud`**

---

## 2. Completed Physical Hardware Tests

### Test 1 — Bare ESP32 USB & Chip Identification (PASSED)
- **Checks:** Windows PnP USB recognition (`OK`), `COM6` port detection, CP210x driver check, non-destructive `esptool v4.5.1 flash_id` probe.
- **Result:** Identified `ESP32-D0WD-V3 (revision v3.1)` with `4 MB` flash.
- **Safety:** Read-only probe; full original flash backed up before any upload.

### Test 2 — 0.96" I²C OLED Display (`SSD1306`) (PASSED)
- **Verified Wiring (by printed pin labels):**
  - OLED `VCC` → ESP32 `3V3` (gray)
  - OLED `GND` → ESP32 `GND` (purple)
  - OLED `SCL` → ESP32 `D22 / GPIO22` (white — corrected from `RX0`)
  - OLED `SDA` → ESP32 `D21 / GPIO21` (black)
- **Result:** Responded at I²C address **`0x3C`**, reported **`display init OK`**, and displayed centered Tamil text **`"ஜெய்"`** (visually confirmed on physical screen).

### Test 3 — Active Buzzer Module (`High Level`) (PASSED)
- **Verified Wiring:**
  - Buzzer `VCC` → ESP32 `3V3` (gray)
  - Buzzer `GND` → ESP32 `GND` (purple)
  - Buzzer `I/O` → ESP32 `D23 / GPIO23` (black)
- **Result:** Uploaded `release\buzzer-diagnostic\BuzzerTest\BuzzerTest.ino`; 3 audible beeps confirmed.

### Test 4 — `ARM` & `ECO` Push Buttons (PASSED)
- **Verified Wiring (Breadboard):**
  - ESP32 `GND` → breadboard `-` rail (purple)
  - Top button (`ARM`): ESP32 `D32 / GPIO32` (gray) → `g60`; `a60` (blue) → breadboard `-` rail
  - Bottom button (`ECO`): ESP32 `D33 / GPIO33` (black) → `g55`; `a55` (white) → breadboard `-` rail
- **Result:** Uploaded `release\button-diagnostic\ButtonTest\ButtonTest.ino`; live `ARM pressed (D32)` and `ECO pressed (D33)` events confirmed on `COM6` (`115200` baud).

---

### Test 5 — 7SEMI INA219 I²C Detection (PASSED)

- Wired `VCC → 3V3`, `GND → GND`, `SCL → D22`, and `SDA → D21` after soldering the header. `VIN+` and `VIN−` were left open.
- The diagnostic sketch reported `INA219 responds at 0x40` four consecutive times on `COM6`. This verified power and I²C communication. Voltage and current measurement under load remain untested.

### Test 6 — First DS18B20 Temperature Probe on D14 (PASSED)

- Wired orange/red to `3V3`, black to ground, and green data to `D14`. A `4.7 kΩ` resistor connected data to `3V3` between breadboard rows 25 and 20.
- The diagnostic sketch reported `29.31 °C` four consecutive times. With the metal tip held in the user's hand, the reading rose from `32.75 °C` to `33.88 °C` during a 25-second capture. This verified live readings and response to warming. Absolute accuracy remains untested.
- The INA219 had been disconnected before this test, so its absence in the combined sketch's serial log was expected.

### Test 7 — Eight-LED WS2812 Strip on D18 (PASSED)

- The low-brightness diagnostic sent Blue → Green → Amber → Red to eight LEDs on `D18 / GPIO18`. The serial log on `COM6` confirmed the sequence, and the user confirmed that the physical LEDs worked.
- [Exact Arduino sketch used for the passed test](diagnostics/WS2812_Test/WS2812_Test.ino). The sketch controls eight pixels on GPIO18 and sends each color for 1.5 seconds at low brightness.

### Test 8 — TB6612FNG Channel A and Motor A (PASSED, basic spin)

- The ESP32 reported `Motor A: ON (1s)` and `Motor A: OFF (3s)` on `COM6`. After fixing a loose breadboard connection, the user confirmed that Motor A turned with `VM` supplied at a reported 5 V.
- This test verified basic Channel A operation. Motor B, current draw, and performance under load remain untested.

## 3. Inspected & Pending Components

- **Second DS18B20 probe (`D13`)** remains untested.
- **INA219 measurement under load** remains untested.
- **Later stages:** TB6612FNG Channel B and Motor B, motor current under a supervised current-limited bench supply, 1S battery protection, and final monitor-only firmware validation (`BENCH_OUTPUTS 0`).

---

## 4. Accessible Project Files & Backups
- **Original 4 MB Flash Backup:** `release\oled-diagnostic\esp32-original-20261216-142734.bin`
- **OLED Diagnostic Sketch:** `release\oled-diagnostic\TamilOled\TamilOled.ino`
- **INA219 Diagnostic Sketch:** `release\ina219-diagnostic\InaCheck\InaCheck.ino`
- **Sensor diagnostic:** `release\sensor-diagnostic\SensorCheck\SensorCheck.ino`
- **Currently installed WS2812 diagnostic:** `docs/diagnostics/WS2812_Test/WS2812_Test.ino`
- **Production Monitor Firmware:** `firmware\BMS_Monitor\BMS_Monitor.ino`
- **Pin Guide Definitions:** `connections.js`
- **Development Progress Log:** `DEVELOPMENT_PROGRESS.md`
