# Account F2 Renamer

**[English](./README.en.md)** | 中文

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![Version](https://img.shields.io/badge/version-0.0.6-indigo)
![License](https://img.shields.io/badge/license-MIT-green)

> Thunderbird 附加组件：在文件夹面板按 **F2** 快速重命名账户名称；右键重命名文件夹 / 复制邮箱地址。

## 为什么需要它

Thunderbird 的扩展 API 对账户名称是**只读**的，附加组件商店里没有能改账户名的插件。本插件通过官方 Experiment API 调用 Thunderbird 内部接口实现——只改左侧栏显示的"账户名称"（纯本地标签），不碰"您的姓名"和邮箱地址（那些影响收发身份，改错会导致收发异常）。

## 功能

| 操作 | 方式 |
|---|---|
| **重命名账户名称** | 点选账户下任一文件夹（即选中该账户）按 **F2**；或右键 → 重命名账户（F2） |
| 重命名文件夹 | 右键文件夹 → 重命名文件夹（收件箱等系统文件夹自动隐藏该项） |
| 复制邮箱地址 | 右键任意账户/文件夹 → 复制邮箱地址（写入剪贴板并弹通知） |

弹窗内 **Enter** 保存、**Esc** 取消；快捷键可在 Thunderbird 附加组件设置 → 管理快捷键 中改绑。

开发版弹窗会保留原名，编辑时可以直接对照。账户改名只影响本机标签，文件夹改名可能同步到服务器。保存期间按钮显示进度，失败后光标回到输入框。加载失败时也能按 Esc 退出。

## 保存保护

0.0.6 修复了保存失败时错误详情丢失的问题。若账户名称已在其他窗口中修改，插件会明确提示重新打开对话框，并保留当前输入。

- 名称加载成功后才可以保存。中文输入法选词、重复按 Enter 或连点保存不会触发多次提交。
- 保存账户名称时，通过 [Thunderbird 的 prettyName 接口](https://searchfox.org/comm-central/source/mailnews/base/src/nsMsgIncomingServer.cpp)比对原名称，写入后重新获取账户并核对新值。保存失败会保留输入。若名称已被其他窗口修改，请关闭当前窗口并重新打开。
- 文件夹改名前也重新核对原名。文件夹操作与账户本地显示名称不同，可能同步到服务器。
- 开发版保留普通文件夹重命名失败时的原始错误。遇到重名等错误时，可直接修改输入后重试。0.0.6 可能误报为系统文件夹受保护。
- 开发版在打开对话框和保存时都检查系统文件夹标记。若文件夹在编辑期间变成系统文件夹，插件会保留输入并阻止改名。此保护尚未包含在 0.0.6 中。
- 在 Linux 版 Thunderbird 153.9.0 ESR 的独立配置中，已验证本地账户的中文名称在重启后保留，模拟发件身份未发生变化。
- 开发版（0.0.6 尚未包含）只处理单个目标。F2 读取[文件夹面板的实际选中项](https://webextension-api.thunderbird.net/en/mv2/mailTabs.html#mail-tabs-get-selected-folders)，多选时会提示重新选择。右键按 Thunderbird [菜单目标](https://webextension-api.thunderbird.net/en/mv2/menus.html)判断，涉及多个文件夹时隐藏改名和复制操作。右键点击选区外的单个文件夹时仍可单独操作该项。
- 开发版中，F2 和右键菜单共用一个改名窗口。未编辑时可直接切换目标。若有未保存的输入、正在保存或无法确认窗口状态，插件会保留原窗口并提示。请先保存或取消，再选择新目标。迟到的 F2 查询结果会被忽略。0.0.6 用户请在切换前先保存。
- 开发版中，未改动原名就点保存会直接关闭窗口，原名首尾的空格也会保留。取消只丢弃本次输入。若 Thunderbird 未确认写入，请先核对当前名称。需要恢复时，重新打开该目标并输入原名，插件不会自动回写旧值。

## 安装与双渠道自动更新

- **国内推荐（CNB 更新源）**：从 [CNB Releases](https://cnb.cool/boris007/thunderbird_account_renamer/-/releases)（或 GitHub Release）下载 `account_f2_renamer-*-cnb.xpi` → Thunderbird `工具 → 附加组件和主题` → 齿轮 → **从文件安装附加组件…**
- **GitHub 更新源**：从 [GitHub Releases](https://github.com/borisxxz/thunderbird_account_renamer/releases) 下载 `account_f2_renamer-*-github.xpi` 同上安装。
- **临时调试**：下载 `.zip` → **调试附加组件** → **Load Temporary Add-on…**（重启后失效，不参与自动更新）。

> F2 绑定加载后可在 附加组件 → 齿轮 → 管理扩展快捷键 里确认或改绑。

## 测试与发布

```bash
node --test test/*.test.mjs
python test/package-check.py
```

第一条命令运行离线模拟测试和升级清单检查。第二条命令使用 Python 3 和 npx 在临时目录按渠道分别打包，首次运行需下载 web-ext 8。脚本检查 ZIP 名称、XPI 内容、CRC、更新地址、插件 ID 和版本，退出后删除临时包。不会安装插件或操作真实邮箱。

### 已验证范围与待办

开发版用合成账户和文件夹复测了重复选择、切换时保留输入、窗口关闭失败后恢复编辑，以及保存结果未确认时重试不会覆盖别处写入的名称。切换保护使用 [extension.getViews](https://webextension-api.thunderbird.net/en/mv2/extension.html) 查找本插件的改名窗口。聚焦或关闭失败时，通过 [windows.getAll](https://webextension-api.thunderbird.net/en/mv2/windows.html) 复核弹窗 ID。仍需在独立的 Thunderbird 128 和当前版本中验证窗口行为，尤其是输入新名称后切换目标、取消后重新打开，以及未编辑时直接切换。

2026 年 12 月 30 日复核了两个公网更新清单。两者都指向 0.0.6，两个渠道的 0.0.5 和 0.0.6 共四份 XPI 均与验收时记录的 SHA-256 相符。此检查直接下载文件，未触发 Thunderbird 的定时轮询。发布检查已增加对 `rename.html` 和 `rename.js` 的核验，两个渠道同时漏打弹窗文件或必需文件为空时也会阻止通过。可在 Linux 中执行 `python3 test/mirror-feed.test.py` 复测。

Windows x64 的 [Thunderbird 153.9.0 ESR](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124615047) 和 [162.0](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124504966) 都通过了 GitHub、CNB 两个渠道的 0.0.6 新装、0.0.5 → 0.0.6 文件升级与重启检查。合成本地账户的中文名称在重启后保留，模拟发件身份未变。改名窗口发现名称冲突后保留了未保存的输入。按[体检仓库的共享验收说明](https://github.com/borisxxz/thunderbird_account_doctor/blob/main/test/windows/README.md)选择 `target=renamer` 可复测。

- **桌面操作**。在独立配置中实际按 F2，使用中文输入法选词并按 Enter，再测试右键菜单和 Esc。核对选词时不会提前保存，同一目标只打开一个窗口。再按 F2 后立即右键重命名另一个账户或普通文件夹，确认新窗口不会被之前的查询结果替换。`test/window.test.mjs` 用逆序返回的模拟查询覆盖了这种情况。无界面验收没有操作实体键盘或系统输入法。
- **服务器文件夹**。仅在专用 IMAP 测试账户中新建空文件夹，改名后等同步完成，在另一客户端核对名称。单独更改本地账户标签并复核发件姓名和地址，分开记录两种操作。
- **公网定时更新**。每个渠道各用一份无邮箱配置，永久安装同渠道上一版 XPI，启用自动更新并等待客户端自行检查。记录来源、时间与重启后的版本。此次文件升级未覆盖公网定时轮询。

### 发布与中断恢复

1. 为新版本选用未使用的标签。测试期间让 `updates-cnb.json` 继续指向上一次可下载的安装包，并更新 `test/update-channel.test.mjs` 的 `transition` 版本对。将新版本提交快进到主分支，核对安装包 ID、版本、权限、双渠道地址和实际启用情况后，只推送与当前 GitHub 主分支提交对应的单个 `v<版本号>` 标签。
2. GitHub 先检查两个渠道的 XPI 内容，在草稿中完成四个附件的上传后才公开发布。手动运行工作流只做构建和检查。已有的发布和标签不会被替换。
3. 只有官方仓库的版本标签推送会触发 `sync-cnb`。若缺少 `CNB_TOKEN`，GitHub 发布仍然有效，镜像任务会报错。恢复凭据后只重跑失败的任务。正常同步时，工作流只快进 CNB 主分支并补充本次标签。确认 CNB 的 XPI 可以下载、内容与构建结果一致后，再提交两站的更新清单。任一远端出现分叉时，应先复核差异，禁止强推。
4. 若 GitHub 已收到清单提交而 CNB 未收到，先检查两站标签对象和 `main`。含恢复逻辑的镜像任务会重新核验 CNB 附件，仅在 GitHub 的唯一新增提交直接继承发布提交且只改了清单、清单逐字匹配、CNB 标签相同且分支停在发布或清单提交时复用该提交。此恢复路径已做离线演练，待下次实际发布复核。遇到后续提交、分叉或附件差异时停止核查，保留原标签。
5. 需要手工补齐时，仅当两站都还停在发布提交、且尚无清单提交时，补推缺少的标签并等待 CNB 附件可下载。用 GitHub 发布的 `*-cnb.xpi` 执行 `python test/release-check.py promote <下载路径>`，核对只有 `updates-cnb.json` 变化后将同一提交快进到两站。最后分别从两个更新源下载 XPI，在独立配置中验证。

## 兼容性

Thunderbird 128+。使用了 Experiment API（`api/AccountManager/`，核心一行 `account.incomingServer.prettyName = 新名`），自用无限制；若上架 ATN 需提交源码审核。

## License

[MIT](./LICENSE)
