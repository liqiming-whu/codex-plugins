# Codex 插件安装与配置

这份说明适用于本仓库的 `venuslee-codex` 插件市场。当前市场包含环境上下文和留声匣两个插件，插件都面向本地 Codex 会话。

## 运行条件

- 已安装 Codex CLI 或桌面端，并能在终端运行 `codex`。
- 已安装 Git。
- 已安装 Node.js 22.13 或更高版本。两个插件使用 Node 内置能力，不需要执行 `npm install`。
- 环境上下文需要本地 Codex 的 `UserPromptSubmit` Hooks。云端会话不能读取这台电脑的时间、电量或天气设置。

## 从 GitHub 安装

在 PowerShell、macOS 或 Linux 终端运行：

```sh
codex plugin marketplace add liqiming-whu/codex-plugins
codex plugin list --marketplace venuslee-codex
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

市场来源只需添加一次。按需执行对应的插件安装命令即可。桌面端也可以在插件目录中选择 **Venuslee · Codex** 后安装。

## 使用独立的 Codex 配置目录

需要把测试、工作账号和日常账号分开时，先设置 `CODEX_HOME`，再执行市场和插件命令。插件设置、Hooks 信任状态和本地数据都会跟随这个目录。

Windows PowerShell：

```powershell
$env:CODEX_HOME = "$HOME\.codex-venuslee"
codex plugin marketplace add liqiming-whu/codex-plugins
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

macOS 或 Linux：

```sh
export CODEX_HOME="$HOME/.codex-venuslee"
codex plugin marketplace add liqiming-whu/codex-plugins
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

`CODEX_HOME` 只对当前终端会话生效。若要长期使用，请把它放进自己的 shell 配置或 Windows 用户环境变量，不要把本机路径写进仓库文件。

## 配置环境上下文

安装后在 Codex 桌面端打开「设置 → Hooks」，或在 CLI 会话中输入 `/hooks`。核对 `environment-context@venuslee-codex` 的 `UserPromptSubmit` 和 `hooks/submit.mjs`，确认插件来源后手动信任。重新打开一个本地会话，再询问“这轮收到的环境快照是什么？只看上下文，不调用工具”。

默认只启用时间、星期、电量和电源状态。天气、城市显示、设备型号、主机名和时区默认关闭。需要设置时显式选择 `env` 技能，或在插件目录运行：

```sh
node ./src/cli.mjs status
node ./src/cli.mjs config
node ./src/cli.mjs set mode=smart intervalMinutes=15
node ./src/cli.mjs set weather=on city=Oslo location=off
```

本地设置和缓存保存在 `$CODEX_HOME/environment-context/local.sqlite`。没有设置 `CODEX_HOME` 时使用 `~/.codex`。天气功能只在启用后访问天气服务，城市名称由用户手动提供，不使用公网 IP 定位。

## 配置留声匣

在本地 Codex 会话中说「打开留声匣」，或显式选择 `voice-mailbox` 技能。第一次使用时在「语音设置」中为需要的服务填写模型、音色和密钥，再从「新语音」合成短句。合成可能产生供应商费用，密钥不要粘贴到聊天，也不要提交到 Git。

留声匣支持 ElevenLabs、MiniMax、通义千问、MOSS、OpenAI 兼容接口和自定义 HTTP。服务密钥可以保存在本机设置中，也可以由启动 Codex 的终端提供环境变量。录音、文字稿、设置和索引默认保存在 `$CODEX_HOME/voice-mailbox/`，使用独立 `CODEX_HOME` 时会自然隔离。

详细的服务参数、隐私边界、CLI 命令和语气标签见[留声匣使用说明](../plugins/voice-mailbox/README.md)。

## 更新、查看和卸载

```sh
codex plugin list --marketplace venuslee-codex
codex plugin marketplace upgrade venuslee-codex
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

若桌面端提示重新审核 Hooks，请重新核对 `UserPromptSubmit` 的来源和脚本路径。卸载时只移除需要停用的插件：

```sh
codex plugin remove environment-context@venuslee-codex
codex plugin remove voice-mailbox@venuslee-codex
```

卸载不会自动删除本地设置、缓存或语音信箱数据。确认不再使用市场后，可执行：

```sh
codex plugin marketplace remove venuslee-codex
```

## 本地验证

在仓库根目录运行：

```sh
node --test tests/core.test.mjs tests/marketplace.test.mjs tests/voice-mailbox.test.mjs
```

若要验证本地市场安装，使用独立的 `CODEX_HOME`，避免同名 GitHub 市场来源和本地来源互相覆盖：

```sh
codex plugin marketplace add .
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

## 与 Antigravity Inkscape MCP 的边界

Inkscape MCP 当前属于 [`antigravity-plugins`](https://github.com/liqiming-whu/antigravity-plugins) 的插件，并不在这个 Codex 市场清单中。它的全局配置和 Custom Agent 复用说明记录在 [`private-personas`](https://github.com/liqiming-whu/private-personas) 的 `antigravity/mcp_config.global.example.json` 与 README 中。

使用 Codex 插件时，不要把 Antigravity 的 `mcp_config.json` 直接复制进 Codex 插件清单，也不要为同一个 Inkscape-Codex 进程再声明一个 server。若需要在同一台电脑上使用两套客户端，保持 Inkscape server 只由 Antigravity 的全局配置启动，并分别验证各客户端自己的插件状态。
