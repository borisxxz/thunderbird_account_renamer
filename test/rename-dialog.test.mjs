import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../rename.js', import.meta.url), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function dialog({ language = 'en', getAccount = async () => ({ name: 'Old' }), rename = async (id, name) => ({ name }),
  query = '?kind=account&ref=id-a', getFolder = async () => ({ name: 'Folder' }) } = {}) {
  const controls = {};
  for (const id of ['name-input', 'save', 'cancel', 'error', 'label', 'heading', 'scope', 'current-label',
    'current', 'original', 'switch-folder', 'switch-label', 'switch-name']) {
    controls[id] = { value: '', textContent: '', focus() { this.focused = true; }, select() {},
      scrollIntoView(options) { this.scrolled = options.block; },
      setAttribute(key, value) { this[key] = value; }, removeAttribute(key) { delete this[key]; },
      addEventListener(key, cb) { this[key] = cb; } };
  }
  controls['switch-folder'].hidden = true;
  const calls = [];
  let closed = false;
  const popup = { setTimeout, clearTimeout, close() { closed = true; }, addEventListener(key, cb) { this[key] = cb; } };
  const document = { documentElement: {}, getElementById(id) { return controls[id]; },
    addEventListener(key, cb) { this[key] = cb; } };
  vm.runInNewContext(source, {
    URLSearchParams, navigator: { language },
    location: { search: query },
    document,
    window: popup,
    messenger: {
      accounts: { get: getAccount },
      AccountManager: { renameAccount: (...args) => { calls.push(args); return rename(...args); } },
      folders: { get: getFolder, rename: (...args) => { calls.push(args); return rename(...args); } },
    },
  });
  return { ...controls, document, popup, input: controls['name-input'], calls, closed: () => closed };
}

test('switching freezes a clean dialog until a failed close releases it', async () => {
  const app = dialog();
  assert.equal(app.popup.beginRenameSwitch, undefined);
  await tick();
  const unlock = app.popup.beginRenameSwitch();
  assert.equal(app.input.disabled, true);
  assert.equal(app.save.disabled, true);
  await app.save.click();
  assert.equal(app.closed(), false);
  assert.deepEqual(app.calls, []);
  unlock();
  assert.equal(app.input.disabled, false);
  assert.equal(app.save.disabled, false);
  app.input.value = 'New';
  await app.save.click();
  assert.deepEqual(app.calls, [['id-a', 'New', 'Old']]);
});

test('a folder shortcut names the exact target and switches only once on explicit activation', async () => {
  for (const [language, label] of [['zh-CN', '切换到文件夹'], ['en', 'Switch to folder']]) {
    const app = dialog({ language });
    await tick();
    const button = app['switch-folder'];
    assert.equal(button.hidden, true);
    const target = '<Beta> $& 工作 📁';
    let switches = 0;
    app.popup.offerFolderRename(target, () => { switches++; });
    assert.equal(button.hidden, false);
    assert.equal(app['switch-label'].textContent, label);
    assert.equal(app['switch-name'].textContent, target);
    assert.equal(button.title, target);
    assert.equal(app.input.value, 'Old');
    assert.equal(switches, 0);
    button.click();
    button.click();
    assert.equal(switches, 1);
    assert.deepEqual(app.calls, []);
  }
});

test('edits, IME, loading errors and folder dialogs cannot be interrupted by a shortcut', async () => {
  for (const change of [
    app => { app.input.value = 'Draft'; app.input.input(); },
    app => app.input.compositionstart(),
  ]) {
    for (const before of [true, false]) {
      const app = dialog();
      await tick();
      if (before) change(app);
      app.popup.offerFolderRename('Beta', () => assert.fail('discarded an edit'));
      if (!before) change(app);
      assert.equal(app['switch-folder'].hidden, true);
      app['switch-folder'].click?.();
      assert.equal(app.popup.beginRenameSwitch(), null);
      assert.deepEqual(app.calls, []);
    }
  }
  for (const app of [dialog({ query: '?kind=folder&ref=b' }),
    dialog({ getAccount: async () => { throw new Error('missing'); } })]) {
    await tick();
    app.popup.offerFolderRename('Beta', () => assert.fail('invalid switch'));
    assert.equal(app['switch-folder'].hidden, true);
  }
});

test('leaving the account popup expires a folder shortcut even if it has not arrived yet', async () => {
  for (const late of [false, true]) {
    const app = dialog();
    await tick();
    if (late) app.popup.blur();
    app.popup.offerFolderRename('Beta', () => assert.fail('stale folder'));
    if (!late) {
      assert.equal(app['switch-folder'].hidden, false);
      app.popup.blur();
    }
    assert.equal(app['switch-folder'].hidden, true);
    app['switch-folder'].click?.();
    assert.equal(app.input.value, 'Old');
    assert.deepEqual(app.calls, []);
  }
});

test('IME composition can start before the input value changes', async () => {
  const app = dialog();
  await tick();
  app.input.compositionstart();
  assert.equal(app.popup.beginRenameSwitch(), null);
  assert.equal(app.input.disabled, false);
  app.input.value = 'ni';
  app.input.keydown({ key: 'Enter' });
  app.document.keydown({ key: 'Escape' });
  await app.save.click();
  assert.equal(app.closed(), false);
  assert.deepEqual(app.calls, []);
  app.input.value = '你好';
  app.input.compositionend();
  assert.equal(app.popup.beginRenameSwitch(), null);
  app.input.keydown({ key: 'Enter' });
  await tick();
  assert.deepEqual(app.calls, [['id-a', '你好', 'Old']]);
  assert.equal(app.closed(), true);
});

test('switching preserves edits and pending writes, and cancel never rolls back', async () => {
  let fail;
  const app = dialog({ rename: () => new Promise((_, reject) => { fail = reject; }) });
  await tick();
  app.input.value = 'Draft';
  assert.equal(app.popup.beginRenameSwitch(), null);
  const saving = app.save.click();
  assert.equal(app.popup.beginRenameSwitch(), null);
  fail(new Error('Thunderbird did not confirm the new account name.'));
  await saving;
  assert.equal(app.popup.beginRenameSwitch(), null);
  assert.equal(app.input.value, 'Draft');
  assert.equal(app.current.textContent, 'Old');
  app.cancel.click();
  assert.equal(app.closed(), true);
  assert.deepEqual(app.calls, [['id-a', 'Draft', 'Old']]);
});

test('saving an untouched name with surrounding spaces does not silently rename it', async () => {
  for (const app of [dialog({ getAccount: async () => ({ name: ' Old ' }) }),
    dialog({ query: '?kind=folder&ref=id-f', getFolder: async () => ({ name: ' Folder ' }) })]) {
    await tick();
    await app.save.click();
    assert.equal(app.closed(), true);
    assert.deepEqual(app.calls, []);
  }
});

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
  app.document.keydown({ key: 'Escape' });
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

test('a missing folder confirmation lets users copy and close without repeating an uncertain write', async () => {
  for (const [language, lateSuccess] of [['en', true], ['zh-CN', false]]) {
    let finish, expire;
    const app = dialog({ language, query: '?kind=folder&ref=folder-1',
      rename: () => new Promise((resolve, reject) => {
        finish = () => lateSuccess ? resolve({ name: '待核对' }) : reject(new Error('late error'));
      }) });
    app.popup.setTimeout = (fn, ms) => { assert.equal(ms, 10000); expire = fn; };
    await tick();
    app.input.value = '待核对';
    const saving = app.save.click();
    await tick();
    app.document.keydown({ key: 'Escape' });
    assert.equal(app.closed(), false);
    assert.equal(app.input.disabled, true);
    expire();
    await saving;
    assert.equal(app.cancel.disabled, false);
    assert.equal(app.cancel.textContent, language === 'en' ? 'Close' : '关闭');
    assert.match(app.error.textContent, language === 'en' ? /Check the folder name/ : /核对文件夹/);
    assert.equal(app.current.textContent, 'Folder');
    assert.equal(app.input.value, '待核对');
    assert.equal(app.input.readOnly, true);
    assert.equal(app.input.disabled, false);
    assert.equal(app.save.disabled, true);
    assert.equal(app.save.hidden, true);
    assert.equal(app.popup.beginRenameSwitch(), null);
    app.input.keydown({ key: 'Enter' });
    await app.save.click();
    const message = app.error.textContent;
    finish();
    await tick();
    assert.equal(app.closed(), false);
    assert.equal(app.error.textContent, message);
    assert.deepEqual(app.calls, [['folder-1', '待核对']]);
    if (language === 'en') app.document.keydown({ key: 'Escape' });
    else app.cancel.click();
    assert.equal(app.closed(), true);
  }
});

test('a later rename to another name cannot confirm our rejected request', async () => {
  const app = dialog({ query: '?kind=folder&ref=folder-1', rename: async () => ({ name: 'Other' }) });
  await tick();
  app.input.value = 'Denied';
  await app.save.click();
  assert.equal(app.closed(), false);
  assert.match(app.error.textContent, /changed elsewhere/);
  assert.equal(app.input.value, 'Denied');
  assert.equal(app.input.readOnly, true);
  assert.equal(app.save.disabled, true);
  app.cancel.click();
  assert.equal(app.closed(), true);
  assert.deepEqual(app.calls, [['folder-1', 'Denied']]);
});

test('folder success and explicit failure both clear the confirmation timer', async () => {
  for (const success of [true, false]) {
    const app = dialog({ query: '?kind=folder&ref=folder-1', rename: async (id, name) => {
      if (!success) throw new Error('Denied');
      return { name };
    } });
    let cleared;
    app.popup.setTimeout = () => 42;
    app.popup.clearTimeout = id => { cleared = id; };
    await tick();
    app.input.value = 'Draft';
    await app.save.click();
    assert.equal(cleared, 42);
    assert.equal(app.closed(), success);
    if (!success) {
      assert.equal(app.error.textContent, 'Denied');
      assert.equal(app.save.disabled, false);
    }
  }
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
  const app = dialog({ query: '?kind=folder&ref=folder-1', rename: async (id, name) => {
    if (!failed) {
      failed = true;
      throw new Error(message);
    }
    return { name };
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

test('dialog distinguishes local labels from folders and keeps the original name visible', async () => {
  const app = dialog({ language: 'zh-CN', getAccount: async () => ({ name: '<账户>' }) });
  assert.equal(app.current.textContent, '正在读取…');
  await tick();
  assert.equal(app.document.documentElement.lang, 'zh-CN');
  assert.equal(app.document.title, '重命名账户');
  assert.match(app.scope.textContent, /本机/);
  app.input.value = 'Work';
  app.input.input();
  assert.equal(app.current.textContent, '<账户>');
  const folder = dialog({ query: '?kind=folder&ref=id-f' });
  await tick();
  assert.equal(folder.heading.textContent, 'Rename folder');
  assert.match(folder.scope.textContent, /mail server/);
  assert.equal(folder.current.textContent, 'Folder');
});

test('empty name is marked invalid until edited and a failed write restores keyboard focus', async () => {
  let reject;
  const app = dialog({ rename: () => new Promise((_, fail) => { reject = fail; }) });
  await tick();
  app.input.focused = false;
  app.input.value = '   ';
  await app.save.click();
  assert.equal(app.calls.length, 0);
  assert.equal(app.input['aria-invalid'], 'true');
  assert.ok(app.input.focused);
  assert.equal(app.error.scrolled, 'nearest');
  assert.equal(app.input.scrolled, 'nearest');
  app.input.value = 'new';
  app.input.input();
  assert.equal(app.input['aria-invalid'], undefined);
  assert.equal(app.error.textContent, '');
  app.input.focused = false;
  const saving = app.save.click();
  assert.equal(app.save.textContent, 'Saving…');
  reject(new Error('write failed'));
  await saving;
  assert.equal(app.save.textContent, 'Save');
  assert.equal(app.error.textContent, 'write failed');
  assert.ok(app.input.focused);
});

test('Escape works after a failed load and respects IME cancellation', async () => {
  const app = dialog({ getAccount: async () => { throw new Error('missing'); } });
  await tick();
  assert.equal(app.original.hidden, true);
  assert.equal(app.popup.beginRenameSwitch(), null);
  assert.ok(app.cancel.focused);
  app.document.keydown({ key: 'Escape', isComposing: true });
  app.document.keydown({ key: 'Escape', keyCode: 229 });
  assert.equal(app.closed(), false);
  app.document.keydown({ key: 'Escape' });
  assert.equal(app.closed(), true);
});
