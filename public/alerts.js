// Ce qui mérite de déranger : une demande à laquelle toi seul peux répondre, ou un agent devenu muet.
import { t } from './i18n/index.js';
import { bubbleText } from './grid.js';
import { visible } from './text.js';

export function createAlertWatch() {
  let known = new Set();
  return (agents) => {
    const current = new Map();
    for (const agent of agents) {
      // Une fin de tour retenue n'est pas une urgence : elle sonnerait à chaque message.
      const request = agent.requests.find((r) => r.kind !== 'reply');
      if (request) current.set(request.id, agent);
      else if (agent.status === 'waiting') current.set(`${agent.id}:waiting`, agent);
      else if (agent.stuck) current.set(`${agent.id}:stuck`, agent);
    }
    const fresh = [...current].filter(([key]) => !known.has(key));
    known = new Set(current.keys());
    return fresh.map(([key, agent]) => {
      // Les demandes sont numérotées : la clé n'est pas toujours un texte.
      const silent = String(key).endsWith(':stuck');
      return {
        id: agent.id,
        title: visible(silent ? t('alert.silent', agent.name) : t('alert.need', agent.name)),
        text: visible(silent ? t('alert.nothing', agent.activity) : bubbleText(agent)).slice(0, 160),
      };
    });
  };
}
