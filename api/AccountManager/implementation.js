"use strict";

// Experiment API: the WebExtension accounts API is read-only, so account
// display names can only be changed through Thunderbird's internals.
var AccountManager = class extends ExtensionCommon.ExtensionAPI {
  getAPI(context) {
    // Only ExtensionError messages reach the extension across the process boundary.
    const { ExtensionUtils } = ChromeUtils.importESModule("resource://gre/modules/ExtensionUtils.sys.mjs");
    const { ExtensionError } = ExtensionUtils;

    function loadMailServices() {
      try {
        return ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs").MailServices;
      } catch {
        return ChromeUtils.import("resource:///modules/MailServices.jsm").MailServices;
      }
    }

    // On Windows menus.onShown can arrive after the F2 popup starts taking
    // focus. Observe the press without interfering with Thunderbird's menu.
    function watchFolderContext(fire) {
      const { ExtensionSupport } = ChromeUtils.importESModule("resource:///modules/ExtensionSupport.sys.mjs");
      const id = context.extension.id + ":folder-context";
      function onMouseDown(event) {
        if (!event.isTrusted || event.button !== 2) return;
        const target = event.originalTarget;
        if (target?.ownerDocument?.documentURI !== "about:3pane" ||
            !target.closest?.('#folderTree li[is="folder-tree-row"]')) return;
        fire.async(context.extension.windowManager.getWrapper(event.currentTarget).id);
      }
      function detach(win) {
        win.removeEventListener("mousedown", onMouseDown, true);
      }
      const registered = ExtensionSupport.registerWindowListener(id, {
        chromeURLs: ["chrome://messenger/content/messenger.xhtml"],
        onLoadWindow(win) {
          win.addEventListener("mousedown", onMouseDown, { capture: true, passive: true });
        },
        onUnloadWindow: detach,
      });
      return () => {
        if (!registered) return;
        // Unregistering the hook does not unload still-open mail windows.
        for (const win of ExtensionSupport.openWindows) detach(win);
        ExtensionSupport.unregisterWindowListener(id);
      };
    }

    return {
      AccountManager: {
        onFolderContextStart: new ExtensionCommon.EventManager({
          context,
          name: "AccountManager.onFolderContextStart",
          register: watchFolderContext,
        }).api(),
        async renameAccount(accountId, name, expectedName) {
          const trimmed = String(name || "").trim();
          if (!trimmed) {
            throw new ExtensionError("Account name must not be empty.");
          }
          const MailServices = loadMailServices();
          const account = MailServices.accounts.getAccount(accountId);
          if (!account) {
            throw new ExtensionError(`Account not found: ${accountId}`);
          }
          if (!account.incomingServer) {
            throw new ExtensionError(`Account has no incoming server: ${accountId}`);
          }
          // Keep the stale-name check and write together in the parent process.
          // Read the persisted preference back through the account service.
          const server = account.incomingServer;
          const current = server.prettyName;
          if (current === trimmed) return;
          if (expectedName != null && current !== expectedName) {
            throw new ExtensionError("Account name changed. Reopen the dialog before saving.");
          }
          server.prettyName = trimmed;
          if (MailServices.accounts.getAccount(accountId)?.incomingServer?.prettyName !== trimmed) {
            throw new ExtensionError("Thunderbird did not confirm the new account name.");
          }
        },
      },
    };
  }
};
