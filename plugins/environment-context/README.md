# 环境上下文 · Codex 本地插件

你发消息时，插件会在当前消息后补充一行本机环境信息。它使用 Codex 的 `UserPromptSubmit` 钩子和 `additionalContext`。在本机测试的版本中，这一行属于单独的 developer 消息。不会改写你的正文、系统指令、`AGENTS.md`、工具定义或已有快照。

示意输出（示例数值）

```text
【环境快照·以最近一次为准】2026-06-04 12:10 周四 · 电量 78% 外接电源 · 天气 12:07 晴 24°C 体感25°C 湿度52% 风8 km/h 东北
```

## 启用和查看

要求本地 Codex、可从 PATH 调用的 Node.js 22.13 或更高版本（使用内置 `node:sqlite`），不需要安装 npm 依赖。通过本仓库的本地插件市场安装。在 Codex 设置的 Hooks 页面或命令行 `/hooks` 中核对插件来源和 `UserPromptSubmit`，手动信任后在本地新会话测试。插件不注册工具服务，不需要 API 密钥。云端执行环境无法直接读取这台电脑。

可显式选择插件的 `env` 技能，或在本目录使用以下命令。`status` 和 `config` 不主动联网。`refresh` 会等待已启用的数据采集完成，只有天气功能会访问网络。

```powershell
node ./src/cli.mjs help
node ./src/cli.mjs status
node ./src/cli.mjs config
node ./src/cli.mjs refresh
node ./src/cli.mjs set mode=smart intervalMinutes=15
node ./src/cli.mjs set weather=on city=Oslo location=off
node ./src/cli.mjs set weather=off city=
node ./src/cli.mjs set mode=manual
node ./src/cli.mjs set mode=off
```

`set` 只改变指定项，即时生效。`city=` 清空城市，需同时关闭天气或先关闭天气。`location` 只控制城市名是否显示给模型。`device` 控制型号与平台，`deviceName` 还要同时开启 `device` 才显示主机名。设置中的 `timezone` 指本机时区，查询城市不会改变时钟。组件和语言开关见 `help`。

## 更新频率

| 模式 | 行为 |
| --- | --- |
| `smart`（默认） | 每个会话首次发送，之后在有实质变化或间隔达到 15 分钟时发送。仅在提交消息时检查 |
| `every` | 每个新轮次附一次，工具循环不重复 |
| `once` | 每个会话首次有效快照，设置变化后允许更新一次 |
| `manual` | 不自动采集或补充正文，可以显式运行 `refresh` |
| `off` | 停止自动和手动采集，清除传感器缓存及上次快照摘要，保留设置 |

- 智能模式从上一次已发送的快照计算累计变化。跨日、时区或电源状态改变、天气状况、可用性或新鲜度变化会更新。电量变化 5 个百分点、低电量时变化 3 个百分点或跨过 20% 也会更新。气温阈值 1°C，体感阈值 2°C，湿度 10 个百分点，风速 10 km/h。
- 间隔 `intervalMinutes` 和天气刷新间隔 `weatherMinutes` 均可设 5 至 180 分钟。电量和设备最多每分钟自动采集一次，超过 3 分钟不显示。天气默认 30 分钟刷新，过期或失败后只在 10 分钟宽限期内显示标明“旧缓存”的读数。过期时间按实际采样计算，手动刷新可以提前重取。
- 有可用读数时，过期刷新在后台单次完成。没有读数时默认最多等 2800 毫秒，超时先提交已有字段，更新可在下次提交时补齐。`coldWaitMs=0` 可取消等待，`once` 模式如需完整首屏可先运行 `refresh`。不开常驻服务，也不会主动唤醒会话。
- 不同本地会话共享同一 Codex 用户目录的设置和传感器数据，分别去重。同一轮次再次触发会跳过。旧摘要和轮次记录在后续自动提交时按 30 天清理。上下文压缩、手动删除记录等操作不会立即通知此插件，必要时可用 `refresh` 查看当前状态。

## 个人信息和缓存

出厂仅开启时间、星期、电量和电源状态。天气、城市显示、主机名、型号和时区默认关闭。开启天气时会向 Open-Meteo 地名服务提交手动输入的城市名，查询天气时向所选供应商提交城市坐标。自动顺序为 Open-Meteo、MET Norway、wttr.in。指定单家供应商不会切换天气源，城市解析仍用 Open-Meteo。不按公网 IP 定位。程序仅从已知代码表和数值生成天气描述，不把远程文本拼入提示。

本地设置、采样缓存、会话摘要与轮次去重数据保存在 `$CODEX_HOME/environment-context/local.sqlite`。未设置 `CODEX_HOME` 时使用 `~/.codex`。已设置的城市名保存在本机配置中，隐藏地名时 `config` 也会遮蔽它。插件接收宿主的钩子事件，只使用事件名、会话和轮次编号，不保存提示正文、工作目录、聊天记录或原始编号。已进入对话的字段属于对话历史，关闭或卸载插件不会撤回。

相同历史前缀只提供缓存复用条件。实际命中还受宿主、模型、路由、压缩和缓存有效期影响。安装或更新插件本身可能使技能清单发生一次变化。新快照会增加少量上下文。没有变化时钩子返回 `{}`。`manual` 可避免自动新增快照，仍有钩子启动开销。

## 参考与许可

- [Codex Hooks](https://learn.chatgpt.com/docs/hooks#userpromptsubmit) · [插件打包](https://developers.openai.com/plugins/build/plugins) · [提示缓存](https://developers.openai.com/api/docs/guides/prompt-caching/)
- 天气提供方和跨平台电源采集基于 [antigravity-plugins](https://github.com/liqiming-whu/antigravity-plugins/tree/9baa01b/environment-context) 的 MIT 代码调整。参考 [dsh-environment-context](https://github.com/liqiming-whu/dsh-environment-context) 和 [claude-code-plugins](https://github.com/liqiming-whu/claude-code-plugins) 的环境字段和更新方式。见 [MIT 许可](LICENSE)。
- 天气数据由 [Open-Meteo](https://open-meteo.com/)、[MET Norway](https://api.met.no/) 或 [wttr.in](https://wttr.in/) 提供。实际使用的来源见 `status`。
