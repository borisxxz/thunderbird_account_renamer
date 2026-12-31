// Run only by thunderbird-update.py in a new, account-free test client.
const [options, finish] = arguments;
const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
const prefs = Services.prefs;
const timer = "app.update.lastUpdateTime.addon-background-update-timer";
const lastCheck = () => prefs.getIntPref(timer, 0);
const events = [];
let stage = "profile guard";

function record(label) {
  stage = label;
  events.push(new Date().toISOString() + " " + label);
  dump("RENAMER-STAGE " + label + "\n");
}

function check(value, label) {
  if (!value) {
    stage = label;
    throw new Error(label);
  }
}

async function run() {
  const profile = Services.dirsvc.get("ProfD", Ci.nsIFile).path;
  check(profile.toLowerCase() === options.profile.toLowerCase(), "profile");
  check(Services.appinfo.appBuildID === options.build, "client build");
  check(!MailServices.accounts.allServers.length && !MailServices.accounts.allIdentities.length, "mail data");
  check(!prefs.getIntPref("app.donation.eoy.version") && !prefs.getBoolPref("mail.inappnotifications.enabled") &&
    !prefs.getBoolPref("network.protocol-handler.external.https"), "startup settings");
  check(Services.io.offline && AddonManager.updateEnabled && AddonManager.autoUpdateDefault, "initial settings");
  check(prefs.getIntPref("extensions.update.interval") === 86400 &&
    !prefs.prefHasUserValue("extensions.update.interval"), "default interval");
  const addon = await AddonManager.getAddonByID(options.id);
  if (options.step === "guard") {
    check(!addon && !lastCheck(), "new profile");
    return;
  }
  check(addon?.isActive && !addon.temporarilyInstalled && AddonManager.shouldAutoUpdate(addon), "active install");
  if (options.step === "restart") {
    check(lastCheck() === options.tick && options.tick > 0, "persisted timer");
    check(addon.version === options.new && addon.sourceURI.spec === options.link, "persisted update");
    record("restart " + addon.version + " active");
    return;
  }
  check(options.step === "scheduled" && !lastCheck() && addon.version === options.old &&
    (addon.permissions & AddonManager.PERM_CAN_UPGRADE),
    "eligible previous release");
  record("permanent install " + addon.version);

  // Observe the normal timer. Never invoke findUpdates or change the last-check timestamp.
  const seen = new Set();
  function note(event) {
    seen.add(event);
    record(event);
  }
  const topics = ["addons-background-update-start", "addons-background-update-complete",
    "http-on-modify-request", "http-on-examine-response"];
  const observer = {
    observe(subject, topic) {
      if (topic === "nsPref:changed") {
        if (lastCheck() > 0) note("timer");
        return;
      }
      if (topic.startsWith("addons-")) {
        note(topic);
        return;
      }
      const request = subject.QueryInterface(Ci.nsIHttpChannel);
      const source = request.originalURI.spec;
      const kind = source === options.feed ? "manifest" : source === options.link ? "XPI" : null;
      // Restrict the online window to this channel's two public URLs and CDN redirects.
      if (!seen.has("timer") || !seen.has("addons-background-update-start") || !kind ||
          !request.URI.schemeIs("https") || !options.hosts.includes(request.URI.host) ||
          ![-1, 443].includes(request.URI.port)) {
        if (topic === "http-on-modify-request") request.cancel(Components.results.NS_BINDING_ABORTED);
        return;
      }
      if (topic === "http-on-modify-request") {
        record(kind + " request " + request.URI.host);
      } else if (request.responseStatus === 200) {
        note(kind + " HTTP 200");
      } else {
        record(kind + " HTTP " + request.responseStatus);
      }
    },
  };
  const listener = {
    onDownloadStarted(install) {
      if (install.existingAddon?.id === options.id && install.sourceURI.spec === options.link &&
          install.version === options.new) note("download " + options.link);
    },
    onInstallEnded(install, updated) {
      if (updated.id === options.id && updated.version === options.new) note("installed " + updated.version);
    },
  };
  for (const topic of topics) Services.obs.addObserver(observer, topic);
  prefs.addObserver(timer, observer);
  AddonManager.addInstallListener(listener);
  try {
    // Use the machine's configured network only after installing the request filter.
    prefs.setIntPref("network.proxy.type", 5);
    Services.io.offline = false;
    const main = Services.wm.getMostRecentWindow("mail:3pane");
    const deadline = Date.now() + 70000;
    const installed = "installed " + options.new;
    const { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
    // Install listeners can fire before the new background page is running.
    while (Date.now() < deadline) {
      await new Promise(resolve => main.setTimeout(resolve, 250));
      if (!seen.has(installed) || !seen.has("addons-background-update-complete")) continue;
      const current = await AddonManager.getAddonByID(options.id);
      const extension = ExtensionParent.GlobalManager.getExtension(options.id);
      if (current?.isActive && current.version === options.new && extension?.manifest.version === options.new &&
          [...extension.views].some(view => view.viewType === "background" && view.xulBrowser)) {
        note("background active");
        break;
      }
    }
    for (const event of ["timer", "addons-background-update-start", "manifest HTTP 200",
      "download " + options.link, "XPI HTTP 200", installed, "addons-background-update-complete", "background active"]) {
      check(seen.has(event), "missing " + event);
    }
  } finally {
    Services.io.offline = true;
    prefs.setIntPref("network.proxy.type", 1);
    AddonManager.removeInstallListener(listener);
    prefs.removeObserver(timer, observer);
    for (const topic of topics) Services.obs.removeObserver(observer, topic);
  }
}

run().then(() => finish({ ok: true, tick: lastCheck(), events }),
  () => finish({ ok: false, stage, events }));
