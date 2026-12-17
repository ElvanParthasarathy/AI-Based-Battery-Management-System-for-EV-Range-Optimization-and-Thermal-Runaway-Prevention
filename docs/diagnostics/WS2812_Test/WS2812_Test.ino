#include <driver/rmt.h>

constexpr rmt_channel_t channel = RMT_CHANNEL_0;
constexpr gpio_num_t dataPin = GPIO_NUM_18;
constexpr int pixelCount = 8;
rmt_item32_t pulses[pixelCount * 24 + 1];

struct Color {
  const char* name;
  uint8_t red, green, blue;
};

const Color colors[] = {
  {"Blue", 0, 0, 12}, {"Green", 0, 12, 0},
  {"Amber", 12, 5, 0}, {"Red", 12, 0, 0}
};

void setup() {
  Serial.begin(115200);
  rmt_config_t config = RMT_DEFAULT_CONFIG_TX(dataPin, channel);
  config.clk_div = 2;
  config.mem_block_num = 4;
  if (rmt_config(&config) != ESP_OK || rmt_driver_install(channel, 0, 0) != ESP_OK) {
    Serial.println("WS2812 test could not initialize RMT");
    while (true) delay(1000);
  }
  Serial.println("WS2812 test ready: 8 LEDs on D18, low brightness");
}

void loop() {
  for (const auto& color : colors) {
    const uint8_t bytes[] = {color.green, color.red, color.blue};
    int i = 0;
    for (int pixel = 0; pixel < pixelCount; ++pixel) {
      for (uint8_t byte : bytes) {
        for (uint8_t mask = 0x80; mask; mask >>= 1) {
          bool one = byte & mask;
          pulses[i].level0 = 1;
          pulses[i].duration0 = one ? 32 : 16;
          pulses[i].level1 = 0;
          pulses[i++].duration1 = one ? 18 : 34;
        }
      }
    }
    pulses[i].level0 = pulses[i].level1 = 0;
    pulses[i].duration0 = 4000;
    pulses[i].duration1 = 1;
    if (rmt_write_items(channel, pulses, i + 1, true) == ESP_OK) {
      Serial.printf("Sent %s to 8 LEDs\n", color.name);
    } else {
      Serial.println("WS2812 transmission failed");
    }
    delay(1500);
  }
}
