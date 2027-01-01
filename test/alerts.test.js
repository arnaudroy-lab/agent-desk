import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlertWatch } from '../public/alerts.js';

const agent = (more = {}) => ({ id: 'a', name: 'boutique', tool: 'claude', status: 'working', requests: [], ...more });
const permission = { id: 'r1', kind: 'permission', toolName: 'Bash', toolInput: { command: 'npm test' } };

test('une demande sonne une fois, pas à chaque mise à jour', () => {
  const watch = createAlertWatch();
  assert.deepEqual(watch([agent()]), []);
  const asking = [agent({ status: 'permission', requests: [permission] })];
  assert.deepEqual(watch(asking), [{ id: 'a', title: 'boutique a besoin de toi', text: 'Autoriser npm test ?' }]);
  assert.deepEqual(watch(asking), []);
});

test('une attente dans l’outil sonne à nouveau si elle revient ; une fin de tour retenue ne sonne pas', () => {
  const watch = createAlertWatch();
  assert.equal(watch([agent({ status: 'waiting' })]).length, 1);
  watch([agent()]);
  assert.equal(watch([agent({ status: 'waiting' })]).length, 1);
  assert.deepEqual(watch([agent({ status: 'reply', requests: [{ id: 'r2', kind: 'reply' }] })]), []);
});

test('un agent sans nouvelle sonne une fois, avec ce qu’il faisait', () => {
  const watch = createAlertWatch();
  const silent = [agent({ stuck: true, activity: 'Bash npm run build' })];
  assert.deepEqual(watch(silent), [{ id: 'a', title: 'boutique ne donne plus de nouvelles', text: 'Rien depuis 10 minutes : Bash npm run build' }]);
  assert.deepEqual(watch(silent), []);
});

test('une demande numérotée par le desk ne fait pas planter l’alerte', () => {
  const alerts = createAlertWatch();
  // Les vrais identifiants de demande sont des nombres.
  const [alert] = alerts([{ id: 's1', name: 'blog', status: 'permission', activity: '', requests: [{ id: 7, kind: 'permission', toolName: 'Bash', toolInput: { command: 'ls' } }] }]);
  assert.equal(alert.title, 'blog a besoin de toi');
});
