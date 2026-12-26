# Account F2 Renamer

**[English](./README.en.md)** | 中文

![Thunderbird](https://img.shields.io/badge/Thunderbird-128%2B-%230F8FFF?logo=thunderbird&logoColor=white)
![Version](https://img.shields.io/badge/version-0.0.4-indigo)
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

## 保存保护

以下说明适用于当前源码。已发布的 0.0.4 不包含这轮改动。

- 名称加载成功后才可以保存。中文输入法选词、重复按 Enter 或连点保存不会触发多次提交。
- 保存账户名称时，通过 [Thunderbird 的 prettyName 接口](https://searchfox.org/comm-central/source/mailnews/base/src/nsMsgIncomingServer.cpp)比对原名称，写入后重新获取账户并核对新值。保存失败会保留输入。若名称已被其他窗口修改，请关闭当前窗口并重新打开。
- 文件夹改名前也重新核对原名。文件夹操作与账户本地显示名称不同，可能同步到服务器。
- 回读确认的是 Thunderbird 当前偏好值。实际重启后是否持久保留，仍需用独立测试配置复核。

- 连续按 F2 或使用右键菜单时，插件按顺序打开改名窗口。同一目标复用窗口，切换目标前请先保存原来的修改。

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

发布前选择尚未使用的新版本，同步确认 manifest.json、updates-cnb.json、标签和下载文件名一致。确认两站发布附件可下载后，用独立测试配置核对安装及升级。 在独立配置中改名后正常退出并重启，核对显示名称和发件身份。

> 国内网络推送失败时：`git -c http.proxy=http://127.0.0.1:7897 push github main v0.0.2`

## 兼容性

Thunderbird 128+。使用了 Experiment API（`api/AccountManager/`，核心一行 `account.incomingServer.prettyName = 新名`），自用无限制；若上架 ATN 需提交源码审核。

## License

[MIT](./LICENSE)
