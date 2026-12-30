import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const implSource = fs.readFileSync(path.join(root, 'api', 'AccountManager', 'implementation.js'), 'utf8');

class ExtensionError extends Error {}

function loadApi(accounts) {
  const ctx = {
    ExtensionCommon: {
      ExtensionAPI: class {},
    },
    ChromeUtils: {
      importESModule(url) {
        if (url === 'resource://gre/modules/ExtensionUtils.sys.mjs') {
          return { ExtensionUtils: { ExtensionError } };
        }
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
  return new ctx.AccountManager().getAPI({}).AccountManager;
}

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
