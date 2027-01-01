// Interface de l'écran 4 pouces : la grille et la fiche du popup. Sans Arduino, pour être essayée sur le Mac.
// Le programme fournit uiMillis() et uiSend() ; les lignes reçues du desk passent par uiLine().
#pragma once
#include <lvgl.h>
#include <stdlib.h>
#include <string.h>
#include <string>
#include <vector>
#include "assets.h"
#include "fonts.h"  // les polices de l'app, avec les accents

unsigned long uiMillis();
void uiSend(const std::string &line);

// Temps de lecture avant qu'un bouton agisse, et durée de l'appui qui autorise.
#define ARM_MS 800
#define HOLD_MS 900
#define PAGE_SIZE 16
#define MAX_PAGES 3
// Au-delà, la salle serait illisible : la grille et ses pages restent là pour eux.
#define GUESTS 24
#define GUEST_SIZE 72

struct Tile {
  std::string key, status, stage, mood, flags, name, meta, tool;
  int level, color, context, slot;
  int x = 0, y = 0, room = 0, more = 0;  // place à la taverne, calculée par le Mac
  std::string robots, boss;
  int hp = 0;
};

struct Frame {
  int hold = 0, need = 0, work = 0, done = 0;
  std::vector<Tile> tiles;
  std::vector<std::vector<std::string>> detail;  // lignes de la fiche, la ligne « D » en premier
};

struct StatusStyle { const char *key; uint32_t color; };
// Mêmes couleurs que le desk (public/sprite.js).
static const StatusStyle STATUS_STYLES[] = {
  { "working", 0x3fbf6f }, { "permission", 0xf2912b }, { "question", 0x4c8dff }, { "waiting", 0xe5c32c },
  { "reply", 0xe5c32c }, { "idle", 0x8b93a1 }, { "stopping", 0xe5484d }, { "ended", 0x555b66 },
};

static uint32_t statusColor(const std::string &status) {
  for (const StatusStyle &style : STATUS_STYLES)
    if (status == style.key) return style.color;
  return 0x8b93a1;
}

static std::vector<std::string> splitFields(const std::string &line) {
  std::vector<std::string> fields;
  size_t from = 0;
  for (;;) {
    const size_t at = line.find('\t', from);
    fields.push_back(line.substr(from, at == std::string::npos ? std::string::npos : at - from));
    if (at == std::string::npos) return fields;
    from = at + 1;
  }
}

static std::string multiline(std::string text) {
  for (char &c : text)
    if (c == '\x1f') c = '\n';
  return text;
}

// ---- état ----
static Frame shownFrame, nextFrame;
static bool building = false;
static size_t frameBytes = 0;
static unsigned long lastFrame = 0, armedSince = 0, askedAt = 0, animFrame = 0;
static std::string openKey, bodySignature, requestRef, answeredRef;
static std::vector<unsigned> picks;  // un masque de choix par question
static int page = 0;
static bool needOnly = false;

struct Face {
  lv_obj_t *image, *sign;
  const lv_img_dsc_t *current;
  std::string status, mood, stage, tool;
  int size;
};
struct Cell {
  lv_obj_t *box, *dot, *name, *meta;
  Face face;
  std::string key;
  lv_obj_t *empty;  // contour d'une place libre
  int context;
  uint32_t ring;
};
static Cell cellsUi[PAGE_SIZE];
static lv_obj_t *countNeed, *countWork, *countDone, *allTab, *needTab, *holdButton, *emptyLabel;
static lv_obj_t *gridBox, *dotAreas[MAX_PAGES], *dots[MAX_PAGES];
static lv_obj_t *panel, *badge, *title, *levelText, *levelBar, *project, *body, *stopButton, *killButton, *confirmBox, *confirmText;
static lv_obj_t *allowCaption, *commandBox, *projectDot;
static Face detailFace;
static std::string confirmKey;

struct Guest {
  lv_obj_t *box, *name, *bubble, *more, *robot[3], *monster, *life, *lifeLeft;
  Face face;
  std::string key;
};
static Guest guests[GUESTS];
static lv_obj_t *tavernBox, *tavernPatches[TAVERN_PATCHES], *tavernLamps[2];
static bool inTavern = false;

static void draw();
static void redraw(void *) { draw(); }
static void redrawLater() {
  lv_indev_t *indev = lv_indev_get_act();
  if (indev) lv_indev_wait_release(indev);
  lv_async_call(redraw, NULL);
}

// ---- petits outils LVGL ----
static lv_obj_t *box(lv_obj_t *parent, lv_coord_t x, lv_coord_t y, lv_coord_t width, lv_coord_t height, uint32_t color) {
  lv_obj_t *node = lv_obj_create(parent);
  lv_obj_remove_style_all(node);
  lv_obj_set_pos(node, x, y);
  lv_obj_set_size(node, width, height);
  lv_obj_set_style_bg_color(node, lv_color_hex(color), 0);
  lv_obj_set_style_bg_opa(node, LV_OPA_COVER, 0);
  // Décor par défaut : sinon une pastille ou une barre volerait le toucher de la tuile qui la porte.
  lv_obj_clear_flag(node, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
  return node;
}

static lv_obj_t *text(lv_obj_t *parent, const lv_font_t *font, uint32_t color, lv_coord_t width, const char *value = "") {
  lv_obj_t *node = lv_label_create(parent);
  lv_obj_set_style_text_font(node, font, 0);
  lv_obj_set_style_text_color(node, lv_color_hex(color), 0);
  if (width) lv_obj_set_width(node, width);
  lv_label_set_text(node, value);
  return node;
}

// Une seule ligne : ce qui dépasse est remplacé par des points de suspension.
static void oneLine(lv_obj_t *label, const lv_font_t *font) {
  lv_obj_set_height(label, lv_font_get_line_height(font));
  lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
}

// Ne réécrire que ce qui change : sinon tout l'écran serait redessiné à chaque trame.
static void setText(lv_obj_t *label, const std::string &value) {
  if (value != lv_label_get_text(label)) lv_label_set_text(label, value.c_str());
}

static void visible(lv_obj_t *node, bool on) {
  if (on) lv_obj_clear_flag(node, LV_OBJ_FLAG_HIDDEN);
  else lv_obj_add_flag(node, LV_OBJ_FLAG_HIDDEN);
}

// « amount » : part de la première couleur, comme le color-mix de l'app.
static lv_color_t blend(uint32_t color, uint32_t base, int percent) {
  return lv_color_mix(lv_color_hex(color), lv_color_hex(base), percent * 255 / 100);
}

// Les boutons de l'app : un fond, un filet, des coins à peine arrondis.
static lv_obj_t *button(lv_obj_t *parent, const char *label, uint32_t fill, uint32_t border, uint32_t ink, lv_coord_t width, lv_coord_t height,
                        lv_event_cb_t action, void *data = NULL, lv_event_code_t event = LV_EVENT_SHORT_CLICKED) {
  lv_obj_t *node = box(parent, 0, 0, width, height, fill);
  lv_obj_set_style_radius(node, 4, 0);
  lv_obj_set_style_border_width(node, 1, 0);
  lv_obj_set_style_border_color(node, lv_color_hex(border), 0);
  lv_obj_set_style_bg_opa(node, LV_OPA_70, LV_STATE_PRESSED);
  lv_obj_set_style_opa(node, LV_OPA_40, LV_STATE_DISABLED);
  lv_obj_add_flag(node, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(node, action, event, data);
  lv_obj_t *caption = text(node, &font_mono13, ink, 0, label);
  lv_obj_set_style_text_letter_space(caption, 1, 0);
  lv_obj_center(caption);
  return node;
}

// La bordure se remplit dans le sens des aiguilles avec le contexte utilisé, comme dans l'app.
static void drawRing(lv_event_t *event) {
  const Cell &cell = *(const Cell *)lv_event_get_user_data(event);
  lv_area_t a;
  lv_obj_get_coords(lv_event_get_target(event), &a);
  const int r = 12, w = lv_area_get_width(&a), h = lv_area_get_height(&a);
  const float corner = 1.5708f * r;
  float left = cell.context / 100.0f * (2 * (w - 2 * r) + 2 * (h - 2 * r) + 4 * corner);
  lv_draw_ctx_t *context = lv_event_get_draw_ctx(event);
  lv_draw_line_dsc_t line;
  lv_draw_line_dsc_init(&line);
  line.color = lv_color_hex(cell.ring);
  line.width = 3;
  lv_draw_arc_dsc_t arc;
  lv_draw_arc_dsc_init(&arc);
  arc.color = line.color;
  arc.width = 3;
  const auto straight = [&](int x1, int y1, int dx, int dy, int length) {
    const int drawn = LV_MIN((int)left, length);
    left -= length;
    if (drawn <= 0) return;
    lv_point_t from = { (lv_coord_t)x1, (lv_coord_t)y1 }, to = { (lv_coord_t)(x1 + dx * drawn), (lv_coord_t)(y1 + dy * drawn) };
    lv_draw_line(context, &line, &from, &to);
  };
  const auto turn = [&](int x, int y, int start) {
    const int degrees = LV_CLAMP(0, (int)(left / corner * 90), 90);
    left -= corner;
    if (degrees <= 0) return;
    lv_point_t center = { (lv_coord_t)x, (lv_coord_t)y };
    lv_draw_arc(context, &arc, &center, r, start, (start + degrees) % 360);
  };
  straight(a.x1 + w / 2, a.y1 + 1, 1, 0, w / 2 - r);
  turn(a.x2 - r, a.y1 + r, 270);
  straight(a.x2 - 1, a.y1 + r, 0, 1, h - 2 * r);
  turn(a.x2 - r, a.y2 - r, 0);
  straight(a.x2 - r, a.y2 - 1, -1, 0, w - 2 * r);
  turn(a.x1 + r, a.y2 - r, 90);
  straight(a.x1 + 1, a.y2 - r, 0, -1, h - 2 * r);
  turn(a.x1 + r, a.y1 + r, 180);
  straight(a.x1 + r, a.y1 + 1, 1, 0, w / 2 - r);
}

// Les places libres de l'app sont en pointillés.
static void drawDashes(lv_event_t *event) {
  lv_area_t a;
  lv_obj_get_coords(lv_event_get_target(event), &a);
  lv_draw_line_dsc_t line;
  lv_draw_line_dsc_init(&line);
  line.color = lv_color_hex(0x2a3140);
  line.width = 1;
  line.dash_width = 5;
  line.dash_gap = 4;
  const lv_coord_t r = 10;
  const lv_point_t ends[4][2] = {
    { { (lv_coord_t)(a.x1 + r), (lv_coord_t)(a.y1 + 1) }, { (lv_coord_t)(a.x2 - r), (lv_coord_t)(a.y1 + 1) } },
    { { (lv_coord_t)(a.x1 + r), (lv_coord_t)(a.y2 - 1) }, { (lv_coord_t)(a.x2 - r), (lv_coord_t)(a.y2 - 1) } },
    { { (lv_coord_t)(a.x1 + 1), (lv_coord_t)(a.y1 + r) }, { (lv_coord_t)(a.x1 + 1), (lv_coord_t)(a.y2 - r) } },
    { { (lv_coord_t)(a.x2 - 1), (lv_coord_t)(a.y1 + r) }, { (lv_coord_t)(a.x2 - 1), (lv_coord_t)(a.y2 - r) } },
  };
  for (const auto &edge : ends) lv_draw_line(lv_event_get_draw_ctx(event), &line, &edge[0], &edge[1]);
}

// Un appui ne compte que s'il n'est pas un glissement.
static bool tapped() {
  lv_indev_t *indev = lv_indev_get_act();
  return !indev || lv_indev_get_gesture_dir(indev) == LV_DIR_NONE;
}
static bool connected() { return lastFrame && uiMillis() - lastFrame < 6000; }
// Pour agir sur un agent, il faut en plus que l'écran ait eu le temps d'être lu.
static bool deliberate() { return tapped() && connected() && uiMillis() - armedSince >= ARM_MS; }

static const Tile *tileFor(const std::string &key) {
  for (const Tile &tile : shownFrame.tiles)
    if (tile.key == key) return &tile;
  return NULL;
}

// ---- personnage et signe ----
static const char *signFor(const std::string &status, const std::string &mood, unsigned long frame) {
  if (status == "permission" || status == "question") return (frame / 4) % 2 ? "" : status.c_str();
  if (status == "working") return mood.c_str();
  if (status == "reply") return "done";
  if (status == "idle") return mood == "done" ? "done" : "idle";
  return "";
}

static void drawSign(lv_event_t *event) {
  const Face *face = (const Face *)lv_event_get_user_data(event);
  const std::string name = signFor(face->status, face->mood, animFrame);
  const SignBitmap *sign = signBitmap(name.c_str());
  if (!sign) return;
  lv_area_t area;
  lv_obj_get_coords(lv_event_get_target(event), &area);
  const int size = face->size;
  // La même grille de 48 cases que sur le desk ; les « z » du repos restent fins et discrets.
  const bool fine = name == "idle";
  const float cell = size / 48.0f;
  const int left = fine ? 36 : 37, top = fine ? 3 : 2, side = fine ? 1 : 2;
  float dy = 0;
  int first = 0, last = sign->count, dots = 99;
  static const int BOB[] = { 0, -1, 0, 1 };
  if (fine) {
    const int step = (animFrame / 4) % 4;
    if (step == 0) first = 5;
    if (step == 3) last = 5;
    dy = -step * 0.5f;
  } else if (name == "think") {
    dots = (animFrame / 2) % 3 + 1;
  } else if (name == "permission" || name == "question") {
    dy = animFrame % 4 < 2 ? 0 : -1;
  } else {
    dy = BOB[(animFrame / 2) % 4];
  }
  const lv_color_t color = lv_color_hex(fine ? 0xdbe4ff : statusColor(face->status));
  lv_draw_ctx_t *context = lv_event_get_draw_ctx(event);
  // Le contour sombre d'abord : le signe reste lisible par-dessus le dessin.
  for (int pass = 0; pass < 2; pass++) {
    lv_draw_rect_dsc_t style;
    lv_draw_rect_dsc_init(&style);
    style.bg_color = pass ? color : lv_color_black();
    const float margin = pass ? 0 : (fine ? 0.5f : 1);
    for (int y = first; y < last; y++) {
      int seen = 0;
      for (int x = 0; sign->rows[y][x]; x++) {
        if (sign->rows[y][x] != 's' || ++seen > dots) continue;
        const float px = left + x * side - margin, py = top + dy + y * side - margin, span = side + 2 * margin;
        lv_area_t dot = { (lv_coord_t)(area.x1 + px * cell), (lv_coord_t)(area.y1 + py * cell),
                          (lv_coord_t)(area.x1 + (px + span) * cell), (lv_coord_t)(area.y1 + (py + span) * cell) };
        lv_draw_rect(context, &style, &dot);
      }
    }
  }
}

static void animateFace(Face &face) {
  const int pose = face.status == "working" ? (animFrame / 2) % 4 : 0;
  const lv_img_dsc_t *image = heroImage(face.tool.c_str(), face.stage.c_str(), pose, face.size);
  if (image != face.current) {
    face.current = image;
    lv_img_set_src(face.image, image);
  }
  lv_obj_invalidate(face.sign);
}

static void makeFace(Face &face, lv_obj_t *parent, lv_coord_t x, lv_coord_t y, int size) {
  face.size = size;
  face.current = NULL;
  face.image = lv_img_create(parent);
  lv_obj_set_pos(face.image, x, y);
  face.sign = lv_obj_create(parent);
  lv_obj_remove_style_all(face.sign);
  lv_obj_set_pos(face.sign, x, y);
  lv_obj_set_size(face.sign, size, size);
  lv_obj_clear_flag(face.sign, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_event_cb(face.sign, drawSign, LV_EVENT_DRAW_MAIN, &face);
}

// ---- ce qui est affiché sur la grille, dans l'ordre ----
static bool needsYou(const Tile &tile) { return tile.flags.find('n') != std::string::npos; }

// « Tous » garde les places fixes ; « Besoin de toi » montre les agents à la suite.
static int pageOf(const Tile &tile) {
  if (!needOnly) return tile.slot / PAGE_SIZE;
  int before = 0;
  for (const Tile &other : shownFrame.tiles) {
    if (&other == &tile) break;
    if (needsYou(other)) before++;
  }
  return before / PAGE_SIZE;
}

static int pageCount() {
  int count = 1;
  for (const Tile &tile : shownFrame.tiles)
    if (!needOnly || needsYou(tile)) count = LV_MAX(count, pageOf(tile) + 1);
  return LV_MIN(count, MAX_PAGES);
}

static std::vector<const Tile *> visibleSlots() {
  std::vector<const Tile *> slots(PAGE_SIZE, NULL);
  int next = 0;
  for (const Tile &tile : shownFrame.tiles) {
    if ((needOnly && !needsYou(tile)) || pageOf(tile) != page) continue;
    const int place = needOnly ? next++ : tile.slot % PAGE_SIZE;
    if (place < PAGE_SIZE) slots[place] = &tile;
  }
  return slots;
}

static void slide(void *node, int32_t x) { lv_obj_set_x((lv_obj_t *)node, x); }

// « side » : 1 arrive de la droite, -1 de la gauche.
static void slideIn(lv_obj_t *node, int side) {
  lv_anim_t animation;
  lv_anim_init(&animation);
  lv_anim_set_var(&animation, node);
  lv_anim_set_exec_cb(&animation, slide);
  lv_anim_set_values(&animation, side * 480, 0);
  lv_anim_set_time(&animation, 220);
  lv_anim_set_path_cb(&animation, lv_anim_path_ease_out);
  lv_anim_start(&animation);
}

static void showPage(int target) {
  if (target < 0 || target >= pageCount() || target == page) return;
  const int side = target > page ? 1 : -1;
  page = target;
  draw();
  slideIn(gridBox, side);
}

// ---- fiche ----
static void askDetail() {
  askedAt = uiMillis();
  uiSend("SHOW\t" + openKey);
}

static void openAgent(const std::string &key) {
  openKey = key;
  bodySignature.clear();
  requestRef.clear();
  armedSince = uiMillis();
  lv_obj_clean(body);
  visible(panel, true);
  visible(confirmBox, false);
  askDetail();
  draw();
}

static void closeAgent() {
  openKey.clear();
  visible(panel, false);
  visible(confirmBox, false);
  uiSend("HIDE");
  draw();
}

// Passe à l'agent suivant dans l'ordre de la grille.
static void stepAgent(int step) {
  std::vector<std::string> order;
  const int pages = pageCount(), current = page;
  for (page = 0; page < pages; page++)
    for (const Tile *tile : visibleSlots())
      if (tile) order.push_back(tile->key);
  page = current;
  for (size_t i = 0; i < order.size(); i++) {
    if (order[i] != openKey) continue;
    const std::string next = order[(i + step + order.size()) % order.size()];
    const Tile *tile = tileFor(next);
    if (tile) page = pageOf(*tile);
    openAgent(next);
    return;
  }
}

// ---- actions ----
static void answer(const std::string &verb, const std::string &extra = "") {
  if (requestRef.empty() || !deliberate()) return;
  uiSend(verb + "\t" + requestRef + extra);
  answeredRef = requestRef;
  bodySignature.clear();
  redrawLater();
}

static void onPass(lv_event_t *) { answer("PASS"); }
static void onDeny(lv_event_t *) { answer("NO"); }
static void onEnd(lv_event_t *) { answer("END"); }

// Autoriser n'a de sens que si la fin de la commande a été amenée à l'écran.
static bool commandFullyShown() {
  if (!commandBox) return false;
  lv_area_t command, view;
  lv_obj_get_coords(commandBox, &command);
  lv_obj_get_coords(body, &view);
  return command.y2 <= view.y2;
}

static void onAllow(lv_event_t *) {
  if (!commandFullyShown()) {
    lv_label_set_text(allowCaption, "LIS JUSQU’EN BAS");
    return;
  }
  answer("OK");
}

static void onSend(lv_event_t *) {
  std::string extra;
  for (unsigned mask : picks) {
    if (!mask) return;  // une réponse par question
    std::string list;
    for (int i = 0; i < 4; i++)
      if (mask & (1u << i)) list += (list.empty() ? "" : ",") + std::to_string(i);
    extra += "\t" + list;
  }
  answer("ANS", extra);
}

// L'option porte sa question et son rang : (question << 8) | (multiple << 7) | rang.
static void onOption(lv_event_t *event) {
  if (!tapped()) return;
  const int code = (int)(intptr_t)lv_event_get_user_data(event);
  const int question = code >> 8, index = code & 0x7f;
  if (question >= (int)picks.size()) return;
  picks[question] = code & 0x80 ? picks[question] ^ (1u << index) : (1u << index);
  bodySignature.clear();
  redrawLater();
}

static void onStop(lv_event_t *) {
  if (!deliberate() || lv_obj_has_state(stopButton, LV_STATE_DISABLED)) return;
  uiSend("STOP\t" + openKey);
}

static void onKill(lv_event_t *) {
  const Tile *tile = tileFor(openKey);
  if (!deliberate() || !tile) return;
  confirmKey = openKey;
  lv_label_set_text_fmt(confirmText, "Couper le processus de\n« %s » ?\n\nLe travail en cours sera perdu.", tile->name.c_str());
  armedSince = uiMillis();
  visible(confirmBox, true);
}

static void onConfirm(lv_event_t *) {
  if (!deliberate() || confirmKey != openKey) return;
  uiSend("KILL\t" + openKey);
  visible(confirmBox, false);
}

static void onCancel(lv_event_t *) { visible(confirmBox, false); }
static void onBack(lv_event_t *) { if (tapped()) closeAgent(); }

static void onCell(lv_event_t *event) {
  const Cell &cell = cellsUi[(intptr_t)lv_event_get_user_data(event)];
  if (!tapped() || cell.key.empty()) return;
  openAgent(cell.key);
  slideIn(panel, 1);
}

static void onView(lv_event_t *event) {
  if (!tapped()) return;
  needOnly = lv_event_get_user_data(event) != NULL;
  page = 0;
  draw();
}

static void onDot(lv_event_t *event) {
  if (tapped()) showPage((int)(intptr_t)lv_event_get_user_data(event));
}

static void onHold(lv_event_t *) {
  static const int CHOICES[] = { 0, 30, 60, 120, 300, 540 };
  if (!tapped() || !connected()) return;
  int next = 0;
  for (int choice : CHOICES)
    if (choice > shownFrame.hold) { next = choice; break; }
  uiSend("HOLD\t" + std::to_string(next));
}

static void onGesture(lv_event_t *) {
  const lv_dir_t direction = lv_indev_get_gesture_dir(lv_indev_get_act());
  if (direction != LV_DIR_LEFT && direction != LV_DIR_RIGHT) return;
  lv_indev_wait_release(lv_indev_get_act());
  const int step = direction == LV_DIR_LEFT ? 1 : -1;
  if (!openKey.empty()) {
    if (lv_obj_has_flag(confirmBox, LV_OBJ_FLAG_HIDDEN)) stepAgent(step);
  } else if (!inTavern) {
    showPage(page + step);  // on s'arrête à la première et à la dernière page
  }
}

// ---- la taverne ----
static void onGuest(lv_event_t *event) {
  const Guest &guest = guests[(intptr_t)lv_event_get_user_data(event)];
  if (!tapped() || guest.key.empty()) return;
  openAgent(guest.key);
  slideIn(panel, 1);
}

static void onTavern(lv_event_t *event) {
  if (!tapped()) return;
  inTavern = lv_event_get_user_data(event) != NULL;
  draw();
}

// Le feu, les bougies, les lanternes et le tavernier : quatre poses, au rythme du desk.
static void animateRoom() {
  const int pose = animFrame % 4;
  for (int i = 0; i < TAVERN_PATCHES; i++) lv_img_set_src(tavernPatches[i], TAVERN_PATCH[pose][i]);
  for (int i = 0; i < 2; i++) lv_img_set_src(tavernLamps[i], TAVERN_LAMP[pose][i]);
}

static const char *bubbleText(const Tile &tile) {
  if (tile.flags.find('w') == std::string::npos && tile.status != "question" && tile.status != "reply") return "";
  if (tile.status == "permission") return "Autoriser ?";
  if (tile.status == "question") return "Question";
  if (tile.status == "reply") return "À toi";
  return "Je t’attends";
}

static void drawTavern() {
  // Du fond vers l'avant : les héros de devant passent devant les autres.
  std::vector<const Tile *> seated;
  for (const Tile &tile : shownFrame.tiles)
    if (tile.room && (int)seated.size() < GUESTS) seated.push_back(&tile);
  for (size_t i = 1; i < seated.size(); i++)
    for (size_t j = i; j > 0 && seated[j]->y < seated[j - 1]->y; j--) std::swap(seated[j], seated[j - 1]);
  for (int i = 0; i < GUESTS; i++) {
    Guest &guest = guests[i];
    const Tile *tile = i < (int)seated.size() ? seated[i] : NULL;
    guest.key = tile ? tile->key : "";
    visible(guest.box, tile != NULL);
    visible(guest.name, tile != NULL);
    visible(guest.bubble, tile && *bubbleText(*tile));
    const bool fighting = tile && !tile->boss.empty();
    visible(guest.monster, fighting);
    visible(guest.life, fighting);
    if (!tile) continue;
    const lv_coord_t left = tile->x - GUEST_SIZE / 2, top = tile->y - GUEST_SIZE;
    lv_obj_set_pos(guest.box, left, top);
    guest.face.status = tile->status;
    guest.face.mood = tile->status == "idle" ? "" : tile->mood;
    guest.face.stage = tile->stage;
    guest.face.tool = tile->tool;
    animateFace(guest.face);
    lv_point_t size;
    lv_txt_get_size(&size, tile->name.c_str(), &font_ui12, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    // Chacun sa largeur : les noms d'une même rangée ne se recouvrent pas.
    const lv_coord_t width = LV_MIN((int)size.x + 8, LV_MAX(tile->room - 2, 30));
    setText(guest.name, tile->name);
    lv_obj_set_width(guest.name, width);
    lv_obj_set_pos(guest.name, LV_CLAMP(0, tile->x - width / 2, 480 - width), tile->y);
    lv_obj_set_style_border_color(guest.name, lv_color_hex(statusColor(tile->status)), 0);
    setText(guest.bubble, bubbleText(*tile));
    lv_obj_update_layout(guest.bubble);
    const lv_coord_t wide = lv_obj_get_width(guest.bubble);
    lv_obj_set_pos(guest.bubble, LV_CLAMP(2, tile->x - wide / 2, 478 - wide), top - 18);
    // Le boss fait face à son héros, à gauche, au-dessus du plateau de la table.
    if (fighting) {
      const lv_coord_t x = LV_MAX(0, tile->x - 62);
      lv_img_set_src(guest.monster, bossImage(tile->boss.c_str()));
      lv_obj_set_pos(guest.monster, x, top + 2);
      lv_obj_set_pos(guest.life, x + 7, top - 1);
      lv_obj_set_width(guest.lifeLeft, LV_MAX(1, tile->hp * 30 / 100));
    }
    // Les robots, en colonne à droite, au-dessus du plateau de la table.
    size_t from = 0;
    for (int robot = 0; robot < 3; robot++) {
      std::string stage;
      if (tile->robots != "-" && from < tile->robots.size()) {
        const size_t at = tile->robots.find(',', from);
        stage = tile->robots.substr(from, at == std::string::npos ? std::string::npos : at - from);
        from = at == std::string::npos ? tile->robots.size() : at + 1;
      }
      visible(guest.robot[robot], !stage.empty());
      if (!stage.empty()) lv_img_set_src(guest.robot[robot], miniRobotImage(stage.c_str()));
    }
    visible(guest.more, tile->more > 0);
    if (tile->more > 0) lv_label_set_text_fmt(guest.more, "+%d", tile->more);
  }
}

static void buildTavern(lv_obj_t *screen) {
  tavernBox = box(screen, 0, 0, 480, 480, 0x0d1017);
  lv_obj_add_flag(tavernBox, LV_OBJ_FLAG_CLICKABLE);
  lv_img_set_src(lv_img_create(tavernBox), &tavern_back);
  for (int i = 0; i < TAVERN_PATCHES; i++) {
    tavernPatches[i] = lv_img_create(tavernBox);
    lv_obj_set_pos(tavernPatches[i], TAVERN_PATCH_AT[i].x, TAVERN_PATCH_AT[i].y);
  }
  for (int i = 0; i < GUESTS; i++) {
    Guest &guest = guests[i];
    // Le boss est posé dans la salle, pas dans la boîte du héros : il déborde à sa gauche.
    guest.monster = lv_img_create(tavernBox);
    guest.life = box(tavernBox, 0, 0, 30, 4, 0x17120e);
    guest.lifeLeft = box(guest.life, 0, 0, 30, 4, 0xe5484d);
    visible(guest.monster, false);
    visible(guest.life, false);
    // La boîte déborde à droite pour les robots, sans masquer le voisin : elle est transparente.
    guest.box = box(tavernBox, 0, 0, GUEST_SIZE + 26, GUEST_SIZE, 0x000000);
    lv_obj_set_style_bg_opa(guest.box, LV_OPA_TRANSP, 0);
    lv_obj_add_flag(guest.box, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(guest.box, onGuest, LV_EVENT_SHORT_CLICKED, (void *)(intptr_t)i);
    makeFace(guest.face, guest.box, 0, 0, GUEST_SIZE);
    lv_obj_clear_flag(guest.face.image, LV_OBJ_FLAG_CLICKABLE);
    for (int robot = 0; robot < 3; robot++) {
      guest.robot[robot] = lv_img_create(guest.box);
      // À droite du signe d'état, et assez haut pour ne pas passer derrière la table.
      lv_obj_set_pos(guest.robot[robot], 62, 2 + robot * 14);
    }
    guest.more = text(guest.box, &font_mono11, 0xf4e6c8, 0);
    lv_obj_set_pos(guest.more, 0, 24);
  }
  lv_obj_t *table = lv_img_create(tavernBox);
  lv_img_set_src(table, &tavern_table);
  lv_obj_set_pos(table, TAVERN_TABLE_AT.x, TAVERN_TABLE_AT.y);
  for (int i = 0; i < 2; i++) {
    tavernLamps[i] = lv_img_create(tavernBox);
    lv_obj_set_pos(tavernLamps[i], TAVERN_LAMP_AT[i].x, TAVERN_LAMP_AT[i].y);
  }
  // Noms et bulles après la table : toujours lisibles.
  for (int i = 0; i < GUESTS; i++) {
    Guest &guest = guests[i];
    guest.name = text(tavernBox, &font_ui12, 0xf4e6c8, 0);
    oneLine(guest.name, &font_ui12);
    lv_obj_set_style_text_align(guest.name, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_style_bg_color(guest.name, lv_color_hex(0x17120e), 0);
    lv_obj_set_style_bg_opa(guest.name, LV_OPA_80, 0);
    lv_obj_set_style_border_side(guest.name, LV_BORDER_SIDE_BOTTOM, 0);
    lv_obj_set_style_border_width(guest.name, 2, 0);
    guest.bubble = text(tavernBox, &font_ui12, 0x2a190c, 0);
    lv_obj_set_style_bg_color(guest.bubble, lv_color_hex(0xf4e6c8), 0);
    lv_obj_set_style_bg_opa(guest.bubble, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(guest.bubble, 6, 0);
    lv_obj_set_style_pad_hor(guest.bubble, 6, 0);
    lv_obj_set_style_pad_ver(guest.bubble, 2, 0);
  }
  lv_obj_t *leave = button(tavernBox, "GRILLE", 0x252b37, 0xf0953c, 0xf4f6fb, 74, 34, onTavern);
  lv_obj_set_pos(leave, 398, 8);
  animateRoom();
  visible(tavernBox, false);
}

// ---- contenu de la fiche ----
static lv_obj_t *paragraph(const lv_font_t *font, uint32_t color, const std::string &value) {
  lv_obj_t *node = text(body, font, color, 448);
  lv_label_set_long_mode(node, LV_LABEL_LONG_WRAP);
  lv_label_set_text(node, multiline(value).c_str());
  return node;
}

static lv_obj_t *column(lv_obj_t *parent, lv_coord_t x, lv_coord_t width) {
  lv_obj_t *node = box(parent, x, 0, width, LV_SIZE_CONTENT, 0x0b0c0f);
  lv_obj_set_flex_flow(node, LV_FLEX_FLOW_COLUMN);
  return node;
}

static void requestButtons(const std::vector<std::string> &request) {
  const std::string &kind = request[2];
  const bool readable = request[3] == "1";
  if (answeredRef == request[1]) {
    paragraph(&font_mono13, 0x8b93a1, "Envoyé…");
    return;
  }
  if (!readable) paragraph(&font_mono13, 0xf2912b, "Voir sur le Mac");
  if (kind == "reply") {
    button(body, "ARRÊTER MAINTENANT", 0x252b37, 0x353c4b, 0xe6e8ec, 448, 48, onEnd);
    return;
  }
  if (kind == "permission") {
    lv_obj_t *row = box(body, 0, 0, 448, 54, 0x0b0c0f);
    button(row, "REFUSER", 0x4a1d1f, 0xe5484d, 0xffd0d1, readable ? 180 : 448, 54, onDeny);
    if (readable) {
      lv_obj_t *allow = button(row, "MAINTENIR : AUTORISER", 0x1f4d30, 0x3fbf6f, 0xd9f7e4, 258, 54, onAllow, NULL, LV_EVENT_LONG_PRESSED);
      lv_obj_set_x(allow, 190);
      allowCaption = lv_obj_get_child(allow, 0);
    }
  } else if (readable) {
    int chosen = 0;
    for (unsigned mask : picks)
      for (int i = 0; i < 4; i++) chosen += (mask >> i) & 1;
    lv_obj_t *send = button(body, "ENVOYER", 0x1f4d30, 0x3fbf6f, 0xd9f7e4, 448, 48, onSend);
    if (chosen > 1) lv_label_set_text_fmt(lv_obj_get_child(send, 0), "ENVOYER (%d CHOIX)", chosen);
    // Tant qu'une question n'a pas de réponse, le bouton reste atténué.
    for (unsigned mask : picks)
      if (!mask) lv_obj_add_state(send, LV_STATE_DISABLED);
  }
  button(body, "RÉPONDRE DANS CLAUDE", 0x252b37, 0x353c4b, 0xe6e8ec, 448, 44, onPass);
}

// Une case carrée quand on peut en cocher plusieurs, un rond quand une seule réponse compte : comme dans l'app.
static void optionRow(const std::vector<std::string> &line, int code, bool multiple, bool chosen) {
  lv_obj_t *row = box(body, 0, 0, 448, LV_SIZE_CONTENT, chosen ? 0x16294a : 0x12141a);
  lv_obj_set_style_radius(row, 4, 0);
  lv_obj_set_style_border_width(row, 1, 0);
  lv_obj_set_style_border_color(row, lv_color_hex(chosen ? 0x4c8dff : 0x2a2d35), 0);
  lv_obj_set_style_pad_ver(row, 9, 0);
  lv_obj_add_flag(row, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_add_event_cb(row, onOption, LV_EVENT_SHORT_CLICKED, (void *)(intptr_t)code);
  lv_obj_t *mark = box(row, 10, 1, 20, 20, chosen && multiple ? 0x4c8dff : 0x0b0c0f);
  lv_obj_set_style_radius(mark, multiple ? 3 : LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_border_width(mark, 2, 0);
  lv_obj_set_style_border_color(mark, lv_color_hex(chosen ? 0x4c8dff : 0x8b93a1), 0);
  if (chosen && multiple) {
    lv_obj_t *tick = text(mark, &font_mono13, 0xffffff, 0, "✓");
    lv_obj_center(tick);
  } else if (chosen) {
    lv_obj_t *inner = box(mark, 0, 0, 10, 10, 0x4c8dff);
    lv_obj_set_style_radius(inner, LV_RADIUS_CIRCLE, 0);
    lv_obj_center(inner);
  }
  lv_obj_t *words = column(row, 40, 396);
  lv_obj_set_style_bg_opa(words, LV_OPA_TRANSP, 0);
  lv_obj_t *label = text(words, &font_ui15, 0xf4f6fb, 396, line[1].c_str());
  lv_label_set_long_mode(label, LV_LABEL_LONG_WRAP);
  if (!line[2].empty()) {
    lv_obj_t *description = text(words, &font_ui12, 0x8b93a1, 396, line[2].c_str());
    lv_label_set_long_mode(description, LV_LABEL_LONG_WRAP);
  }
}

static void buildBody() {
  const lv_coord_t scroll = lv_obj_get_scroll_y(body);
  lv_obj_clean(body);
  commandBox = allowCaption = NULL;
  const Tile *tile = tileFor(openKey);
  const uint32_t accent = statusColor(tile ? tile->status : "");
  const std::vector<std::string> *request = NULL;
  int question = -1, index = 0;
  bool multiple = false;
  for (size_t i = 1; i < shownFrame.detail.size(); i++) {
    const std::vector<std::string> &line = shownFrame.detail[i];
    const std::string &tag = line[0];
    if (request && tag == "S") {
      requestButtons(*request);
      request = NULL;
    }
    if (tag == "R" && line.size() >= 5) {
      request = &line;
      paragraph(&font_mono15, statusColor(line[2]), line[4]);
    } else if (tag == "S" && line.size() >= 2) {
      lv_obj_t *heading = paragraph(&font_mono11, 0x8b93a1, line[1]);
      lv_obj_set_style_text_letter_space(heading, 2, 0);
      lv_obj_set_style_pad_top(heading, 12, 0);
    } else if (tag == "B" && line.size() >= 2) {
      paragraph(&font_mono15, 0xf4f6fb, line[1]);
    } else if (tag == "T" && line.size() >= 2) {
      paragraph(&font_mono13, 0xe6e8ec, line[1]);
    } else if (tag == "M" && line.size() >= 2 && !line[1].empty()) {
      paragraph(&font_mono13, 0x8b93a1, line[1]);
    } else if (tag == "H" && line.size() >= 4) {
      // Sous-agent ou commande : un filet de la couleur de l'état à gauche.
      lv_obj_t *item = column(body, 0, 448);
      lv_obj_set_style_border_side(item, LV_BORDER_SIDE_LEFT, 0);
      lv_obj_set_style_border_width(item, 2, 0);
      lv_obj_set_style_border_color(item, lv_color_hex(accent), 0);
      lv_obj_set_style_pad_left(item, 10, 0);
      // Un sous-agent a son robot à côté du texte ; une commande en arrière-plan n'en a pas.
      const bool robot = line.size() >= 6;
      const lv_coord_t wide = robot ? 370 : 434;
      lv_obj_t *words = item;
      if (robot) {
        lv_obj_set_flex_flow(item, LV_FLEX_FLOW_ROW);
        lv_obj_set_style_pad_column(item, 12, 0);
        lv_obj_t *image = lv_img_create(item);
        lv_img_set_src(image, robotImage(line[4].c_str()));
        words = column(item, 0, wide);
        // Fini : robot et nom atténués. Une opacité sur tout le bloc donnerait un aplat blanc.
        if (line[5] == "1") {
          lv_obj_set_style_img_opa(image, LV_OPA_40, 0);
          lv_obj_set_style_border_color(item, lv_color_hex(0x454954), 0);
        }
      }
      lv_obj_t *name = text(words, &font_mono15, robot && line[5] == "1" ? 0x8b93a1 : 0xf4f6fb, wide, line[1].c_str());
      lv_label_set_long_mode(name, LV_LABEL_LONG_WRAP);
      if (!line[2].empty()) text(words, &font_mono13, 0x8b93a1, wide, line[2].c_str());
      lv_obj_t *what = text(words, &font_mono13, 0x8b93a1, wide, line[3].c_str());
      lv_label_set_long_mode(what, LV_LABEL_LONG_WRAP);
    } else if (tag == "K" && line.size() >= 5) {
      lv_obj_t *row = box(body, 0, 0, 448, 36, 0x0b0c0f);
      for (int side = 0; side < 2; side++) {
        lv_obj_set_pos(text(row, &font_mono11, 0x8b93a1, 0, line[1 + side * 2].c_str()), side * 224, 0);
        lv_obj_set_pos(text(row, &font_mono15, 0xf4f6fb, 0, line[2 + side * 2].c_str()), side * 224, 16);
      }
    } else if (tag == "C" && line.size() >= 2) {
      commandBox = box(body, 0, 0, 448, LV_SIZE_CONTENT, 0x0d1017);
      lv_obj_set_style_radius(commandBox, 6, 0);
      lv_obj_set_style_pad_all(commandBox, 10, 0);
      lv_obj_t *command = text(commandBox, &font_mono13, 0xf4f6fb, 428);
      lv_label_set_long_mode(command, LV_LABEL_LONG_WRAP);
      lv_label_set_text(command, multiline(line[1]).c_str());
    } else if (tag == "G" && line.size() >= 2) {
      lv_obj_t *gauge = box(body, 0, 0, 448, 11, 0x0b0c0f);
      const int full = (atoi(line[1].c_str()) * 24 + 99) / 100;
      for (int segment = 0; segment < 24; segment++) box(gauge, segment * 19 - segment / 3, 0, 15, 11, segment < full ? accent : 0x252b37);
    } else if (tag == "Q" && line.size() >= 3) {
      question++;
      multiple = line[2] == "1";
      index = 0;
      paragraph(&font_ui15, 0xf4f6fb, line[1]);
      paragraph(&font_mono11, 0x4c8dff, multiple ? "PLUSIEURS CHOIX POSSIBLES" : "UN SEUL CHOIX");
    } else if (tag == "O" && line.size() >= 3 && question >= 0 && question < (int)picks.size()) {
      const bool chosen = picks[question] & (1u << index);
      optionRow(line, (question << 8) | (multiple ? 0x80 : 0) | index, multiple, chosen);
      index++;
    }
  }
  if (request) requestButtons(*request);
  lv_obj_update_layout(body);
  lv_obj_scroll_to_y(body, scroll, LV_ANIM_OFF);
}

static bool pressed() {
  for (lv_indev_t *indev = lv_indev_get_next(NULL); indev; indev = lv_indev_get_next(indev))
    if (indev->proc.state == LV_INDEV_STATE_PRESSED) return true;
  return false;
}

static void drawDetail() {
  const Tile *tile = tileFor(openKey);
  if (!tile) return closeAgent();
  detailFace.status = tile->status;
  detailFace.mood = tile->mood;
  detailFace.stage = tile->stage;
  detailFace.tool = tile->tool;
  animateFace(detailFace);
  setText(title, tile->name);
  lv_obj_set_style_bg_color(projectDot, lv_color_hex(tile->color), 0);
  const bool loaded = !shownFrame.detail.empty() && shownFrame.detail[0].size() >= 8 && shownFrame.detail[0][1] == openKey;
  if (!loaded) {
    setText(badge, "CHARGEMENT…");
    setText(levelText, "");
    setText(project, "");
    visible(projectDot, false);
    visible(levelBar, false);
    visible(stopButton, false);
    visible(killButton, false);
    return;
  }
  const std::vector<std::string> &head = shownFrame.detail[0];
  setText(badge, head[2]);
  lv_obj_set_style_text_color(badge, lv_color_hex(statusColor(tile->status)), 0);
  lv_obj_set_style_border_color(badge, lv_color_hex(statusColor(tile->status)), 0);
  visible(projectDot, true);
  setText(levelText, head[3]);
  visible(levelBar, head[4] != "-1");
  lv_bar_set_value(levelBar, atoi(head[4].c_str()), LV_ANIM_OFF);
  setText(project, head[5]);
  visible(stopButton, tile->status != "ended");
  if (head[6] == "1") lv_obj_clear_state(stopButton, LV_STATE_DISABLED);
  else lv_obj_add_state(stopButton, LV_STATE_DISABLED);
  setText(lv_obj_get_child(stopButton, 0), tile->status == "stopping" ? "AU PROCHAIN OUTIL" : "ARRÊTER");
  visible(killButton, head[7] == "1");

  // Une nouvelle demande relance le temps de lecture et oublie les choix cochés.
  std::string ref, signature;
  int questions = 0;
  for (size_t i = 1; i < shownFrame.detail.size(); i++) {
    const std::vector<std::string> &line = shownFrame.detail[i];
    if (line[0] == "R" && line.size() >= 2) ref = line[1];
    if (line[0] == "Q") questions++;
    for (const std::string &field : line) signature += field + "\t";
    signature += "\n";
  }
  if (ref != requestRef) {
    requestRef = ref;
    armedSince = uiMillis();
    picks.assign(questions, 0);
    lv_obj_scroll_to_y(body, 0, LV_ANIM_OFF);
  }
  // Reconstruire sous le doigt ferait perdre l'appui : on attend qu'il soit levé.
  if (signature != bodySignature && (bodySignature.empty() || !pressed())) {
    bodySignature = signature;
    buildBody();
  }
}

static void draw() {
  const bool live = connected();
  if (page >= pageCount()) page = 0;
  lv_label_set_text_fmt(countNeed, "%d", shownFrame.need);
  lv_label_set_text_fmt(countWork, "%d", shownFrame.work);
  lv_label_set_text_fmt(countDone, "%d", shownFrame.done);
  lv_obj_set_style_text_color(countNeed, lv_color_hex(shownFrame.need ? 0xf2912b : 0x555b66), 0);
  lv_obj_set_style_text_color(countWork, lv_color_hex(shownFrame.work ? 0x3fbf6f : 0x555b66), 0);
  lv_obj_set_style_text_color(countDone, lv_color_hex(shownFrame.done ? 0xe6e8ec : 0x555b66), 0);
  int asking = 0;
  for (const Tile &tile : shownFrame.tiles)
    if (tile.flags.find('w') != std::string::npos) asking++;
  setText(lv_obj_get_child(needTab, 0), asking ? "Besoin de toi (" + std::to_string(asking) + ")" : std::string("Besoin de toi"));
  lv_obj_set_style_border_color(allTab, lv_color_hex(needOnly ? 0x353c4b : 0xe6e8ec), 0);
  lv_obj_set_style_border_color(needTab, lv_color_hex(needOnly ? 0xe6e8ec : 0x353c4b), 0);
  setText(lv_obj_get_child(holdButton, 0), !shownFrame.hold ? std::string("non")
    : shownFrame.hold < 60 ? std::to_string(shownFrame.hold) + " s" : std::to_string(shownFrame.hold / 60) + " min");

  // Un point par page : allongé pour la page affichée, orange si quelqu'un y attend.
  const int pages = pageCount();
  for (int i = 0; i < MAX_PAGES; i++) {
    visible(dotAreas[i], live && pages > 1 && i < pages);
    if (i >= pages) continue;
    bool waiting = false;
    for (const Tile &tile : shownFrame.tiles)
      if (tile.flags.find('w') != std::string::npos && (!needOnly || needsYou(tile)) && pageOf(tile) == i) waiting = true;
    lv_obj_set_width(dots[i], i == page ? 24 : 12);
    lv_obj_set_style_bg_color(dots[i], lv_color_hex(i == page ? 0xf4f6fb : waiting ? 0xf2912b : 0x3a4150), 0);
    lv_obj_set_x(dotAreas[i], 240 - pages * 22 + i * 44);
    lv_obj_center(dots[i]);
  }

  const std::vector<const Tile *> slots = live ? visibleSlots() : std::vector<const Tile *>();
  bool any = false;
  for (int i = 0; i < PAGE_SIZE; i++) {
    Cell &cell = cellsUi[i];
    const Tile *tile = i < (int)slots.size() ? slots[i] : NULL;
    cell.key = tile ? tile->key : "";
    visible(cell.box, tile != NULL);
    visible(cell.empty, live && !needOnly && !tile && !shownFrame.tiles.empty());
    if (!tile) continue;
    any = true;
    cell.face.status = tile->status;
    cell.face.mood = tile->mood;
    cell.face.stage = tile->stage;
    cell.face.tool = tile->tool;
    animateFace(cell.face);
    const uint32_t color = statusColor(tile->status);
    const bool urgent = tile->status == "permission" || tile->status == "question";
    const bool ended = tile->status == "ended";
    cell.context = tile->context;
    cell.ring = color;
    lv_obj_set_style_border_color(cell.box, blend(color, 0x171b24, 35), 0);
    lv_obj_set_style_bg_color(cell.box, blend(color, 0x171b24, urgent ? 24 : 9), 0);
    lv_obj_set_style_img_recolor(cell.face.image, lv_color_hex(0x555b66), 0);
    lv_obj_set_style_img_recolor_opa(cell.face.image, ended ? LV_OPA_70 : LV_OPA_TRANSP, 0);
    lv_obj_set_style_text_color(cell.name, lv_color_hex(ended ? 0x8b93a1 : 0xf4f6fb), 0);
    lv_obj_set_style_bg_color(cell.dot, lv_color_hex(tile->color), 0);
    // La pastille du projet précède le nom : les deux sont centrés ensemble.
    lv_point_t size;
    lv_txt_get_size(&size, tile->name.c_str(), &font_ui12, 0, 0, LV_COORD_MAX, LV_TEXT_FLAG_NONE);
    const lv_coord_t width = LV_MIN(size.x, 87), from = (105 - width - 11) / 2;
    lv_obj_set_width(cell.name, width);
    lv_obj_set_x(cell.name, from + 11);
    lv_obj_set_x(cell.dot, from);
    setText(cell.name, tile->name);
    setText(cell.meta, tile->meta);
    lv_obj_invalidate(cell.box);
  }
  visible(emptyLabel, !any);
  // Desk arrêté : la grille revient dire qu'elle attend le Mac.
  visible(tavernBox, inTavern && live);
  if (inTavern && live) drawTavern();
  setText(emptyLabel, !live ? "En attente du Mac" : needOnly ? "Personne n'a besoin de toi." : "Aucun agent en cours.");

  if (openKey.empty()) return;
  // Desk arrêté : la fiche afficherait un état périmé.
  if (!live) return closeAgent();
  drawDetail();
}

// ---- réception ----
void uiLine(const std::string &line) {
  const std::vector<std::string> fields = splitFields(line);
  const std::string &tag = fields[0];
  if (tag == "AD2" && fields.size() >= 5) {
    nextFrame = Frame();
    nextFrame.hold = atoi(fields[1].c_str());
    nextFrame.need = atoi(fields[2].c_str());
    nextFrame.work = atoi(fields[3].c_str());
    nextFrame.done = atoi(fields[4].c_str());
    building = true;
    frameBytes = 0;
    return;
  }
  if (!building) return;
  // Une trame sans fin ne doit pas remplir la mémoire.
  frameBytes += line.size();
  if (frameBytes > 24000) { building = false; return; }
  if (tag == "A" && fields.size() >= 12) {
    Tile tile;
    tile.key = fields[1];
    tile.status = fields[2];
    tile.level = atoi(fields[3].c_str());
    tile.stage = fields[4];
    tile.mood = fields[5];
    tile.color = (int)strtol(fields[6].c_str(), NULL, 16);
    tile.context = LV_CLAMP(0, atoi(fields[7].c_str()), 100);
    tile.slot = LV_CLAMP(0, atoi(fields[8].c_str()), 47);
    tile.flags = fields[9];
    tile.name = fields[10];
    tile.meta = fields[11];
    if (fields.size() >= 13) tile.tool = fields[12];
    if (fields.size() >= 16 && sscanf(fields[13].c_str(), "%d,%d,%d", &tile.x, &tile.y, &tile.room) == 3) {
      tile.x = LV_CLAMP(0, tile.x, 480);
      tile.y = LV_CLAMP(0, tile.y, 480);
      tile.robots = fields[14];
      tile.more = atoi(fields[15].c_str());
    }
    if (fields.size() >= 17) {
      const size_t at = fields[16].find(',');
      if (at != std::string::npos) {
        tile.boss = fields[16].substr(0, at);
        tile.hp = LV_CLAMP(0, atoi(fields[16].c_str() + at + 1), 100);
      }
    }
    nextFrame.tiles.push_back(tile);
  } else if (tag == "FIN") {
    building = false;
    shownFrame = nextFrame;
    lastFrame = uiMillis();
    draw();
    // Le desk a redémarré ou n'a pas reçu la demande : on redemande la fiche.
    const bool loaded = !shownFrame.detail.empty() && shownFrame.detail[0].size() >= 2 && shownFrame.detail[0][1] == openKey;
    if (!openKey.empty() && !loaded && uiMillis() - askedAt > 1000) askDetail();
  } else if (tag == "D" || !nextFrame.detail.empty()) {
    nextFrame.detail.push_back(fields);
  }
}

// Toutes les 125 ms : le rythme de la frappe au clavier, comme sur le desk.
void uiTick() {
  animFrame++;
  if (animFrame % 8 == 0) draw();  // signale un desk qui ne répond plus
  if (inTavern && openKey.empty()) {
    animateRoom();
    for (Guest &guest : guests)
      if (!guest.key.empty()) animateFace(guest.face);
  }
  for (Cell &cell : cellsUi)
    if (!cell.key.empty() && openKey.empty() && !inTavern) animateFace(cell.face);
  if (!openKey.empty()) animateFace(detailFace);
}

void uiBuild() {
  lv_obj_t *screen = lv_scr_act();
  lv_obj_clean(screen);
  lv_obj_set_style_bg_color(screen, lv_color_hex(0x0d1017), 0);
  lv_obj_clear_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_event_cb(screen, onGesture, LV_EVENT_GESTURE, NULL);

  allTab = button(screen, "Tous", 0x252b37, 0xe6e8ec, 0xe6e8ec, 54, 34, onView);
  lv_obj_set_pos(allTab, 6, 6);
  needTab = button(screen, "Besoin de toi", 0x252b37, 0x353c4b, 0xe6e8ec, 164, 34, onView, (void *)1);
  lv_obj_set_pos(needTab, 64, 6);
  lv_obj_t *tavernTab = button(screen, "Taverne", 0x4a2c14, 0xf0953c, 0xf4f6fb, 68, 34, onTavern, (void *)1);
  lv_obj_set_pos(tavernTab, 230, 6);
  lv_obj_t *holdLabel = text(screen, &font_mono11, 0x8b93a1, 0, "ATTENTE");
  lv_obj_set_style_text_letter_space(holdLabel, 2, 0);
  lv_obj_set_pos(holdLabel, 300, 16);
  holdButton = button(screen, "non", 0x171b24, 0x2a2f3a, 0xf4f6fb, 98, 34, onHold);
  lv_obj_set_pos(holdButton, 376, 6);

  lv_obj_t *stats = box(screen, 6, 46, 468, 38, 0x171b24);
  lv_obj_set_style_radius(stats, 8, 0);
  lv_obj_set_style_border_width(stats, 1, 0);
  lv_obj_set_style_border_color(stats, lv_color_hex(0x252b37), 0);
  lv_obj_t **counts[] = { &countNeed, &countWork, &countDone };
  const char *captions[] = { "ONT BESOIN\nDE TOI", "AU\nTRAVAIL", "FINIS, PAS\nREGARDÉS" };
  for (int i = 0; i < 3; i++) {
    *counts[i] = text(stats, &font_mono24, 0x555b66, 0, "0");
    lv_obj_set_pos(*counts[i], 10 + i * 156, 3);
    lv_obj_t *caption = text(stats, &font_mono11, 0x8b93a1, 0, captions[i]);
    lv_obj_set_style_text_line_space(caption, -2, 0);
    lv_obj_set_pos(caption, 44 + i * 156, 5);
    if (i) box(stats, i * 156 - 2, 0, 1, 36, 0x252b37);
  }

  gridBox = box(screen, 0, 90, 480, 373, 0x0d1017);
  for (int i = 0; i < PAGE_SIZE; i++) {
    Cell &cell = cellsUi[i];
    const lv_coord_t x = 6 + (i % 4) * 118, y = (i / 4) * 94;
    cell.empty = box(gridBox, x, y + 2, 112, 87, 0x0d1017);
    lv_obj_set_style_bg_opa(cell.empty, LV_OPA_TRANSP, 0);
    lv_obj_add_event_cb(cell.empty, drawDashes, LV_EVENT_DRAW_MAIN, NULL);
    visible(cell.empty, false);
    cell.box = box(gridBox, x, y, 112, 91, 0x171b24);
    lv_obj_set_style_radius(cell.box, 12, 0);
    lv_obj_set_style_border_width(cell.box, 3, 0);
    lv_obj_add_flag(cell.box, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_add_event_cb(cell.box, onCell, LV_EVENT_SHORT_CLICKED, (void *)(intptr_t)i);
    lv_obj_add_event_cb(cell.box, drawRing, LV_EVENT_DRAW_POST, &cell);
    // Les coordonnées des enfants partent de l'intérieur de la bordure.
    makeFace(cell.face, cell.box, 27, 0, 52);
    cell.dot = box(cell.box, 6, 57, 7, 7, 0x555b66);
    lv_obj_set_style_radius(cell.dot, LV_RADIUS_CIRCLE, 0);
    cell.name = text(cell.box, &font_ui12, 0xf4f6fb, 87);
    oneLine(cell.name, &font_ui12);
    lv_obj_set_y(cell.name, 53);
    cell.meta = text(cell.box, &font_ui12, 0x8b93a1, 101);
    oneLine(cell.meta, &font_ui12);
    lv_obj_set_style_text_align(cell.meta, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_pos(cell.meta, 2, 68);
  }
  // La zone touchable déborde largement du point : un doigt ne vise pas douze pixels.
  for (int i = 0; i < MAX_PAGES; i++) {
    dotAreas[i] = box(screen, 0, 464, 44, 16, 0x0d1017);
    lv_obj_add_flag(dotAreas[i], LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_ext_click_area(dotAreas[i], 8);
    lv_obj_add_event_cb(dotAreas[i], onDot, LV_EVENT_SHORT_CLICKED, (void *)(intptr_t)i);
    dots[i] = box(dotAreas[i], 0, 0, 12, 8, 0x3a4150);
    lv_obj_set_style_radius(dots[i], 4, 0);
    visible(dotAreas[i], false);
  }
  emptyLabel = text(screen, &font_mono15, 0x8b93a1, 0, "En attente du Mac");
  lv_obj_center(emptyLabel);

  buildTavern(screen);

  panel = box(screen, 0, 0, 480, 480, 0x0b0c0f);
  lv_obj_add_flag(panel, LV_OBJ_FLAG_CLICKABLE);
  makeFace(detailFace, panel, 10, 6, 96);
  badge = text(panel, &font_mono11, 0x8b93a1, 0);
  lv_obj_set_style_text_letter_space(badge, 1, 0);
  lv_obj_set_style_border_width(badge, 1, 0);
  lv_obj_set_style_pad_hor(badge, 8, 0);
  lv_obj_set_style_pad_ver(badge, 3, 0);
  lv_obj_set_pos(badge, 118, 8);
  levelText = text(panel, &font_mono11, 0xf4f6fb, 140);
  lv_obj_set_style_text_align(levelText, LV_TEXT_ALIGN_RIGHT, 0);
  lv_obj_set_pos(levelText, 328, 12);
  levelBar = lv_bar_create(panel);
  lv_obj_set_size(levelBar, 92, 4);
  lv_obj_set_pos(levelBar, 376, 31);
  lv_obj_set_style_radius(levelBar, 0, 0);
  lv_obj_set_style_radius(levelBar, 0, LV_PART_INDICATOR);
  lv_obj_set_style_bg_color(levelBar, lv_color_hex(0x2a2d35), 0);
  lv_obj_set_style_bg_opa(levelBar, LV_OPA_COVER, 0);
  lv_obj_set_style_bg_color(levelBar, lv_color_hex(0xf0953c), LV_PART_INDICATOR);
  title = text(panel, &font_serif26, 0xf4f6fb, 350);
  oneLine(title, &font_serif26);
  lv_obj_set_pos(title, 118, 36);
  projectDot = box(panel, 119, 78, 8, 8, 0x555b66);
  lv_obj_set_style_radius(projectDot, LV_RADIUS_CIRCLE, 0);
  project = text(panel, &font_mono13, 0x8b93a1, 320);
  oneLine(project, &font_mono13);
  lv_obj_set_pos(project, 133, 73);

  body = box(panel, 0, 108, 480, 308, 0x0b0c0f);
  lv_obj_add_flag(body, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
  lv_obj_set_scroll_dir(body, LV_DIR_VER);
  lv_obj_set_flex_flow(body, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_style_pad_hor(body, 16, 0);
  lv_obj_set_style_pad_ver(body, 4, 0);
  lv_obj_set_style_pad_row(body, 6, 0);

  box(panel, 0, 416, 480, 1, 0x2a2d35);
  lv_obj_t *back = button(panel, "‹", 0x0b0c0f, 0x454954, 0xe6e8ec, 60, 48, onBack);
  lv_obj_set_pos(back, 12, 424);
  lv_obj_set_style_text_font(lv_obj_get_child(back, 0), &font_mono24, 0);
  stopButton = button(panel, "ARRÊTER", 0xe8e6df, 0xe8e6df, 0x0b0c0f, 230, 48, onStop);
  lv_obj_set_pos(stopButton, 82, 424);
  killButton = button(panel, "ARRÊT FORCÉ", 0x4a1d1f, 0xe5484d, 0xff8b8e, 146, 48, onKill);
  lv_obj_set_pos(killButton, 322, 424);
  visible(panel, false);

  confirmBox = box(screen, 0, 0, 480, 480, 0x0b0c0f);
  lv_obj_add_flag(confirmBox, LV_OBJ_FLAG_CLICKABLE);
  confirmText = text(confirmBox, &font_mono15, 0xf4f6fb, 420);
  lv_obj_set_style_text_align(confirmText, LV_TEXT_ALIGN_CENTER, 0);
  lv_obj_align(confirmText, LV_ALIGN_CENTER, 0, -70);
  lv_obj_t *cancel = button(confirmBox, "ANNULER", 0x252b37, 0x353c4b, 0xe6e8ec, 180, 56, onCancel);
  lv_obj_set_pos(cancel, 40, 340);
  lv_obj_t *confirm = button(confirmBox, "COUPER", 0x4a1d1f, 0xe5484d, 0xff8b8e, 180, 56, onConfirm);
  lv_obj_set_pos(confirm, 260, 340);
  visible(confirmBox, false);
  draw();
}
