// Only a temporary two-account profile may connect to the loopback fixture.
async function run() {
  const { profile, MailServices } = checkProfile();
  const { accounts } = MailServices;
  mark("loopback guard");
  check(accounts.accounts.length === 2 && accounts.allServers.length === 2 && accounts.allIdentities.length === 1);
  const local = accounts.getAccount("account1").incomingServer;
  const { incomingServer: server, identities } = accounts.getAccount("account2");
  const path = (parent, child) => {
    const folder = profile.clone();
    folder.append(parent);
    folder.append(child);
    return folder;
  };
  check(local.type === "none" && local.localPath.equals(path("Mail", "Local Folders")));
  check(server.type === "imap" && server.localPath.equals(path("ImapMail", "loopback")));
  check((server.hostname ?? server.hostName) === "127.0.0.1" && (server.username ?? server.userName) === "qa");
  check(server.port === options.port && options.port > 1024 && server.socketType === 0);
  check(identities.length === 1 && identities[0].email === "qa@example.invalid" && identities[0].fullName === "QA Identity");
  check(Services.prefs.getBoolPref("network.dns.disabled") && !Services.prefs.getBoolPref("extensions.update.enabled"));
  if (options.step === "guard") return;

  const writer = options.step === "deny" || options.step === "rename";
  const label = "本机标签";
  const root = server.rootFolder;
  const after = options.step === "after";
  mark("saved account and folder state");
  check(server.prettyName === (options.step === "rename" ? label : "Synthetic IMAP"));
  if (writer) await checkAddon();
  if (after) check(root.containsChildNamed("Project") && !root.containsChildNamed(options.name));
  const { pane, row } = await folderPane(root);

  // Keep the dead proxy and DNS restrictions. Block even local HTTP during IMAP discovery.
  const block = subject => subject.QueryInterface(Ci.nsIHttpChannel).cancel(Components.results.NS_BINDING_ABORTED);
  Services.obs.addObserver(block, "http-on-modify-request");
  try {
    mark("IMAP discovery");
    // Thunderbird asks for a password before reading the PREAUTH greeting.
    server.password = "loopback";
    Services.io.offline = false;
    server.performExpand(main.msgWindow);
    const account = await wait(() => pane.folderPane.getRowForFolder(root));
    if (account.classList.contains("collapsed")) pane.folderTree.expandRow(account);
    const expected = after ? options.name : "Project";
    await wait(() => root.containsChildNamed(expected) && row(expected));
    check(!root.containsChildNamed("Denied"));
    if (!writer) {
      mark("second client folder list");
      await wait(() => !root.containsChildNamed(after ? "Project" : options.name));
      check(server.prettyName === "Synthetic IMAP");
      return;
    }

    // Reopen even a restored selection. A late SELECT can rebuild the folder
    // pane while the context menu is being opened.
    mark("IMAP folder loaded");
    const project = root.getChildNamed("Project");
    let loaded = false;
    const listener = {
      onFolderEvent(folder, event) {
        if (event === "FolderLoaded" && folder.URI === project.URI) loaded = true;
      },
    };
    pane.folderTree.updateSelection(account);
    MailServices.mailSession.AddFolderListener(listener, Ci.nsIFolderListener.event);
    try {
      pane.folderTree.updateSelection(row("Project"));
      await wait(() => loaded && pane.folderTree.selectedRow === row("Project"));
    } finally {
      MailServices.mailSession.RemoveFolderListener(listener);
    }
    const { dialog, zoomDialog, f2, ready, edit, key, closed, renameFolder } = await controls(pane, row);
    mark("open IMAP account dialog with F2");
    f2();
    await ready(options.step === "deny" ? "Synthetic IMAP" : label);
    if (options.step === "deny") {
      mark("save local IMAP account name");
      await edit(label);
      key("RETURN");
    } else {
      mark("dismiss IMAP account dialog with Escape");
      key("ESCAPE");
    }
    await closed();
    mark("local account labels and sender identity");
    check(server.prettyName === label && local.prettyName === "Synthetic Local");
    check(identities[0].email === "qa@example.invalid" && identities[0].fullName === "QA Identity");

    mark("IMAP folder menu");
    await renameFolder("Project", { clickSubmenu: true });
    mark("original IMAP name");
    await ready("Project");
    if (options.step === "deny") {
      mark("server rejection and recovery");
      await zoomDialog();
      await edit("Denied");
      key("RETURN");
      await wait(() => dialog(({ input, doc }) => input?.disabled && doc.getElementById("cancel").disabled));
      await wait(() => dialog(({ doc, input }) => input?.readOnly && !input.disabled &&
        /核对文件夹|Check the folder name/.test(doc.getElementById("error").textContent)), 16000);
      mark("copyable draft and visible warning");
      check(await dialog(({ win, doc, input }) => {
        const warning = doc.getElementById("error").getBoundingClientRect();
        const save = doc.getElementById("save");
        return input.value === "Denied" && doc.activeElement === input && input.selectionStart === 0 &&
          input.selectionEnd === input.value.length && doc.getElementById("current").textContent === "Project" &&
          save.hidden && save.disabled && input.getBoundingClientRect().top >= 0 &&
          warning.height > 0 && warning.bottom <= win.innerHeight && doc.documentElement.scrollWidth <= win.innerWidth;
      }));
      key("RETURN");
      key("TAB");
      await wait(() => dialog(({ win, doc }) => {
        const { top, bottom } = doc.activeElement.getBoundingClientRect();
        return doc.activeElement.id === "cancel" && top >= 0 && bottom <= win.innerHeight;
      }));
      key("ESCAPE");
      await closed();
      check(root.containsChildNamed("Project") && !root.containsChildNamed("Denied"));
    } else {
      mark("successful IMAP rename");
      await edit(options.name);
      key("RETURN");
      await closed();
      check(!root.containsChildNamed("Project") && root.containsChildNamed(options.name));
      mark("renamed IMAP folder menu");
      await renameFolder(options.name, { clickSubmenu: true });
      mark("renamed IMAP folder dialog");
      await ready(options.name);
      key("ESCAPE");
      await closed();
    }
    check(server.prettyName === label);
    Services.prefs.savePrefFile(null);
  } finally {
    Services.io.offline = true;
    Services.obs.removeObserver(block, "http-on-modify-request");
  }
}

run().then(() => finish({ ok: true, stage }), () => finish({ ok: false, stage }));
