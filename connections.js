'use strict';
// Logical nets, independent of physical header or terminal positions.
// Row = [name of trace, from, to, note].
const PARTS=[
  {id:'esp',name:'ESP32 DevKit V1 controller',part:'30 pins · ESP32-WROOM-32 type · USB-C UART bridge',intro:'USB powers the board and carries data. Select a part to trace its GPIO pins.',pins:[
    ['usb','Laptop USB','ESP32 USB-C','Power and serial data. The simulation uses no serial port.'],
    ['logic','ESP32 3V3','Logic supply','INA219, both DS18B20s, compatible OLED and driver VCC. Check total current.'],
    ['gnd','ESP32 GND','Common logic ground','Reference for sensors, display, driver and controls. Use the protected return, never a raw cell bypass.'],
    ['','GPIO6–11','Reserved','Classic ESP32 flash interface. Do not use the S3 report map.'],
    ['','VIN / 5V','Unconnected','No battery connection to this header.']
  ]},
  {id:'ina',name:'Current and voltage',part:'7Semi INA219 · R264696',intro:'The INA219 reads the motor supply after the switch. It sees both motors together. USB-powered logic is excluded from the energy totals.',pins:[
    ['sda','GPIO21','INA219 SDA','I²C data, shared with the OLED.'],
    ['scl','GPIO22','INA219 SCL','I²C clock, shared with the OLED.'],
    ['logic','3V3','INA219 VCC','Check pull-ups are to 3.3 V. Address 0x40 assumed.'],
    ['gnd','GND','INA219 GND','Logic reference.'],
    ['plus','Switched protected +','INA219 VIN+','Source side, conceptual only. Battery path on hold.'],
    ['vm','INA219 VIN−','Driver VM','Load side. VIN− is not GND. The model assumes an R100 shunt. Verify the marking.']
  ]},
  {id:'oled',name:'Blue OLED display',part:'0.96 inch · 4-pin I²C · R190597',intro:'Both I²C modules share the same pair of signal wires. The simulated display shows local measurements even if the laptop stream stops.',pins:[
    ['sda','GPIO21','OLED SDA','Shared with INA219. Address 0x3C assumed, check for 0x3D.'],
    ['scl','GPIO22','OLED SCL / SCK','Use the pin names on the actual display.'],
    ['logic','3V3','OLED VCC','Check module supply, controller and pull-ups first. No 5 V pull-ups.'],
    ['gnd','GND','OLED GND','VCC and GND positions vary by module.']
  ]},
  ...['cell','air'].map((id,i)=>({id,name:i?'Ambient probe':'Cell surface probe',part:'7Semi DS18B20 · R264697',intro:i?'The second probe measures room air and shares the GPIO14 1-Wire bus by unique ROM address.':'This probe measures cell surface temperature on the shared GPIO14 1-Wire bus.',pins:[
    [id,'GPIO14 (shared)','Probe DQ','Shared 1-Wire bus identified by unique 64-bit ROM address.'],
    [id,'DQ via 4.7 kΩ','3V3','Single 4.7 kΩ pull-up resistor shared for both probes on GPIO14.'],
    ['logic','3V3','Probe VDD','External 3.3 V power.'],
    ['gnd','GND','Probe GND','Common signal reference.']
  ]})),
  {id:'buttons',name:'Local buttons',part:'2 × four-leg tactile switches',intro:'Use the two separate contact groups of each normally open switch. Check continuity without power. Both inputs use internal pull-ups.',pins:[
    ['arm','GPIO32','ARM button','Press to run or stop. After a fault, the first press only clears the latch.'],
    ['eco','GPIO33','ECO button','Press during a run to switch motor B off or on.'],
    ['gnd','Other contact on each','GND','Pressed reads LOW. Two legs on the same side may already be connected.']
  ]},
  {id:'driver',name:'Dual motor driver',part:'7Semi TB6612FNG',intro:'Dual-channel PWM and direction control. Motor power (VM) stays separate from 3.3 V logic and BENCH_OUTPUTS defaults to 0.',pins:[
    ['a','GPIO25 / 27 / 26','AIN1 / AIN2 / PWMA','Channel A direction and PWM speed control.'],
    ['b','GPIO18 / 13 / 19','BIN1 / BIN2 / PWMB','Channel B direction and PWM speed control.'],
    ['stby','GPIO23','STBY','LOW disables both bridges at boot and fault cutoff.'],
    ['logic','3V3','Driver VCC','Logic supply only.'],
    ['gnd','GND','Driver GND / PGND','All ground terminals tied to common GND.'],
    ['vm','INA219 VIN−','Driver VM','Separate motor power via INA219 shunt.'],
    ['stby','STBY, INx','Pull-downs optional','Keep STBY LOW during boot (BENCH_OUTPUTS 0).']
  ]},
  {id:'motors',name:'Two geared motors',part:'300 RPM dual-shaft BO + wheels',intro:'Two independent loads stand in for the original report’s two resistor branches. ECO stops B. This arrangement illustrates a stationary bench test.',hold:true,pins:[
    ['ma','AO1 and AO2','Motor A, two leads','One lead per output. Motor A stays enabled in ECO.'],
    ['mb','BO1 and BO2','Motor B, two leads','One lead per output. Off during ECO or a heat warning.'],
    ['','Start / stall current','Unknown','Toshiba lists 0.4 A per channel without PWM for 2.5 V ≤ VM < 4.5 V. Check the actual starting and stall currents.'],
    ['','Wheel motion','Illustrative only','The order has no speed sensor. The animation does not measure RPM.']
  ]},
  {id:'power',name:'Cell and switch',part:'1S · 18650 · 3.7 V · 2500 mAh',intro:'Only the functional path is shown. Battery wiring is on hold. A DC fuse and holder are absent from the orders. Board pad labels, protection, cell suitability and the switch DC rating need review.',hold:true,pins:[
    ['pack','Cell in holder','1S protection block','Virtual source only. No physical pad order is assumed. The board is not a charging supply.'],
    ['plus','Protected output +','Rocker → INA219 VIN+','Model only. No fuse is installed in this parts list. The AC rating does not establish a DC rating.'],
    ['gnd','Protected return','Common GND','Never bridge a protection board through raw cell negative.'],
    ['','Dual-slot charger','Outside the circuit','Charging is excluded. Use a supervised current-limited bench source for any later checks.']
  ]},
  {id:'strip',name:'RGB indicator',part:'Straight WS2812 · 8 pixels',intro:'Blue means ready, green means running, amber means warning, and red means cutoff. Runs at ultra-low capped brightness.',hold:true,pins:[
    ['led','GPIO5','WS2812 DIN','Data input through a 330 Ω series resistor. Avoid strong pull-downs on boot-strapping GPIO5.'],
    ['','5 V input (VIN)','Strip VCC','Powered from USB 5 V / external 5 V rail, never 3V3.'],
    ['gnd','Strip GND','Common ground','Shared ground reference with ESP32.']
  ]},
  {id:'buzz',name:'Alarm buzzer',part:'Active alarm driver · SKU 610622',intro:'Active-HIGH buzzer module triggered on thermal cutoff or fault alert.',hold:true,pins:[
    ['alarm','GPIO4','Module signal IN','Active HIGH digital signal on GPIO4.'],
    ['','3V3','Module VCC','Powered from 3.3 V logic rail.'],
    ['gnd','Module GND','Common ground','Shared ground reference with ESP32.']
  ]}
];

export default PARTS;


