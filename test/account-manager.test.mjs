import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const implSource = fs.readFileSync(path.join(root, 'api', 'AccountManager', 'implementation.js'), 'utf8');

function loadApi(accounts) {
  const ctx = {
    ExtensionCommon: {
      ExtensionAPI: class {},
      ExtensionError: class ExtensionError extends Error {},
    },
    ChromeUtils: {
      importESModule() {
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
