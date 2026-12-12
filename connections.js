'use strict';
// Logical nets, independent of physical header or terminal positions.
// Row = [name of trace, from, to, note].
const PARTS=[
  {id:'esp',name:'ESP32 controller',part:'30 pins · CP2102 · USB-C',intro:'USB supplies the controller and carries data to the laptop. Select a module in the drawing to trace its GPIOs. Read the printed GPIO labels on your board.',pins:[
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
  ...['cell','air'].map((id,i)=>({id,name:i?'Ambient probe':'Cell surface probe',part:'7Semi DS18B20 · R264697',intro:i?'The second probe measures room air. Its data line is independent of the cell probe.':'This probe represents the surface temperature of the cell. It cannot measure the temperature inside the cell.',pins:[
    [id,`GPIO${i?13:14}`,`${i?'Air':'Cell'} probe DQ`,'1-Wire data. Verify the conductor labels for the received probe.'],
    [id,'DQ via 4.7 kΩ','3V3','One pull-up for this data line. Confirm the resistor value in the assortment.'],
    ['logic','3V3','Probe VDD','External power.'],
    ['gnd','GND','Probe GND','Common signal reference.']
  ]})),
  {id:'buttons',name:'Local buttons',part:'2 × four-leg tactile switches',intro:'Use the two separate contact groups of each normally open switch. Check continuity without power. Both inputs use internal pull-ups.',pins:[
    ['arm','GPIO32','ARM button','Press to run or stop. After a fault, the first press only clears the latch.'],
    ['eco','GPIO33','ECO button','Press during a run to switch motor B off or on.'],
    ['gnd','Other contact on each','GND','Pressed reads LOW. Two legs on the same side may already be connected.']
  ]},
  {id:'driver',name:'Dual motor driver',part:'7Semi TB6612FNG',intro:'Fixed direction, with each channel either on or off. The motor supply is separate from 3.3 V logic. The simulated enable levels are shown below.',pins:[
    ['a','GPIO25','AIN1','HIGH enables motor A when STBY is HIGH.'],
    ['b','GPIO26','BIN1','HIGH enables motor B in NORMAL.'],
    ['stby','GPIO27','STBY','LOW disables both bridges. Check standby pull resistors on the breakout.'],
    ['gnd','AIN2 + BIN2','GND','Fixed direction.'],
    ['logic','PWMA + PWMB','3V3','Held HIGH. No speed PWM is used. Both IN pins LOW selects stop.'],
    ['logic','3V3','Driver VCC','Logic supply only.'],
    ['gnd','GND','Driver GND / PGND','All ground terminals to protected return. Keep motor return current out of signal wires.'],
    ['vm','INA219 VIN−','Driver VM','Motor power, simulated only. Check VM and VCC bypass capacitors against the breakout schematic.'],
    ['stby','STBY, AIN1, BIN1','Individual pull-downs','Proposed 10 kΩ each to GND if compatible with the board. Verify LOW during boot.']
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
  {id:'strip',name:'RGB indicator',part:'Straight WS2812 · 8 pixels',intro:'Blue means ready, green means running, amber means a warning and red means cutoff. The length represents estimated charge. The drawn dashed line is a logical assignment only.',hold:true,pins:[
    ['led','GPIO18 (reserved)','WS2812 DIN','A 5 V strip may need a 3.3-to-5 V logic interface. No level shifter is listed. Do not assume a direct wire works.'],
    ['','5 V input','Supply unconfirmed','Verify rail capacity and data compatibility. Never send 5 V into an ESP32 pin.'],
    ['gnd','Strip GND','Common ground','Logical reference only.'],
    ['','1000 µF / 25 V','Reserved for LED rail','Check polarity and supply before use. No LED current is counted in the motor model.']
  ]},
  {id:'buzz',name:'Alarm buzzer',part:'Active alarm driver · SKU 610622',intro:'The on-screen alarm responds to a latched fault. The module’s input threshold, active level and supply have not been confirmed. The dashed line reserves a signal only.',hold:true,pins:[
    ['alarm','GPIO23 (reserved)','Module signal IN','Check active HIGH or LOW and input voltage before connecting. Never power a buzzer directly from a GPIO.'],
    ['','Module VCC','Supply unconfirmed','Check the received board rating and input circuit.'],
    ['gnd','Module GND','Common ground','Verify the printed pin order first.']
  ]}
];
export default PARTS;


