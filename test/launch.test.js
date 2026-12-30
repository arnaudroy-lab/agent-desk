import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/agent-desk.js', import.meta.url));

test('lancé par l’app Mac, le desk donne un lien à chaque ligne reçue et s’arrête avec elle', { timeout: 10000 }, async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'desk-launch-'));
  const desk = spawn(process.execPath, [bin, 'start'], {
    env: { ...process.env, AGENT_DESK_PORT: '0', AGENT_DESK_CHILD: '1', AGENT_DESK_HOME: home, CLAUDE_CONFIG_DIR: home, PATH: home },
  });
  t.after(() => desk.kill('SIGKILL'));
  let output = '';
  desk.stdout.on('data', (chunk) => (output += chunk));
  const links = async (count) => {
    while ((output.match(/#code=/g)?.length ?? 0) < count) await once(desk.stdout, 'data');
  };
  await links(1);
  desk.stdin.write('\n');
  await links(2);
  desk.stdin.end();
  const [code] = await once(desk, 'exit');
  assert.equal(code, 0);
});
