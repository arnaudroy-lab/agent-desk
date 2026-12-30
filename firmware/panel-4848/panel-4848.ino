// Agent Desk sur l'écran 4 pouces Guition ESP32-4848S040 : la grille et la fiche du popup.
#include "board.h"
#include "ui.h"

unsigned long uiMillis() { return millis(); }
// Mac éteint ou desk arrêté : ce qui ne part pas est abandonné, l'écran ne doit pas se figer.
void uiSend(const std::string &line) {
  Serial.write((const uint8_t *)line.data(), line.size());
  Serial.write('\n');
}

static void flush(lv_disp_drv_t *driver, const lv_area_t *area, lv_color_t *pixels) {
  esp_lcd_panel_draw_bitmap(panelHandle, area->x1, area->y1, area->x2 + 1, area->y2 + 1, pixels);
  lv_disp_flush_ready(driver);
}

static void readTouch(lv_indev_drv_t *, lv_indev_data_t *data) {
  int16_t x, y;
  data->state = touchPoint(x, y) ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
  data->point.x = x;
  data->point.y = y;
}

static void readSerial() {
  static std::string line;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c != '\n') {
      // La ligne la plus longue est une commande de 1500 caractères.
      if (line.size() < 2400) line += c;
      continue;
    }
    uiLine(line);
    line.clear();
  }
}

void setup() {
  Serial.setRxBufferSize(16384);
  Serial.begin(115200);  // par le convertisseur USB-série de la carte
  displayInit();
  touchInit();
  lv_init();
  static lv_disp_draw_buf_t buffer;
  static lv_color_t pixels[480 * 40];
  lv_disp_draw_buf_init(&buffer, pixels, NULL, 480 * 40);
  static lv_disp_drv_t display;
  lv_disp_drv_init(&display);
  display.hor_res = display.ver_res = 480;
  display.draw_buf = &buffer;
  display.flush_cb = flush;
  lv_disp_drv_register(&display);
  static lv_indev_drv_t touch;
  lv_indev_drv_init(&touch);
  touch.type = LV_INDEV_TYPE_POINTER;
  touch.read_cb = readTouch;
  touch.long_press_time = HOLD_MS;
  lv_indev_drv_register(&touch);
  uiBuild();
}

void loop() {
  static unsigned long ticked = 0, animated = 0;
  readSerial();
  const unsigned long now = millis();
  lv_tick_inc(now - ticked);
  ticked = now;
  if (now - animated >= 125) {
    animated = now;
    uiTick();
  }
  lv_timer_handler();
  delay(5);
}
