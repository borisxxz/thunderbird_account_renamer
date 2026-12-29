"use strict";

const STRINGS = {
  "en": {
    accountLabel: "Account name",
    folderLabel: "Folder name",
    save: "Save",
    cancel: "Cancel",
    emptyError: "Name must not be empty.",
    invalidTarget: "No valid target. Reopen the dialog.",
    changed: "The name changed elsewhere. Reopen the dialog.",
    unconfirmed: "Thunderbird did not confirm the new name. Verify the account and try again.",
    folderRenameError: "System folders cannot be renamed.",
  },
  "zh-CN": {
    accountLabel: "账户名称",
    folderLabel: "文件夹名称",
    save: "保存",
    cancel: "取消",
    emptyError: "名称不能为空。",
    invalidTarget: "没有可重命名的对象，请重新打开窗口。",
    changed: "名称已在别处变更，请重新打开窗口后再改。",
    unconfirmed: "Thunderbird 未确认新名称，请核对账户后重试。",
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

document.getElementById("label").textContent = kind === "folder" ? s("folderLabel") : s("accountLabel");
saveBtn.textContent = s("save");
cancelBtn.textContent = s("cancel");

let initialName;
saveBtn.disabled = input.disabled = true;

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
    input.disabled = saveBtn.disabled = false;
    input.focus();
    input.select();
  } catch (error) {
    errorEl.textContent = String(error?.message || error);
  }
})();

async function save() {
  if (saveBtn.disabled || initialName === undefined) return;
  const value = input.value.trim();
  errorEl.textContent = "";
  if (!value) {
    errorEl.textContent = s("emptyError");
    return;
  }
  if (value === initialName) {
    window.close();
    return;
  }
  saveBtn.disabled = input.disabled = cancelBtn.disabled = true;
  try {
    if (kind === "folder") {
      if (await readFolderName() !== initialName) throw new Error(s("changed"));
      await messenger.folders.rename(ref, value);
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
    } else if (kind === "folder" && message !== s("folderRenameError") && /cannot|unable|not allowed/i.test(message)) {
      errorEl.textContent = s("folderRenameError") + " (" + message + ")";
    } else {
      errorEl.textContent = message;
    }
    saveBtn.disabled = input.disabled = cancelBtn.disabled = false;
  }
}

saveBtn.addEventListener("click", save);
cancelBtn.addEventListener("click", () => window.close());
input.addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229 || input.disabled) return;
  if (e.key === "Enter") save();
  if (e.key === "Escape") window.close();
});
