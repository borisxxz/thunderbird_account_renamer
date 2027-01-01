import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../background.js', import.meta.url), 'utf8');

function sandbox(schedule = setImmediate) {
  let click, shown, hidden, command, removed, contextStart, nextId = 1;
  const open = new Map(), focused = [], notices = [];
  const visible = {}, copied = [];
  const messenger = {
    AccountManager: { onFolderContextStart: { addListener(fn) { contextStart = fn; } } },
    extension: { getViews: () => [{ beginRenameSwitch: () => () => {} }] },
    commands: { onCommand: { addListener(fn) { command = fn; } } },
    mailTabs: {},
    accounts: { async get(id) { return { identities: [{ email: `${id}@example.invalid` }] }; } },
    notifications: { create({ message }) { notices.push(message); } },
    menus: {
      removeAll: async () => {}, create() {}, onShown: { addListener(fn) { shown = fn; } },
      onHidden: { addListener(fn) { hidden = fn; } },
      async update(id, options) { visible[id] = options.visible; },
      async refresh() {},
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
      async getAll() { return [...open.keys()].map(id => ({ id })); },
      async remove(id) { open.delete(id); removed(id); }
    }
  };
  vm.runInNewContext(source, { messenger, setTimeout: schedule,
    navigator: { language: 'en', clipboard: { async writeText(value) { copied.push(value); } } } });
  const request = accountId => click({ menuItemId: 'rename-account', folders: [{ accountId }] });
  const f2 = (query, windowId = 7) => {
    messenger.mailTabs.getSelectedFolders = query;
    return command('rename-account', { windowId, id: 42 });
  };
  return { request, f2, click, shown, hidden: () => hidden?.(), visible, copied, mailTabs: messenger.mailTabs, open, focused, notices,
    contextStart: windowId => contextStart?.(windowId),
    windows: messenger.windows, extension: messenger.extension };
}

test('concurrent rename requests share one dialog and changing the account removes the old one', async () => {
  const { request, open, focused } = sandbox();
  await Promise.all([request('first'), request('first'), request('second')]);
  assert.deepEqual([...open.values()], ['second']);
  assert.deepEqual(focused, [1]);
});

test('Thunderbird 128 popups explicitly allow Escape, Cancel and Save to close them', async () => {
  const { windows, request, click } = sandbox();
  const created = [];
  const create = windows.create;
  windows.create = options => {
    created.push(options);
    return create(options);
  };
  await request('first');
  await click({ menuItemId: 'rename-folder', selectedFolders: [{ id: 'second' }] });
  assert.equal(created.length, 2);
  for (const options of created) {
    assert.equal(options.type, 'popup');
    assert.equal(options.allowScriptsToClose, true);
  }
});

test('an immediate context click after F2 waits for the new dialog to check for edits', async () => {
  for (const edited of [false, true]) {
    const { f2, click, extension, open, notices, focused } = sandbox();
    await f2(async () => [{ accountId: 'first' }]);
    let checks = 0;
    extension.getViews = () => {
      if (++checks === 1) return []; // windows.create resolved before the view appeared.
      if (checks === 2) return [{}]; // Still loading the original name.
      return [{ beginRenameSwitch: () => edited ? null : () => {} }];
    };
    await click({ menuItemId: 'rename-folder', selectedFolders: [{ id: 'second' }] });
    assert.equal(checks, 3);
    assert.deepEqual([...open.values()], [edited ? 'first' : 'second']);
    assert.deepEqual(focused, edited ? [1] : []);
    assert.equal(notices.length, edited ? 1 : 0);
  }
});

test('closing a loading dialog ends the wait without inspecting a stale view', async () => {
  let resume;
  const { request, windows, extension, open, notices } = sandbox(resolve => { resume = resolve; });
  await request('first');
  let checks = 0;
  extension.getViews = () => { checks++; return []; };
  const switching = request('second');
  await new Promise(resolve => setImmediate(resolve));
  await windows.remove(1);
  resume();
  await switching;
  assert.equal(checks, 1);
  assert.deepEqual([...open], [[2, 'second']]);
  assert.deepEqual(notices, []);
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

test('missing views and hooks time out safely and leave the queue available for retry', async () => {
  for (const unavailable of [[], [{}]]) {
    const delays = [];
    const { request, extension, open, focused, notices } = sandbox((resume, ms) => {
      delays.push(ms);
      if (delays.length > 10) throw new Error('unbounded wait');
      setImmediate(resume);
    });
    await request('first');
    const available = extension.getViews;
    extension.getViews = () => unavailable;
    await request('second');
    const total = delays.reduce((sum, delay) => sum + delay, 0);
    assert.ok(total > 0 && total <= 1000 && delays.length <= 10);
    assert.deepEqual([...open], [[1, 'first']]);
    assert.deepEqual(focused, [1]);
    assert.equal(notices.length, 1);
    extension.getViews = available;
    await request('second');
    assert.deepEqual([...open], [[2, 'second']]);
  }
});

test('a target change preserves an unsaved, saving or unavailable dialog until the user cancels', async () => {
  for (const state of [() => [{ beginRenameSwitch: () => null }],
    () => [{ beginRenameSwitch: () => () => {} }, {}],
    () => { throw new Error('view unavailable'); }]) {
    const { request, f2, click, open, focused, notices, extension, windows } = sandbox();
    await request('first');
    const inspected = [];
    extension.getViews = ({ windowId }) => {
      inspected.push(windowId);
      return state();
    };
    await f2(async () => [{ accountId: 'second' }]);
    await click({ menuItemId: 'rename-folder', selectedFolders: [{ id: 'first', accountId: 'first' }] });
    assert.deepEqual([...open], [[1, 'first']]);
    assert.deepEqual(inspected, [1, 1]);
    assert.deepEqual(focused, [1, 1]);
    assert.equal(notices.length, 2);
    await windows.remove(1);
    await request('second');
    assert.deepEqual([...open], [[2, 'second']]);
  }
});

test('a failed switch unlocks the original dialog before the next queued request', async () => {
  const { request, open, extension, windows, focused } = sandbox();
  await request('first');
  let rejectClose, locked = false;
  extension.getViews = () => [{ beginRenameSwitch() {
    locked = true;
    return () => { locked = false; };
  } }];
  windows.remove = () => new Promise((_, reject) => { rejectClose = reject; });
  const switching = request('next');
  const queued = request('first');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(locked, true);
  assert.deepEqual(focused, []);
  rejectClose(new Error('busy'));
  await Promise.all([switching, queued]);
  assert.equal(locked, false);
  assert.deepEqual(focused, [1]);
  assert.deepEqual([...open], [[1, 'first']]);
});

test('failed focus or close cannot create duplicate dialogs and a missed close event is recoverable', async () => {
  const { request, open, windows, notices } = sandbox();
  await request('first');
  windows.update = windows.remove = async () => { throw new Error('window busy'); };
  await request('first');
  await request('second');
  assert.deepEqual([...open], [[1, 'first']]);
  assert.deepEqual(notices, ['window busy', 'window busy']);
  open.clear(); // The popup closed before the background received its window ID.
  await request('first');
  assert.deepEqual([...open], [[2, 'first']]);
});

test('a failed popup lookup keeps the current dialog and a later close unblocks the next request', async () => {
  const { request, open, windows } = sandbox();
  await request('first');
  windows.update = async () => { throw new Error('cannot focus'); };
  windows.getAll = async () => { throw new Error('cannot list popups'); };
  await request('first');
  assert.deepEqual([...open], [[1, 'first']]);
  await windows.remove(1);
  await request('second');
  assert.deepEqual([...open], [[2, 'second']]);
});

test('a delayed F2 lookup cannot close a newer account or folder dialog', async () => {
  for (const menuItemId of ['rename-account', 'rename-folder']) {
    const { f2, click, open } = sandbox();
    let finish;
    const early = f2(() => new Promise(resolve => { finish = resolve; }));
    await click({ menuItemId, selectedFolders: [{ accountId: 'account-b', id: 'folder-b' }] });
    const expected = menuItemId === 'rename-account' ? 'account-b' : 'folder-b';
    assert.deepEqual([...open], [[1, expected]]);
    finish([{ accountId: 'account-a' }]);
    await early;
    assert.deepEqual([...open], [[1, expected]]);
  }
});

test('a folder right-click cancels the pending F2 only in its own window, even if the menu is dismissed', async () => {
  const { f2, contextStart, open, notices, focused } = sandbox();
  let finish;
  const pending = f2(() => new Promise(resolve => { finish = resolve; }));
  contextStart(7);
  finish([{ accountId: 'stale' }]);
  await pending;
  assert.deepEqual([...open], []);
  const retry = f2(async () => [{ accountId: 'current' }]);
  contextStart(8);
  await retry;
  assert.deepEqual([...open], [[1, 'current']]);
  assert.deepEqual(focused, []);
  assert.deepEqual(notices, []);
});

test('a folder menu can cancel a queued F2 before it focuses an existing dialog', async () => {
  const { f2, request, windows, contextStart, open, focused, notices } = sandbox();
  const create = windows.create;
  let resume;
  windows.create = options => new Promise(resolve => { resume = () => resolve(create(options)); });
  const opening = request('account');
  const queued = f2(async () => [{ accountId: 'account' }]);
  await new Promise(setImmediate);
  contextStart(7);
  resume();
  await Promise.all([opening, queued]);
  assert.deepEqual([...open], [[1, 'account']]);
  assert.deepEqual(focused, []);
  assert.deepEqual(notices, []);
});

// Hold windows.create past the right-click. Thunderbird can report either the
// source window or the new popup as the active window when it emits onShown.
async function duringAccountOpen({ press = 7, tab = 7, dismiss = true, folders, action } = {}) {
  const app = sandbox();
  const offers = [];
  app.extension.getViews = () => [{
    beginRenameSwitch: () => () => {},
    offerFolderRename: (name, choose) => offers.push({ name, choose }),
  }];
  const create = app.windows.create;
  let release;
  app.windows.create = options => new Promise(resolve => { release = () => resolve(create(options)); });
  const opening = app.f2(async () => [{ accountId: 'account' }]);
  await new Promise(setImmediate);
  assert.equal(typeof release, 'function');
  if (press !== null) app.contextStart(press);
  const selectedFolders = folders ?? [{ id: 'folder-id', name: 'Beta' }];
  await app.shown({ contexts: ['folder_pane'], selectedFolders }, { windowId: tab });
  if (dismiss) app.hidden();
  if (action) await action(app);
  app.windows.create = create;
  release();
  await opening;
  return { ...app, offers };
}

test('an interrupted folder menu offers an explicit switch, never an automatic rename', async () => {
  for (const tab of [7, 1]) {
    const { offers, open, notices } = await duringAccountOpen({ tab });
    assert.deepEqual([...open], [[1, 'account']]);
    assert.deepEqual(offers.map(o => o.name), ['Beta']);
    await offers[0].choose();
    assert.deepEqual([...open], [[2, 'folder-id']]);
    assert.deepEqual(notices, []);
  }
});

test('the shortcut to a dismissed folder is scoped to the original unedited popup', async () => {
  const { offers, open, notices, extension, windows, request } = await duringAccountOpen();
  extension.getViews = () => [{ beginRenameSwitch: () => null }];
  await offers[0].choose();
  assert.deepEqual([...open], [[1, 'account']]);
  assert.equal(notices.length, 1);
  await windows.remove(1);
  await request('other');
  await offers[0].choose();
  assert.deepEqual([...open], [[2, 'other']]);
  assert.equal(notices.length, 1);
});

test('a live menu, unrelated press, protected folder or ambiguous target cannot offer a switch', async () => {
  const folder = { id: 'b', name: 'Beta' };
  for (const options of [
    { dismiss: false }, { press: null }, { press: 9 }, { tab: 9 }, { tab: null },
    { folders: [] }, { folders: [folder, { id: 'c', name: 'Gamma' }] },
    { folders: [{ ...folder, specialUse: ['inbox'] }] }, { folders: [{ ...folder, isRoot: true }] },
    { folders: [{ id: 'missing-name' }] }, { folders: [{ name: 'missing-id' }] },
    { action: app => app.shown({ contexts: ['message_list'] }, { windowId: 7 }) },
    { action: app => app.click({ menuItemId: 'copy-address', selectedFolders: [{ accountId: 'a' }] }) },
  ]) {
    const { offers, open } = await duringAccountOpen(options);
    assert.deepEqual(offers, []);
    assert.deepEqual([...open], [[1, 'account']]);
  }
});

test('only a folder menu in the F2 window suppresses a late lookup error', async () => {
  const { f2, shown, notices, open } = sandbox();
  const fail = async () => { throw new Error('selection failed'); };
  for (const [context, windowId] of [['message_list', 7], ['folder_pane', 8], ['folder_pane', 7]]) {
    const pending = f2(fail);
    await shown({ contexts: [context] }, { windowId });
    await pending;
  }
  assert.deepEqual(notices, ['selection failed', 'selection failed']);
  assert.deepEqual([...open], []);
});

test('an interrupted F2 switch releases the original dialog without closing or focusing it', async () => {
  const { f2, request, contextStart, extension, open, focused, notices } = sandbox();
  await request('original');
  let locked = false;
  extension.getViews = () => [{ beginRenameSwitch() {
    locked = true;
    contextStart(7);
    return () => { locked = false; };
  } }];
  await f2(async () => [{ accountId: 'other' }]);
  assert.equal(locked, false);
  assert.deepEqual([...open], [[1, 'original']]);
  assert.deepEqual(focused, []);
  assert.deepEqual(notices, []);
});

test('a superseded F2 stops waiting for a loading view and leaves the queue available', async () => {
  const { f2, request, contextStart, extension, open, focused, notices } = sandbox(resume => {
    contextStart(7);
    setImmediate(resume);
  });
  await request('original');
  const available = extension.getViews;
  let probes = 0;
  extension.getViews = () => { probes++; return []; };
  await f2(async () => [{ accountId: 'other' }]);
  assert.equal(probes, 1);
  assert.deepEqual([...open], [[1, 'original']]);
  assert.deepEqual(focused, []);
  assert.deepEqual(notices, []);
  extension.getViews = available;
  await request('next');
  assert.deepEqual([...open], [[2, 'next']]);
});

test('two F2 queries resolving in reverse order keep the last requested account', async () => {
  const { f2, open, focused } = sandbox();
  let finish;
  const early = f2(() => new Promise(resolve => { finish = resolve; }));
  await f2(async () => [{ accountId: 'second' }]);
  finish([{ accountId: 'first' }]);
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
  assert.deepEqual(notices, ['Select exactly one account or one of its folders in the folder pane.', 'lookup failed']);
  assert.deepEqual([...open], [[1, 'current']]);
});

test('a blocked system folder action does not supersede a pending F2 lookup', async () => {
  const { f2, click, open } = sandbox();
  let finish;
  const early = f2(() => new Promise(resolve => { finish = resolve; }));
  await click({ menuItemId: 'rename-folder', folders: [{ type: 'sent', id: 'protected' }] });
  finish([{ accountId: 'first' }]);
  await early;
  assert.deepEqual([...open], [[1, 'first']]);
});

test('F2 uses the actual selection and preserves the dialog on ambiguous or failed lookups', async () => {
  const { f2, mailTabs, open, notices } = sandbox();
  mailTabs.query = async () => [{ displayedFolder: { accountId: 'wrong' } }];
  const selected = { accountId: 'chosen' };
  await f2(async tabId => {
    assert.equal(tabId, 42);
    return [selected];
  });
  assert.deepEqual([...open], [[1, 'chosen']]);
  for (const folders of [[], [{}], [selected, { accountId: 'other' }]]) {
    await f2(async () => folders);
  }
  await f2(async () => { throw new Error('selection failed'); });
  assert.deepEqual([...open], [[1, 'chosen']]);
  assert.equal(notices.length, 4);
  assert.equal(notices.at(-1), 'selection failed');
});

test('multi-selection cannot replace an open dialog or copy the first address', async () => {
  const { request, click, shown, open, visible, copied } = sandbox();
  const first = { accountId: 'one', id: 'a' }, second = { accountId: 'two', id: 'b' };
  const show = info => shown({ contexts: ['folder_pane'], ...info });
  await request('current');
  for (const info of [{ selectedFolders: [first, second] }, { folders: [first, second] },
    { selectedFolders: [first, first] }, { selectedFolders: [first, { ...first, id: 'other' }] },
    { folders: [first], selectedFolders: [] }, { selectedFolders: [{}] }]) {
    for (const menuItemId of ['rename-account', 'rename-folder', 'copy-address']) {
      await click({ ...info, menuItemId });
    }
    assert.deepEqual([...open], [[1, 'current']]);
    assert.deepEqual(copied, []);
    await show(info);
    assert.deepEqual(visible, { 'rename-account': false, 'rename-folder': false, 'copy-address': false });
  }
  await show({ selectedFolders: [first] });
  assert.deepEqual(visible, { 'rename-account': true, 'rename-folder': true, 'copy-address': true });
  await click({ menuItemId: 'copy-address', selectedFolders: [first] });
  assert.deepEqual(copied, ['one@example.invalid']);
  await show({ selectedFolders: [{ ...first, isRoot: true }] });
  assert.deepEqual(visible, { 'rename-account': true, 'rename-folder': false, 'copy-address': true });
});
