# 本机 Windows WebKit 媒体兼容诊断

状态：**两条 WebKit 真实媒体测试仍失败，兼容项未关闭**。已修复测试 baseline 请求拦截竞态并增强诊断，没有跳过失败用例、延长超时、伪造 playing、修改操作系统或替换生产音频实现。

## 本次实际范围

2026-10-09，Windows 10.0.29683，Playwright 安装目录 `.playwright-browsers/webkit-2336`，引擎报告 WebKit 26.5；对照 Chromium 151.0.7922.34。仅此本机组合，不推断真 Safari、iOS、macOS 或所有 WebKit 支持情况。系统 `mf.dll`、`mfplat.dll`、`mfreadwrite.dll` 均存在，且 HTTP WAV 已真实播放，所以不是“缺少所有媒体组件/PCM WAV 解码器”的证据。

Playwright 官方明确媒体能力随 OS 平台不同，最接近 Safari 的媒体验证应在 Mac 上进行：[浏览器文档](https://playwright.dev/docs/browsers)。上游 Windows WebKit 使用 Media Foundation 路径可见 [官方源码](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/win/MediaPlayerPrivateMediaFoundation.cpp)；此源码定位不当成安装二进制的精确源码认证。

## 独立媒体探针

`artifacts/complete-upgrade-toolchain/webkit-audio/probe.mjs` 建本机 loopback HTTP 服务，使用相同合法 PCM16 mono 24kHz、0.5秒 WAV，分别从 Blob、HTTP、data URL 播放。只使用原生 Audio、真实按钮手势与真实 media events，无网关、CSP 或生产身份。

| 引擎/方式 | 实际结果 |
|---|---|
| Windows WebKit / Blob | MediaError code 4；play() 拒绝 NotSupportedError；readyState 0、currentTime 0 |
| Windows WebKit / data URL | 同上 |
| Windows WebKit / HTTP URL | loadedmetadata → canplay → playing → ended，currentTime 到0.5秒 |
| Chromium / 三种 URL | 均真实 playing → ended，currentTime 到0.5秒 |
| Windows WebKit / WebAudio | AudioContext 与 webkitAudioContext 都是 undefined，无法提供解码播放 fallback |
| Chromium / WebAudio | decodeAudioData=0.5秒；AudioContext running；原生 source.start 后自然 ended，音频时钟推进 |

WebKit 的 canPlayType(audio/wav) 返回 probably，仍不能证明 Blob URL 能播。HTTP 成功与 Blob/data 失败的对照将本机失败定位到此引擎的媒体加载路径，未证明所有其他音频格式的情况。无录音/声卡实听验收，不把 renderer 事件当作真实扬声器声压测量。

探针输出：同目录 `probe-results.json` / `probe.log`。SHA256：

- probe.mjs：`948ca0e77ec2aa894cafde21ba51f5fec34409e034f0b59bb258da0cd22e27d3`
- probe-results.json：`a528ecb35b90e737f9defa53090ee044856c020069ad078011b9e9a6b0267f86`

复跑时须在启动 Node **之前**设置进程 PLAYWRIGHT_BROWSERS_PATH=`C:\WorkSpace\Octoooo\.playwright-browsers`（静态 import 会先读取环境）。最初无此外部环境的尝试只报找不到默认缓存浏览器，不代表浏览器运行结果；后续显式目录运行成功。未安装或升级浏览器。

## 测试修复与原始失败保留

原 `tests/browser-ui.test.ts` livevoice 用例在 `openPage` 完成 navigation 后才装 route。WebKit 可在初始页面加载期间发出 speech baseline，导致 await baselineHeld 永远不返回，最终60秒总超时掩盖实际阶段。

现在先创建 page、阻止该网络拦截测试中的 Service Worker、安装 route，再 navigation；baseline 采用既有8秒 waitFor 有界等待。没有改页面生产请求或发出模拟播放事件。两条用例中的 Audio 子类仍调用真实原生 play，只记录原生 loadedmetadata/playing/error 与 play rejection，失败携带 media code/readyState 和页面提示。

证据：

- `20261009T120003610397Z-webkit-audio-diagnostic`：修时序前两失败分别为 baseline 未拦截及真实 Blob NotSupportedError。source 未变、artifactChanged=true（共享工作区构建），仅诊断证据。
- `20261009T120133659461Z-webkit-live-baseline-intercept`：导航前拦截后 baseline 成功，livevoice 推进到真实媒体播放失败；sourceChanged=true、artifact 未变。
- `20261009T120305279680Z-chromium-audio-baseline-fix`：修复后同两条 Chromium **2/2 pass**；sourceChanged=true、artifact 未变。其余37条是 `-t` 未选择，未给任何测试加 skip。
- `20261009T120340817335Z-webkit-audio-final-diagnostic`：最终两条 WebKit **2/2 fail**，livevoice 原生 error code4，Blob preview 原生 NotSupportedError/code4；sourceChanged=true、artifact 未变。完整输出在 `test-results/complete-upgrade/<上述目录>/output.log`。
- 定向 ESLint `tests/browser-ui.test.ts` exit0。共享工作区的 sourceChanged 不改写为false，不把这些结果称冻结候选通过。

## 生产 fallback 评估与后续边界

旧 `apps/web/legacy/presentation.js` / `web/presentation.js` 没有 WebAudio 解码播放实现；`apps/web/src/shared/microphone.tsx` 只有麦克风采集，不能直接当播放器复用。本机引擎连 AudioContext 构造器也没有，新增 WebAudio fallback 不能解决当前失败，故未改生产。

不能把带 bearer token 的 HTTP URL 当变通，也不能通过无鉴权临时媒体端点绕过已授权 bytes/permit/lease/撤销。若未来在具备 WebAudio 的真实目标增加窄 fallback，须仅消费同一授权内存 bytes，在真实手势中解锁 context；沿用 start许可、expires、renew与generation；锁定/撤销/切页/lease过期同步 stop/disconnect/close 并丢弃buffer；用音频时钟和自然ended验证播放与停止，不伪造 HTML playing 来满足原测试。

接下来可在正式支持目标验证同一源码的 WebKit/macOS 或真实 Safari 媒体路径，并绑定准确制品和平台证据。其他平台通过不覆盖本机失败；当前仍保留未关闭兼容项，并继续不受影响的升级工作。
