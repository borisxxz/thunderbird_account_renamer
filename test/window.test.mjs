import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8');

function sandbox() {
  let click, removed, nextId = 1;
  const open = new Map(), focused = [];
  const ignore = { addListener() {} };
  const messenger = {
    commands: { onCommand: ignore },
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
  return { request, open, focused, windows: messenger.windows };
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
