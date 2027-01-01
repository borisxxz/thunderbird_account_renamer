"use strict";

const STRINGS = {
  "en": {
    accountTitle: "Rename account",
    folderTitle: "Rename folder",
    switchFolder: "Switch to folder",
    accountScope: "Only the local label changes. Your email address stays the same.",
    folderScope: "This change may sync to the mail server and other devices.",
    current: "Current name",
    label: "New name",
    loading: "Loading…",
    saving: "Saving…",
    save: "Save",
    cancel: "Cancel",
    close: "Close",
    emptyError: "Name must not be empty.",
    invalidTarget: "No valid target. Reopen the dialog.",
    changed: "The name changed elsewhere. Reopen the dialog.",
    unconfirmed: "Thunderbird did not confirm the new name. Verify the account and try again.",
    folderUnconfirmed: "The rename may finish later. Check the folder name before retrying.",
    folderRenameError: "System folders cannot be renamed.",
  },
  "zh-CN": {
    accountTitle: "重命名账户",
    folderTitle: "重命名文件夹",
    switchFolder: "切换到文件夹",
    accountScope: "仅更改本机显示名称，邮箱地址和发件人姓名不变。",
    folderScope: "文件夹名称可能同步到邮件服务器和其他设备。",
    current: "当前名称",
    label: "新名称",
    loading: "正在读取…",
    saving: "正在保存…",
    save: "保存",
    cancel: "取消",
    close: "关闭",
    emptyError: "名称不能为空。",
    invalidTarget: "没有可重命名的对象，请重新打开窗口。",
    changed: "名称已在别处变更，请重新打开窗口后再改。",
    unconfirmed: "Thunderbird 未确认新名称，请核对账户后重试。",
    folderUnconfirmed: "改名尚未确认，关窗后仍可能生效。请先核对文件夹名称再重试。",
    folderRenameError: "系统文件夹无法重命名。",
  }
};
const lang = (navigator.language || "en").startsWith("zh") ? "zh-CN" : "en";
const s = (key) => STRINGS[lang][key] ?? STRINGS.en[key];

const params = new URLSearchParams(location.search);
const kind = params.get("kind");
const ref = params.get("ref");

const input = document.getElementById("name-input");
const errorEl = document.getElementById("error");
const saveBtn = document.getElementById("save");
const cancelBtn = document.getElementById("cancel");
const switchBtn = document.getElementById("switch-folder");

const currentName = document.getElementById("current");
document.documentElement.lang = lang;
document.title = s(kind === "folder" ? "folderTitle" : "accountTitle");
document.getElementById("heading").textContent = document.title;
document.getElementById("scope").textContent = s(kind === "folder" ? "folderScope" : "accountScope");
document.getElementById("current-label").textContent = s("current");
currentName.textContent = s("loading");
document.getElementById("label").textContent = s("label");
saveBtn.textContent = s("save");
cancelBtn.textContent = s("cancel");

let initialName;
let composing = false;
saveBtn.disabled = input.disabled = true;

// Once the user leaves this window, the next folder gesture may target
// something else. An offer arriving after that point is stale as well.
let switchExpired = false;
function expireFolderSwitch() {
  switchExpired = true;
  switchBtn.hidden = true;
}
window.addEventListener("blur", expireFolderSwitch, { once: true });

async function readFolderName() {
  const folder = await messenger.folders.get(ref);
  // Match the folder-pane menu guard even if special use changes after opening.
  const protectedTypes = ["root", "inbox", "drafts", "sent", "trash", "templates", "archives", "junk", "outbox"];
  if (folder.isRoot || folder.path === "/" || protectedTypes.includes(folder.type) ||
      folder.specialUse?.some(type => protectedTypes.includes(type))) {
    throw new Error(s("folderRenameError"));
  }
  return folder.name;
}

(async () => {
  try {
    if (!ref || (kind !== "account" && kind !== "folder")) throw new Error(s("invalidTarget"));
    if (kind === "folder") {
      input.value = await readFolderName() || "";
    } else {
      const account = await messenger.accounts.get(ref, false);
      input.value = account.name || "";
    }
    initialName = input.value;
    currentName.textContent = initialName;
    input.disabled = saveBtn.disabled = false;
    input.focus();
    input.select();
  } catch (error) {
    document.getElementById("original").hidden = true;
    errorEl.textContent = String(error?.message || error);
    cancelBtn.focus();
  }

  // Expose the hooks only after loading. Keep the draft inside this view.
  const clean = () => initialName !== undefined && !composing && !saveBtn.disabled && input.value === initialName;
  window.offerFolderRename = (name, choose) => {
    if (kind !== "account" || switchExpired || !clean()) return;
    document.getElementById("switch-label").textContent = s("switchFolder");
    document.getElementById("switch-name").textContent = name;
    switchBtn.title = name;
    switchBtn.hidden = false;
    switchBtn.addEventListener("click", () => {
      if (switchBtn.hidden || !clean()) return;
      expireFolderSwitch();
      choose();
    });
  };

  // Freeze a clean input until windows.remove completes.
  window.beginRenameSwitch = () => {
    if (!clean()) return null;
    input.disabled = saveBtn.disabled = switchBtn.disabled = true;
    return () => { input.disabled = saveBtn.disabled = switchBtn.disabled = false; };
  };
})();

function focusAfterError() {
  input.focus();
  // Reveal the message, keeping the field visible even for a very long error.
  errorEl.scrollIntoView({ block: "nearest" });
  input.scrollIntoView({ block: "nearest" });
}

// On IMAP rejection, folders.rename can keep waiting for a folderRenamed
// event. Stop waiting without cancelling or repeating a possibly slow write.
async function renameFolder(value) {
  let timer;
  try {
    return await Promise.race([
      messenger.folders.rename(ref, value),
      new Promise(resolve => { timer = window.setTimeout(resolve, 10000); }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

async function save() {
  if (composing || saveBtn.disabled || initialName === undefined) return;
  const value = input.value.trim();
  errorEl.textContent = "";
  if (!value) {
    input.setAttribute("aria-invalid", "true");
    errorEl.textContent = s("emptyError");
    focusAfterError();
    return;
  }
  if (input.value === initialName || value === initialName) {
    window.close();
    return;
  }
  saveBtn.disabled = input.disabled = cancelBtn.disabled = true;
  saveBtn.textContent = s("saving");
  try {
    if (kind === "folder") {
      if (await readFolderName() !== initialName) throw new Error(s("changed"));
      // The same old URI can match a later rename from another window.
      const renamed = await renameFolder(value);
      if (renamed?.name !== value) {
        errorEl.textContent = s(renamed ? "changed" : "folderUnconfirmed");
        saveBtn.hidden = true;
        cancelBtn.textContent = s("close");
        input.readOnly = true;
        input.disabled = cancelBtn.disabled = false;
        focusAfterError();
        input.select();
        return;
      }
    } else {
      await messenger.AccountManager.renameAccount(ref, value, initialName);
    }
    window.close();
  } catch (error) {
    const message = String(error?.message || error);
    if (kind === "account" && /Account name changed/.test(message)) {
      errorEl.textContent = s("changed");
    } else if (kind === "account" && /did not confirm/.test(message)) {
      errorEl.textContent = s("unconfirmed");
    } else {
      errorEl.textContent = message;
    }
    saveBtn.textContent = s("save");
    saveBtn.disabled = input.disabled = cancelBtn.disabled = false;
    focusAfterError();
  }
}

saveBtn.addEventListener("click", save);
cancelBtn.addEventListener("click", () => window.close());
input.addEventListener("compositionstart", () => {
  composing = true;
  expireFolderSwitch();
});
input.addEventListener("compositionend", () => { composing = false; });
input.addEventListener("input", () => {
  expireFolderSwitch();
  input.removeAttribute("aria-invalid");
  errorEl.textContent = "";
});
// At high zoom Gecko can leave a partially visible button clipped after Tab.
document.addEventListener("focusin", ({ target }) => {
  if (target.matches("input:focus-visible, button:focus-visible")) {
    target.scrollIntoView({ block: "nearest" });
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !composing && !e.isComposing && e.keyCode !== 229 && !cancelBtn.disabled) window.close();
});
input.addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229 || input.disabled) return;
  if (e.key === "Enter") save();
});
