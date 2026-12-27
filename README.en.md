# Account F2 Renamer

English | **[中文](./README.md)**

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![Version](https://img.shields.io/badge/version-0.0.6-indigo)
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

Version 0.0.6 restores specific save errors. If another window changes the account name, the dialog asks you to reopen it and keeps your unsaved text.

- Saving is disabled during loading and writing. Repeated clicks and Enter during IME composition do not submit another rename.
- F2 and context-menu requests open one dialog at a time. Repeating a request focuses the existing dialog. Save your edits before switching targets.
- The parent API compares the original name, writes the display preference and reads it back. An error keeps the edited text. If another window changed the name, reopen the dialog.
- Folder names are checked again before renaming. Folder changes can sync to the server. An account label is local.
- In a separate Linux profile on Thunderbird 153.9.0 ESR, a Chinese account label survived a restart and the test sender identity stayed unchanged. Verify persistence on your own platform and account type.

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

In a test profile, restart Thunderbird after renaming an account and confirm its label and sender identity.

1. Choose a new version and leave the live CNB feed on the previous downloadable XPI while preparing it. Fast-forward main, verify identity, permissions, channel URLs and loading, then push only the matching `v<version>` tag for the tested GitHub main commit.
2. GitHub validates both flavors before publishing the draft with all four attachments. Manual workflow runs only build and verify. Existing releases and tags are never overwritten.
3. Only upstream tag pushes run `sync-cnb`. If `CNB_TOKEN` is missing, the mirror job fails and the GitHub release stays published. Restore the secret and rerun only the failed job, or follow the next step for manual recovery. The workflow fast-forwards CNB main and adds only this tag. It advances both copies of the feed after the CNB download matches the staged XPI contents. Review any divergence before continuing.
4. For manual recovery, confirm both sites point to the tested commit, then push this tag only where missing. Download the GitHub release’s `*-cnb.xpi` to a temporary directory, run `python test/release-check.py promote <path>` and inspect the change to `updates-cnb.json`. Fast-forward both sites to the same feed commit. Investigate mismatched packages before continuing. Check both links in isolated profiles.

## Compatibility

Thunderbird 128+. Uses an Experiment API (`api/AccountManager/` — essentially `account.incomingServer.prettyName = newName`); fine for personal use, ATN publishing would require source review.

## License

[MIT](./LICENSE)
