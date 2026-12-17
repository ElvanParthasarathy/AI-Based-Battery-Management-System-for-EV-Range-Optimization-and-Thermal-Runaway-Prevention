#pragma once
#define BMS_QEMU_HAL 1
// Emulator-only virtual peripheral HAL for running BMS_Monitor.ino on classic ESP32 in QEMU.
// Bridges I2C (INA219 + SSD1306), 1-Wire DS18B20 probes, and ARM/ECO/TB6612 GPIOs over UART1 (Serial1).
#include <Arduino.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#ifndef INPUT_PULLUP
#define INPUT_PULLUP 0x05
#endif
#ifndef OUTPUT
#define OUTPUT 0x03
#endif
#ifndef LOW
#define LOW 0x0
#endif
#ifndef HIGH
#define HIGH 0x1
#endif
#ifndef SSD1306_WHITE
#define SSD1306_WHITE 1
#endif
#ifndef SSD1306_SWITCHCAPVCC
#define SSD1306_SWITCHCAPVCC 2
#endif

static uint32_t bmsQemuDevices = 0; // bit 0: INA219, bit 1: OLED, bit 7: freeze/stale
static uint32_t bmsQemuPins = 0;
static uint32_t bmsQemuLastSentPins = 0xFFFFFFFFu;
static bool bmsQemuStarted = false;
static bool bmsQemuHavePacket = false;
static uint8_t bmsQemuDrive = 0;
static float bmsQemuProbes[2] = {-127.0f, -127.0f};
static uint16_t bmsQemuRegisters[6] = {0x3EEFu, 0, 0x0002u, 0, 0, 0x1000u};
static int32_t bmsQemuArmSeq = -1;
static int32_t bmsQemuEcoSeq = -1;
static uint32_t bmsQemuArmUntil = 0;
static uint32_t bmsQemuEcoUntil = 0;
static char bmsQemuRxBuf[160];
static size_t bmsQemuRxLen = 0;
static char bmsQemuOledBuf[200] = "";
static bool bmsQemuScreenOn = false;
static uint32_t bmsQemuLastEmit = 0;

static void bmsQemuSendGpio(const char *oledText) {
  if (!bmsQemuStarted) return;
  bmsQemuLastSentPins = bmsQemuPins;
  bmsQemuLastEmit = ::millis();
  Serial1.printf("G %lx %d %s\n", (unsigned long)bmsQemuPins, bmsQemuScreenOn ? 1 : 0, oledText ? oledText : "");
}

static void bmsQemuApplyLine(const char *line) {
  long busRaw = 0, shuntRaw = 0, tc100 = -12700, ta100 = -12700;
  unsigned long devs = 0;
  long armSeq = 0, ecoSeq = 0;
  int drv = 0;
  if (sscanf(line, "H %ld %ld %ld %ld %lx %ld %ld %d",
             &busRaw, &shuntRaw, &tc100, &ta100, &devs, &armSeq, &ecoSeq, &drv) >= 8) {
    bmsQemuRegisters[2] = (uint16_t)(((busRaw & 0x1FFF) << 3) | 2u);
    bmsQemuRegisters[1] = (uint16_t)(shuntRaw & 0xFFFF);
    bmsQemuProbes[0] = (float)tc100 / 100.0f;
    bmsQemuProbes[1] = (float)ta100 / 100.0f;
    bmsQemuDevices = (uint32_t)devs;
    bmsQemuDrive = drv ? 1 : 0;
    uint32_t now = ::millis();
    if (!bmsQemuHavePacket) {
      bmsQemuArmSeq = armSeq;
      bmsQemuEcoSeq = ecoSeq;
      bmsQemuHavePacket = true;
    } else {
      if (armSeq > bmsQemuArmSeq) {
        bmsQemuArmSeq = armSeq;
        bmsQemuArmUntil = now + 90;
      }
      if (ecoSeq > bmsQemuEcoSeq) {
        bmsQemuEcoSeq = ecoSeq;
        bmsQemuEcoUntil = now + 90;
      }
    }
  }
}

static void bmsQemuPoll() {
  if (!bmsQemuStarted) return;
  while (Serial1.available() > 0) {
    int c = Serial1.read();
    if (c < 0) break;
    if (c == '\r') continue;
    if (c == '\n') {
      bmsQemuRxBuf[bmsQemuRxLen] = '\0';
      if (bmsQemuRxLen > 0) bmsQemuApplyLine(bmsQemuRxBuf);
      bmsQemuRxLen = 0;
    } else if (bmsQemuRxLen + 1 < sizeof(bmsQemuRxBuf)) {
      bmsQemuRxBuf[bmsQemuRxLen++] = (char)c;
    }
  }
  uint32_t now = ::millis();
  if (bmsQemuPins != bmsQemuLastSentPins || now - bmsQemuLastEmit >= 250) {
    bmsQemuSendGpio(bmsQemuOledBuf);
  }
}

static void bmsQemuInit() {
  if (bmsQemuStarted) return;
  bmsQemuStarted = true;
  Serial1.begin(115200, SERIAL_8N1, -1, -1);
  Serial1.println("READY");
  uint32_t start = ::millis();
  while (!bmsQemuHavePacket && (::millis() - start) < 450) {
    bmsQemuPoll();
    ::delay(5);
  }
}

inline int bmsQemuDigitalRead(uint8_t pin) {
  bmsQemuPoll();
  uint32_t now = ::millis();
  if (pin == 32) return ((int32_t)(bmsQemuArmUntil - now) > 0) ? LOW : HIGH;
  if (pin == 33) return ((int32_t)(bmsQemuEcoUntil - now) > 0) ? LOW : HIGH;
  return HIGH;
}

inline void bmsQemuDigitalWrite(uint8_t pin, uint8_t value) {
  if (pin < 32) {
    if (value) bmsQemuPins |= (1u << pin);
    else bmsQemuPins &= ~(1u << pin);
  }
  bmsQemuPoll();
}

inline void bmsQemuPinMode(uint8_t, uint8_t) {}

inline void bmsQemuDelay(uint32_t ms) {
  bmsQemuPoll();
  ::delay(ms);
  bmsQemuPoll();
}

#define digitalRead bmsQemuDigitalRead
#define digitalWrite bmsQemuDigitalWrite
#define pinMode bmsQemuPinMode
#define delay bmsQemuDelay

struct OneWire {
  uint8_t pin;
  explicit OneWire(uint8_t n) : pin(n) {}
};

struct DallasTemperature {
  OneWire *wire;
  explicit DallasTemperature(OneWire *w) : wire(w) {}
  void begin() { bmsQemuInit(); }
  void setResolution(int) {}
  void setWaitForConversion(bool) {}
  void requestTemperatures() { bmsQemuPoll(); }
  float getTempCByIndex(uint8_t idx) {
    bmsQemuPoll();
    if (wire && wire->pin == 14) return bmsQemuProbes[idx == 0 ? 0 : 1];
    return bmsQemuProbes[1];
  }
};

struct BmsQemuWire {
  uint8_t addr = 0, reg = 0, count = 0, wbuf[2] = {0, 0};
  void begin(int = -1, int = -1) { bmsQemuInit(); }
  void end() {}
  void setTimeOut(uint16_t) {}
  void beginTransmission(uint8_t a) {
    bmsQemuPoll();
    addr = a;
    count = 0;
  }
  size_t write(uint8_t b) {
    if (!count) reg = b;
    else if (count <= 2) wbuf[count - 1] = b;
    count++;
    return 1;
  }
  uint8_t endTransmission(bool = true) {
    if (bmsQemuDevices & 0x80u) {
      uint32_t start = ::millis();
      while ((bmsQemuDevices & 0x80u) && (::millis() - start) < 2080) {
        bmsQemuPoll();
        ::delay(10);
      }
    }
    bmsQemuPoll();
    if (addr == 0x40) {
      if (!(bmsQemuDevices & 1u)) return 2;
      if (count >= 3 && reg < 6) {
        bmsQemuRegisters[reg] = (uint16_t)(((uint16_t)wbuf[0] << 8) | wbuf[1]);
      }
      return 0;
    }
    if (addr == 0x3C || addr == 0x3D) return (bmsQemuDevices & 2u) ? 0 : 2;
    return 2;
  }
  uint8_t requestFrom(uint8_t a, uint8_t n) {
    addr = a;
    count = 0;
    if (addr == 0x40 && (bmsQemuDevices & 1u) && reg < 6) return n;
    return 0;
  }
  int read() {
    if (reg >= 6) return 0;
    return (bmsQemuRegisters[reg] >> (count++ ? 0 : 8)) & 0xFF;
  }
};

static BmsQemuWire Wire;

struct Adafruit_SSD1306 {
  char lines[180];
  size_t len = 0;
  Adafruit_SSD1306(int, int, BmsQemuWire *, int) { lines[0] = '\0'; }
  bool begin(int, int = 0x3C, bool = false, bool = false) {
    bmsQemuInit();
    bmsQemuScreenOn = (bmsQemuDevices & 2u) != 0;
    return bmsQemuScreenOn;
  }
  void clearDisplay() {
    len = 0;
    lines[0] = '\0';
  }
  void setCursor(int, int) {}
  void setTextSize(int) {}
  void setTextColor(int) {}
  void appendChar(char ch) {
    if (ch == '\r' || ch == '|') return;
    if (ch == '\n') ch = '|';
    if (len + 1 < sizeof(lines)) {
      lines[len++] = ch;
      lines[len] = '\0';
    }
  }
  void appendStr(const char *s) {
    if (!s) return;
    while (*s) appendChar(*s++);
  }
  void print(const char *s) { appendStr(s); }
  void print(float v, int digits = 2) {
    char tmp[24];
    snprintf(tmp, sizeof(tmp), "%.*f", digits, (double)v);
    appendStr(tmp);
  }
  void print(double v, int digits = 2) { print((float)v, digits); }
  void print(int v) {
    char tmp[16];
    snprintf(tmp, sizeof(tmp), "%d", v);
    appendStr(tmp);
  }
  void print(long v) {
    char tmp[24];
    snprintf(tmp, sizeof(tmp), "%ld", v);
    appendStr(tmp);
  }
  void print(unsigned long v) {
    char tmp[24];
    snprintf(tmp, sizeof(tmp), "%lu", v);
    appendStr(tmp);
  }
  void println() { appendChar('\n'); }
  void println(const char *s) { appendStr(s); appendChar('\n'); }
  void println(float v, int digits = 2) { print(v, digits); appendChar('\n'); }
  void println(double v, int digits = 2) { print(v, digits); appendChar('\n'); }
  void println(int v) { print(v); appendChar('\n'); }
  void drawBitmap(int, int, const uint8_t *, int, int, int) {}
  void drawFastHLine(int, int, int, int) {}
  void display() {
    bmsQemuScreenOn = (bmsQemuDevices & 2u) != 0;
    snprintf(bmsQemuOledBuf, sizeof(bmsQemuOledBuf), "%s", bmsQemuScreenOn ? lines : "");
    bmsQemuSendGpio(bmsQemuOledBuf);
  }
};
