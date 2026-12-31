// Découpage de la trame envoyée par le desk (voir src/board.js). Sans Arduino, pour être testable sur le Mac.
#pragma once
#include <stdlib.h>
#include <string.h>
#include <string>

#define MAX_AGENTS 16

struct Agent {
  char status[12];
  int level;
  char stage[12];
  char key[9];
  char name[25];
  char tool[8];  // vide pour Claude
};

#define TEAM_SHOWN 4
struct Member {
  char stage[12];
  bool done;
  char type[17];
};
struct Team {
  char key[9];
  int total;
  int count;
  Member members[TEAM_SHOWN];
};

struct Request {
  char ref[20];
  char key[9];  // agent concerné
  char kind[12];
  bool readable;
  char title[25];
  char body[201];
  std::string choices;  // lignes « Q » et « O » d'une question
};

struct Board {
  Agent agents[MAX_AGENTS];
  Request requests[MAX_AGENTS];
  int count;
  int requestCount;
  bool open;  // la dernière demande a été gardée : ses choix peuvent la suivre
  Team teams[MAX_AGENTS];
  int teamCount;
  std::string tools;  // « clé:outil » des agents qui ne sont pas Claude, séparés par des tabulations
};

static inline void copyField(char *to, size_t size, const char *from, size_t length) {
  if (length >= size) length = size - 1;
  memcpy(to, from, length);
  to[length] = 0;
}

// Découpe « from » au prochain séparateur et avance ; faux s'il n'y en a pas.
static inline bool cut(const char *&from, const char *end, char separator, char *to, size_t size) {
  const char *stop = (const char *)memchr(from, separator, end - from);
  if (!stop) return false;
  copyField(to, size, from, stop - from);
  from = stop + 1;
  return true;
}

static inline void parseRequest(const char *from, Board &next) {
  next.open = false;
  if (next.requestCount >= MAX_AGENTS) return;
  Request &request = next.requests[next.requestCount];
  const char *end = from + strlen(from);
  char readable[2], body[202];
  if (!cut(from, end, '\t', request.ref, sizeof request.ref) || !cut(from, end, '\t', request.key, sizeof request.key)
      || !cut(from, end, '\t', request.kind, sizeof request.kind) || !cut(from, end, '\t', readable, sizeof readable)
      || !cut(from, end, '\t', request.title, sizeof request.title)) return;
  copyField(body, sizeof body, from, end - from);
  // Un texte plus long que prévu serait coupé à l'affichage : il ne doit pas pouvoir être autorisé.
  request.readable = readable[0] == '1' && (size_t)(end - from) < sizeof request.body;
  copyField(request.body, sizeof request.body, body, strlen(body));
  for (char *c = request.body; *c; c++)
    if (*c == '\x1f') *c = '\n';
  request.choices.clear();
  next.open = true;
  next.requestCount++;
}

static inline void parseAgents(const char *line, Board &next) {
  const char *field = strchr(line, '\t');
  while (field && next.count < MAX_AGENTS) {
    field++;
    const char *end = strchr(field, '\t');
    const char *stop = end ? end : field + strlen(field);
    const char *from = field;
    Agent &agent = next.agents[next.count];
    char level[8];
    // Le nom est en dernier : il peut lui-même contenir « : ».
    if (cut(from, stop, ':', agent.status, sizeof agent.status) && cut(from, stop, ':', level, sizeof level)
        && cut(from, stop, ':', agent.stage, sizeof agent.stage) && cut(from, stop, ':', agent.key, sizeof agent.key)) {
      agent.level = atoi(level);
      copyField(agent.name, sizeof agent.name, from, stop - from);
      agent.tool[0] = 0;
      const std::string mark = std::string("\t") + agent.key + ":";
      const size_t at = next.tools.find(mark);
      if (at != std::string::npos) {
        const size_t begin = at + mark.size(), until = next.tools.find('\t', begin);
        const size_t size = (until == std::string::npos ? next.tools.size() : until) - begin;
        copyField(agent.tool, sizeof agent.tool, next.tools.c_str() + begin, size);
      }
      next.count++;
    }
    field = end;
  }
}

static inline void parseTeam(const char *from, Board &next) {
  if (next.teamCount >= MAX_AGENTS) return;
  Team &team = next.teams[next.teamCount];
  const char *end = from + strlen(from);
  char total[6];
  if (!cut(from, end, '\t', team.key, sizeof team.key) || !cut(from, end, '\t', total, sizeof total)) return;
  team.total = atoi(total);
  team.count = 0;
  while (from < end && team.count < TEAM_SHOWN) {
    const char *stop = (const char *)memchr(from, '\t', end - from);
    if (!stop) stop = end;
    Member &member = team.members[team.count];
    const char *field = from;
    char done[2];
    if (cut(field, stop, ':', member.stage, sizeof member.stage) && cut(field, stop, ':', done, sizeof done)) {
      member.done = done[0] == '1';
      copyField(member.type, sizeof member.type, field, stop - field);
      team.count++;
    }
    from = stop + 1;
  }
  next.teamCount++;
}

static inline const Team *teamFor(const Board &board, const char *key) {
  for (int i = 0; i < board.teamCount; i++)
    if (strcmp(board.teams[i].key, key) == 0) return &board.teams[i];
  return NULL;
}

// Ajoute une ligne à la trame en cours. Vrai quand la ligne « AD1 » la termine : « next » est alors complet.
static inline bool parseLine(const char *line, Board &next) {
  if (strncmp(line, "RQ\t", 3) == 0) {
    parseRequest(line + 3, next);
    return false;
  }
  if (strncmp(line, "TL\t", 3) == 0) {
    next.tools = line + 2;
    return false;
  }
  if (strncmp(line, "SA\t", 3) == 0) {
    parseTeam(line + 3, next);
    return false;
  }
  if (strncmp(line, "Q\t", 2) == 0 || strncmp(line, "O\t", 2) == 0) {
    if (next.open) {
      std::string &choices = next.requests[next.requestCount - 1].choices;
      if (choices.size() < 2400) choices.append(line).append("\n");
    }
    return false;
  }
  if (strncmp(line, "AD1", 3) != 0 || (line[3] != '\t' && line[3] != 0)) return false;
  next.count = 0;
  parseAgents(line, next);
  return true;
}

static inline const Request *requestFor(const Board &board, const char *key) {
  for (int i = 0; i < board.requestCount; i++)
    if (strcmp(board.requests[i].key, key) == 0) return &board.requests[i];
  return NULL;
}
