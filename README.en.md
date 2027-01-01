# Account F2 Renamer

English | **[中文](./README.md)**

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![Version](https://img.shields.io/badge/version-0.0.6-indigo)
![License](https://img.shields.io/badge/license-MIT-green)

> A Thunderbird add-on: press **F2** in the folder pane to rename an account's display name; right-click to rename folders or copy the account's email address.

## Why it exists

Thunderbird's WebExtension API is read-only for account names, so no store add-on can change them. This add-on uses the official Experiment API to reach Thunderbird internals — it only changes the local **Account Name** label shown in the folder pane. It never touches "Your Name" or the email address (those affect outgoing identity).

## Features

Use the folder pane on the left of Thunderbird's main window. To use the context menu, right-click the target row and open the **Account F2 Renamer** submenu.

| Action | How |
|---|---|
| **Rename account** | Select any folder under the account and press **F2**, or choose **Rename account (F2)** from the submenu. The dialog shows the current account name. |
| Rename folder | Right-click the folder and choose **Rename folder** from the submenu. This item is hidden for system folders such as Inbox. |
| Copy email address | Right-click the account or folder and choose **Copy email address** from the submenu. A notification confirms the copy. |

**Enter** saves, **Esc** cancels; rebind the key under Add-ons → Manage Extension Shortcuts.

The development dialog keeps the original name visible while editing. It explains which changes stay local and which may sync to the server. The Save button shows progress, and a failed write returns focus to the field. Esc also closes the window after a load error.

## Save checks

Version 0.0.6 restores specific save errors. If another window changes the account name, the dialog asks you to reopen it and keeps your unsaved text.

- Saving is disabled during loading and writing. Repeated clicks and Enter during IME composition do not submit another rename.
- In development builds after 0.0.6, F2 reads the [folder pane selection](https://webextension-api.thunderbird.net/en/mv2/mailTabs.html#mail-tabs-get-selected-folders) and prompts you to select one item if several are selected. Rename and copy actions are hidden for multiple [context menu targets](https://webextension-api.thunderbird.net/en/mv2/menus.html). Right-clicking one folder outside the selection still targets that folder alone.
- In development builds, F2 and the context menu share one dialog. When switching quickly, the extension briefly waits for the original name to load. You can switch directly before editing. During IME composition or saving, or if the dialog has edits or its state remains unknown, the extension keeps it open and prompts you to finish or cancel. Select the new target again afterwards. Late F2 results are ignored. On 0.0.6, save before switching targets.
- In development builds, saving an untouched name preserves any surrounding spaces. Cancel discards your input. If Thunderbird did not confirm a write, check the current name first. To restore the original, reopen the target and enter its old name. The extension never writes back the old name automatically.
- The parent API compares the original name, writes the display preference and reads it back. An error keeps the edited text. If another window changed the name, reopen the dialog.
- Folder names are checked again before renaming. Folder changes can sync to the server. An account label is local.
- The development version shows the original error for ordinary folder rename failures. For instance, if the chosen name already exists, you can edit it and retry. Version 0.0.6 may incorrectly report a protected system folder.
- The development version checks for system folders when the dialog opens and again on save. If the folder becomes protected while you edit, the dialog keeps your text and blocks the rename. This guard is pending release after 0.0.6.
- In a separate Linux profile on Thunderbird 153.9.0 ESR, a Chinese account label survived a restart and the test sender identity stayed unchanged.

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

For optional Windows acceptance testing, download Windows x64 builds from the [Mozilla archive](https://archive.mozilla.org/pub/thunderbird/releases/), verify their checksums and signatures, and extract each to its own test directory. Supply one or more paths to the extracted executables.

```powershell
python -I -B test/thunderbird-check.py C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
```

This runs the packaging checks and starts Thunderbird with a separate temporary offline profile and [Windows desktop](https://learn.microsoft.com/en-us/windows/win32/winstation/thread-connection-to-a-desktop) per client and channel. Your desktop stays active. The test profiles disable startup promotions and external browser launches. The script connects over loopback and enables [Marionette browser UI access](https://source.firefox.dev/docs/remote/Security.html) only for the test processes.

The default run is headless. To check focus changes between native windows and menus, add `--private-gui` after the script name. The automated test uses windows on the isolated desktop. Both modes check retrying F2 after menu dismissal and switching to a folder with the keyboard when the menu closes as the dialog opens. No manual input is needed.

Before installation, the script verifies the profile and mail paths, build ID, offline status and synthetic local account. It checks notification API completion and message text for selection and switching errors. The operating system controls whether notifications appear on screen. After restarting it checks the installed XPI, Chinese names and test sender identity. It removes the temporary profiles and test desktops on exit.

### Physical keyboard and system IME checks

```powershell
python -I -B test/thunderbird-check.py --manual C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
```

`--manual` prepares an offline profile per client with the GitHub build from the current source. After the headless setup process exits, a window opens on your desktop with Marionette disabled. Use only the synthetic account `Synthetic Local`. Do not add a mailbox. Closing the window removes the test profile before the next client opens. The `setup OK` message confirms setup only. The tester records the keyboard results.

1. Expand `Synthetic Local`, select `Alpha` and press F2. Check that the current name is `Synthetic Local`. Try Esc and Enter separately with a Chinese IME candidate list open. The dialog should stay open and the account name should stay unchanged.
2. Finish composition, enter a new name and press Enter twice quickly. The dialog should close once and the account label should change. All three folder names should stay unchanged.
3. Select `Alpha`, press F2 and immediately right-click `Beta` in the folder pane. Choose **Account F2 Renamer → Rename folder**. Check that the current name is `Beta` and the text field has focus. Press Esc to cancel. Repeat with an unsaved draft in the F2 dialog. The original dialog should keep the draft.

### Scheduled public updates and in-place installs

Both commands download published XPIs from GitHub and CNB. Add `--channel github` or `--channel cnb` to test one channel.

```powershell
python -I -B test/thunderbird-update.py C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
python -I -B test/thunderbird-update.py --overlay C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
```

- The first command permanently installs 0.0.5 in a temporary profile without mail accounts, enables automatic updates and waits for Thunderbird's own timer. During the check, the client allows HTTP requests only for the channel's feed, XPI and approved HTTPS redirects. The script logs the timer, download and installation times. After restart it checks the source, version, active state and SHA-256.
- `--overlay` starts with each published version (0.0.5 and 0.0.6) and installs the local build from the same channel over it in an offline client. It checks an existing local folder, rename interactions, installed bytes and the test sender identity across restarts.

The [test script](test/thunderbird-update.py) pins both versions and their SHA-256 digests for each channel. Independently verify the published XPIs before updating the pins after a release.

### Verified coverage and remaining checks

Thunderbird 128.0 ESR (Simplified Chinese) and 162.0 (English) on Windows x64 passed installation, interaction and restart checks with both local development builds. Coverage includes F2 immediately followed by a context click, multiple selection, drafts, cancel and reopen, recovery from a duplicate folder name, Chinese composition, repeated Enter, switching during a save and keyboard focus in a narrow window at 200% zoom. These builds keep the current version number. The fixes are pending release.

Development builds set [allowScriptsToClose](https://webextension-api.thunderbird.net/en/mv2/windows.html) explicitly so Escape, Cancel and Save close the popup on 128.0. The extension uses [extension.getViews](https://webextension-api.thunderbird.net/en/mv2/extension.html) to inspect the existing dialog and `windows.getAll` to check its ID after a failed focus or close. Offline tests also cover recovery from a failed close and safe retries after an unconfirmed write.

On December 31, 2026, both clients passed scheduled 0.0.5 → 0.0.6 updates and restart checks on both channels (four cases). The test left the default 86,400-second interval unchanged and observed the first scheduled check in each new profile. It did not track the next day's check. All eight in-place installs of the development builds over the two published versions also passed.

The release validator rejects missing or empty required files, including `rename.html` and `rename.js`, and unexpected files even when both builds have the same defect. Run `python3 test/mirror-feed.test.py` on Linux to repeat the offline checks.

On Windows x64, [Thunderbird 153.9.0 ESR](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124615047) and [162.0](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124504966) passed fresh installation of 0.0.6, in-place file upgrades from 0.0.5 and restarts on both GitHub and CNB channels. A synthetic local account retained its Chinese label and sender identity after restart. The dialog kept unsaved input on a name conflict. To repeat the tests, select `target=renamer` in the [shared Account Doctor workflow](https://github.com/borisxxz/thunderbird_account_doctor/blob/main/test/windows/README.md).

- **Keyboard and IME.** Manual checks with WeChat Input in isolated Windows profiles confirmed Chinese text entry on 128.0 and 162.0. On 162.0 they also covered Esc and Enter with the candidate list open, repeated Enter and folder renaming. Separate tests used Gecko events for account writes, rapid switching and draft protection.
- **Right-clicking just after F2** in the same window cancels a pending selection lookup or queued F2 request in development builds. You can press F2 again as soon as you dismiss the menu. If Thunderbird has already started creating the account dialog, the menu can still close when the dialog takes focus.
- **If the menu closes**, development builds offer a **Switch to folder** button showing the folder name when the right-click identifies one eligible folder. Click it or press Tab and then Enter from the text field. Switching leaves both names unchanged. Check the dialog title and current name before entering and saving a new name. The button disappears when you start typing, begin IME composition or leave the window. If it is missing, right-click the folder again and choose **Rename folder**.
- **Server folders.** In a dedicated IMAP test account, rename an empty test folder and verify the synced name in another client. Separately change the local account label and compare the sender name and address.

### Publishing and recovery

1. Choose a new version and leave the live CNB feed on the previous downloadable XPI while preparing it. Set `transition` in `test/update-channel.test.mjs` to the previous and new versions. Fast-forward main, verify identity, permissions, channel URLs and loading, then push only the matching `v<version>` tag for the tested GitHub main commit.
2. GitHub validates both flavors before publishing the draft with all four attachments. Manual workflow runs only build and verify. Existing releases and tags are never overwritten.
3. Only upstream version tag pushes run `sync-cnb`. If `CNB_TOKEN` is missing, the mirror job fails and the GitHub release stays published. Restore the secret and rerun only the failed job. The workflow fast-forwards CNB main and adds only this tag. It advances both copies of the feed after the CNB download matches the staged XPI contents. Review any divergence before continuing.
4. If the feed reached GitHub alone, check both tag objects and branches. A job containing the recovery logic verifies the CNB package again. It reuses an existing feed commit only if it has the release commit as its sole parent and only the byte-for-byte verified feed changed. CNB must have the same tag object and point to the release or feed commit. This recovery path has passed offline tests. Recheck it during the next live release. Stop on later commits, divergence or mismatched packages and preserve existing tags.
5. For manual recovery when both sites still point to the release commit and no feed commit exists, push only the missing tag and wait for the CNB asset. Run `python test/release-check.py promote <path>` on the GitHub release’s `*-cnb.xpi`. Confirm only `updates-cnb.json` changed, then fast-forward both sites to the same feed commit. Check both feeds and XPI files in isolated profiles.

## Compatibility

Thunderbird 128+. The extension uses an [Experiment API](api/AccountManager/) to change an account's `incomingServer.prettyName`. Development builds also use it to detect right-button presses on folder rows in the main window. This event passes only the window ID to the background script and leaves the menu under Thunderbird's control. Publishing on ATN would require source review.

## License

[MIT](./LICENSE)
