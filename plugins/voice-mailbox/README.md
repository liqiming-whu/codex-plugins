# 留声匣 · Voice Mailbox

留声匣把 Codex 聊天里的短句做成可回听的语音。可以只用本机信箱，导入已有录音、收藏、检索、整理文字稿。需要新录音时，再连上自己的语音服务。

![留声匣本地信箱，使用虚构内容演示](../../docs/voice-mailbox.png)

## 安装

需要 Git、本地 Codex 和 Node.js 22.13+，建议当前 LTS。使用 Node 内置的 SQLite、HTTP 和 WebSocket，无需安装 npm 依赖。

```sh
codex plugin marketplace add liqiming-whu/codex-plugins
codex plugin add voice-mailbox@venuslee-codex
```

已经使用这个 Git 市场时，先执行 `codex plugin marketplace upgrade venuslee-codex`，再执行第二行。若使用同名的本机开发目录，直接执行第二行。

打开一个本地 Codex 会话，输入 **打开留声匣**。插件会让默认浏览器访问只在本机运行的信箱。若当前会话没有加载新工具，重新打开本地会话，或在本插件目录运行 `node src/cli.mjs open`。无法自动启动浏览器时，用 `node src/cli.mjs serve` 打印本机临时访问地址。请勿转发此地址。

## 第一次使用

1. 想先试听，可选 **导入**。支持 MP3、WAV、OGG、FLAC、M4A，单条至多 32 MiB，具体解码能力取决于浏览器。原文件不移动，信箱保存本机副本。重复导入相同音频时复用已有条目。
2. 进入 **语音设置**，逐个选择服务，填写模型和音色。工作和轻柔两个场景留空时沿用日常音色。切换编辑服务前请先点保存。要切换合成默认项，在目标服务下勾选「设为默认合成服务」。
3. 需要密钥时，在 Windows 的设置页中输入并保存，或使用该服务的环境变量。不要把密钥发给聊天助手。第三方插件的登录状态不会自动变成直连 API 密钥。
4. 点 **新语音**，输入要说的内容，选服务和场景，可展开「语气与停顿」插入适用标签。提交合成会将朗读正文和必要参数交给已配置的服务，可能计费。新语音自动存入信箱。聊天中也可说「用留声匣的工作音色读这一段」，支持本地媒体的客户端会显示音频播放器。

语气提示会按服务分别展示。ElevenLabs v3/v4 使用英文方括号标签，并按停顿、情绪、音量语速、笑声呼吸分组。MiniMax `speech-2.8-hd` / `speech-2.8-turbo` 使用英文圆括号音效标签，情绪参数单独传入。其他服务没有统一的标签规范，界面会保留正常标点提示。

## 支持的服务

| 服务 | 接入方式 | 可选环境变量 |
| --- | --- | --- |
| [ElevenLabs](https://elevenlabs.io/docs/overview/models) | 默认 `eleven_v4_turbo`，使用 [Text to Dialogue WebSocket](https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/realtime-tdd)。`eleven_v4` 等走[常规 HTTP](https://elevenlabs.io/docs/api-reference/text-to-speech/convert)，填写同一账号可用的 Voice ID | `ELEVENLABS_API_KEY` |
| [MiniMax](https://platform.minimax.cn/docs/api-reference/speech-t2a-http) | `speech-2.8-hd`，同步接口，支持中国大陆与国际站，解码十六进制音频 | `MINIMAX_API_KEY` |
| [通义千问](https://help.aliyun.com/zh/model-studio/qwen-tts-api) | `qwen3-tts-flash`，默认音色 Cherry，可填百炼业务空间 ID。地域和密钥需一致，单条至多 600 字符 | `DASHSCOPE_API_KEY` |
| [MOSS](https://platform.moss.cn/docs/reference/speech/) | `moss-tts-1.5-flash`，单人语音接口，填写音色 ID，使用音频 URL 交付 | `MOSS_TTS_API_KEY` |
| [OpenAI 兼容](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create) | 填写完整的 `/v1/audio/speech` 类地址、服务端模型和音色，向兼容端点发出 POST 并接收音频文件。可连接免密本地服务 | `VOICE_MAILBOX_COMPAT_KEY` |
| 自定义 HTTP | 自填完整地址、GET 或 POST、参数模板、鉴权头及响应路径 | `VOICE_MAILBOX_HTTP_KEY` |

另可用 `VOICE_MAILBOX_TRANSLATE_KEY` 配置支持 Chat Completions 的中文翻译服务。翻译与语音密钥分开。只在点击翻译并确认时发送文字稿及固定译名，按原文和服务配置缓存译文。也可编辑语音，手动填写译文，无需联网。

### 自定义 HTTP

地址支持 HTTPS 或本机 HTTP。地址中不放密钥和查询串。模板使用合法 JSON，参数值中的 `$text`、`$voice`、`$model` 会按字符串安全替换。POST 支持嵌套 JSON，GET 将顶层简单键值放入查询参数，可能被访问日志记录。敏感内容建议选 POST。

```json
{
  "speaker": "$voice",
  "model": "$model",
  "script": { "content": "$text" }
}
```

`Authorization` 自动添加 Bearer 前缀。若接口需要原始密钥，可填服务要求的其他鉴权头名称。二进制响应直接保存。返回 JSON 时选 URL、Base64 或十六进制，指定字段路径，例如 `result.audio` 或 `items.0.url`。只下载返回的音频，不转发合成服务的鉴权头，不跟随重定向。请只配置你信任的服务。

## 回听与管理

- 左栏切换全部、收藏和分组。列表按本机时区归档，搜索标题、文字稿、译文或分组，可按来源筛选。
- 播放时可拖动波形、跳转 15 秒、切换语速、上下一条或单条循环。空格可控制播放。音频过大或浏览器不能解码波形时保留进度条。
- 星标只改变收藏状态。修改标题、分组、译文不会删除录音。输入新组名即可分组。导入录音不会自动转写。
- 留声匣只归档它自己合成及手动导入的音频。其他插件生成的文件可下载后导入。插件不监听或批量朗读对话，不依赖自定义聊天标签。

## 用量与隐私

**渠道偏好**　在 ElevenLabs 设置里可填「聊天优先官方插件至」，按机器本地日期包含当天。默认留空。该设置供聊天中的语音工具选择路径，截止日前优先已连接的官方插件，到期后优先直连。没有官方插件或缺少密钥时请自行选择可用服务。用户明确指定直连、在本机网页提交或从命令行执行 `speak` 时会直接使用 API。它不会预测折扣、定时调用或自动充值。

**避免重复**　相同正文、服务配置和场景默认重用原录音，使用原标题与分组。需要另一版时才勾选重新合成或传 `--fresh`。超时、中断、限流等失败不会自动重发或切换服务。服务端有可能已经处理和计费，重试前请先核对。单次直连合成上限 4000 字符，具体供应商可能更低。

**本机数据**　默认位于 `~/.codex/voice-mailbox/`，使用自定义 `CODEX_HOME` 时跟随其位置。`audio/` 保存录音，`mailbox.sqlite` 保存设置、索引、文字稿和译文。音频和文字稿以本机文件形式保存。Windows 密钥使用当前用户的 DPAPI 加密，设置页不会回读明文。修改服务地址或地域会清除原加密密钥。环境变量仅在启动进程可见时可用，部分 Codex 宿主过滤变量，遇到此情况可从配置好变量的终端运行 CLI。不要把私人数据目录提交到 Git。

**本机网页**　只监听 `127.0.0.1` 的随机端口，使用一次启动一份的随机会话凭据。打开网页时定期保持连接，关闭页面后空闲约 30 分钟退出。不要把访问地址贴入聊天或公开截图。搜索工具只返回匹配的标题、分组和播放路径等信息，工具返回的内容会进入会话历史。

## 命令行与维护

在插件目录可运行以下命令。

```sh
node src/cli.mjs help
node src/cli.mjs status
node src/cli.mjs tags elevenlabs
node src/cli.mjs open
node src/cli.mjs import "sample.mp3" --title "第一封信" --folder "朗读" --favorite
node src/cli.mjs find "第一封信"
```

需要合成时可用 `node src/cli.mjs speak --scene work --text "今天的工作完成了。"`。正文也可从标准输入传入，避免将稿件写入命令历史。

卸载命令为 `codex plugin remove voice-mailbox@venuslee-codex`。请先关闭页面。卸载会保留用户数据和已保存的本机设置。

在仓库根目录执行 `node --test tests/voice-mailbox.test.mjs`。自动测试使用测试音频和本机模拟服务，不要求付费密钥。不同地区和账号的真实模型权限、延迟及计费需使用者自行核实。

## 许可

[MIT](LICENSE) · 适用于此独立实现。第三方服务、用户音色和录音遵循其各自的使用条款。
