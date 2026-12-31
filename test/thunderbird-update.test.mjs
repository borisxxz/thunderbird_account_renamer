import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./thunderbird-update.js', import.meta.url), 'utf8');
const options = {
  profile: 'qa', build: '123', old: '1', new: '2', id: 'test@example.invalid',
  hosts: ['test.invalid', 'cdn.invalid'], feed: 'https://test.invalid/updates.json',
  link: 'https://test.invalid/2.xpi', step: 'scheduled',
};

// Simulate only host events. No client, network or wall-clock delay is needed.
async function observe({ timer = true, host = 'cdn.invalid', link = options.link, port = -1,
  feedStatus = 200, xpiStatus = 200, account = false, step = 'scheduled', saved = 0, running = true } = {}) {
  let clock = 0, tick = saved, prefObserver, listener, proxy = 1;
  const observers = new Map(), blocked = [];
  const addon = { id: options.id, isActive: true, permissions: 1, sourceURI: { spec: link },
    version: step === 'restart' ? options.new : options.old };
  const AddonManager = {
    updateEnabled: true, autoUpdateDefault: true, PERM_CAN_UPGRADE: 1,
    async getAddonByID() { return addon; }, shouldAutoUpdate: () => true,
    addInstallListener(value) { listener = value; }, removeInstallListener() { listener = null; },
  };
  const ExtensionParent = { GlobalManager: { getExtension: () => ({
    manifest: { version: options.new }, views: running ? [{ viewType: 'background', xulBrowser: {} }] : [],
  }) } };
  const MailServices = { accounts: { allServers: account ? [{}] : [], allIdentities: [] } };
  const send = (topic, subject = null) => observers.get(topic).observe(subject, topic);
  function request(url, target, responseStatus, targetPort = -1) {
    let cancelled = false;
    const channel = {
      QueryInterface() { return this; }, responseStatus, originalURI: { spec: url },
      URI: { host: target, schemeIs: scheme => scheme === 'https', port: targetPort },
      cancel() { cancelled = true; blocked.push(target); },
    };
    send('http-on-modify-request', channel);
    if (!cancelled) send('http-on-examine-response', channel);
  }
  function notify() {
    clock = 80000; // Complete a single poll, even if the requested evidence never arrives.
    if (timer) {
      tick = 100;
      prefObserver.observe(null, 'nsPref:changed');
    }
    send('addons-background-update-start');
    request(options.feed, options.hosts[0], feedStatus);
    listener.onDownloadStarted({ existingAddon: addon, version: options.new, sourceURI: { spec: link } });
    send('addons-background-update-complete');
    request(link, host, xpiStatus, port);
    // An install alone must not pass a test for scheduled delivery.
    addon.version = options.new;
    listener.onInstallEnded(null, addon);
  }
  const Services = {
    io: { offline: true }, dirsvc: { get: () => ({ path: options.profile }) },
    appinfo: { appBuildID: options.build },
    wm: { getMostRecentWindow: () => ({ setTimeout(resolve) { notify(); resolve(); } }) },
    obs: { addObserver: (observer, topic) => observers.set(topic, observer),
      removeObserver: (_, topic) => observers.delete(topic) },
    prefs: {
      getBoolPref: () => false, prefHasUserValue: () => false,
      getIntPref(key) { return key === 'extensions.update.interval' ? 86400 : key.includes('lastUpdateTime') ? tick : 0; },
      setIntPref(key, value) { assert.equal(key, 'network.proxy.type'); proxy = value; },
      addObserver(_, observer) { prefObserver = observer; }, removeObserver() { prefObserver = null; },
    },
  };
  const result = await new Promise(resolve => vm.runInNewContext(source, {
    arguments: [{ ...options, step, tick: 100 }, resolve], Services, dump() {}, Ci: {},
    ChromeUtils: { importESModule: () => ({ AddonManager, ExtensionParent, MailServices }) },
    Date: class extends Date { static now() { return clock; } }, Components: { results: {} },
  }));
  assert.ok(Services.io.offline && !observers.size && !listener && !prefObserver);
  assert.equal(proxy, 1);
  return { ...result, blocked };
}

test('a scheduled update needs a timer, both responses and an active background', async () => {
  assert.equal((await observe()).ok, true);
  assert.equal((await observe({ timer: false })).stage, 'missing timer');
  assert.equal((await observe({ feedStatus: 404 })).stage, 'missing manifest HTTP 200');
  assert.equal((await observe({ xpiStatus: 503 })).stage, 'missing XPI HTTP 200');
  assert.equal((await observe({ running: false })).stage, 'missing background active');
});

test('a different update link, CDN or port cannot pass by reporting the right version', async () => {
  for (const input of [{ host: 'other.invalid' }, { link: options.link + '.other' }, { port: 8443 }]) {
    const result = await observe(input);
    assert.equal(result.ok, false);
    assert.equal(result.blocked.length, 1);
  }
});

test('mail accounts and a profile with an existing timer are rejected before going online', async () => {
  assert.equal((await observe({ account: true })).stage, 'mail data');
  assert.equal((await observe({ saved: 99 })).stage, 'eligible previous release');
});

test('a restart must retain both the timer and the channel-specific source', async () => {
  const restart = { step: 'restart', saved: 100 };
  assert.equal((await observe(restart)).ok, true);
  assert.equal((await observe({ ...restart, saved: 0 })).stage, 'persisted timer');
  assert.equal((await observe({ ...restart, link: 'https://other.invalid' })).stage, 'persisted update');
});
