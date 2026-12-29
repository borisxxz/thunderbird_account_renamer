import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8');

function sandbox() {
  let click, command, removed, nextId = 1;
  const open = new Map(), focused = [], notices = [];
  const ignore = { addListener() {} };
  const messenger = {
    commands: { onCommand: { addListener(fn) { command = fn; } } },
    mailTabs: {},
    notifications: { create({ message }) { notices.push(message); } },
    menus: {
      removeAll: async () => {}, create() {}, onShown: ignore,
      onClicked: { addListener(fn) { click = fn; } }
    },
    runtime: { getURL: path => 'https://fixture.invalid/' + path },
    windows: {
      onRemoved: { addListener(fn) { removed = fn; } },
      async create({ url }) {
        const id = nextId++;
        open.set(id, new URL(url).searchParams.get('ref'));
        return { id };
      },
      async update(id) { focused.push(id); },
      async remove(id) { open.delete(id); removed(id); }
    }
  };
  vm.runInNewContext(source, { messenger, navigator: { language: 'en' } });
  const request = accountId => click({ menuItemId: 'rename-account', folders: [{ accountId }] });
  const f2 = query => {
    messenger.mailTabs.query = query;
    return command('rename-account');
  };
  return { request, f2, click, open, focused, notices, windows: messenger.windows };
}

test('concurrent rename requests share one dialog and changing the account removes the old one', async () => {
  const { request, open, focused } = sandbox();
  await Promise.all([request('first'), request('first'), request('second')]);
  assert.deepEqual([...open.values()], ['second']);
  assert.deepEqual(focused, [1]);
});

test('a failed window creation does not prevent a later retry', async () => {
  const { request, open, windows } = sandbox();
  const create = windows.create;
  windows.create = async () => { throw new Error('unavailable'); };
  await assert.rejects(request('first'), /unavailable/);
  windows.create = create;
  await request('first');
  assert.deepEqual([...open.values()], ['first']);
});

test('a delayed F2 lookup cannot close a newer account or folder dialog', async () => {
  for (const menuItemId of ['rename-account', 'rename-folder']) {
    const { f2, click, open } = sandbox();
    let finish;
    const early = f2(() => new Promise(resolve => { finish = resolve; }));
    await click({ menuItemId, selectedFolders: [{ accountId: 'account-b', id: 'folder-b' }] });
    const expected = menuItemId === 'rename-account' ? 'account-b' : 'folder-b';
    assert.deepEqual([...open], [[1, expected]]);
    finish([{ displayedFolder: { accountId: 'account-a' } }]);
    await early;
    assert.deepEqual([...open], [[1, expected]]);
  }
});

test('two F2 queries resolving in reverse order keep the last requested account', async () => {
  const { f2, open, focused } = sandbox();
  let finish;
  const early = f2(() => new Promise(resolve => { finish = resolve; }));
  await f2(async () => [{ displayedFolder: { accountId: 'second' } }]);
  finish([{ displayedFolder: { accountId: 'first' } }]);
  await early;
  assert.deepEqual([...open], [[1, 'second']]);
  assert.deepEqual(focused, []);
});

test('only current F2 lookups report missing selections or errors', async () => {
  const { f2, request, notices, open } = sandbox();
  let fail;
  const early = f2(() => new Promise((_, reject) => { fail = reject; }));
  await request('current');
  fail(new Error('stale lookup'));
  await early;
  assert.deepEqual(notices, []);
  await f2(async () => []);
  await f2(async () => { throw new Error('lookup failed'); });
  assert.deepEqual(notices, ['Select an account in the folder pane first.', 'lookup failed']);
  assert.deepEqual([...open], [[1, 'current']]);
});

test('a blocked system folder action does not supersede a pending F2 lookup', async () => {
  const { f2, click, open } = sandbox();
  let finish;
  const early = f2(() => new Promise(resolve => { finish = resolve; }));
  await click({ menuItemId: 'rename-folder', folders: [{ type: 'sent', id: 'protected' }] });
  finish([{ displayedFolder: { accountId: 'first' } }]);
  await early;
  assert.deepEqual([...open], [[1, 'first']]);
});
