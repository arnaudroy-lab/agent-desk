import test from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, addToolHooks, removeToolHooks } from '../src/install-tools.js';

const command = "'/n/node' '/p/bin/agent-desk-hook.js' codex";

test('les hooks des autres outils restent, et installer deux fois ne double rien', () => {
  for (const tool of ['codex', 'cursor']) {
    const before = { hooks: { [tool === 'codex' ? 'Stop' : 'stop']: [{ command: 'autre.sh' }], herdr: [{ command: 'b' }] } };
    const once = addToolHooks(before, tool, command);
    assert.deepEqual(addToolHooks(once, tool, command), once);
    assert.equal(Object.keys(TOOLS[tool].events).every((event) => once.hooks[event]), true);
    assert.deepEqual(removeToolHooks(once).hooks, before.hooks);
  }
});

test('seuls les événements qui attendent un clic ont un long délai', () => {
  const codex = addToolHooks({}, 'codex', command).hooks;
  assert.equal(codex.PermissionRequest[0].hooks[0].timeout, 600);
  assert.equal(codex.PreToolUse[0].hooks[0].timeout, 10);
  assert.equal(addToolHooks({}, 'cursor', command).version, 1);
});
