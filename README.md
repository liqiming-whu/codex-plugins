# Venuslee · Codex 插件市场

把这个 GitHub 仓库添加到本地 Codex，就可以按需安装市场中的插件。市场标识为 `venuslee-codex`。

| 插件 | 版本 | 功能 |
| --- | --- | --- |
| [环境上下文](plugins/environment-context/README.md) | `0.1.0` | 发消息时按需附上时间、星期、电量和可选天气。智能模式跳过没有明显变化的轮次，不改写已有对话。 |
| [留声匣](plugins/voice-mailbox/README.md) | `0.1.1` | 直连六类语音服务，按场景切换音色。本机信箱支持试听、分组、收藏、检索和按需翻译。 |

## 从 GitHub 安装

先确认终端可以运行 `codex`、`git` 和 `node`。两款插件均使用 Node.js 22.13+ 的内置 SQLite，无需安装 npm 依赖。

```sh
codex plugin marketplace add liqiming-whu/codex-plugins
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

首行只需运行一次，后两行按需选择。已添加 Git 市场的用户可先运行 `codex plugin marketplace upgrade venuslee-codex` 刷新列表。也可以在桌面端的插件目录中选择 **Venuslee · Codex** 后安装。

完整的 Codex 安装、隔离配置、插件设置与验证步骤见[Codex 安装与配置](docs/codex-install-and-config.md)。

## 留声匣

安装后在本地会话中说「打开留声匣」。现有录音可直接导入播放。在线合成由你在本机配置供应商和密钥，可能产生费用。插件不要求启用 Hooks。见[六类服务配置与隐私说明](plugins/voice-mailbox/README.md)。

![留声匣演示，图中为示例数据](docs/voice-mailbox.png)

## 环境上下文

**首次启用**　打开桌面端「设置 → Hooks」或在 Codex 命令行输入 `/hooks`，核对 `environment-context@venuslee-codex` 的 `UserPromptSubmit` 和 `hooks/submit.mjs`，确认信任。新开一个本地会话，第一句话可以问“这轮收到的环境快照是什么？只看上下文，不调用工具”。

**默认隐私设置**　开启本机时间、星期、电量和电源状态。天气、地名、设备型号和主机名默认关闭。天气仅按手动指定的城市查询。启用后，地名服务会收到城市名，天气服务会收到对应坐标。隐藏地名只影响快照显示。

**设置**　在 Codex 中显式选择插件的 `env` 技能，可以要求“查看环境快照”或“开启奥斯陆天气，隐藏地名”。本地命令、支持的系统、刷新间隔和数据保存位置见[使用说明](plugins/environment-context/README.md)。

## 查看和更新

```sh
codex plugin list --marketplace venuslee-codex
codex plugin marketplace upgrade venuslee-codex
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

`marketplace upgrade` 刷新 Git 市场快照。按需执行对应的安装行。更新脚本后，如 Codex 提示重新审核，请核对新的钩子。

## 卸载

仅执行想卸载的插件所对应的命令。

```sh
codex plugin remove environment-context@venuslee-codex
codex plugin remove voice-mailbox@venuslee-codex
```

卸载会保留本机设置和信箱数据。若要停用环境采集并清除城市名，可以在卸载前用 `env` 技能完成。确认不再使用该市场里的其他插件后，可运行 `codex plugin marketplace remove venuslee-codex` 移除市场来源。

## 本地开发

[市场清单](.agents/plugins/marketplace.json) 中的 `source.path` 相对仓库根目录解析。新增插件时，在 `plugins/<插件名>/` 放置独立的 `plugin.json` 和所需文件，然后在市场清单和上表登记。发布新版本时同步更新插件版本号。

在仓库根目录运行下列命令即可验证清单并测试本地安装。已配置同名 GitHub 来源时，建议使用独立的 `CODEX_HOME`，避免本地来源与远端来源重名。

```sh
node --test tests/core.test.mjs tests/marketplace.test.mjs tests/voice-mailbox.test.mjs
codex plugin marketplace add .
codex plugin add environment-context@venuslee-codex
codex plugin add voice-mailbox@venuslee-codex
```

参考 [OpenAI 插件打包与市场说明](https://developers.openai.com/plugins/build/plugins) 和 [Hooks 文档](https://learn.chatgpt.com/docs/hooks)。

## 验证范围

留声匣的测试覆盖语音请求、流式分片、音频保存与检索、重复提交、翻译缓存、本机访问校验和 MCP 调用。接口测试都使用本机模拟数据。

环境上下文的测试覆盖智能更新、并发去重、缓存过期、配置切换、字段隐藏、错误处理和天气源回退。

[两版本请求对照记录](tests/prefix-evidence.json) 只保留合成测试的角色顺序、长度、比较结果和输入摘要。逐次对照上一请求的完整输入数组和本次请求等长前缀的 SHA-256，两者相同表示旧输入按原顺序保留。第一行没有上次请求，两个摘要均为空。记录不含原始消息、城市、设备名或缓存键值。

另在 Windows 上用独立的 Codex 配置和回环地址的模拟 Responses 服务做了请求结构检查。命令行版本 0.177.4 与桌面端自带版本 0.178.0-alpha.5 使用同一组四轮输入、五次模型请求。首轮附加，工具返回后不重复，后一轮不变时静默，修改语言与时区后追加新快照，手动模式保持静默。每次请求均保留之前的输入序列，工具定义和缓存键一致。此验证未使用实际模型推理，不提供服务端缓存命中率，也不代表桌面端已经信任本地钩子。

## 许可

[MIT](LICENSE)。各插件的来源与致谢见对应目录。
