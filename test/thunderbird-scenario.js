// Check the local-only account before driving the installed extension.
async function run() {
  const { profile, MailServices } = checkProfile();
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

  await checkAddon();
  const root = server.rootFolder;
  if (options.upgrade) {
    mark("existing local folder");
    if (options.step === "baseline") root.createSubfolder("原有目录", null);
    check(root.containsChildNamed("原有目录"));
    if (options.step === "baseline" || options.step === "baseline-loaded") return;
  }

  const label = "本地测试";
  const restarted = options.step === "restart";
  check(server.prettyName === (restarted ? label : "Synthetic Local"));
  if (!restarted) {
    for (const name of ["Alpha", "Beta", "Gamma"]) root.createSubfolder(name, null);
  }
  check(root.containsChildNamed(restarted ? "已更名" : "Beta"));
  const { pane, row } = await folderPane(root);
  const select = () => pane.folderTree.updateSelection(row("Alpha"));
  await wait(() => pane.folderTree && row("Alpha"));
  select();

  const { events, dialog, popup, zoomDialog, closed, ready, edit, key, focusPane, f2, menu, contextMenu, renameFolder } =
    await controls(pane, row);
  if (options.step === "setup") {
    mark("prepare keyboard test");
    const account = pane.folderPane.getRowForFolder(root);
    if (account.classList.contains("collapsed")) pane.folderTree.expandRow(account);
    pane.folderTree.focus();
    return;
  }
  if (restarted) {
    mark("reopen after restart");
    f2();
    await ready(label);
    mark("zoomed keyboard focus");
    await zoomDialog();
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
