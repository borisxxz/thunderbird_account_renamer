// Shared by the offline and loopback scenarios in a disposable client's chrome context.
const [options, finish] = arguments;
let stage = "profile";

function mark(name) {
  stage = name;
  // A stalled client cannot return a stage via the WebDriver callback.
  dump("RENAMER-STAGE " + options.step + " / " + name + "\n");
}

function check(value) {
  if (!value) throw new Error(stage);
}

function checkProfile() {
  const profile = Services.dirsvc.get("ProfD", Ci.nsIFile);
  check(profile.path.toLowerCase() === options.profile.toLowerCase());
  check(Services.appinfo.appBuildID === options.build);
  check(Services.prefs.getIntPref("app.donation.eoy.version") === 0);
  check(!Services.prefs.getBoolPref("mail.inappnotifications.enabled"));
  check(!Services.prefs.getBoolPref("network.protocol-handler.external.https"));
  if (!Services.io.offline) Services.io.offline = true;
  check(Services.io.offline);

  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  return { profile, MailServices };
}

async function checkAddon() {
  // The on-disk XPI alone cannot tell us which version Thunderbird activated.
  mark("permanent install " + options.version);
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const addon = await AddonManager.getAddonByID(options.id);
  check(addon?.isActive && !addon.temporarilyInstalled && addon.version === options.version);
  mark("installed update channel");
  check(addon.updateURL === options.feed);
}

const main = Services.wm.getMostRecentWindow("mail:3pane");
const delay = ms => new Promise(resolve => main.setTimeout(resolve, ms));
async function wait(test, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  do {
    const value = await test();
    if (value) return value;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error(stage);
}

async function folderPane(root) {
  mark("folder pane");
  const tabs = main.document.getElementById("tabmail");
  await wait(() => main.SessionStoreManager._restored && main.gMailInit.delayedStartupFinished);
  tabs.switchToTab(0);
  const pane = tabs.currentTabInfo.chromeBrowser.contentWindow;
  const row = name => pane.folderPane.getRowForFolder(root.getChildNamed(name));
  return { pane, row };
}

async function controls(pane, row) {
  mark("extension startup");
  const { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
  const extension = await wait(() => ExtensionParent.GlobalManager.getExtension(options.id));
  check(extension.manifest.version === options.version &&
    extension.manifest.browser_specific_settings.gecko.update_url === options.feed);
  const bg = await wait(() => [...extension.views].find(v => v.viewType === "background")?.xulBrowser);
  const events = { document: main.document, navigator: main.navigator, KeyboardEvent: main.KeyboardEvent,
    Ci, Cc, Cu, ChromeUtils, Services };
  events.window = events;
  Object.defineProperty(events, "Components", { value: Components });
  Services.scriptloader.loadSubScript("chrome://remote/content/external/EventUtils.js", events);

  // Query the installed extension's own views from its background frame. Only
  // fixed test functions and synthetic values are passed across this boundary.
  let serial = 0;
  function dialog(action, arg) {
    const mm = bg.messageManager;
    const channel = "renamer-test-" + ++serial;
    const src = `(() => {
      const respond = value => sendAsyncMessage(${JSON.stringify(channel)}, value);
      try {
        const background = content.wrappedJSObject;
        const api = background.messenger;
        if (api.runtime.id !== ${JSON.stringify(options.id)}) throw new Error();
        const views = api.extension.getViews().filter(w => w.location.pathname === "/rename.html");
        if (views.length > 1) throw new Error();
        const win = views[0]?.wrappedJSObject ?? views[0];
        const doc = views[0]?.document;
        const input = doc?.getElementById("name-input");
        respond({ ok: true, result: (${action.toString()})({ background, win, doc, input }, ${JSON.stringify(arg)}) });
      } catch { respond({ ok: false }); }
    })()`;
    return new Promise((resolve, reject) => {
      function receive({ data }) {
        mm.removeMessageListener(channel, receive);
        main.clearTimeout(timer);
        if (data.ok) resolve(data.result);
        else reject(new Error(stage));
      }
      const timer = main.setTimeout(() => receive({ data: { ok: false } }), 5000);
      mm.addMessageListener(channel, receive);
      mm.loadFrameScript("data:application/javascript;charset=UTF-8," + encodeURIComponent(src), false);
    });
  }

  const popup = () => Services.wm.getMostRecentWindow("mail:extensionPopup");
  async function zoomDialog() {
    popup().resizeTo(320, 376);
    await wait(() => dialog(({ win }) => win.innerWidth <= 330));
    popup().document.getElementById("requestFrame").browsingContext.fullZoom = 2;
    await wait(() => dialog(({ win }) => win.innerWidth <= 180));
  }
  async function closed() {
    // The native popup and its extension view can disappear on different turns.
    await wait(() => !popup() && dialog(({ win }) => !win));
    main.focus();
    await wait(() => Services.focus.activeWindow === main);
  }
  const ready = name => wait(() => dialog(({ input, doc }, expected) => input && !input.disabled &&
    doc.readyState === "complete" && input.value === expected && doc.activeElement === input, name));
  const edit = name => dialog(({ input }, value) => { input.value = value; }, name);
  const key = (name, target = popup()) => events.synthesizeKey("VK_" + name, {}, target);
  function focusPane() {
    main.focus();
    pane.folderTree.focus();
  }
  function f2() {
    focusPane();
    key("F2", main);
  }
  const menu = pane.document.getElementById("folderPaneContext");
  async function contextMenu(name, { holdRightButton = false } = {}) {
    focusPane();
    // Returning from an existing dialog can activate the main window asynchronously.
    // Keep the initial F2 and mouse press on the same turn when it is already active.
    if (Services.focus.activeWindow !== main) await wait(() => Services.focus.activeWindow === main);
    const target = row(name).querySelector(".name");
    const fire = type => events.synthesizeMouseAtCenter(target, { type, button: 2 }, pane);
    fire("mousedown");
    if (holdRightButton) {
      // Leave time for an uncancelled F2 to take focus before menus.onShown.
      await delay(250);
      check(!popup());
    }
    fire("mouseup");
    if (menu.state === "closed") fire("contextmenu");
    await wait(() => menu.state === "open");
  }
  async function renameFolder(name, { clickSubmenu = false } = {}) {
    await contextMenu(name);
    const findItem = () => menu.querySelector('menuitem[id$="-_rename-folder"]');
    if (!clickSubmenu) {
      // Keep the rapid switch test independent of submenu animation time.
      const item = await wait(findItem);
      item.doCommand();
      menu.hidePopup();
      return;
    }
    // menus.refresh() can replace the entire group as its submenu opens.
    // Resolve the live item on each poll, then send exactly one click.
    const item = await wait(() => {
      const current = findItem();
      if (!current) return false;
      const submenu = current.parentElement;
      const group = submenu.parentElement;
      check(group.label === "Account F2 Renamer" && !group.hidden && !group.disabled);
      check(!current.hidden && !current.disabled);
      if (submenu.state === "closed") group.open = true;
      return submenu.state === "open" && current.getBoundingClientRect().width > 0 && current;
    });
    events.synthesizeMouseAtCenter(item, {}, pane);
    await wait(() => menu.state === "closed");
  }
  return { events, dialog, popup, zoomDialog, closed, ready, edit, key, focusPane, f2, menu, contextMenu, renameFolder };
}
