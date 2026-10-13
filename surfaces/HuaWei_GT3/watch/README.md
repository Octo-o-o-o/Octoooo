# 手表端（Lite Wearable，只读）

源码按官方 `[Lite]Empty Ability` 习惯放在 `entry/src/main`。包名 `com.aimonitor.gt3` 尚未注册。

## 接入 DevEco

1. 用本机 DevEco Studio 新建 `[Lite]Empty Ability`，设备类型 `Lite Wearable`，包名先用暂定值或你之后确认的名字。
2. 用本目录的 `entry/src/main/js/MainAbility`、`config.json`、`resources` 覆盖生成工程对应文件。
3. 签名、Profile、UDID 按官方手动签名流程；不要把证书放进本仓库。
4. Previewer 只能看布局。fetch 到 `127.0.0.1:8791` 在预览器里可能失败，页面会落到 `common/fallback.js` 合成数据。

不要用本文件里的任何命令冒充已锁定的 GT3 构建命令。构建要以你锁定的 Studio/SDK 为准。

## 页面

首页优先待处理，再进任务/用量/历史。详情只读，选项可看，不能发送。点首页「待处理」标题进入电脑地址页。
