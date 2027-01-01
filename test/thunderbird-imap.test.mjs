import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = ['thunderbird-ui.js', 'thunderbird-imap.js']
  .map(file => readFileSync(new URL(file, import.meta.url), 'utf8')).join('\n');

// Exercise the reader's safety and cache checks without launching Thunderbird.
async function observe({ hostname = '127.0.0.1', port = 50123, extraAccount = false, mailDir = 'loopback',
  cached = 'Project', listed = ['测试目录'], fail = false } = {}) {
  let clock = 0, wentOnline = false, blocked = false;
  const options = { step: 'after', profile: 'qa', build: '123', port: 50123, name: '测试目录' };
  const observers = new Map();
  const path = value => ({ path: value, clone() { return path(this.path); },
    append(part) { this.path += '/' + part; }, equals(other) { return other.path === this.path; } });
  let names = [cached];
  const server = {
    type: 'imap', hostname, port, username: 'qa', socketType: 0, prettyName: 'Synthetic IMAP',
    localPath: path('qa/ImapMail/' + mailDir),
    rootFolder: { containsChildNamed: name => names.includes(name), getChildNamed: name => name },
    performExpand() {
      observers.get('http-on-modify-request')({ QueryInterface() { return this; }, cancel() { blocked = true; } });
      if (fail) throw new Error('discovery failed');
      names = listed;
    },
  };
  const accounts = {
    account1: { incomingServer: { type: 'none', localPath: path('qa/Mail/Local Folders') } },
    account2: { incomingServer: server, identities: [{ email: 'qa@example.invalid', fullName: 'QA Identity' }] },
  };
  const MailServices = { accounts: { accounts: Object.values(accounts), allIdentities: accounts.account2.identities,
    allServers: extraAccount ? [{}, {}, {}] : [{}, {}], getAccount: key => accounts[key] } };
  const pane = { folderPane: { getRowForFolder: () => ({ classList: { contains: () => false } }) } };
  const tabs = { switchToTab() {}, currentTabInfo: { chromeBrowser: { contentWindow: pane } } };
  const main = { document: { getElementById: () => tabs }, setTimeout(fn, ms) { clock += ms; fn(); },
    SessionStoreManager: { _restored: true }, gMailInit: { delayedStartupFinished: true } };
  const Services = {
    io: { get offline() { return this.value ?? true; },
      set offline(value) { this.value = value; if (!value) wentOnline = true; } },
    wm: { getMostRecentWindow: () => main }, appinfo: { appBuildID: '123' },
    dirsvc: { get: () => path('qa') },
    prefs: { getIntPref: () => 0, getBoolPref: key => key === 'network.dns.disabled' },
    obs: { addObserver: (cb, topic) => observers.set(topic, cb), removeObserver: (_, topic) => observers.delete(topic) },
  };
  const result = await new Promise(resolve => vm.runInNewContext(source, {
    arguments: [options, resolve], Services, dump() {}, Ci: {}, Components: { results: {} },
    Date: { now: () => clock }, ChromeUtils: { importESModule: () => ({ MailServices }) },
  }));
  assert.ok(Services.io.offline && !observers.size);
  return { ...result, wentOnline, blocked };
}

test('the IMAP client stays offline for any unexpected server, port or mail path', async () => {
  for (const config of [{ hostname: 'mail.example.invalid' }, { port: 143 }, { extraAccount: true }, { mailDir: 'other' }]) {
    const result = await observe(config);
    assert.equal(result.ok, false);
    assert.equal(result.wentOnline, false);
    assert.equal(result.stage, 'loopback guard');
  }
});

test('the second profile must replace a cached old name and block HTTP even when discovery fails', async () => {
  assert.equal((await observe()).ok, true);
  assert.equal((await observe({ cached: '测试目录' })).wentOnline, false);
  for (const config of [{ listed: ['Project'] }, { listed: ['Project', '测试目录'] }, { fail: true }]) {
    const result = await observe(config);
    assert.equal(result.ok, false);
    assert.equal(result.wentOnline, true);
    assert.equal(result.blocked, true);
  }
});
