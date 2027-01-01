# Account F2 Renamer

English | **[中文](./README.md)**

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![Source version](https://img.shields.io/badge/source-0.0.8-indigo)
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

In the text field, press **Enter** to save or **Esc** to cancel. To reassign F2, go to Add-ons → Manage Extension Shortcuts.

**Version 0.0.8 fixes two folder rename issues.** The dialog could stay on “Saving…” after an IMAP server refused a rename. It could also mistake a different rename in another window for success. The extension now limits the wait and checks the name Thunderbird returns. The add-on ID, permissions and update channels are unchanged from 0.0.7. For a manual upgrade, keep your current channel by choosing the [CNB build](https://cnb.cool/boris007/thunderbird_account_renamer/-/releases/tag/v0.0.8) or the [GitHub build](https://github.com/borisxxz/thunderbird_account_renamer/releases/tag/v0.0.8).

The dialog keeps the original name visible while editing. It explains which changes stay local and which may sync to the server. The Save button shows progress, and a failed write returns focus to the field. Esc also closes the window after a load error.

**Right-clicking a folder row just after F2** cancels a pending F2 request in the same window. You can press F2 again after dismissing the menu. If the account dialog is already opening, it can close the menu. When the dialog identifies one eligible folder, the **Switch to folder** button shows its name. Click it or press Tab then Enter from the text field. Switching leaves both names unchanged. Check the dialog title and original name before saving. Typing, starting IME composition or leaving the window hides the button. If it is missing, right-click the folder again and choose **Rename folder**.

## Save checks

These checks apply to 0.0.8. On 0.0.6, save or cancel before switching targets.

- Saving is disabled during loading and writing. Repeated clicks and Enter during IME composition do not submit another rename.
- F2 reads the [folder pane selection](https://webextension-api.thunderbird.net/en/mv2/mailTabs.html#mail-tabs-get-selected-folders) and prompts you to select one item if several are selected. Rename and copy actions are hidden for multiple [context menu targets](https://webextension-api.thunderbird.net/en/mv2/menus.html). Right-clicking one folder outside the selection still targets that folder alone.
- F2 and the context menu share one dialog. When switching quickly, the extension briefly waits for the original name to load. You can switch directly before editing. During IME composition or saving, or if the dialog has edits or its state remains unknown, the extension keeps it open and prompts you to finish or cancel. Select the new target again afterwards. Late F2 results are ignored.
- Saving an untouched name preserves any surrounding spaces. Cancel discards your input. If Thunderbird did not confirm a write, check the current name first. To restore the original, reopen the target and enter its old name. The extension never writes back the old name automatically.
- The parent API compares the original name, writes the display preference and reads it back. An error keeps the edited text. If another window changed the name, reopen the dialog.
- Folder names are checked again before renaming. Folder changes can sync to the server. An account label is local.
- The dialog shows the original error for ordinary folder rename failures. For instance, if the chosen name already exists, you can edit it and retry. Version 0.0.6 may incorrectly report a protected system folder.
- The extension checks for system folders when the dialog opens and again on save. If the folder becomes protected while you edit, the dialog keeps your text and blocks the rename.
- In a separate Linux profile on Thunderbird 153.9.0 ESR, a Chinese account label survived a restart and the test sender identity stayed unchanged.

**Unconfirmed folder renames.** Refresh the folder list and check the actual name before retrying. Closing the dialog cannot recall a request already sent. The server may finish the rename later.

If Thunderbird takes more than 10 seconds to confirm a folder rename or returns a different name, version 0.0.8 selects your draft for copying and prevents another submission in that dialog. Press Esc or choose Close to exit. If Thunderbird reports a specific error such as a duplicate name, you can still edit and retry in place.

## Install & Dual-Channel Auto-Update

- **CNB channel (fast in China)**: Download `account_f2_renamer-*-cnb.xpi` from [CNB Releases](https://cnb.cool/boris007/thunderbird_account_renamer/-/releases) (or GitHub Releases) → Thunderbird `Tools → Add-ons and Themes` → gear → **Install Add-on From File…**.
- **GitHub channel**: Download `account_f2_renamer-*-github.xpi` from [GitHub Releases](https://github.com/borisxxz/thunderbird_account_renamer/releases) and install the same way.
- **Temporary debug load**: Download `.zip` → **Debug Add-ons** → **Load Temporary Add-on…** (unloaded on restart, no auto-updates).

## Testing & Release

For a new checkout, see the [development handoff (in Chinese)](项目交接.md). Clone `main` from GitHub or CNB and run the checks below. The repository sets LF line endings in [.gitattributes](.gitattributes) so you can keep your global Git settings.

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

Before installation, the script verifies the profile and mail paths, build ID, offline status and synthetic local account. It checks notification API completion and message text for selection and switching errors. The operating system controls whether notifications appear on screen. It checks the active add-on version, update URL and XPI bytes after installation and restart. It also verifies the Chinese names and test sender identity after restart. It removes the temporary profiles and test desktops on exit.

### Local IMAP folder tests

```powershell
python -I -B test/thunderbird-imap.py C:\QA\128\core\thunderbird.exe C:\QA\153\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
python -I -B test/thunderbird-imap.py C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe C:\QA\153\core\thunderbird.exe
```

The [test script](test/thunderbird-imap.py) uses two disposable profiles on an isolated desktop. The server listens on a random port on `127.0.0.1`, has only empty folders and needs no mailbox credentials. Each client tests both local channel builds. The next client checks the results, wrapping back to the first. With a single executable, both profiles use the same version. Swapping the last two paths in the second command covers the other three writer and reader pairs.

1. The first profile changes its local account label with F2 and uses the context menu to rename `Project` to `Denied`. After the server refuses, the test checks the warning, text selection and keyboard dismissal.
2. The second profile has no extension. It fetches the folder list and checks that the original name remains.
3. The first profile restarts, verifies the local label and sender identity, and renames `Project` to `测试目录`. The server must receive exactly one rejected rename and one successful rename.
4. The second profile restarts with the old name cached. After a fresh listing, the new name must appear, the old one must disappear and its local account label must stay unchanged.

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

- The first command permanently installs 0.0.7 in a temporary profile without mail accounts, enables automatic updates and waits for Thunderbird’s own timer to trigger the update to 0.0.8. During the check, the client allows HTTP requests only for the channel's feed, XPI and approved HTTPS redirects. The script logs the timer, download and installation times. After restart it checks the source, version, active state and SHA-256.
- `--overlay` starts with each of the two published versions (0.0.7 and 0.0.8) and installs a local build from the same channel in an offline client. It rejects a change of channel and checks the original folder, rename interactions, installed bytes and test sender identity across restarts.

The [test script](test/thunderbird-update.py) pins both versions and their SHA-256 digests for each channel. CNB builds its own archive. Its digest can differ from the `*-cnb.xpi` on GitHub even when the extracted files match. After each release, download and verify the files from the respective update links before changing the pins.

### Verified coverage and remaining checks

On January 1, 2027, isolated Windows x64 profiles covered Thunderbird 128.0 ESR (Simplified Chinese), 153.9.0 ESR (English) and 162.0 (Simplified Chinese). Each client used both the GitHub and CNB channels.

| Check | Passed |
| --- | ---: |
| Local 0.0.8 fresh install, interaction and restart (headless) | 6/6 |
| Local 0.0.8 fresh install, interaction and restart (native windows on isolated desktops) | 6/6 |
| Same-channel installs of local 0.0.8 over public 0.0.7 and 0.0.8, including restarts | 12/12 |
| Public 0.0.8 fresh install, interaction and restart (native windows on isolated desktops) | 6/6 |
| Public 0.0.7 to 0.0.8 same-channel file upgrade, interaction and restart (native windows on isolated desktops) | 6/6 |
| First scheduled public update from 0.0.7 to 0.0.8 and restart | 6/6 |
| Public 0.0.8 on a loopback IMAP server, including rejection, a Chinese folder name and refresh on a second client (six ordered pairs) | 12/12 |

The table shows the completed runs. One earlier IMAP run on 153.9.0 failed during the F2 dialog check after restart. The account label had persisted. The full rerun and 10 more restarts with F2 and Esc passed.

Interaction tests for 0.0.8 covered multiple selection, rapid switching, drafts, retrying a duplicate folder name, Chinese composition, repeated Enter, switching during a save and keyboard focus in a narrow window at 200% zoom.

Version 0.0.7 sets [allowScriptsToClose](https://webextension-api.thunderbird.net/en/mv2/windows.html) explicitly so Escape, Cancel and Save close the popup on 128.0. The extension uses [extension.getViews](https://webextension-api.thunderbird.net/en/mv2/extension.html) to inspect the existing dialog and `windows.getAll` to check its ID after a failed focus or close. Offline tests also cover recovery from a failed close and safe retries after an unconfirmed write.

The public update test used temporary profiles without mail accounts. It kept the default 86,400-second interval and waited for Thunderbird’s first scheduled check. Each run confirmed HTTP 200 for the feed and XPI, then verified the source, version, active state and SHA-256 after restart. The test did not cover the next day’s poll.

The release validator compares the scripts, dialog, API definitions and icons in both packages against their source files. It rejects matching stale files across channels as well as missing, empty or unexpected files. Run `python3 test/mirror-feed.test.py` on Linux to repeat the offline checks.

On Windows x64, [Thunderbird 153.9.0 ESR](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124615047) and [162.0](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124504966) passed fresh installation of 0.0.6, in-place file upgrades from 0.0.5 and restarts on both GitHub and CNB channels. A synthetic local account retained its Chinese label and sender identity after restart. The dialog kept unsaved input on a name conflict. To repeat the tests, select `target=renamer` in the [shared Account Doctor workflow](https://github.com/borisxxz/thunderbird_account_doctor/blob/main/test/windows/README.md).

- **Keyboard and IME.** Manual checks of an earlier development build with WeChat Input in isolated Windows profiles confirmed Chinese text entry on 128.0 and 162.0. On 162.0 they also covered Esc and Enter with the candidate list open, repeated Enter and folder renaming. Separate tests used Gecko events for account writes, rapid switching and draft protection.
- **Server folders.** Loopback tests cover rejection, Chinese names and synchronization after restarting the second client. Provider permissions, authentication and real-time push across devices remain untested.

### Publishing and recovery

1. Choose a new version and leave the live CNB feed on the previous downloadable XPI while preparing it. Set `transition` in `test/update-channel.test.mjs` to the previous and new versions. Fast-forward main, verify identity, permissions, channel URLs and loading, then push only the matching `v<version>` tag for the tested GitHub main commit.
2. GitHub validates both flavors before publishing the draft with all four attachments. Manual workflow runs only build and verify. Existing releases and tags are never overwritten.
3. Only upstream version tag pushes run `sync-cnb`. If `CNB_TOKEN` is missing, the mirror job fails and the GitHub release stays published. Restore the secret and rerun only the failed job. The workflow fast-forwards CNB main and adds only this tag. It advances both copies of the feed after the CNB download matches the staged XPI contents. Review any divergence before continuing.
4. If the feed reached GitHub alone, check both tag objects and branches. A job containing the recovery logic verifies the CNB package again. It reuses an existing feed commit only if it has the release commit as its sole parent and only the byte-for-byte verified feed changed. CNB must have the same tag object and point to the release or feed commit. This recovery path passed offline tests. Normal releases have not exercised it. Stop on later commits, divergence or mismatched packages and preserve existing tags.
5. For manual recovery when both sites still point to the release commit and no feed commit exists, push only the missing tag and wait for the CNB asset. Run `python test/release-check.py promote <path>` on the GitHub release’s `*-cnb.xpi`. Confirm only `updates-cnb.json` changed, then fast-forward both sites to the same feed commit. Check both feeds and XPI files in isolated profiles.
6. Check the latest stable release, release notes and update feed on each site. CNB tracks its latest release separately from the feed. Before marking a release as latest on CNB, verify that it is the highest stable version and that its files and feed have passed the checks.

## Compatibility

Thunderbird 128+. The extension uses an [Experiment API](api/AccountManager/) to change an account's `incomingServer.prettyName`. Version 0.0.7 also uses it to detect right-button presses on folder rows in the main window. This event passes only the window ID to the background script and leaves the menu under Thunderbird's control. Publishing on ATN would require source review.

## License

[MIT](./LICENSE)
