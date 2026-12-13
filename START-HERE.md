# AI-Based Battery Management System for EV Range Optimization and Thermal Runaway Prevention

## Choose a version

The website simulates all controls in your browser. Hardware opens the GitHub download page. Install the x64 Windows app for the USB monitor. The app starts Python automatically and checks GitHub for public updates. Open About for a manual check.

## Start from source on Windows

1. Extract the entire ZIP if using the download. Open the ESP32-BMS-Lab folder.
2. Double-click **Start-BMS.bat**. The launcher uses Python 3.10+ with SQLite. The compiled interface is included, so no Node.js or downloads are needed to run it.
3. Keep the console open. The dashboard opens at http://127.0.0.1:8765/ in your default browser. If the browser does not open, paste that address into Edge or Chrome.
4. When finished, press Ctrl+C in the launcher window. Closing the tab alone leaves the recording active. Relaunching while the server is running opens the existing session.

The lab runs locally. One source is active at a time and every open tab shows the same session. Starting a new run or switching source preserves the previous run in History. The simulator does not connect to a physical board.

## Quick project check

Open **About → Run simulation check**. The app starts a separate simulated run at 80% charge and 50% motor load. It compares ten seconds of Normal with ten seconds of ECO, then simulates a rising cell temperature. The results show when the AI first flagged the rise, when motor B stopped and when the controller stopped both motors. The check also verifies that restoring inputs leaves both motors off until you clear the fault and restart. It does not use a serial port, change the current session or add a run to History.

Open **Analysis → Change range settings** to set your virtual pack size, trip length and energy use in each mode. The example uses a 220 km trip. Valid settings stay in this browser until you choose **Reset values**. The two estimates use the same remaining charge. The trip result only compares those assumptions.

## First demonstration

[Bench](docs/Bench.png) · [Pin guide](docs/Pins.png) · [Mobile bench](docs/Mobile.png) · [Mobile pin guide](docs/MobilePins.png)

- Select **Start motors**. Watch both wheels, the blue display and the current reading. In Simulation you can also press ARM, ECO or the rocker on the drawing. Use the pin guide to inspect these components.
- Run for about 10 seconds. Select **ECO** to turn motor B off. After another 10 seconds, open **Analysis** to compare mean power. Reducing the load changes the work delivered. This does not prove increased vehicle efficiency.
- Return to **Normal**. Open **Fault tests** and choose **Heat rise**. At 40 °C the example controller drops motor B. At 45 °C it latches a fault. Use **Restore inputs**, **Clear fault**, then **Start motors**. Clearing alone never restarts a load.
- For a wiring exercise, open **Pins**, select the cell probe and open the GPIO14 row. Disconnect the data wire. Choose a different pin to see the warning. Reconnect GPIO14. Go back to the workbench to clear the latch. In the pin guide a group of wires may represent one shared bus or a pair of motor terminals. Only the named logical nets can be disconnected.
- In **Fault tests**, select **Unplug USB** to hide laptop readings. Local operation continues. Restore USB to see the next samples. The simulated USB action represents loss of serial data while the board remains powered. Unplugging a real USB-powered ESP32 can also remove its power.
- Use **+** and **−** to zoom. Drag the enlarged diagram or press the arrow keys while it has focus. Select the percentage to reset. The diagonal arrows open a larger view. Press **Esc** to close it.
- Click a menu to choose an option. With a keyboard, use the arrow keys, **Enter** to choose and **Esc** to cancel.
- Change time speed or pause and step. Use the round arrow to start a fresh run at a different declared charge. Select **History** for CSV, full JSON, or **Print / PDF**. Refresh History for the latest samples. The pin guide also has its own Print / PDF button below the circuit.

## What is simulated

The drawing uses the 30-pin ESP32 CP2102 board, two DS18B20 probes, INA219, OLED, two 300 RPM BO motors and wheels, TB6612FNG, 1S cell block, rocker, push buttons, 8-pixel WS2812 and active alarm from the parts list. The previous ESP32-S3 pin plan and power resistors are excluded. The charger, multimeter, assembly materials and spare parts are external to the model. The buzzer has a visual alarm only.

- The Python controller samples once per simulated second. Control actions can add observations with the same timestamp. Time, charge and energy increase only on ticks.
- The battery starts at 80% of an assumed 2.5 Ah. Voltage is a piecewise approximation with an assumed 0.11 Ω source resistance. Current comes from illustrative load curves. The INA219 model assumes a 0.100 Ω shunt. The current excludes USB electronics. Animated speed is illustrative. Starting transients, mechanical torque, actual cell protection and charging are outside this model.
- The graph leaves a gap for invalid or missing samples. The triggering sample can still show current at the instant of a cutoff. The motor indicators show the resulting output state.
- The virtual EV uses a separate adjustable 40 kWh example with 160 and 130 Wh/km. Range in km is pack Wh times charge fraction divided by Wh/km. The assumed consumption is independent of the motor load. An uncalibrated cell cannot establish battery health.
- The thermal advisory is a 100-tree Random Forest shared by Python and the browser. It classifies rising temperature patterns using seven inputs and a fixed seed. It trains on 80 fictional runs and checks 20 separate fictional runs against a simple slope rule. The vote count is not a calibrated risk probability. It cannot diagnose or prevent real thermal runaway. It never controls a load.

## USB hardware mode

The included Arduino sketch is an unverified monitor for the classic ESP32. It needs a real board and sensor checks. It has not been compiled or tested on the purchased assembly. Leave **BENCH_OUTPUTS** at **0**. No commands are sent from the laptop. The RGB strip and buzzer GPIOs are reserved pending electrical review. They have no live output in this sketch.

1. Review ESP32-Pin-Guide.pdf against the markings of the actual modules. Start with USB power and keep the battery and motor power disconnected. Review 3.3 V logic, both probe pull-ups, INA219 shunt, sensor leads, I²C addresses and the display controller. Later bench checks require a supervised current-limited supply.
2. Open **firmware/BMS_Monitor/BMS_Monitor.ino** in Arduino IDE with the Espressif ESP32 board support, OneWire, DallasTemperature, Adafruit GFX and Adafruit SSD1306 libraries. Choose a matching classic ESP32 target, typically ESP32 Dev Module after checking the module. If the display differs, set USE_OLED to 0 before compiling. Verify and upload once the sensor-only circuit is reviewed.
3. Close other serial monitors. Switch to Hardware, select the ESP32 serial port and connect. The browser never selects a port for you. Opening serial may reset the board. The Python reader accepts newline-delimited hardware JSON at 115200 baud. It rejects malformed records, hides stale values after three seconds, and opens a fresh run on a detected reset. It never silently substitutes simulated readings.
4. Charge and virtual EV range remain unavailable with hardware. Analysis → Thermal AI offers a read-only preview after connection. It is off by default. It requires two fresh consecutive readings and uses the simulated model unless you install an experimental local model. See RESEARCH.md. The board reports sensed values and command states. There is no feedback sensor to prove wheel motion. Monitoring and one-second sampling cannot replace independently rated protection.

**Keep the physical lithium cell disconnected.** The diagram is a proposed signal map. The orders do not include a verified DC fuse and holder. A protection board does not establish a safe assembly. The battery, charger, protection pads, switch DC rating, motor startup and stall current, LED level shifting, logic supply and buzzer input need review. Do not use loose cells or reproduce fault tests with a real battery. Never short, heat or overload a cell. The demonstration thresholds are provisional examples.

## Project files and verification

- **server.py** serves only the built app and a local JSON API. The UI polls every 650 ms.
- **lab.py** owns sessions, source selection, event records and CSV/JSON exports. Records persist in **data/bms.sqlite3**. Back up the data folder after closing the server.
- **simulator.py**, **advisory.py** and **hardware.py** contain the simulator, model and validated serial input. Windows uses its built-in serial interface if PySerial is absent. Other systems need PySerial for physical USB.
- **src/app.tsx**, **src/style.css**, **connections.js** and **circuit.js** contain the React controls, interface styles, proposed connections and SVG graphics. **dist** is the compiled frontend. Keep it with the Python files.
- Run **python -m unittest discover -s tests -v** for the simulator and serial tests. Run **python server.py --demo --port 8766** to use temporary records. Run **python advisory.py** for the fictional holdout results.
- To edit and rebuild the UI on a development machine, install the dependencies from package.json with **npm install**, then run **npm run build**. Restart the server and refresh the browser. The desktop wrapper is deferred.

## Technical references

- [Espressif GPIO overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/peripherals/gpio.html) and [I²C pins](https://docs.espressif.com/projects/arduino-esp32/en/latest/libraries/i2c.html)
- [Texas Instruments INA219 register definitions](https://www.ti.com/lit/ds/symlink/ina219.pdf)
- [Analog Devices DS18B20 timing and wiring](https://www.analog.com/media/en/technical-documentation/data-sheets/ds18b20.pdf)
- [Toshiba TB6612FNG operating range and truth table](https://toshiba-semicon-storage.com/info/TB6612FNG_datasheet_en_20141001.pdf?did=10660&prodName=TB6612FNG)
- [Motor kit contents](https://robocraze.com/products/300-rpm-dual-shaft-bo-motor-wheel-2-pcs) and [WS2812 module](https://robocraze.com/products/ws2812-8-bit-rgb-led-straight)
- [Adafruit NeoPixel electrical interface guidance](https://learn.adafruit.com/adafruit-neopixel-uberguide/best-practices)
- [CPSC warning on loose 18650 cells](https://www.cpsc.gov/Newsroom/News-Releases/2021/CPSC-Issues-Consumer-Safety-Warning-Serious-Injury-or-Death-Can-Occur-if-Lithium-Ion-Battery-Cells-Are-Separated-from-Battery-Packs-and-Used-to-Power-Devices)

