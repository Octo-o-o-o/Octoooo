# 全端 TTS 与轻量形象：实施结果

日期：2026-09-23。状态：未提交候选。不是独立 GREEN，也不是生产验收。

方案入口：[融合终稿](2026-09-23-tts-avatar-consolidated-final.md)。本文只记录这次实施和已跑证据。

## 工作目录与标识

- 目录：`/Users/wangyixiao/WorkSpace/Octoooo`
- 分支：`main`
- HEAD：`251f7134dd29623b29090979e996958b108d069f`
- 未 commit、未 push、未 merge
- 工作树在开工前就有 IM、AgentInput、网关、GM800 等其他任务的未提交改动。这次没有 reset、stash 或覆盖它们
- 常驻网关 `http://192.168.31.132:8788/health` 返回 200。没有重启或切换它，因为工作树里还有本次授权之外的未验改动

## 这次加上的合同

- 路由：`/v2/presentation` 与 `/v2/owner/presentation`，合同名 `anyvia.presentation/1`
- 设备路由表与 owner 路由表分开，owner 路径不进 device ingress / relay
- TTS 与形象默认关。试听是一次主动请求，不改自动开关，也不关 STT
- 可读、profile-use、内容外发分开。合成前按呈现档裁剪。summary 只送「有更新」
- 显式 speech 和 fallback 都按字素截到 300 UTF-8 bytes
- Siri / Shortcuts / watch-siri 不再云合成
- opaque ref 只定位，每次取音频和 start 都重验
- 下载不消耗 start。start 第一次 `may_play=true`，丢失 ACK 后再请求同一 fence 且 `may_play=false`
- provider 发送后的未知结果标 `upstream_unknown`，不自动重发
- 凭据在 `presentation/secrets` 下 0600 文件。这是权限保护，不是加密。SQLite 不存密钥
- 豆包只用 `req_params.audio_params.sample_rate`。`real_service` 仍是 `pending_probe`
- sprite-v1 在空环境、96MB 上限的 worker 里解码。worker 不是操作系统沙箱
- Cubism 与 AI 制作运行时开关为关，没有新依赖

## 产品登记

| 产品 | 代码能力 | 验证 | 缺口 |
|---|---|---|---|
| Web `web/presentation.js` | 设置、试听、Blob 播放、六态制作、导出/重导入 | Chromium 合同 48 项通过；设置页没有被新面板弄坏。没有单独的人工制作录像 | 音质和制作手感未由用户评价 |
| iPhone / iPad | 显式 speech 也截断；设置文案；录音与音乐共用 coordinator | 未编 iOS | 未接模拟器或真机播放 |
| Siri / Shortcuts | 服务端拒绝云合成；客户端声明 `cloudSpeechAllowed("siri")==false` | 服务端测试通过 | 未在真机复测系统出声 |
| Android 手机/平板/BOOX/display | 300-byte 截断；`AudioCoordinator` | 未跑 Gradle | BOOX 残影和 display 真机未测。墨水默认仍应走静态 |
| Linux GM800 | 去掉全局 `pkill aplay`；网关播放与旧直连互斥；HITL 改为固定句 | 源码审查。Wi-Fi `192.168.31.240` 能 ping。以太网 `192.168.31.13` 不通 | 本机没有 qmake。SSH host key 校验失败，未登录、未换 binary、未改服务 |
| Harmony | `Presentation.ets` 使用 AVPlayer，默认关 | 未用 DevEco 编译 | 签名、锁屏、真机 pending |
| Apple Watch / Wear OS / watch-lite | 静态或不支持音频 | 未跑表端 | 不能把手机出声算成手表 |
| GT3 | 设置页写明不支持 TTS | 未上表 | SDK/签名仍未闭合 |
| Mac 通知 | 未加图形或语音 | 无新运行 | 继续用 Web |
| 独立桌面壳 | 本仓没有 Electron/Tauri 工程 | Web 覆盖不等于原生 | 不新造工程 |
| Tab5 | `octo_speech_*` 4KB 分块、20 秒上限、取消即停 | 未交叉编译、未上板 | PSRAM/DMA/PTT 未测 |
| Passport | `passport_pcm_*` 走现有 close/open 换采样，块上限 1024 | 未交叉编译、未上板 | 堆峰值未测 |
| 圆屏 / Aindle / Q10 | 未改外仓 | 三仓都有无关 dirty，身份边界不清，停止写入 | 圆屏播报仍在 Mac；Aindle 保持静态/租约；Q10 不加 GUI 或音频 |

## 验证命令

都在上述工作目录执行，退出码 0。

| 命令 | 结果 |
|---|---|
| `pnpm exec eslint src/speech src/avatars …` 后 `pnpm exec tsc --noEmit` | 通过 |
| `pnpm exec vitest run` | 73 个文件，1359 个测试通过 |
| `pnpm exec vitest run --config vitest.browser.config.ts --project chromium` | 2 个文件，48 个测试通过 |
| `pnpm lint` | 通过 |
| `pnpm e2e` | `status=passed` |
| `pnpm build` | 通过 |
| 隔离 worker 解码 1×1 PNG sprite | 输出 `sprite-v1 1 static` |

未跑：Gradle、Xcode、DevEco、ESP-IDF、GM800 交叉编译、三浏览器以外的引擎、真实豆包/兼容接口。本机环境和 `.env` 都没有可用 TTS 密钥，没有发起计费请求，费用未知且本次为 0 次调用。

`tests/presentation.test.ts` 覆盖了终稿 §11 里能在本机判定的部分：默认关与试听分离、外发/summary、UTF-8、nonce 冲突、start 丢 ACK、下载先于 start、重启后 submitting 变 unknown、SSE 坏流、元数据/重绑定/重定向、冷启动 attention、包路径与活动内容、密钥不进 SQLite。

## 新增文件 SHA-256

| 文件 | SHA-256 |
|---|---|
| `src/speech/service.ts` | `9d24d2499307cd479fdc88ca3404869d4945917a687f5587b5744385cd546739` |
| `src/speech/endpoint.ts` | `b98b33e9922f8c8d8c4f283352e3f3023ea6dcbdb3a2afc94b875307b0f4f783` |
| `src/speech/sse.ts` | `1290b2cdf1a2a513c1520847fffd226f60f21c8b1ebbf5eb57067545eaf71a3e` |
| `src/avatars/inspect-pack.ts` | `bebd7a46a641546b44a11ae717d5783df5326f191208712283b51e15ee89e05d` |
| `src/avatars/isolate.ts` | `b9b0eeb851ec03c248e9295f1a524f779fd877a55d5ae2b1f49cce6e584cc2d6` |
| `web/presentation.js` | `f26c3af52b53fdcc48cb9da281e35f3086f55339a04103c358518f50a1ba50d4` |
| `tests/presentation.test.ts` | `0cfb5c066e31f34ceae082e9e113925df95bc67e35e268f81156545a95fc9c5d` |
| `firmware/tab5/main/octo_speech.c` | `c5654289f865d2cf6115b6e027d76593c7e548cf2da2aca0462db2391f726833` |
| `firmware/ai-passport/main/passport_pcm.c` | `f4b3e1e609093e6e92c95fe7760131dfdc38af30dabcc500b64cd79bbc38e503` |

其余新文件在同一批 `shasum -a 256` 里。相对 HEAD 的 diff 还包含其他任务原有改动，不能把整份 `git diff` 都算成这次 TTS。

## 部署与回滚

- 没有部署网关、GM800、手机、手表、固件或外仓
- 没有改全局配置，没有把设备 host key 写进 known_hosts
- 回滚方式：丢弃本次未提交文件，或按文件还原。不要用 reset 清掉并行任务
- 旧 GM800 直连仍由 `ANYVIA_SPEECH_SOURCE` 未设置且存在 `VOLCENGINE_SPEECH_API_KEY` 时保持。`source=gateway` 且同时还有该 key 时客户端拒绝双开。要切到网关播放，必须先在不含其他未验改动的网关候选上线 `/v2/presentation`，再在设备上只保留一个来源

## 未完成与阻塞

| 项 | 原因 | 已尝试 | 影响 | 最小下一步 |
|---|---|---|---|---|
| 真实豆包/兼容接口 | 本机没有密钥 | 查了环境变量和仓库 `.env` 的键名，没有值，没有发请求 | 不能把 adapter fixture 说成账号可用；`sample_rate` 层级仍 pending | 在受信机器上做一次固定句，不要把密钥打进日志 |
| GM800 换管线 | 共享网关树里有其他任务；本机无 qmake；SSH host key 失败 | ping 到 Wi-Fi，健康检查看到旧网关仍是 200 | 设备仍跑旧 binary | 用已信任的 host key 登录 `192.168.31.240`，在干净候选上编译后再切唯一来源 |
| iOS / Android / Harmony / 固件真机 | 没有对应工具链或签名会话 | 只改了源码和可单测的纯逻辑 | 源码能力不等于设备通过 | 各端现有 verify 脚本 |
| 外仓 | Aindle、q10-lab、round-agent-monitor 都有无关 dirty | 只读 `git status` | 主仓合同已写，外仓行为未改 | 各仓维护者在干净副本里接只读/静态降级 |
| 人工音质与做形象手感 | 没有用户评价 | 自动化只检查包合法和 UI 没把设置页弄崩 | 不能写成使用验收通过 | 打开 Web 设置，用自己的一张图走完预览、导出、重导入 |

## 带回评审的请求

请按融合终稿独立 review 这次实现，核对源码、全端覆盖和真实验收证据，尤其检查未完成项是否真有外部阻塞。实施结果在 `docs/review/2026-09-23-tts-avatar-implementation-result.md`，候选目录就是 `/Users/wangyixiao/WorkSpace/Octoooo`，HEAD `251f7134dd29623b29090979e996958b108d069f`。没有独立 review，不要把本文写成 GREEN。
