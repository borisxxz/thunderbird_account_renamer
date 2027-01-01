// Executed by thunderbird-check.py in the disposable client's chrome context.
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

async function run() {
  const profile = Services.dirsvc.get("ProfD", Ci.nsIFile);
  check(profile.path.toLowerCase() === options.profile.toLowerCase());
  check(Services.appinfo.appBuildID === options.build);
  check(Services.prefs.getIntPref("app.donation.eoy.version") === 0);
  check(!Services.prefs.getBoolPref("mail.inappnotifications.enabled"));
  check(!Services.prefs.getBoolPref("network.protocol-handler.external.https"));
  if (!Services.io.offline) Services.io.offline = true;
  check(Services.io.offline);

  const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");
  const accounts = [...MailServices.accounts.accounts];
  check(accounts.length === 1 && accounts[0].key === "account1");
  const { incomingServer: server, identities } = accounts[0];
  check(server.type === "none" && identities.length === 1);
  const local = profile.clone();
  local.append("Mail");
  local.append("Local Folders");
  check(server.localPath.equals(local));
  check(identities[0].email === "qa@example.invalid" && identities[0].fullName === "QA Identity");
  if (options.step === "guard") return;

  // The on-disk XPI alone cannot tell us which version Thunderbird activated.
  mark("permanent install " + options.version);
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const addon = await AddonManager.getAddonByID(options.id);
  check(addon?.isActive && !addon.temporarilyInstalled && addon.version === options.version);
  mark("installed update channel");
  check(addon.updateURL === options.feed);

  const root = server.rootFolder;
  if (options.upgrade) {
    mark("existing local folder");
    if (options.step === "baseline") root.createSubfolder("原有目录", null);
    check(root.containsChildNamed("原有目录"));
    if (options.step === "baseline" || options.step === "baseline-loaded") return;
  }

  mark("folder pane");
  const main = Services.wm.getMostRecentWindow("mail:3pane");
  const delay = ms => new Promise(resolve => main.setTimeout(resolve, ms));
  async function wait(test) {
    for (let i = 0; i < 120; i++) {
      const value = await test();
      if (value) return value;
      await delay(50);
    }
    throw new Error(stage);
  }
  const label = "本地测试";
  const restarted = options.step === "restart";
  check(server.prettyName === (restarted ? label : "Synthetic Local"));
  if (!restarted) {
    for (const name of ["Alpha", "Beta", "Gamma"]) root.createSubfolder(name, null);
  }
  check(root.containsChildNamed(restarted ? "已更名" : "Beta"));
  const tabs = main.document.getElementById("tabmail");
  await wait(() => main.SessionStoreManager._restored && main.gMailInit.delayedStartupFinished);
  tabs.switchToTab(0);
  const pane = tabs.currentTabInfo.chromeBrowser.contentWindow;
  const row = name => pane.folderPane.getRowForFolder(root.getChildNamed(name));
  const select = () => pane.folderTree.updateSelection(row("Alpha"));
  await wait(() => pane.folderTree && row("Alpha"));
  select();

  mark("extension startup");
  const { ExtensionParent } = ChromeUtils.importESModule("resource://gre/modules/ExtensionParent.sys.mjs");
  const extension = await wait(() => ExtensionParent.GlobalManager.getExtension(options.id));
  check(extension.manifest.version === options.version &&
    extension.manifest.browser_specific_settings.gecko.update_url === options.feed);
  const bg = await wait(() => [...extension.views].find(v => v.viewType === "background")?.xulBrowser);
  if (options.step === "setup") {
    mark("prepare keyboard test");
    const account = pane.folderPane.getRowForFolder(root);
    if (account.classList.contains("collapsed")) pane.folderTree.expandRow(account);
    pane.folderTree.focus();
    return;
  }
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
    const item = await wait(() => menu.querySelector('menuitem[id$="-_rename-folder"]'));
    if (!clickSubmenu) {
      // Keep the rapid switch test independent of submenu animation time.
      item.doCommand();
      menu.hidePopup();
      return;
    }
    const submenu = item.parentElement;
    const group = submenu.parentElement;
    check(group.label === "Account F2 Renamer" && !group.hidden && !group.disabled);
    check(!item.hidden && !item.disabled);
    group.open = true;
    await wait(() => submenu.state === "open" && item.getBoundingClientRect().width > 0);
    events.synthesizeMouseAtCenter(item, {}, pane);
    await wait(() => menu.state === "closed");
  }
  if (restarted) {
    mark("reopen after restart");
    f2();
    await ready(label);
    mark("zoomed keyboard focus");
    popup().resizeTo(320, 376);
    await wait(() => dialog(({ win }) => win.innerWidth <= 330));
    popup().document.getElementById("requestFrame").browsingContext.fullZoom = 2;
    await wait(() => dialog(({ win }) => win.innerWidth <= 180));
    await edit("  ");
    key("RETURN");
    await wait(() => dialog(({ win, doc }) => {
      const error = doc.getElementById("error");
      const { top, bottom } = error.getBoundingClientRect();
      return error.textContent && top >= 0 && bottom > top && bottom <= win.innerHeight;
    }));
    for (const id of ["name-input", "cancel", "save"]) {
      if (id !== "name-input") key("TAB");
      await wait(() => dialog(({ win, doc }, expected) => {
        const { top, bottom } = doc.activeElement.getBoundingClientRect();
        return doc.activeElement.id === expected && top >= 0 && bottom <= win.innerHeight &&
          doc.documentElement.scrollWidth <= win.innerWidth;
      }, id));
    }
    key("ESCAPE");
    await closed();
    check(server.prettyName === label);
    mark("reopen renamed folder");
    await renameFolder("已更名");
    await ready("已更名");
    key("ESCAPE");
    await closed();
    return;
  }

  // The OS may suppress notification windows even after a successful create().
  // Observe the installed add-on's actual requests and their completion instead.
  await dialog(({ background }) => {
    const api = background.messenger.notifications;
    const create = api.create;
    background.noticeCount = 0;
    api.create = Cu.exportFunction(options => {
      const message = options.message;
      const result = create(options);
      result.then(Cu.exportFunction(() => {
        background.noticeCount++;
        background.noticeText = message;
      }, background));
      return result;
    }, background);
  });
  const notice = () => dialog(({ background }) => ({
    count: background.noticeCount, text: background.noticeText,
  }));
  async function expectNotice(number, pattern) {
    const actual = await wait(async () => {
      const value = await notice();
      return value.count >= number && value;
    });
    check(actual.count === number && pattern.test(actual.text));
  }
  const pending = /Finish or cancel|完成或取消/;

  mark("folder mouse press cancels a pending F2, dismissal allows retry");
  f2();
  await contextMenu("Beta", { holdRightButton: true });
  await wait(() => menu.querySelector('menuitem[id$="-_rename-folder"]'));
  menu.hidePopup();
  await wait(() => menu.state === "closed");
  check(!popup() && (await notice()).count === 0);
  f2();
  await ready("Synthetic Local");
  key("ESCAPE");
  await closed();

  mark("folder menu dismissed while F2 is opening");
  // Hold this one create call until the real folder menu closes. This orders
  // the two events even on headless clients without a native focus change.
  await dialog(({ background }) => {
    const { windows, menus } = background.messenger;
    const create = windows.create;
    windows.create = Cu.exportFunction(options => {
      windows.create = create;
      return new background.Promise(Cu.exportFunction((resolve, reject) => {
        const release = Cu.exportFunction(() => {
          menus.onHidden.removeListener(release);
          create(options).then(resolve, reject);
        }, background);
        menus.onHidden.addListener(release);
        background.waitingForMenu = true;
      }, background));
    }, background);
  });
  f2();
  await wait(() => dialog(({ background }) => background.waitingForMenu));
  await contextMenu("Beta");
  await wait(() => menu.querySelector('menuitem[id$="-_rename-folder"]'));
  menu.hidePopup();
  await wait(() => menu.state === "closed");
  await ready("Synthetic Local");
  await wait(() => dialog(({ doc }) => !doc.getElementById("switch-folder").hidden));
  check(await dialog(({ doc, input }) => doc.activeElement === input &&
    doc.getElementById("switch-name").textContent === "Beta"));
  key("TAB");
  await wait(() => dialog(({ doc }) => doc.activeElement.id === "switch-folder"));
  key("RETURN");
  await ready("Beta");
  check(await dialog(({ doc }) => doc.getElementById("switch-folder").hidden));
  check(server.prettyName === "Synthetic Local" && root.containsChildNamed("Beta"));
  key("ESCAPE");
  await closed();

  mark("F2 followed by a context click");
  f2();
  await renameFolder("Beta");
  await ready("Beta");
  check((await notice()).count === 0);
  key("ESCAPE");
  await closed();

  mark("multiple selection");
  focusPane();
  events.synthesizeMouseAtCenter(row("Beta").querySelector(".name"), { ctrlKey: true }, pane);
  await wait(() => pane.folderTree.selection.size === 2);
  f2();
  await expectNotice(1, /Select exactly one|只选一个/);
  check(!popup());
  await contextMenu("Alpha");
  await wait(() => !menu.querySelector('[id*="account-f2-renamer"]'));
  menu.hidePopup();
  await wait(() => menu.state === "closed");
  await renameFolder("Gamma");
  await ready("Gamma");
  check(pane.folderTree.selection.size === 2);
  key("ESCAPE");
  await closed();
  select();

  mark("switch before editing");
  f2();
  await ready("Synthetic Local");
  await renameFolder("Beta");
  await ready("Beta");
  key("ESCAPE");
  await closed();
  check(server.prettyName === "Synthetic Local");

  mark("draft and cancel");
  f2();
  await ready("Synthetic Local");
  const first = popup();
  await edit("未保存");
  await renameFolder("Beta");
  await expectNotice(2, pending);
  check(first === popup() && await dialog(({ input }) => input.value === "未保存"));
  await dialog(({ doc }) => doc.getElementById("cancel").click());
  await closed();
  check(server.prettyName === "Synthetic Local");

  mark("duplicate folder name and retry");
  await renameFolder("Beta", { clickSubmenu: true });
  await ready("Beta");
  await edit("Alpha");
  key("RETURN");
  await wait(() => dialog(({ doc }) => doc.getElementById("error").textContent.includes("already exists")));
  check(await dialog(({ doc, input }) => doc.activeElement === input && input.value === "Alpha" && !input.disabled));
  await edit("已更名");
  key("RETURN");
  await closed();
  check(root.containsChildNamed("已更名") && !root.containsChildNamed("Beta"));

  mark("IME candidate selection");
  f2();
  await ready("Synthetic Local");
  const current = popup();
  await dialog(({ input }) => {
    input.addEventListener("compositionstart", () => { input.dataset.composing = "yes"; }, { once: true });
  });
  events.synthesizeComposition({ type: "compositionstart", key: { key: "b" } }, current);
  await wait(() => dialog(({ input }) => input.dataset.composing === "yes"));
  check(await dialog(({ win }) => win.beginRenameSwitch() === null));
  const preedit = () => events.synthesizeCompositionChange({
    composition: { string: "ben", clauses: [{ length: 3, attr: Ci.nsITextInputProcessor.ATTR_RAW_CLAUSE }] },
    caret: { start: 3, length: 0 },
  }, current);
  preedit();
  await ready("ben");
  events.synthesizeComposition({ type: "compositioncommit", data: "",
    key: { key: "KEY_Escape", doNotMarkKeydownAsProcessed: true } }, current);
  await ready("");
  preedit();
  await ready("ben");
  events.synthesizeComposition({ type: "compositioncommit", data: label,
    key: { key: "KEY_Enter", doNotMarkKeydownAsProcessed: true } }, current);
  await ready(label);
  check(server.prettyName === "Synthetic Local");

  mark("repeat Enter and switch while saving");
  // Hold just this popup's write so a second request reliably overlaps it.
  // Releasing it still calls the real Experiment API.
  await dialog(({ win }) => {
    const api = win.messenger.AccountManager;
    const rename = api.renameAccount;
    win.writeCount = 0;
    api.renameAccount = Cu.exportFunction((...args) => {
      win.writeCount++;
      return new win.Promise(Cu.exportFunction((resolve, reject) => {
        win.releaseWrite = Cu.exportFunction(() => rename(...args).then(resolve, reject), win);
      }, win));
    }, win);
  });
  key("RETURN");
  key("RETURN");
  await wait(() => dialog(({ win, input }) => input.disabled && !!win.releaseWrite));
  key("ESCAPE");
  await renameFolder("Gamma");
  await expectNotice(3, pending);
  check(popup() === current && await dialog(({ win, input }) => win.writeCount === 1 && input.disabled));
  await dialog(({ win }) => { win.releaseWrite(); });
  await closed();
  check(server.prettyName === label);
  Services.prefs.savePrefFile(null);
}

run().then(() => finish({ ok: true, stage }), () => finish({ ok: false, stage }));
