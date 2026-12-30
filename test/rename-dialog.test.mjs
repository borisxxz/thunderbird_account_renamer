import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../rename.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function dialog({ getAccount = async () => ({ name: 'Old' }), rename = async () => {},
  query = '?kind=account&ref=id-a', getFolder = async () => ({ name: 'Folder' }) } = {}) {
  const controls = {};
  for (const id of ['name-input', 'save', 'cancel', 'error', 'label']) {
    controls[id] = { value: '', textContent: '', focus() {}, select() {},
      addEventListener(key, cb) { this[key] = cb; } };
  }
  const calls = [];
  let closed = false;
  vm.runInNewContext(source, {
    URLSearchParams, navigator: { language: 'en' },
    location: { search: query },
    document: { getElementById(id) { return controls[id]; } },
    window: { close() { closed = true; } },
    messenger: {
      accounts: { get: getAccount },
      AccountManager: { renameAccount: (...args) => { calls.push(args); return rename(...args); } },
      folders: { get: getFolder, rename: (...args) => { calls.push(args); return rename(...args); } },
    },
  });
  return { ...controls, input: controls['name-input'], calls, closed: () => closed };
}

test('loading and saving are single-flight, Enter during IME composition is ignored', async () => {
  let releaseLoad, releaseSave;
  const app = dialog({
    getAccount: () => new Promise(resolve => { releaseLoad = resolve; }),
    rename: () => new Promise(resolve => { releaseSave = resolve; }),
  });
  assert.equal(app.save.disabled, true);
  app.input.keydown({ key: 'Enter' });
  releaseLoad({ name: 'Old' });
  await tick();
  app.input.value = '  新名称  ';
  app.input.keydown({ key: 'Enter', isComposing: true });
  app.input.keydown({ key: 'Enter', keyCode: 229 });
  assert.equal(app.calls.length, 0);
  const saving = app.save.click();
  app.input.keydown({ key: 'Enter' });
  app.input.keydown({ key: 'Escape' });
  await app.save.click();
  assert.equal(app.closed(), false);
  assert.deepEqual(app.calls, [['id-a', '新名称', 'Old']]);
  releaseSave();
  await saving;
  assert.equal(app.closed(), true);
});

test('invalid or unavailable targets cannot be written', async () => {
  for (const app of [dialog({ query: '?kind=invalid&ref=id-a' }),
    dialog({ getAccount: async () => { throw new Error('missing'); } })]) {
    await tick();
    app.input.value = 'New';
    await app.save.click();
    assert.equal(app.calls.length, 0);
    assert.ok(app.error.textContent);
    assert.equal(app.closed(), false);
  }
});

test('no-op saves skip writes, a failed save preserves edits for retry', async () => {
  const same = dialog();
  await tick();
  await same.save.click();
  assert.equal(same.closed(), true);
  assert.equal(same.calls.length, 0);

  const app = dialog({ rename: async () => { throw new Error('save failed'); } });
  await tick();
  app.input.value = 'Another';
  await app.save.click();
  assert.equal(app.error.textContent, 'save failed');
  assert.equal(app.closed(), false);
  assert.equal(app.input.disabled, false);
  assert.equal(app.input.value, 'Another');
  assert.equal(app.save.disabled, false);
});

test('folder targets are checked again and use only the folder API', async () => {
  let current = 'Projects';
  const app = dialog({ query: '?kind=folder&ref=folder-1', getFolder: async () => ({ name: current }) });
  await tick();
  current = 'Changed elsewhere';
  app.input.value = 'Archive';
  await app.save.click();
  assert.equal(app.calls.length, 0);
  assert.match(app.error.textContent, /changed elsewhere/);
  const later = dialog({ query: '?kind=folder&ref=folder-1' });
  await tick();
  later.input.value = 'Archive';
  await later.save.click();
  assert.deepEqual(later.calls, [['folder-1', 'Archive']]);
});

test('a folder that becomes protected while the dialog is open cannot be renamed', async () => {
  for (const protectedState of [{ specialUse: ['sent'] }, { type: 'drafts' }, { isRoot: true }, { path: '/' }]) {
    const folder = { name: 'Projects', path: '/Projects', specialUse: [] };
    const app = dialog({ query: '?kind=folder&ref=folder-1', getFolder: async () => ({ ...folder }) });
    await tick();
    Object.assign(folder, protectedState);
    app.input.value = 'New name';
    await app.save.click();
    assert.deepEqual(app.calls, []);
    assert.equal(app.closed(), false);
    assert.equal(app.error.textContent, 'System folders cannot be renamed.');
    assert.equal(app.input.value, 'New name');
  }
});

test('a folder already protected when opened leaves the dialog disabled', async () => {
  const app = dialog({ query: '?kind=folder&ref=folder-1',
    getFolder: async () => ({ name: 'Projects', specialUse: ['sent'] }) });
  await tick();
  assert.equal(app.error.textContent, 'System folders cannot be renamed.');
  assert.equal(app.input.disabled, true);
  assert.equal(app.save.disabled, true);
});

test('a regular folder rename failure preserves the actual cause and allows retry', async () => {
  let failed = false;
  const message = 'Unable to rename folder: a folder with that name already exists.';
  const app = dialog({ query: '?kind=folder&ref=folder-1', rename: async () => {
    if (!failed) {
      failed = true;
      throw new Error(message);
    }
  } });
  await tick();
  app.input.value = 'Taken';
  await app.save.click();
  assert.equal(app.error.textContent, message);
  assert.equal(app.input.value, 'Taken');
  assert.equal(app.closed(), false);
  app.input.value = 'Available';
  await app.save.click();
  assert.deepEqual(app.calls, [['folder-1', 'Taken'], ['folder-1', 'Available']]);
  assert.equal(app.closed(), true);
});
