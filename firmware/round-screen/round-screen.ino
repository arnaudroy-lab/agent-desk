// Agent Desk sur l'écran rond Waveshare ESP32-S3-Touch-LCD-1.46 : un agent à la fois, avec sa demande en cours.
#include "Display_SPD2010.h"
#include "LVGL_Driver.h"
#include "PWR_Key.h"
#include "heroes.h"
#include "protocol.h"
#include <string>
#include <vector>

struct Status {
  const char *key;
  const char *label;
  uint32_t color;
  bool needsYou;
};

// Mêmes états et mêmes couleurs que le desk (public/sprite.js).
static const Status STATUSES[] = {
  { "working", "Travaille", 0x3fbf6f, false },
  { "permission", "Autorisation", 0xf2912b, true },
  { "question", "Question", 0x4c8dff, true },
  { "waiting", "Attend dans Claude", 0xe5c32c, true },
  { "reply", "Attend ta reponse", 0xe5c32c, true },
  { "idle", "Au repos", 0x8b93a1, false },
  { "stopping", "Arret demande", 0xe5484d, false },
  { "ended", "Termine", 0x555b66, false },
};

// Temps de lecture avant qu'un bouton agisse : ce qui vient d'apparaître n'a pas pu être lu.
#define ARM_MS 800
// Autoriser et Arrêter demandent un appui maintenu : un doigt qui frôle l'écran ne suffit pas.
#define HOLD_MS 900
// Hauteur disponible pour une commande entre le titre et les boutons, sans toucher l'anneau.
#define BODY_HEIGHT 136
// Après un glissement, on ne change pas l'agent sous tes yeux pour un autre qui travaille.
#define BROWSE_MS 20000

static Board board, incoming;
static int shown = 0;
static char waitingFor[9] = "";  // dernier agent mis en avant, pour ne pas reprendre la main sans cesse
static char visibleRef[30] = "";  // ce qui est à l'écran : agent et demande
static char answered[20] = "";
static unsigned long visibleSince = 0;
static unsigned long lastFrame = 0;
static unsigned long swipedAt = 0;

static lv_obj_t *ring, *hero, *stateLabel, *nameLabel, *infoLabel;
static lv_obj_t *teamBox;
static char teamKey[9] = "";  // agent dont l'équipe est à l'écran
static std::string teamShown;
static lv_obj_t *titleLabel, *bodyLabel, *allowButton, *denyButton, *endButton, *choiceList;

struct Choice { std::string label, description; };
struct Question {
  bool multiple;
  std::string text;
  std::vector<Choice> choices;
};
static std::vector<Question> questions;  // la question à l'écran, découpée
static std::vector<unsigned> picks;      // un masque de choix par question
static int step = 0;                     // une question à la fois : l'écran est petit
static char choiceRef[20] = "";
static std::string listShown;            // pour ne reconstruire la liste que si elle change

static const Status &statusOf(const char *key) {
  for (const Status &status : STATUSES)
    if (strcmp(status.key, key) == 0) return status;
  return STATUSES[5];  // état inconnu : au repos
}

static void visible(lv_obj_t *node, bool on) {
  if (on) lv_obj_clear_flag(node, LV_OBJ_FLAG_HIDDEN);
  else lv_obj_add_flag(node, LV_OBJ_FLAG_HIDDEN);
}

static const Request *currentRequest() {
  return shown < board.count ? requestFor(board, board.agents[shown].key) : NULL;
}

static bool connected() {
  // Sans trame depuis 6 s, le desk est arrêté : mieux vaut le dire qu'afficher un état périmé.
  return lastFrame && millis() - lastFrame < 6000;
}

static void draw();
static void redraw(void *) { draw(); }
// Après la levée du doigt : on ne détruit pas un bouton pendant son propre événement.
static void redrawLater() {
  lv_indev_t *indev = lv_indev_get_act();
  if (indev) lv_indev_wait_release(indev);
  lv_async_call(redraw, NULL);
}
static bool deliberate();

static void readQuestions(const std::string &lines) {
  questions.clear();
  size_t from = 0, end;
  while ((end = lines.find('\n', from)) != std::string::npos) {
    const std::string line = lines.substr(from, end - from);
    from = end + 1;
    const size_t tab = line.find('\t', 2);
    if (tab == std::string::npos) continue;
    const std::string first = line.substr(2, tab - 2), second = line.substr(tab + 1);
    if (line[0] == 'Q') questions.push_back({ first == "1", second, {} });
    else if (!questions.empty() && questions.back().choices.size() < 4) questions.back().choices.push_back({ first, second });
  }
  if (questions.size() > 4) questions.resize(4);
}

static void onChoice(lv_event_t *event) {
  const int index = (int)(intptr_t)lv_event_get_user_data(event);
  if (!deliberate() || step >= (int)picks.size()) return;
  picks[step] = questions[step].multiple ? picks[step] ^ (1u << index) : (1u << index);
  redrawLater();
}

static void onBackQuestion(lv_event_t *) {
  if (!deliberate() || !step) return;
  step--;
  visibleSince = millis();
  redrawLater();
}

static void onNextQuestion(lv_event_t *) {
  if (!deliberate() || step >= (int)picks.size() || !picks[step]) return;
  if (step + 1 < (int)questions.size()) {
    step++;
    visibleSince = millis();  // une autre question : le temps de la lire
  } else {
    std::string answer = std::string("ANS\t") + choiceRef;
    for (unsigned mask : picks) {
      std::string list;
      for (int i = 0; i < 4; i++)
        if (mask & (1u << i)) list += (list.empty() ? "" : ",") + std::to_string(i);
      answer += "\t" + list;
    }
    Serial.printf("%s\n", answer.c_str());
    strcpy(answered, choiceRef);
  }
  redrawLater();
}

static lv_obj_t *listText(lv_obj_t *parent, const lv_font_t *font, uint32_t color, lv_coord_t width, const std::string &value) {
  lv_obj_t *node = lv_label_create(parent);
  lv_obj_set_style_text_font(node, font, 0);
  lv_obj_set_style_text_color(node, lv_color_hex(color), 0);
  lv_obj_set_width(node, width);
  lv_label_set_long_mode(node, LV_LABEL_LONG_WRAP);
  lv_label_set_text(node, value.c_str());
  return node;
}

static lv_obj_t *listButton(const char *caption, uint32_t color, lv_event_cb_t action) {
  lv_obj_t *node = lv_btn_create(choiceList);
  lv_obj_set_size(node, 200, 48);
  lv_obj_set_style_radius(node, 24, 0);
  lv_obj_set_style_bg_color(node, lv_color_hex(color), 0);
  lv_obj_add_event_cb(node, action, LV_EVENT_SHORT_CLICKED, NULL);
  lv_obj_t *label = lv_label_create(node);
  lv_obj_set_style_text_font(label, &lv_font_montserrat_16, 0);
  lv_label_set_text(label, caption);
  lv_obj_center(label);
  return node;
}

// Cases carrées quand plusieurs réponses sont possibles, ronds quand une seule compte.
static void buildChoices() {
  const Question &question = questions[step];
  lv_obj_clean(choiceList);
  char hint[48];
  snprintf(hint, sizeof hint, "%d/%d - %s", step + 1, (int)questions.size(), question.multiple ? "Plusieurs choix" : "Un seul choix");
  listText(choiceList, &lv_font_montserrat_14, 0x4c8dff, 252, hint);
  listText(choiceList, &lv_font_montserrat_16, 0xf4f6fb, 252, question.text);
  for (size_t i = 0; i < question.choices.size(); i++) {
    const bool chosen = picks[step] & (1u << i);
    lv_obj_t *row = lv_obj_create(choiceList);
    lv_obj_set_size(row, 260, LV_SIZE_CONTENT);
    lv_obj_set_style_radius(row, 14, 0);
    lv_obj_set_style_pad_all(row, 10, 0);
    lv_obj_set_style_bg_color(row, lv_color_hex(chosen ? 0x16294a : 0x171b24), 0);
    lv_obj_set_style_border_color(row, lv_color_hex(chosen ? 0x4c8dff : 0x2a2f3a), 0);
    lv_obj_set_style_border_width(row, 2, 0);
    lv_obj_clear_flag(row, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_add_event_cb(row, onChoice, LV_EVENT_SHORT_CLICKED, (void *)(intptr_t)i);
    lv_obj_t *mark = lv_obj_create(row);
    lv_obj_set_size(mark, 22, 22);
    lv_obj_set_pos(mark, 0, 0);
    lv_obj_set_style_pad_all(mark, 0, 0);
    lv_obj_set_style_radius(mark, question.multiple ? 4 : LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_border_width(mark, 2, 0);
    lv_obj_set_style_border_color(mark, lv_color_hex(chosen ? 0x4c8dff : 0x8b93a1), 0);
    lv_obj_set_style_bg_color(mark, lv_color_hex(chosen ? 0x4c8dff : 0x0e1017), 0);
    // La case ne doit pas voler le toucher de la ligne.
    lv_obj_clear_flag(mark, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
    if (chosen) {
      lv_obj_t *tick = lv_label_create(mark);
      lv_obj_set_style_text_font(tick, &lv_font_montserrat_14, 0);
      lv_label_set_text(tick, LV_SYMBOL_OK);
      lv_obj_center(tick);
    }
    lv_obj_set_pos(listText(row, &lv_font_montserrat_16, 0xf4f6fb, 200, question.choices[i].label), 32, 1);
    if (!question.choices[i].description.empty()) {
      lv_obj_update_layout(row);
      const lv_coord_t under = lv_obj_get_height(lv_obj_get_child(row, -1)) + 4;
      lv_obj_set_pos(listText(row, &lv_font_montserrat_14, 0x8b93a1, 200, question.choices[i].description), 32, under);
    }
  }
  lv_obj_t *next = listButton(step + 1 < (int)questions.size() ? "Suivant" : "Envoyer", 0x1f7a45, onNextQuestion);
  if (!picks[step]) lv_obj_add_state(next, LV_STATE_DISABLED);
  if (step) listButton("Precedente", 0x2a2f3a, onBackQuestion);
}

// L'équipe : un robot par sous-agent, en deux colonnes. Les finis sont atténués.
static void buildTeam(const Team &team, const char *name) {
  lv_obj_clean(teamBox);
  const auto caption = [&](const lv_font_t *font, uint32_t color, lv_coord_t width, lv_coord_t x, lv_coord_t y, const char *value) {
    lv_obj_t *node = lv_label_create(teamBox);
    lv_obj_set_style_text_font(node, font, 0);
    lv_obj_set_style_text_color(node, lv_color_hex(color), 0);
    lv_obj_set_style_text_align(node, LV_TEXT_ALIGN_CENTER, 0);
    lv_obj_set_size(node, width, lv_font_get_line_height(font));
    lv_label_set_long_mode(node, LV_LABEL_LONG_DOT);
    lv_label_set_text(node, value);
    lv_obj_align(node, LV_ALIGN_CENTER, x, y);
  };
  caption(&lv_font_montserrat_20, 0xf0953c, 240, 0, -150, name);
  for (int i = 0; i < team.count; i++) {
    const Member &member = team.members[i];
    // Un membre seul, ou le troisième sans quatrième, se place au milieu.
    const bool alone = team.count == 1 || (team.count == 3 && i == 2);
    const lv_coord_t x = alone ? 0 : (i % 2 ? 78 : -78);
    const lv_coord_t y = team.count <= 2 ? -20 : (i < 2 ? -78 : 46);
    lv_obj_t *image = lv_img_create(teamBox);
    lv_img_set_src(image, robotFor(member.stage));
    lv_obj_align(image, LV_ALIGN_CENTER, x, y);
    if (member.done) lv_obj_set_style_img_opa(image, LV_OPA_40, 0);
    caption(&lv_font_montserrat_14, member.done ? 0x8b93a1 : 0xf4f6fb, 140, x, y + 50, member.type);
  }
  char total[32];
  if (team.total > team.count) snprintf(total, sizeof total, "+%d autres", team.total - team.count);
  else snprintf(total, sizeof total, "Glisse vers le bas");
  caption(&lv_font_montserrat_14, 0x8b93a1, 180, 0, 156, total);
}

static void draw() {
  if (shown >= board.count) shown = 0;
  const bool live = connected() && board.count;
  const Request *request = live ? currentRequest() : NULL;

  // Tout changement de ce qui est montré relance le temps de lecture.
  char ref[30];
  snprintf(ref, sizeof ref, "%s/%s", live ? board.agents[shown].key : "", request ? request->ref : "");
  if (strcmp(ref, visibleRef) != 0) {
    strcpy(visibleRef, ref);
    visibleSince = millis();
  }

  // Une demande à traiter ferme l'équipe : elle ne doit jamais rester cachée dessous.
  const Team *team = live && !request && strcmp(teamKey, board.agents[shown].key) == 0 ? teamFor(board, teamKey) : NULL;
  if (!team) teamKey[0] = 0;
  visible(teamBox, team != NULL);
  if (team) {
    std::string now = std::string(team->key) + std::to_string(team->total);
    for (int i = 0; i < team->count; i++) now += std::string(team->members[i].stage) + (team->members[i].done ? "1" : "0") + team->members[i].type;
    if (now != teamShown) {
      teamShown = now;
      buildTeam(*team, board.agents[shown].name);
    }
  }

  const bool permission = request && strcmp(request->kind, "permission") == 0;
  const bool question = request && strcmp(request->kind, "question") == 0;
  const bool reply = request && strcmp(request->kind, "reply") == 0;
  const bool asking = permission || question;
  const bool pending = request && strcmp(answered, request->ref) != 0;

  const bool choosing = live && question && pending && request->readable && !request->choices.empty();
  if (choosing) {
    if (strcmp(choiceRef, request->ref) != 0) {
      // Une nouvelle question : rien n'est coché d'avance.
      strcpy(choiceRef, request->ref);
      readQuestions(request->choices);
      picks.assign(questions.size(), 0);
      step = 0;
      listShown.clear();
    }
  }
  visible(choiceList, choosing && !questions.empty());
  if (choosing && !questions.empty()) {
    const std::string now = std::string(choiceRef) + "/" + std::to_string(step) + "/" + std::to_string(picks[step]);
    if (now != listShown) {
      const bool sameQuestion = listShown.rfind(std::string(choiceRef) + "/" + std::to_string(step) + "/", 0) == 0;
      const lv_coord_t scroll = sameQuestion ? lv_obj_get_scroll_y(choiceList) : 0;
      listShown = now;
      buildChoices();
      lv_obj_update_layout(choiceList);
      lv_obj_scroll_to_y(choiceList, scroll, LV_ANIM_OFF);
    }
  }

  visible(hero, live && !asking && !team);
  visible(stateLabel, !asking && !team);
  visible(nameLabel, !team);
  visible(infoLabel, !asking && !reply && !team);
  visible(titleLabel, asking && !choosing);
  visible(bodyLabel, asking && !choosing);
  visible(endButton, reply && pending);

  if (!live) {
    visible(allowButton, false);
    visible(denyButton, false);
    lv_obj_set_style_border_color(ring, lv_color_hex(0x2a2f3a), 0);
    lv_label_set_text(stateLabel, "AGENT DESK");
    lv_obj_set_style_text_color(stateLabel, lv_color_hex(0xf0953c), 0);
    lv_label_set_text(nameLabel, connected() ? "Aucun agent" : "En attente du Mac");
    lv_obj_align(nameLabel, LV_ALIGN_CENTER, 0, 80);
    lv_label_set_text(infoLabel, "");
    return;
  }

  const Agent &agent = board.agents[shown];
  const Status &status = statusOf(agent.status);
  lv_img_set_src(hero, heroFor(agent.tool, agent.stage));
  lv_obj_set_style_border_color(ring, lv_color_hex(status.color), 0);
  lv_label_set_text(stateLabel, status.label);
  lv_obj_set_style_text_color(stateLabel, lv_color_hex(status.color), 0);
  lv_label_set_text(nameLabel, agent.name);
  lv_obj_set_width(nameLabel, choosing ? 200 : asking ? 240 : 270);
  lv_obj_align(nameLabel, LV_ALIGN_CENTER, 0, asking ? -132 : 80);
  const Team *members = teamFor(board, agent.key);
  if (members)
    lv_label_set_text_fmt(infoLabel, "Niv. %d  -  %d/%d\nGlisse : equipe (%d)", agent.level, shown + 1, board.count, members->total);
  else if (strcmp(agent.status, "working") == 0)
    lv_label_set_text_fmt(infoLabel, "Niv. %d  -  %d/%d\nAppui long : arreter", agent.level, shown + 1, board.count);
  else
    lv_label_set_text_fmt(infoLabel, "Niv. %d  -  %d/%d", agent.level, shown + 1, board.count);

  bool fits = false;
  if (asking && !choosing) {
    lv_label_set_text(titleLabel, question ? "Question" : request->title);
    lv_obj_set_style_text_color(titleLabel, lv_color_hex(status.color), 0);
    if (!pending) lv_label_set_text(bodyLabel, "Envoye...");
    else lv_label_set_text(bodyLabel, permission && request->readable ? request->body : "Voir sur le Mac");
    // Deuxième vérification, sur la carte : un texte qui déborde de sa zone ne s'autorise pas.
    lv_obj_update_layout(bodyLabel);
    fits = lv_obj_get_height(bodyLabel) <= BODY_HEIGHT;
    if (!fits) lv_label_set_text(bodyLabel, "Voir sur le Mac");
  }
  visible(denyButton, permission && pending);
  visible(allowButton, permission && pending && request->readable && fits);
}

static int indexOf(const Board &where, const char *key) {
  for (int i = 0; i < where.count; i++)
    if (strcmp(where.agents[i].key, key) == 0) return i;
  return -1;
}

// Remplace l'état affiché sans changer d'agent sous le doigt, puis met en avant ce qui le mérite.
static void apply(const Board &next) {
  static Board previous;
  previous = board;
  char current[9] = "";
  if (shown < board.count) strcpy(current, board.agents[shown].key);
  board = next;
  // Le desk réordonne la liste : on suit l'agent, pas sa position.
  const int same = indexOf(board, current);
  if (same >= 0) shown = same;

  // 1. Un agent qui a besoin de toi passe devant, une fois ; ensuite tu navigues librement.
  for (int i = 0; i < board.count; i++) {
    if (!statusOf(board.agents[i].status).needsYou) continue;
    if (strcmp(waitingFor, board.agents[i].key) != 0) {
      strcpy(waitingFor, board.agents[i].key);
      shown = i;
    }
    return;
  }
  waitingFor[0] = 0;

  // 2. Sinon, un agent qui vient de se mettre au travail.
  if (swipedAt && millis() - swipedAt < BROWSE_MS) return;
  for (int i = 0; i < board.count; i++) {
    if (strcmp(board.agents[i].status, "working") != 0) continue;
    const int before = indexOf(previous, board.agents[i].key);
    if (before < 0 || strcmp(previous.agents[before].status, "working") != 0) {
      shown = i;
      return;
    }
  }
}

// Un appui ne compte que s'il n'est pas un glissement et si l'écran a eu le temps d'être lu.
static bool deliberate() {
  return lv_indev_get_gesture_dir(lv_indev_get_act()) == LV_DIR_NONE && millis() - visibleSince >= ARM_MS && connected();
}

static void answer(const char *verb) {
  const Request *request = currentRequest();
  if (!request || !deliberate()) return;
  Serial.printf("%s\t%s\n", verb, request->ref);
  strcpy(answered, request->ref);
  draw();
}

static void onAllow(lv_event_t *) { answer("OK"); }
static void onDeny(lv_event_t *) { answer("NO"); }
static void onEnd(lv_event_t *) { answer("END"); }

static void onHoldScreen(lv_event_t *) {
  if (!board.count || teamKey[0] || currentRequest() || !deliberate()) return;
  if (strcmp(board.agents[shown].status, "working") != 0) return;
  Serial.printf("STOP\t%s\n", board.agents[shown].key);
  lv_label_set_text(infoLabel, "Arret demande...");
}

// Vers la gauche : agent suivant ; vers la droite : le précédent. Un simple toucher ne fait rien.
static void onSwipe(lv_event_t *) {
  const lv_dir_t direction = lv_indev_get_gesture_dir(lv_indev_get_act());
  // Vers le haut : l'équipe de l'agent affiché ; vers le bas : retour.
  if (board.count && (direction == LV_DIR_TOP || direction == LV_DIR_BOTTOM)) {
    lv_indev_wait_release(lv_indev_get_act());
    if (direction == LV_DIR_TOP && !currentRequest() && teamFor(board, board.agents[shown].key)) strcpy(teamKey, board.agents[shown].key);
    else teamKey[0] = 0;
    swipedAt = millis();
    draw();
    return;
  }
  if (!board.count || (direction != LV_DIR_LEFT && direction != LV_DIR_RIGHT)) return;
  // Un seul agent par geste : ce qui apparaît sous le doigt (liste, boutons) ne doit pas le recompter.
  lv_indev_wait_release(lv_indev_get_act());
  shown = (shown + (direction == LV_DIR_LEFT ? 1 : board.count - 1)) % board.count;
  swipedAt = millis();
  draw();
}

static void readSerial() {
  static char line[600];
  static size_t length = 0;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c != '\n') {
      if (length < sizeof line - 1) line[length++] = c;
      continue;
    }
    line[length] = 0;
    length = 0;
    if (!parseLine(line, incoming)) continue;
    apply(incoming);
    incoming.requestCount = 0;
    incoming.open = false;
    incoming.teamCount = 0;
    incoming.tools.clear();
    lastFrame = millis();
    draw();
  }
}

static lv_obj_t *label(const lv_font_t *font, lv_coord_t y, lv_coord_t width, uint32_t color) {
  lv_obj_t *node = lv_label_create(lv_scr_act());
  lv_obj_set_style_text_font(node, font, 0);
  lv_obj_set_style_text_color(node, lv_color_hex(color), 0);
  lv_obj_set_style_text_align(node, LV_TEXT_ALIGN_CENTER, 0);
  lv_obj_set_width(node, width);
  lv_label_set_long_mode(node, LV_LABEL_LONG_DOT);
  lv_obj_align(node, LV_ALIGN_CENTER, 0, y);
  return node;
}

static lv_obj_t *button(const char *text, uint32_t color, lv_coord_t x, lv_coord_t y, lv_coord_t width, lv_event_cb_t action, lv_event_code_t event) {
  lv_obj_t *node = lv_btn_create(lv_scr_act());
  lv_obj_set_size(node, width, 52);
  lv_obj_align(node, LV_ALIGN_CENTER, x, y);
  lv_obj_set_style_radius(node, 28, 0);
  lv_obj_set_style_bg_color(node, lv_color_hex(color), 0);
  lv_obj_add_event_cb(node, action, event, NULL);
  lv_obj_t *caption = lv_label_create(node);
  lv_obj_set_style_text_font(caption, &lv_font_montserrat_16, 0);
  lv_label_set_text(caption, text);
  lv_obj_center(caption);
  return node;
}

static void build() {
  lv_obj_t *screen = lv_scr_act();
  lv_obj_clean(screen);  // le pilote y a posé un texte d'exemple
  lv_obj_set_style_bg_color(screen, lv_color_hex(0x0e1017), 0);
  lv_obj_add_flag(screen, LV_OBJ_FLAG_CLICKABLE);
  // Un écran qui défile avalerait le glissement avant qu'il devienne un geste.
  lv_obj_clear_flag(screen, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_event_cb(screen, onSwipe, LV_EVENT_GESTURE, NULL);
  lv_obj_add_event_cb(screen, onHoldScreen, LV_EVENT_LONG_PRESSED, NULL);

  ring = lv_obj_create(screen);
  lv_obj_set_size(ring, 412, 412);
  lv_obj_center(ring);
  lv_obj_set_style_radius(ring, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_bg_opa(ring, LV_OPA_TRANSP, 0);
  lv_obj_set_style_border_width(ring, 14, 0);
  // L'anneau ne doit pas avaler les touches destinées à l'écran.
  lv_obj_clear_flag(ring, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);

  hero = lv_img_create(screen);
  lv_obj_align(hero, LV_ALIGN_CENTER, 0, -66);
  stateLabel = label(&lv_font_montserrat_24, 44, 290, 0xf4f6fb);
  lv_obj_set_height(stateLabel, 30);
  nameLabel = label(&lv_font_montserrat_20, 80, 270, 0xf4f6fb);
  lv_obj_set_height(nameLabel, 26);
  infoLabel = label(&lv_font_montserrat_16, 124, 220, 0x8b93a1);
  // Deux lignes : sans hauteur fixée, la seconde était remplacée par des points de suspension.
  lv_obj_set_height(infoLabel, 40);

  titleLabel = label(&lv_font_montserrat_20, -100, 270, 0xf4f6fb);
  lv_obj_set_height(titleLabel, 26);
  // La commande garde sa hauteur réelle : c'est elle qu'on mesure avant de proposer « Autoriser ».
  bodyLabel = label(&lv_font_montserrat_16, -12, 280, 0xf4f6fb);
  lv_label_set_long_mode(bodyLabel, LV_LABEL_LONG_WRAP);
  denyButton = button("Refuser", 0x8f2d31, -70, 92, 128, onDeny, LV_EVENT_CLICKED);
  allowButton = button("Maintenir : OK", 0x1f7a45, 70, 92, 128, onAllow, LV_EVENT_LONG_PRESSED);
  endButton = button("Arreter maintenant", 0x2a2f3a, 0, 128, 200, onEnd, LV_EVENT_CLICKED);

  teamBox = lv_obj_create(screen);
  lv_obj_remove_style_all(teamBox);
  lv_obj_set_size(teamBox, 384, 384);
  lv_obj_center(teamBox);
  // Décor seulement : le glissement doit atteindre l'écran.
  lv_obj_clear_flag(teamBox, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_add_flag(teamBox, LV_OBJ_FLAG_HIDDEN);

  choiceList = lv_obj_create(screen);
  lv_obj_remove_style_all(choiceList);
  lv_obj_set_size(choiceList, 264, 232);
  lv_obj_align(choiceList, LV_ALIGN_CENTER, 0, 6);
  lv_obj_set_flex_flow(choiceList, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_flex_align(choiceList, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_row(choiceList, 8, 0);
  lv_obj_set_scroll_dir(choiceList, LV_DIR_VER);
  lv_obj_add_flag(choiceList, LV_OBJ_FLAG_HIDDEN);
}

void setup() {
  // La trame la plus longue (16 agents) tient largement.
  Serial.setRxBufferSize(8192);
  Serial.begin(115200);
  // Mac éteint ou desk arrêté : une réponse ne doit pas bloquer l'écran.
  Serial.setTxTimeoutMs(10);
  PWR_Init();
  I2C_Init();
  TCA9554PWR_Init(0x00);
  Backlight_Init();
  Set_Backlight(60);
  LCD_Init();
  Lvgl_Init();
  // Le réglage d'origine (0,4 s) est trop court pour un appui qui doit être voulu.
  lv_indev_get_next(NULL)->driver->long_press_time = HOLD_MS;
  build();
  draw();
}

void loop() {
  readSerial();
  PWR_Loop();
  // Repasse par draw() pour signaler un desk qui ne répond plus.
  static unsigned long checked = 0;
  if (millis() - checked > 1000) {
    checked = millis();
    draw();
  }
  Lvgl_Loop();
  delay(5);
}
