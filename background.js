"use strict";

// ---------- i18n ----------
const MESSAGES = {
  "en": {
    menuRenameAccount: "Rename account (F2)",
    menuRenameFolder: "Rename folder",
    menuCopyAddress: "Copy email address",
    notifyCopied: "Copied: {address}",
    notifyNoAddress: "This account has no email address.",
    notifyNoSelection: "Select exactly one account or one of its folders in the folder pane.",
    notifyPendingRename: "Finish or cancel the current rename before switching targets.",
  },
  "zh-CN": {
    menuRenameAccount: "重命名账户（F2）",
    menuRenameFolder: "重命名文件夹",
    menuCopyAddress: "复制邮箱地址",
    notifyCopied: "已复制：{address}",
    notifyNoAddress: "该账户没有邮箱地址。",
    notifyNoSelection: "请在左侧文件夹面板中只选一个账户或其下的一个文件夹。",
    notifyPendingRename: "请先完成或取消当前改名，再切换目标。",
  }
};

const lang = (navigator.language || "en").startsWith("zh") ? "zh-CN" : "en";
function t(key, params) {
  let text = MESSAGES[lang][key] ?? MESSAGES.en[key] ?? key;
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

function notify(message) {
  messenger.notifications.create({
    type: "basic",
    title: "Account F2 Renamer",
    message,
    iconUrl: messenger.runtime.getURL("icons/icon-48.png")
  });
}

// ---------- rename window ----------
let renameWindowId = null;
let renameTargetKey = null;
let windowQueue = Promise.resolve();
// F2 resolves its target asynchronously, before it can join the window queue.
let latestRenameRequest = 0;

function openRenameWindow(kind, ref) {
  // F2 and the context menu may fire again before windows.create returns an ID.
  const opening = windowQueue.then(() => focusOrCreateRenameWindow(kind, ref));
  windowQueue = opening.catch(() => {}); // The caller receives the original error.
  return opening;
}

async function lockRenameDialog(windowId) {
  // windows.create can resolve before the view exists or has read its name.
  // Only retry a missing hook. A refusal (draft, save or error) is final.
  for (const delay of [0, 25, 50, 100, 200, 400]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (renameWindowId !== windowId) return null;
    const views = messenger.extension.getViews({ windowId });
    if (views.length > 1) return null;
    if (views[0]?.beginRenameSwitch) return views[0].beginRenameSwitch();
  }
  return null;
}

async function focusOrCreateRenameWindow(kind, ref) {
  const targetKey = `${kind}:${ref}`;
  const windowId = renameWindowId;
  if (windowId !== null) {
    const switching = renameTargetKey !== targetKey;
    let unlock;
    if (switching) {
      try {
        unlock = await lockRenameDialog(windowId);
      } catch { /* An unavailable view may still contain a draft. */ }
    }
    try {
      if (renameWindowId === windowId && typeof unlock !== "function") {
        await messenger.windows.update(windowId, { focused: true });
        if (switching) notify(t("notifyPendingRename"));
        return;
      }
      if (renameWindowId === windowId) await messenger.windows.remove(windowId);
    } catch (error) {
      if (typeof unlock === "function") {
        try { unlock(); } catch { /* The window may have closed in the meantime. */ }
      }
      // A failed focus or close doesn't mean the window is gone. Recover if it
      // closed before windows.create returned and onRemoved missed its ID.
      let open = true;
      try {
        const popups = await messenger.windows.getAll({ windowTypes: ["popup"] });
        open = popups.some(win => win.id === windowId);
      } catch { /* Keep the tracked dialog until we can verify its removal. */ }
      if (open && renameWindowId === windowId) {
        notify(String(error.message || error));
        return;
      }
    }
    renameWindowId = null;
    renameTargetKey = null;
  }
  const url = messenger.runtime.getURL(`rename.html?kind=${kind}&ref=${encodeURIComponent(ref)}`);
  // Thunderbird 128 needs explicit permission for the popup's window.close().
  const win = await messenger.windows.create({ type: "popup", url, width: 460, height: 376, allowScriptsToClose: true });
  renameWindowId = win.id;
  renameTargetKey = targetKey;
}

messenger.windows.onRemoved.addListener((windowId) => {
  if (windowId === renameWindowId) {
    renameWindowId = null;
    renameTargetKey = null;
  }
});

// ---------- F2 shortcut ----------
const singleFolder = folders => Array.isArray(folders) && folders.length === 1 ? folders[0] : null;
messenger.commands.onCommand.addListener(async (command) => {
  if (command !== "rename-account") return;
  const request = ++latestRenameRequest;
  try {
    const folder = singleFolder(await messenger.mailTabs.getSelectedFolders());
    if (request !== latestRenameRequest) return;
    if (!folder?.accountId) {
      notify(t("notifyNoSelection"));
      return;
    }
    await openRenameWindow("account", folder.accountId);
  } catch (error) {
    if (request === latestRenameRequest) notify(String(error.message || error));
  }
});

// ---------- context menu ----------
async function rebuildMenus() {
  await messenger.menus.removeAll();
  messenger.menus.create({ id: "rename-account", title: t("menuRenameAccount"), contexts: ["folder_pane"] });
  messenger.menus.create({ id: "rename-folder", title: t("menuRenameFolder"), contexts: ["folder_pane"] });
  messenger.menus.create({ id: "copy-address", title: t("menuCopyAddress"), contexts: ["folder_pane"] });
}

const SYSTEM_FOLDER_TYPES = new Set([
  "root", "inbox", "drafts", "sent", "trash", "templates", "archives", "junk", "outbox"
]);
const isProtectedFolder = (folder) => {
  if (!folder || folder.path === "/" || folder.isRoot) return true;
  if (folder.type && SYSTEM_FOLDER_TYPES.has(folder.type)) return true;
  if (Array.isArray(folder.specialUse) && folder.specialUse.some(u => SYSTEM_FOLDER_TYPES.has(u))) return true;
  return false;
};
const menuFolder = (info) =>
  singleFolder(info.selectedFolders ?? info.folders);
const canRenameFolder = folder => Boolean(folder?.id) && !isProtectedFolder(folder);

messenger.menus.onShown.addListener(async (info) => {
  if (!info.contexts || !info.contexts.includes("folder_pane")) return;
  const folder = menuFolder(info);
  const hasAccount = Boolean(folder?.accountId);
  await Promise.all([
    messenger.menus.update("rename-account", { visible: hasAccount }),
    messenger.menus.update("copy-address", { visible: hasAccount }),
    messenger.menus.update("rename-folder", { visible: canRenameFolder(folder) })
  ]);
  await messenger.menus.refresh();
});

messenger.menus.onClicked.addListener(async (info) => {
  const folder = menuFolder(info);
  if (!folder) return;

  if (info.menuItemId === "rename-account" && folder.accountId) {
    ++latestRenameRequest;
    await openRenameWindow("account", folder.accountId);
    return;
  }
  if (info.menuItemId === "rename-folder") {
    if (!canRenameFolder(folder)) return;
    ++latestRenameRequest;
    await openRenameWindow("folder", folder.id);
    return;
  }
  if (info.menuItemId === "copy-address" && folder.accountId) {
    try {
      const account = await messenger.accounts.get(folder.accountId, false);
      const address = (account.identities && account.identities[0] && account.identities[0].email) || "";
      if (!address) {
        notify(t("notifyNoAddress"));
        return;
      }
      await navigator.clipboard.writeText(address);
      notify(t("notifyCopied", { address }));
    } catch (error) {
      notify(String(error.message || error));
    }
  }
});

rebuildMenus();
