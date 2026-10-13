# CORE 演示录制与复现

目标：内部产品对齐。使用 repo-demo-recorder skill，展示已验收软件候选中的完整事项处理链路。

成片：[core-full-demo.mp4](core-full-demo.mp4)，审片：[core-full-review.html](core-full-review.html)，项目进度：[CURRENT_STATUS.md](CURRENT_STATUS.md)。

## 范围与数据

三段为独立录制、独立临时数据场景，合并后用章节卡分隔，并非同一数据库的连续日用录像。

1. 事项投递：预先接入两浏览器，展示新事项实时出现、详情与来源、回发test-inbox、已读同步、历史、关闭。
2. 完整找回与隐私：owner全部与全文、锁定后普通设备呈现、dnd无目标事项找回及已读回读、回发记录入口。
3. 接入与恢复：已配对设备管理、纸感界面、实际停Gateway、离线草稿不提交、原端口恢复Gateway、主动提交后回读记录。

配对批准与初始数据通过真实API在正式画面前完成；来源注入通过正式POST /v1/events，非假UI。第二浏览器为独立context，在画面外验证跨端收敛。持久化效果通过正式owner/test-inbox API核对，未声称本轮直接SQL断言。每段临时SQLite/JSONL在finally删除，通知和callback均关闭。

直接从固定候选导入Gateway与资源，避免在已独立GREEN的产品候选中落入录屏文件。候选源码指纹前后不变；因此未另建产品worktree，也未链接真实.env。默认候选路径可由`OCTO_DEMO_CANDIDATE`覆盖，必须自行保证指向待演示版本。

## 本机复现

在 repository root 运行，需要已安装候选依赖、Playwright Chromium、ffmpeg及macOS say。候选 checkout 通过 `OCTO_DEMO_CANDIDATE` 指定，录制工具依赖通过 `REPO_DEMO_RECORDER_SKILL` 指定。

```sh
export OCTO_DEMO_CANDIDATE=/path/to/Octoooo-core-candidate
export REPO_DEMO_RECORDER_SKILL=/path/to/repo-demo-recorder/scripts
export PLAYWRIGHT_BROWSERS_PATH="$OCTO_DEMO_CANDIDATE/.playwright-browsers"
node --import "$OCTO_DEMO_CANDIDATE/node_modules/tsx/dist/loader.mjs" scripts/recordings/core-walkthrough.mjs 1
node --import "$OCTO_DEMO_CANDIDATE/node_modules/tsx/dist/loader.mjs" scripts/recordings/core-walkthrough.mjs 2
node --import "$OCTO_DEMO_CANDIDATE/node_modules/tsx/dist/loader.mjs" scripts/recordings/core-walkthrough.mjs 3
python3 scripts/recordings/narrate-core.py
python3 scripts/recordings/finish-core.py
```

每段录制后先执行skill的`validate-recording-report.mjs`并查看`core-N-step-*.png`；通过才旁白与合并。长命令推荐使用external-cli-orchestrator runner，示例见本目录record-*.runner.json及源码。

本次两个录制脚本假设曾失败（详情已读自动关闭、浏览器offline不关闭现存WS），已据真实行为修正并重录，失败日志保留。真实停机产生的本次临时URL WebSocket ERR_CONNECTION_REFUSED精确允许；其他console/page/HTTP错误仍会失败。

## 旁白兼容与质量

系统say首次列出简名、随后可能显示带嵌套括号的中文声音名。skill原解析器无法正确识别，导致英文fallback；本任务在`scripts/recordings/tools/add-tts-narration.mjs`保留工具副本，只修改声音列表正则，未改全局skill。最终三段均为`Tingting (Chinese (China mainland))`，无fallback、无freeze padding。另在本地cover工具副本将“可发版”固定页脚改为“软件候选 · 非生产运行”。

最终媒体门禁：H.264、1440×960、25fps、173.36秒；AAC音轨非静音，峰值-5.9dB；PNG附加封面及2秒片头；2段2.4秒章节转场。17个步骤、19个caption/transition，0页面异常、0HTTP错误、0overflow。三段API与状态回读均通过。旁白时间轴与成片偏差17ms。

人工视觉核对了段内关键帧、成片每10秒contact sheet、封面及转场/片尾；不是逐帧或独立用户验收。机器审片抽帧默认覆盖前10个cue的边界，后续章节以额外contact sheet和关键帧补充。所有数据为合成演示内容。

录制与工具副本未commit、未push；成片和中间媒体较大，不建议随代码误提交。临时Gateway已停止，临时数据库已清理。没有真实通知、Agent执行、真机或生产发布行为。
