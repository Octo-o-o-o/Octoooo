# AI Native 全量实施进行记录

2026-10-13；用户已授权完整实施、验收、推送、合并。

基线更新至 origin/main fca2ac36ac4fa24bfe5470045d3cb8e1e069654f。
当前工作分支 codex/ai-native-delivery；本记录不是完整交付声明。

## 当前增量
- 接入上一轮 P1：设备 Web `?experience=focus`，明确选择、独立草稿、固定请求核对、录音取消、首页不自动呈现。
- Owner 同一体验开关：当前个人事项入口，明确选择，保留资料库生命周期隔离和现有功能深链。这里还不是通用 LLM 派发入口。
- 成果固定双版本文字比较：校验完整字节/哈希，版本刷新和历史分页保持已选版本；隐藏、切换成果或资料库失效清除。
- Apple/Android 当前意图首页试验入口：复用既有原生加密草稿、明确输入授权、转写核对。保留原 UI；原生编译与交互验收尚在进行。

## 已运行
- 独立 Windows 工作区 frozen-lockfile 依赖安装完成。离线安装缺包后改为按原锁文件在线安装，未改依赖版本。
- `pnpm build:packages` 通过。
- `node scripts/verify-ai-native-focus.mjs typecheck/build/production` 通过；production 在独立目录使用原 Vite 配置构建 Device/Owner。
- Chromium 155.0.8059.40，24 组真实 React 组件和页面交互夹具通过。包含原 P1、Owner 明确选项、双版本校验、晚到取消、实际成果页刷新/历史及隐藏清理。
- 第一轮独立 Web 评审发现刷新清除固定比较，已修；等待 fresh 修复验收。

## 未完成，不能据此合并完整方案
P2 的浏览器 v3 精确派发与加密 outbox 迁移；P3 授权成果音频/字幕段位/真实 Agent 链路；P4 原生全交互与真机；P5 桌面热键、Watch/Tab5/圆屏/Passport；P6 Linux 公共隐私模式与目标机。Passport 文档记录镜像余量仅约 4KB，需要先做实际容量门禁。

浏览器夹具不证明真实 Gateway、ASR、Agent 或硬件通过。已有方案和演示原样保留。原 Windows 工作目录与 MacBook 的未提交手机改动未纳入此分支。
