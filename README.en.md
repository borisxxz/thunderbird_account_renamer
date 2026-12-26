# Account F2 Renamer

English | **[中文](./README.md)**

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![Version](https://img.shields.io/badge/version-0.0.4-indigo)
![License](https://img.shields.io/badge/license-MIT-green)

> A Thunderbird add-on: press **F2** in the folder pane to rename an account's display name; right-click to rename folders or copy the account's email address.

## Why it exists

Thunderbird's WebExtension API is read-only for account names, so no store add-on can change them. This add-on uses the official Experiment API to reach Thunderbird internals — it only changes the local **Account Name** label shown in the folder pane. It never touches "Your Name" or the email address (those affect outgoing identity).

## Features

| Action | How |
|---|---|
| **Rename account name** | Select any folder of the account, press **F2**; or right-click → Rename account (F2) |
| Rename folder | Right-click a folder → Rename folder (hidden for system folders like Inbox) |
| Copy email address | Right-click any account/folder → Copy email address (clipboard + notification) |

**Enter** saves, **Esc** cancels; rebind the key under Add-ons → Manage Extension Shortcuts.

## Save checks

These changes apply to the source tree and are not in the published 0.0.4 build.

- Saving is disabled during loading and writing. Repeated clicks and Enter during IME composition do not submit another rename.
- F2 and context-menu requests open one dialog at a time. Repeating a request focuses the existing dialog. Save your edits before switching targets.
- The parent API compares the original name, writes the display preference and reads it back. An error keeps the edited text. If another window changed the name, reopen the dialog.
- Folder names are checked again before renaming. Folder changes can sync to the server. An account label is local.
- Readback verifies the current preference. Persistence after restart requires a separate Thunderbird profile test.

## Install & Dual-Channel Auto-Update

- **CNB channel (fast in China)**: Download `account_f2_renamer-*-cnb.xpi` from [CNB Releases](https://cnb.cool/boris007/thunderbird_account_renamer/-/releases) (or GitHub Releases) → Thunderbird `Tools → Add-ons and Themes` → gear → **Install Add-on From File…**.
- **GitHub channel**: Download `account_f2_renamer-*-github.xpi` from [GitHub Releases](https://github.com/borisxxz/thunderbird_account_renamer/releases) and install the same way.
- **Temporary debug load**: Download `.zip` → **Debug Add-ons** → **Load Temporary Add-on…** (unloaded on restart, no auto-updates).

## Testing & Release

```bash
node --test test/*.test.mjs
python test/package-check.py
```

The first command runs mock tests and checks the update feeds. The optional packaging check needs Python 3 and npx. It downloads web-ext 8 on the first run, builds both flavors in temporary directories and verifies their names, contents, CRC, update URLs, ID and version. It does not install an add-on or access mail.

For a release, choose an unused version and verify that manifest.json, updates-cnb.json, the tag and asset names agree. Check both channels in isolated Thunderbird profiles after the release assets become available. Restart Thunderbird normally and check both the renamed account and the unchanged sender identity.

## Compatibility

Thunderbird 128+. Uses an Experiment API (`api/AccountManager/` — essentially `account.incomingServer.prettyName = newName`); fine for personal use, ATN publishing would require source review.

## License

[MIT](./LICENSE)
