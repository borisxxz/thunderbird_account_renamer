# Account F2 Renamer

**[English](./README.en.md)** | 中文

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![源码版本](https://img.shields.io/badge/source-0.0.8-indigo)
![License](https://img.shields.io/badge/license-MIT-green)

> Thunderbird 附加组件：在文件夹面板按 **F2** 快速重命名账户名称；右键重命名文件夹 / 复制邮箱地址。

## 为什么需要它

Thunderbird 的扩展 API 对账户名称是**只读**的，附加组件商店里没有能改账户名的插件。本插件通过官方 Experiment API 调用 Thunderbird 内部接口实现——只改左侧栏显示的"账户名称"（纯本地标签），不碰"您的姓名"和邮箱地址（那些影响收发身份，改错会导致收发异常）。

## 功能

在 Thunderbird 主窗口左侧的文件夹列表中操作。要用右键菜单，先右键点目标所在的那一行，再打开 **Account F2 Renamer** 子菜单。

| 操作 | 方式 |
|---|---|
| **重命名账户** | 选中该账户下的任一文件夹，按 **F2**，或在子菜单中选“重命名账户（F2）”。弹窗显示账户原名。 |
| 重命名文件夹 | 右键要改名的文件夹，在子菜单中选“重命名文件夹”。收件箱等系统文件夹会隐藏此项。 |
| 复制邮箱地址 | 右键账户或文件夹，在子菜单中选“复制邮箱地址”。复制后会弹出通知。 |

在输入框按 **Enter** 保存，按 **Esc** 取消。要更改 F2 快捷键，请打开 Thunderbird 的“附加组件和主题”，选择“管理扩展快捷键”。

**0.0.8 修复了两处文件夹改名问题。** IMAP 服务器拒绝改名后，弹窗可能一直显示“正在保存”。另一个窗口给同一文件夹改了别的名字时，原弹窗也可能误报成功。新版限制了等待时间，并核对 Thunderbird 返回的名称。插件 ID、权限和更新渠道与 0.0.7 相同。手动升级请按原渠道选择 [CNB 版](https://cnb.cool/boris007/thunderbird_account_renamer/-/releases/tag/v0.0.8) 或 [GitHub 版](https://github.com/borisxxz/thunderbird_account_renamer/releases/tag/v0.0.8)。

改名弹窗会保留原名，编辑时可以直接对照。账户改名只影响本机标签，文件夹改名可能同步到服务器。保存期间按钮显示进度，失败后光标回到输入框。加载失败时也能按 Esc 退出。

**按 F2 后立即右键文件夹行**，插件会取消同一窗口里还在读取选区或等待开窗的 F2 请求。关闭菜单后可再按 F2。如果账户窗已开始打开，右键菜单仍可能收起。能确认目标时，点击账户窗里带目标名称的 **切换到文件夹**，或从输入框按 Tab 再按 Enter。切换本身不会改名，请核对窗口标题和原名再保存。开始输入、选词或离开窗口后按钮会消失。没有按钮时，重新右键目标，选择“重命名文件夹”。

## 保存保护

以下说明适用于 0.0.8。仍使用 0.0.6 时，请先保存或取消，再切换目标。

- 名称加载成功后才可以保存。中文输入法选词、重复按 Enter 或连点保存不会触发多次提交。
- 保存账户名称时，通过 [Thunderbird 的 prettyName 接口](https://searchfox.org/comm-central/source/mailnews/base/src/nsMsgIncomingServer.cpp)比对原名称，写入后重新获取账户并核对新值。保存失败会保留输入。若名称已被其他窗口修改，请关闭当前窗口并重新打开。
- 文件夹改名前也重新核对原名。文件夹操作与账户本地显示名称不同，可能同步到服务器。
- 普通文件夹改名失败时保留原始错误。遇到重名等错误时，可直接修改输入后重试。0.0.6 可能误报为系统文件夹受保护。
- 打开对话框和保存时都检查系统文件夹标记。若文件夹在编辑期间变成系统文件夹，插件会保留输入并阻止改名。
- 在 Linux 版 Thunderbird 153.9.0 ESR 的独立配置中，已验证本地账户的中文名称在重启后保留，模拟发件身份未发生变化。
- 只处理单个目标。F2 读取[文件夹面板的实际选中项](https://webextension-api.thunderbird.net/en/mv2/mailTabs.html#mail-tabs-get-selected-folders)，多选时会提示重新选择。右键按 Thunderbird [菜单目标](https://webextension-api.thunderbird.net/en/mv2/menus.html)判断，涉及多个文件夹时隐藏改名和复制操作。右键点击选区外的单个文件夹时仍可单独操作该项。
- F2 和右键菜单共用一个改名窗口。快速切换时，插件会短暂等待弹窗读完原名。未编辑时可直接切换。正在选词、有未保存的输入、正在保存或仍无法确认状态时，插件会保留原窗口并提示。请先保存或取消，再选择新目标。迟到的 F2 查询结果会被忽略。
- 未改动原名就点保存会直接关闭窗口，原名首尾的空格也会保留。取消只丢弃本次输入。若 Thunderbird 未确认写入，请先核对当前名称。需要恢复时，重新打开该目标并输入原名，插件不会自动回写旧值。

**文件夹改名未确认时**，请先刷新文件夹列表，核对实际名称后再决定是否重试。关闭窗口不会撤回已发出的请求，服务器可能稍后才完成改名。

提交文件夹改名后，若 Thunderbird 在 10 秒内没有确认，或返回的名称与提交的不同，0.0.8 会选中新名称供复制，并在当前弹窗中禁止重复提交。按 Esc 或点“关闭”退出。如果 Thunderbird 明确返回重名等错误，仍可直接编辑后重试。

## 安装与双渠道自动更新

- **国内推荐（CNB 更新源）**：从 [CNB Releases](https://cnb.cool/boris007/thunderbird_account_renamer/-/releases)（或 GitHub Release）下载 `account_f2_renamer-*-cnb.xpi` → Thunderbird `工具 → 附加组件和主题` → 齿轮 → **从文件安装附加组件…**
- **GitHub 更新源**：从 [GitHub Releases](https://github.com/borisxxz/thunderbird_account_renamer/releases) 下载 `account_f2_renamer-*-github.xpi` 同上安装。
- **临时调试**：下载 `.zip` → **调试附加组件** → **Load Temporary Add-on…**（重启后失效，不参与自动更新）。

> F2 绑定加载后可在 附加组件 → 齿轮 → 管理扩展快捷键 里确认或改绑。

## 测试与发布

首次开发或换电脑时，先读[项目交接](项目交接.md)。从 GitHub 或 CNB 克隆 `main` 后即可运行下面的检查。仓库用 [Git 属性](.gitattributes)统一文本换行符，无需修改全局 Git 配置。

```bash
node --test test/*.test.mjs
python test/package-check.py
```

第一条命令运行离线模拟测试和升级清单检查。第二条命令使用 Python 3 和 npx 在临时目录按渠道分别打包，首次运行需下载 web-ext 8。脚本检查 ZIP 名称、XPI 内容、CRC、更新地址、插件 ID 和版本，退出后删除临时包。不会安装插件或操作真实邮箱。

Windows 上可另行运行客户端验收。先从 [Mozilla 归档](https://archive.mozilla.org/pub/thunderbird/releases/) 获取可信的 Windows x64 客户端，核对摘要及签名，分别解压到测试目录。以下路径可换成一个或多个已解压的 `thunderbird.exe`。

```powershell
python -I -B test/thunderbird-check.py C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
```

脚本复用双渠道打包检查，每个客户端和渠道各用一份临时离线配置和一个[独立的 Windows 桌面](https://learn.microsoft.com/en-us/windows/win32/winstation/thread-connection-to-a-desktop)。测试期间不切换当前桌面。临时配置关闭启动推广和外部浏览器跳转。脚本通过本机回环连接控制 Thunderbird，只为测试子进程启用 [Marionette 应用界面访问](https://source.firefox.dev/docs/remote/Security.html)。

默认在无界面模式下运行。要复核原生弹窗和右键菜单的焦点切换，在上述命令的脚本名后加 `--private-gui`。脚本在独立桌面上自动操作图形窗口。两种模式都检查取消菜单后重试 F2，以及菜单在开窗期间收起后用键盘切到文件夹的流程，无需人工配合。

安装前核对配置目录、邮件目录、构建号、离线状态和合成本地账户。多选和切换时核对通知接口是否成功及提示文字，桌面气泡是否显示取决于系统。安装和重启后核对已启用的插件版本、更新地址和 XPI 文件。重启后还会核对中文名称和模拟发件身份。退出后清理临时配置和测试桌面。

### 用本机 IMAP 服务验证文件夹改名

```powershell
python -I -B test/thunderbird-imap.py C:\QA\128\core\thunderbird.exe C:\QA\153\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
python -I -B test/thunderbird-imap.py C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe C:\QA\153\core\thunderbird.exe
```

[测试脚本](test/thunderbird-imap.py)在独立桌面上使用两份临时配置。模拟服务器只监听 `127.0.0.1` 的随机端口，只有空文件夹，不需要邮箱或密码。每个客户端依次用 GitHub 和 CNB 渠道的本地构建测试，下一版客户端负责复核，最后一版配对第一版。只传一个路径时，同一版本使用两份配置。两条命令调换了后两个客户端的顺序，合计覆盖三版之间的六个读写方向。

1. 第一份配置通过 F2 更改本机账户标签，再用右键菜单把 `Project` 改为 `Denied`。服务器拒绝后，脚本检查提示、可复制的输入和键盘关闭操作。
2. 第二份配置不安装扩展，从服务器读取目录，确认原名仍在。
3. 第一份配置重启后核对账户标签和模拟发件身份，再把 `Project` 改为“测试目录”。脚本核对服务器只收到一次被拒请求和一次成功请求。
4. 第二份配置重启后先核对缓存中的原名，再向服务器刷新目录，确认新名出现、旧名消失、本机账户标签未变。

### 用实体键盘和系统输入法复测

```powershell
python -I -B test/thunderbird-check.py --manual C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
```

`--manual` 为每个客户端准备一份离线配置，预装当前源码构建的 GitHub 渠道包。准备完成后，脚本退出无界面客户端，再在当前桌面打开不启用 Marionette 的测试窗口。只使用模拟账户 `Synthetic Local`，不要添加邮箱。关窗后脚本清理配置，再打开下一版。`setup OK` 仅表示准备完成，按键结果由测试者记录。

1. 展开左侧的 `Synthetic Local`，点选 `Alpha` 按 F2。确认原名是 `Synthetic Local`。在中文输入法候选框里分别试 Esc 和 Enter，改名窗口应保持打开，账户名应保持不变。
2. 结束选词，输入一个新名称，快速按两次 Enter。窗口应关闭一次，左侧账户标签应更新，三个文件夹名应保持不变。
3. 再选 `Alpha` 按 F2，立即右键左侧的 `Beta` → **Account F2 Renamer → 重命名文件夹**。检查原名为 `Beta`、输入框获焦，按 Esc 取消。再按 F2 输入草稿后重复右键操作，原窗应保留草稿。

### 验证公网更新和覆盖安装

以下两条命令都需要联网下载公开包，默认分别测 GitHub 和 CNB。可加 `--channel github` 或 `--channel cnb` 只测一个渠道。

```powershell
python -I -B test/thunderbird-update.py C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
python -I -B test/thunderbird-update.py --overlay C:\QA\128\core\thunderbird.exe C:\QA\162\core\thunderbird.exe
```

- 第一条在无邮箱的临时配置中永久安装 0.0.7，启用自动更新并等待 Thunderbird 自行检查并升级到 0.0.8。客户端只在观察期间联网，HTTP 请求仅放行该渠道的清单、XPI 及其到指定主机的 HTTPS 重定向。脚本记录定时器触发、下载和安装时间，重启后核对更新来源、版本、启用状态和 SHA-256。
- `--overlay` 分别从公开的 0.0.7 和 0.0.8 开始，在离线客户端里用同渠道的本地构建覆盖安装。脚本拒绝跨渠道覆盖，并核对原有本地目录、改名交互、重启后的包内容和模拟发件身份。

[测试脚本](test/thunderbird-update.py) 固定了两个公开版本及各渠道的 SHA-256。CNB 会独立打包，即使解压后的文件完全一致，归档摘要也可能与 GitHub 上的 `*-cnb.xpi` 不同。每次发布后先从各自的更新链接下载并核验，再更新脚本中的版本和摘要。

### 已验证范围与待办

2027 年 1 月 1 日，在 Windows x64 的独立配置中验证了 Thunderbird 128.0 ESR（简体中文）、153.9.0 ESR（英文）和 162.0（简体中文）。每版都测了 GitHub 和 CNB 两个渠道。

| 验证项目 | 通过组数 |
| --- | ---: |
| 本地 0.0.8 全新安装、交互和重启（无界面） | 6/6 |
| 本地 0.0.8 全新安装、交互和重启（独立图形窗口） | 6/6 |
| 在公开版 0.0.7 和 0.0.8 上分别覆盖安装同渠道本地 0.0.8 并重启 | 12/12 |
| 公开版 0.0.8 全新安装、交互和重启（独立图形窗口） | 6/6 |
| 同渠道公开版 0.0.7 → 0.0.8 文件升级、交互和重启（独立图形窗口） | 6/6 |
| 公网 0.0.7 → 0.0.8 首次定时更新和重启 | 6/6 |
| 公开版 0.0.8 本机 IMAP 拒绝处理、中文改名和跨版本刷新（六个方向） | 12/12 |

表中列出完整复测结果。此前，153.9.0 的一次 IMAP 测试在重启后检查 F2 弹窗时未通过。账户显示名已保存。完整复测通过后，另做了 10 次重启测试，每次均能按 F2 打开弹窗、按 Esc 关闭。

0.0.8 的交互测试覆盖多选、快速切换、草稿保护、普通文件夹重名重试、中文选词、连续回车、保存中切换和窄窗口 200% 缩放下的键盘焦点。

0.0.7 创建弹窗时显式设置 [allowScriptsToClose](https://webextension-api.thunderbird.net/en/mv2/windows.html)，修复了 128.0 上按 Esc、取消或保存后窗口仍然停留的问题。切换前通过 [extension.getViews](https://webextension-api.thunderbird.net/en/mv2/extension.html) 检查原窗。聚焦或关闭失败时通过 `windows.getAll` 复核窗口 ID。关闭失败恢复编辑和写入未确认时的重试保护另有离线模拟测试。

公网检查使用无邮件账户的临时配置，保留默认的 86,400 秒间隔，等待 Thunderbird 首次定时检查。每组都确认了清单和 XPI 的 HTTP 200 响应，并在重启后核对来源、版本、启用状态和 SHA-256。未跟踪次日轮询。

发布检查会把两个渠道的脚本、界面、API 定义和图标逐个与源文件比对。即使两边都混入相同的旧文件，检查也会失败。缺少必需文件、文件为空或夹带额外文件同样会被拒绝。可在 Linux 中运行 `python3 test/mirror-feed.test.py` 离线复测。

Windows x64 的 [Thunderbird 153.9.0 ESR](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124615047) 和 [162.0](https://github.com/borisxxz/thunderbird_account_doctor/actions/runs/52124504966) 都通过了 GitHub、CNB 两个渠道的 0.0.6 新装、0.0.5 → 0.0.6 文件升级与重启检查。合成本地账户的中文名称在重启后保留，模拟发件身份未变。改名窗口发现名称冲突后保留了未保存的输入。按[体检仓库的共享验收说明](https://github.com/borisxxz/thunderbird_account_doctor/blob/main/test/windows/README.md)选择 `target=renamer` 可复测。

- **键盘和输入法**。此前在开发包上，Windows 版 128.0 和 162.0 的独立配置均已人工试用微信输入法，中文输入正常。162.0 还人工确认了候选框内的 Esc、Enter、连续回车及文件夹改名。账户改名写入、快速切换和草稿保护另用 Gecko 合成事件验证。
- **服务器文件夹**。本机模拟测试覆盖服务器拒绝、中文改名和第二客户端重启后同步。真实服务商的权限策略、认证和多端实时推送仍未验证。

### 发布与中断恢复

1. 为新版本选用未使用的标签。测试期间让 `updates-cnb.json` 继续指向上一次可下载的安装包，并更新 `test/update-channel.test.mjs` 的 `transition` 版本对。将新版本提交快进到主分支，核对安装包 ID、版本、权限、双渠道地址和实际启用情况后，只推送与当前 GitHub 主分支提交对应的单个 `v<版本号>` 标签。
2. GitHub 先检查两个渠道的 XPI 内容，在草稿中完成四个附件的上传后才公开发布。手动运行工作流只做构建和检查。已有的发布和标签不会被替换。
3. 只有官方仓库的版本标签推送会触发 `sync-cnb`。若缺少 `CNB_TOKEN`，GitHub 发布仍然有效，镜像任务会报错。恢复凭据后只重跑失败的任务。正常同步时，工作流只快进 CNB 主分支并补充本次标签。确认 CNB 的 XPI 可以下载、内容与构建结果一致后，再提交两站的更新清单。任一远端出现分叉时，应先复核差异，禁止强推。
4. 若 GitHub 已收到清单提交而 CNB 未收到，先检查两站标签对象和 `main`。含恢复逻辑的镜像任务会重新核验 CNB 附件，仅在 GitHub 的唯一新增提交直接继承发布提交且只改了清单、清单逐字匹配、CNB 标签相同且分支停在发布或清单提交时复用该提交。此恢复路径已通过离线演练，正常发布未触发此路径。遇到后续提交、分叉或附件差异时停止核查，保留原标签。
5. 需要手工补齐时，仅当两站都还停在发布提交、且尚无清单提交时，补推缺少的标签并等待 CNB 附件可下载。用 GitHub 发布的 `*-cnb.xpi` 执行 `python test/release-check.py promote <下载路径>`，核对只有 `updates-cnb.json` 变化后将同一提交快进到两站。最后分别从两个更新源下载 XPI，在独立配置中验证。
6. 发布后核对两站的最新正式版、发布说明和更新清单。CNB 的最新版本标记与更新清单相互独立。核实这是版本号最高的正式版，且附件和清单均已通过检查后，在 CNB 确认它已标为最新版。

## 兼容性

Thunderbird 128+。插件通过 [Experiment API](api/AccountManager/) 修改账户的 `incomingServer.prettyName`。0.0.7 还用它识别主窗口文件夹行上的右键按下事件。该事件只向插件后台传递窗口 ID，不拦截菜单。若上架 ATN 需提交源码审核。

## License

[MIT](./LICENSE)
