import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const defaultRun = promisify(execFile);

// null (et non []) en cas d'échec : une liste vide terminerait toutes les tuiles.
export async function listSessions(run = defaultRun) {
  try {
    const { stdout } = await run('claude', ['agents', '--json'], { timeout: 10000 });
    const sessions = JSON.parse(stdout);
    return Array.isArray(sessions) ? sessions.filter((s) => s?.sessionId) : null;
  } catch {
    return null;
  }
}

export function startPolling(registry, { intervalMs = 3000, list = listSessions } = {}) {
  let timer;
  let stopped = false;
  // Chaque lecture programme la suivante : jamais deux en même temps.
  async function tick() {
    const sessions = await list();
    if (stopped) return;
    if (sessions) registry.syncSessions(sessions);
    timer = setTimeout(tick, intervalMs);
  }
  tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export async function forceStop(sessionId, { list = listSessions, kill = process.kill.bind(process) } = {}) {
  // On relit la liste : un pid mémorisé a pu être réattribué à un autre programme.
  const sessions = await list();
  if (!sessions) return { ok: false, error: 'Liste des sessions indisponible' };
  const pid = sessions.find((s) => s.sessionId === sessionId)?.pid;
  // pid 0 ou 1 viserait un groupe de processus ou le système.
  if (!Number.isInteger(pid) || pid <= 1) return { ok: false, error: 'Processus introuvable' };
  try {
    kill(pid, 'SIGTERM');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}
