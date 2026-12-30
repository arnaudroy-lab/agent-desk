// Matériel de la Guition ESP32-4848S040 : dalle ST7701 en RVB 16 bits, tactile GT911, rétroéclairage.
// Broches et séquence de démarrage relevées dans ESPHome (modèle GUITION-4848S040).
#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <esp_lcd_panel_ops.h>
#include <esp_lcd_panel_rgb.h>

#define PIN_BACKLIGHT 38
#define PIN_SPI_CS 39
#define PIN_SPI_CLK 48
#define PIN_SPI_MOSI 47
#define PIN_TOUCH_SDA 19
#define PIN_TOUCH_SCL 45
// Si le toucher répond à l'opposé de l'endroit visé, passer à 1.
#define TOUCH_FLIP 0

static esp_lcd_panel_handle_t panelHandle;
static uint8_t touchAddress = 0x5d;

// Le ST7701 se configure par un SPI à 9 bits : le premier dit s'il s'agit d'une commande ou d'une donnée.
static void spiByte(bool data, uint8_t value) {
  uint16_t word = (data ? 0x100 : 0) | value;
  for (int bit = 8; bit >= 0; bit--) {
    digitalWrite(PIN_SPI_CLK, LOW);
    digitalWrite(PIN_SPI_MOSI, (word >> bit) & 1);
    delayMicroseconds(1);
    digitalWrite(PIN_SPI_CLK, HIGH);
    delayMicroseconds(1);
  }
}

// Chaque entrée : commande, nombre de données, données.
static const uint8_t ST7701_INIT[] = {
  0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x10,
  0xC0, 2, 0x3B, 0x00,
  0xC1, 2, 0x0D, 0x02,
  0xC2, 2, 0x31, 0x05,
  0xB0, 16, 0x00, 0x11, 0x18, 0x0E, 0x11, 0x06, 0x07, 0x08, 0x07, 0x22, 0x04, 0x12, 0x0F, 0xAA, 0x31, 0x18,
  0xB1, 16, 0x00, 0x11, 0x19, 0x0E, 0x12, 0x07, 0x08, 0x08, 0x08, 0x22, 0x04, 0x11, 0x11, 0xA9, 0x32, 0x18,
  0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x11,
  0xB0, 1, 0x60,
  0xB1, 1, 0x32,
  0xB2, 1, 0x07,
  0xB3, 1, 0x80,
  0xB5, 1, 0x49,
  0xB7, 1, 0x85,
  0xB8, 1, 0x21,
  0xC1, 1, 0x78,
  0xC2, 1, 0x78,
  0xE0, 3, 0x00, 0x1B, 0x02,
  0xE1, 11, 0x08, 0xA0, 0x00, 0x00, 0x07, 0xA0, 0x00, 0x00, 0x00, 0x44, 0x44,
  0xE2, 12, 0x11, 0x11, 0x44, 0x44, 0xED, 0xA0, 0x00, 0x00, 0xEC, 0xA0, 0x00, 0x00,
  0xE3, 4, 0x00, 0x00, 0x11, 0x11,
  0xE4, 2, 0x44, 0x44,
  0xE5, 16, 0x0A, 0xE9, 0xD8, 0xA0, 0x0C, 0xEB, 0xD8, 0xA0, 0x0E, 0xED, 0xD8, 0xA0, 0x10, 0xEF, 0xD8, 0xA0,
  0xE6, 4, 0x00, 0x00, 0x11, 0x11,
  0xE7, 2, 0x44, 0x44,
  0xE8, 16, 0x09, 0xE8, 0xD8, 0xA0, 0x0B, 0xEA, 0xD8, 0xA0, 0x0D, 0xEC, 0xD8, 0xA0, 0x0F, 0xEE, 0xD8, 0xA0,
  0xEB, 7, 0x02, 0x00, 0xE4, 0xE4, 0x88, 0x00, 0x40,
  0xEC, 2, 0x3C, 0x00,
  0xED, 16, 0xAB, 0x89, 0x76, 0x54, 0x02, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0x20, 0x45, 0x67, 0x98, 0xBA,
  0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x13,
  0xE5, 1, 0xE4,
  0xFF, 5, 0x77, 0x01, 0x00, 0x00, 0x10,
  0xCD, 1, 0x08,
  0xCD, 1, 0x00,
  0x3A, 1, 0x66,
  0x36, 1, 0x10,
  0xC7, 1, 0x04,
  0x20, 0,
};

static void spiCommand(uint8_t command, const uint8_t *data, int length) {
  digitalWrite(PIN_SPI_CS, LOW);
  spiByte(false, command);
  for (int i = 0; i < length; i++) spiByte(true, data[i]);
  digitalWrite(PIN_SPI_CS, HIGH);
}

static void displayInit() {
  pinMode(PIN_SPI_CS, OUTPUT);
  pinMode(PIN_SPI_CLK, OUTPUT);
  pinMode(PIN_SPI_MOSI, OUTPUT);
  digitalWrite(PIN_SPI_CS, HIGH);
  digitalWrite(PIN_SPI_CLK, HIGH);
  spiCommand(0x01, NULL, 0);  // réinitialisation logicielle
  delay(120);
  for (size_t i = 0; i < sizeof ST7701_INIT; i += 2 + ST7701_INIT[i + 1])
    spiCommand(ST7701_INIT[i], ST7701_INIT + i + 2, ST7701_INIT[i + 1]);
  spiCommand(0x11, NULL, 0);  // sortie de veille
  delay(120);
  spiCommand(0x29, NULL, 0);  // affichage

  esp_lcd_rgb_panel_config_t config = {};
  config.clk_src = LCD_CLK_SRC_DEFAULT;
  config.timings.pclk_hz = 12000000;
  config.timings.h_res = 480;
  config.timings.v_res = 480;
  config.timings.hsync_pulse_width = 8;
  config.timings.hsync_front_porch = 10;
  config.timings.hsync_back_porch = 20;
  config.timings.vsync_pulse_width = 8;
  config.timings.vsync_front_porch = 10;
  config.timings.vsync_back_porch = 10;
  config.data_width = 16;
  config.bits_per_pixel = 16;
  config.num_fbs = 1;
  // Le tampon intermédiaire évite l'image qui glisse quand la mémoire externe est occupée.
  config.bounce_buffer_size_px = 480 * 10;
  config.hsync_gpio_num = 16;
  config.vsync_gpio_num = 17;
  config.de_gpio_num = 18;
  config.pclk_gpio_num = 21;
  config.disp_gpio_num = -1;
  // Dans l'ordre des bits d'un pixel : 5 bleus, 6 verts, 5 rouges.
  const int data[16] = { 4, 5, 6, 7, 15, 8, 20, 3, 46, 9, 10, 11, 12, 13, 14, 0 };
  for (int i = 0; i < 16; i++) config.data_gpio_nums[i] = data[i];
  config.flags.fb_in_psram = 1;
  ESP_ERROR_CHECK(esp_lcd_new_rgb_panel(&config, &panelHandle));
  ESP_ERROR_CHECK(esp_lcd_panel_reset(panelHandle));
  ESP_ERROR_CHECK(esp_lcd_panel_init(panelHandle));
  pinMode(PIN_BACKLIGHT, OUTPUT);
  digitalWrite(PIN_BACKLIGHT, HIGH);
}

static bool touchRead(uint16_t reg, uint8_t *data, size_t length) {
  Wire.beginTransmission(touchAddress);
  Wire.write(reg >> 8);
  Wire.write(reg & 0xff);
  if (Wire.endTransmission() != 0 || Wire.requestFrom((int)touchAddress, (int)length) != (int)length) return false;
  for (size_t i = 0; i < length; i++) data[i] = Wire.read();
  return true;
}

static void touchInit() {
  Wire.begin(PIN_TOUCH_SDA, PIN_TOUCH_SCL, 400000);
  // Le GT911 répond à l'une de deux adresses selon son démarrage.
  Wire.beginTransmission(touchAddress);
  if (Wire.endTransmission() != 0) touchAddress = 0x14;
}

// Garde le dernier état tant que le GT911 n'a pas de nouvelle mesure.
static bool touchPoint(int16_t &x, int16_t &y) {
  static bool down = false;
  static int16_t lastX = 0, lastY = 0;
  uint8_t status = 0;
  if (touchRead(0x814e, &status, 1) && (status & 0x80)) {
    uint8_t point[4];
    down = (status & 0x0f) > 0 && touchRead(0x8150, point, 4);
    if (down) {
      lastX = point[0] | (point[1] << 8);
      lastY = point[2] | (point[3] << 8);
      if (TOUCH_FLIP) { lastX = 479 - lastX; lastY = 479 - lastY; }
    }
    Wire.beginTransmission(touchAddress);
    Wire.write(0x81);
    Wire.write(0x4e);
    Wire.write(0);
    Wire.endTransmission();
  }
  x = lastX;
  y = lastY;
  return down;
}
