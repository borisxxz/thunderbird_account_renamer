import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const implSource = fs.readFileSync(path.join(root, 'api', 'AccountManager', 'implementation.js'), 'utf8');

class ExtensionError extends Error {}

function loadApi(accounts, { extension, ExtensionSupport } = {}) {
  const ctx = {
    ExtensionCommon: {
      ExtensionAPI: class {},
      EventManager: class {
        constructor(options) { this.options = options; }
        api() { return this.options; }
      },
    },
    ChromeUtils: {
      importESModule(url) {
        if (url === 'resource://gre/modules/ExtensionUtils.sys.mjs') {
          return { ExtensionUtils: { ExtensionError } };
        }
        if (url === 'resource:///modules/ExtensionSupport.sys.mjs') return { ExtensionSupport };
        assert.equal(url, 'resource:///modules/MailServices.sys.mjs');
        return {
          MailServices: {
            accounts: {
              getAccount: (id) => accounts[id] ?? null,
            },
          },
        };
      },
    },
  };
  vm.runInNewContext(implSource, ctx);
  return new ctx.AccountManager().getAPI({ extension }).AccountManager;
}

test('the folder press event exposes only the window ID and detaches on unload and extension shutdown', () => {
  const [schema] = JSON.parse(fs.readFileSync(path.join(root, 'api', 'AccountManager', 'schema.json')));
  const event = schema.events.find(e => e.name === 'onFolderContextStart');
  assert.deepEqual(event.parameters, [{ name: 'windowId', type: 'integer' }]);
  const extension = { id: 'fixture', windowManager: { getWrapper: win => ({ id: win.id }) } };
  const listeners = new Map(), calls = [];
  const makeWindow = id => ({
    id,
    addEventListener(type, handle, options) {
      assert.equal(type, 'mousedown');
      assert.ok(options.capture && options.passive);
      listeners.set(this, handle);
    },
    removeEventListener(type, handle, capture) {
      assert.equal(type, 'mousedown');
      assert.equal(capture, true);
      assert.equal(listeners.get(this), handle);
      listeners.delete(this);
    },
  });
  const first = makeWindow(12), second = makeWindow(34);
  let hook, registered;
  const ExtensionSupport = {
    openWindows: new Set([first]),
    registerWindowListener(id, options) {
      registered = id;
      hook = options;
      assert.deepEqual([...hook.chromeURLs], ['chrome://messenger/content/messenger.xhtml']);
      hook.onLoadWindow(first);
      return true;
    },
    unregisterWindowListener(id) {
      assert.ok(registered && registered === id);
      assert.equal(listeners.size, 0);
      registered = null;
    },
  };
  const { onFolderContextStart } = loadApi({}, { extension, ExtensionSupport });
  const stop = onFolderContextStart.register({ async: (...args) => calls.push(args) });
  ExtensionSupport.openWindows.add(second);
  hook.onLoadWindow(second);
  const originalTarget = {
    ownerDocument: { documentURI: 'about:3pane' },
    closest: selector => selector === '#folderTree li[is="folder-tree-row"]',
  };
  const press = (win, overrides = {}) => listeners.get(win)({
    currentTarget: win, originalTarget, button: 2, isTrusted: true, ...overrides,
  });
  press(first, { button: 0 });
  press(first, { isTrusted: false });
  press(first, { originalTarget: { ...originalTarget, ownerDocument: { documentURI: 'about:message' } } });
  press(first, { originalTarget: { ...originalTarget, closest: () => null } });
  press(first);
  press(second);
  assert.deepEqual(calls, [[12], [34]]);
  hook.onUnloadWindow(first);
  ExtensionSupport.openWindows.delete(first);
  assert.deepEqual([...listeners.keys()], [second]);
  stop();
  assert.equal(registered, null);
});

test('uses a Thunderbird ExtensionError so the dialog can explain a stale edit', async () => {
  const server = { prettyName: 'New' };
  const api = loadApi({ a: { incomingServer: server } });
  await assert.rejects(api.renameAccount('a', 'Other', 'Old'), error =>
    error instanceof ExtensionError && error.message === 'Account name changed. Reopen the dialog before saving.');
  assert.equal(server.prettyName, 'New');
});

test('renameAccount trims whitespace and writes incomingServer.prettyName', async () => {
  const accounts = {
    account1: { incomingServer: { prettyName: 'Old Name' } },
  };
  const api = loadApi(accounts);
  await api.renameAccount('account1', '  Work Mail  ');
  assert.equal(accounts.account1.incomingServer.prettyName, 'Work Mail');
});

test('renameAccount rejects empty names, missing accounts, and missing incomingServer', async () => {
  const api = loadApi({
    noServer: { incomingServer: null },
  });
  await assert.rejects(() => api.renameAccount('noServer', '   '), /must not be empty/);
  await assert.rejects(() => api.renameAccount('missing', 'New Name'), /Account not found/);
  await assert.rejects(() => api.renameAccount('noServer', 'New Name'), /no incoming server/);
});

test('manifest.json and schema.json are valid JSON', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const schema = JSON.parse(fs.readFileSync(path.join(root, 'api', 'AccountManager', 'schema.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 2);
  assert.equal(schema[0].namespace, 'AccountManager');
});

test('rejects stale edits before the write and skips a no-op', async () => {
  let writes = 0;
  const server = { get prettyName() { return 'Elsewhere'; }, set prettyName(_) { writes++; } };
  const api = loadApi({ a: { incomingServer: server } });
  await assert.rejects(api.renameAccount('a', 'Other', 'Original'), /name changed/);
  await api.renameAccount('a', ' Elsewhere ', 'Original');
  assert.equal(writes, 0);
});

test('detects a silent preference write failure', async () => {
  const server = { get prettyName() { return 'Old'; }, set prettyName(_) {} };
  const api = loadApi({ a: { incomingServer: server } });
  await assert.rejects(api.renameAccount('a', 'New', 'Old'), /did not confirm/);
});

test('an unconfirmed write cannot roll back a concurrent name or overwrite it on retry', async () => {
  let label = 'Original';
  const writes = [];
  const server = {
    get prettyName() { return label; },
    set prettyName(value) {
      writes.push(value);
      label = 'Changed elsewhere';
    },
  };
  const api = loadApi({ a: { incomingServer: server } });
  await assert.rejects(api.renameAccount('a', 'Draft', 'Original'), /did not confirm/);
  await assert.rejects(api.renameAccount('a', 'Draft', 'Original'), /name changed/);
  assert.deepEqual(writes, ['Draft']);
  assert.equal(label, 'Changed elsewhere');
});

test('name survives a fresh account object backed by the same mock preference', async () => {
  let label = 'Old';
  const accounts = { get a() { return { incomingServer: {
    get prettyName() { return label; },
    set prettyName(value) { label = value; },
  } }; } };
  await loadApi(accounts).renameAccount('a', '  工作账户 📥 ', 'Old');
  assert.equal(accounts.a.incomingServer.prettyName, '工作账户 📥');
  await loadApi(accounts).renameAccount('a', 'Another', '工作账户 📥');
  assert.equal(label, 'Another');
});

test('the extension schema accepts the optional stale-name guard', () => {
  const [api] = JSON.parse(fs.readFileSync(path.join(root, 'api', 'AccountManager', 'schema.json')));
  const parameters = api.functions.find(f => f.name === 'renameAccount').parameters;
  assert.deepEqual(parameters.map(p => p.name), ['accountId', 'name', 'expectedName']);
  assert.equal(parameters[2].optional, true);
});
