import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink, stat, realpath, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFolderStore } from '../src/folders.js';

async function sandbox(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'desk-folders-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = async (name) => {
    const path = join(root, name);
    await mkdir(path, { recursive: true });
    return path;
  };
  return { root, dir, file: join(root, 'state', 'folders.json') };
}

test('seuls les dossiers existants et absolus sont retenus, une fois', async (t) => {
  const { root, dir, file } = await sandbox(t);
  const blog = await dir('blog');
  await writeFile(join(root, 'note.txt'), '');
  const store = createFolderStore({ path: file });
  await Promise.all([store.see(blog), store.see(blog), store.see('relatif'), store.see(join(root, 'note.txt')), store.see(join(root, 'absent')), store.see(undefined)]);
  assert.deepEqual(await store.list(), [{ id: 1, path: blog, approved: false }]);
});

test('un lien est enregistré sous son chemin réel', async (t) => {
  const { root, dir } = await sandbox(t);
  const blog = await dir('blog');
  await symlink(blog, join(root, 'lien'));
  const store = createFolderStore();
  await store.see(join(root, 'lien'));
  assert.equal((await store.list())[0].path, blog);
});

test('l’approbation est retenue sur disque, lisible par le seul compte', async (t) => {
  const { dir, file } = await sandbox(t);
  const blog = await dir('blog');
  const store = createFolderStore({ path: file });
  await store.see(blog);
  assert.deepEqual(await store.resolve(1), { ok: true, path: blog, approved: false });
  assert.equal(await store.approve(1), true);
  assert.equal(await store.approve(9), false);
  assert.deepEqual(await createFolderStore({ path: file }).resolve(1), { ok: true, path: blog, approved: true });
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok(await readFile(file, 'utf8'));
});

test('un dossier inconnu, supprimé ou remplacé par un lien est refusé', async (t) => {
  const { dir } = await sandbox(t);
  const blog = await dir('blog');
  const shop = await dir('shop');
  const other = await dir('autre');
  const store = createFolderStore();
  await store.see(blog);
  await store.see(shop);
  await store.approve(1);
  const refused = { ok: false, error: 'dossier introuvable' };
  assert.deepEqual(await store.resolve(7), refused);
  assert.deepEqual(await store.resolve('1'), refused);
  await rm(blog, { recursive: true });
  assert.deepEqual(await store.resolve(1), refused);
  await rm(shop, { recursive: true });
  await symlink(other, shop);
  assert.deepEqual(await store.resolve(2), refused);
});

test('au-delà de 50, les plus anciens non approuvés sortent', async (t) => {
  const { dir } = await sandbox(t);
  const store = createFolderStore();
  await store.see(await dir('p0'));
  await store.approve(1);
  for (let i = 1; i <= 52; i++) await store.see(await dir(`p${i}`));
  const ids = (await store.list()).map((f) => f.id);
  assert.equal(ids.length, 50);
  assert.deepEqual(ids.slice(0, 2), [1, 5]);
});

test('un nouveau projet se crée à côté d’un projet connu, approuvé et vide', async (t) => {
  const { root, dir } = await sandbox(t);
  const store = createFolderStore();
  await store.see(await dir('code/blog'));
  const plan = await store.plan(1, '  ma boutique ');
  assert.deepEqual(plan, { ok: true, path: join(root, 'code', 'ma boutique'), inherits: false });
  assert.deepEqual(await store.create(plan.path), { ok: true, id: 2, path: plan.path });
  assert.deepEqual(await store.resolve(2), { ok: true, path: plan.path, approved: true });
  assert.equal((await stat(plan.path)).isDirectory(), true);
  assert.deepEqual(await store.plan(1, 'ma boutique'), { ok: false, error: 'ce dossier existe déjà' });
  assert.deepEqual(await store.create(plan.path), { ok: false, error: 'ce dossier existe déjà' });
});

test('le nom d’un projet reste un simple nom', async (t) => {
  const { dir } = await sandbox(t);
  const store = createFolderStore();
  await store.see(await dir('code/blog'));
  for (const name of ['', '  ', '..', '.caché', 'a/b', '../x', 'a:b', 'a\nb', 'x'.repeat(65), undefined]) {
    assert.deepEqual(await store.plan(1, name), { ok: false, error: 'nom de projet non valide' }, String(name));
  }
  assert.equal((await store.plan(9, 'x')).ok, false);
});

test('un emplacement qui transmet des réglages le dit', async (t) => {
  const { dir } = await sandbox(t);
  const store = createFolderStore();
  await dir('depot/.git');
  await store.see(await dir('depot/paquets/blog'));
  assert.equal((await store.plan(1, 'neuf')).inherits, true);
});
