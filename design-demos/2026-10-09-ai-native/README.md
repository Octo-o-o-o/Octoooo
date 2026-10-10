# Anyvia · AI 原生入口、个人空间与成果审阅版

## 最新：手机从使用姿态重设计

当前手机入口：[mobile.html](http://127.0.0.1:55949/mobile.html)。同页顶部可切平板、Apple Watch；“系统快捷入口”演练 Siri / Android 入口。本地服务器退出后可执行 `python frontend/serve.py`，打开输出地址的 `/mobile.html`。

最新决策见 `plan/13-手机原生思路重设计.md`；手机首屏替代第 12 章初稿，平板、Watch 和系统集成继续见 `plan/12-手机平板与AppleWatch方案.md`。不是正式客户端安装包。

建议实际试：说一句 → 改转写 → 加照片 → 选择去向；收起草稿再回来；接着研究报告；展开最近/完整记录/成果；手表说一句再到手机继续。“我”中保留空间、账户用量、左右手和快捷入口。普通文字单次发送，照片额外核对接收范围。

`review/qa-phone-first.json` 是本轮 20 项浏览器检查；`qa-mobile-initial.json` 是前一阶段的验证，不混算为原生验收。`phone-first-*.png` 为新手机证据；早期 `mobile-phone.jpg` 等保留作历史，不是当前手机设计。真实录音、系统快捷方式安装、相机、加密持久化和 WatchConnectivity 尚未实施。

本轮完整包：`C:/Users/satan/Downloads/Anyvia_Phone_First_Demo_Review_2026-10-09.zip`。它包含 Web、手机、平板、Watch、方案与审阅证据；此前 ZIP 保留。运行 `python build_mobile_review.py` 可校验并重打包。

本轮交付于 2026-10-09。它修正第一版 Demo 对被动审批的偏重，保留原版在 `../2026-10-09/`。

## 打开

- 当前本地预览：`http://127.0.0.1:55949/#today`（预览进程运行期间有效）。
- 离线单文件：`frontend/Anyvia-AI-Native-Demo.html`，用浏览器打开即可。
- 重启预览：在本目录执行 `python frontend/serve.py`，使用终端返回的地址。

## 建议审阅路径

1. 首页右上切换 A 总览 / B 记录。两版共用记录、状态和草稿。
2. 输入“比较 Anyvia 的两个首页方案”，看自动路由及最终去向。
3. 打开目标选择，依次只指定 MacBook、再指定 Codex、再指定 Anyvia 工作区。选择家庭节点可演练离线不静默换目标。
4. 语音输入→模拟转写→编辑→放入输入框。没有麦克风采集或音频上传。
5. 输入“记住：回答先给结论”，核对本次/长期范围；或“新建事项：比较三款研究工具”，查看事项草稿。手动方式在对应资料/事项页保留。
6. 查看用量：同账户两台设备共用一池；未知和过期均有明确状态。
7. 在记录中全部标已读，确认待本人决定不会消失。

## 持久化内容

- `plan/10-AI原生入口与首页修订.md`：定位、结构、路由、记忆、语音、跨设备用量、品牌和实施验收。
- `plan/新会话实施补充PROMPT.md`：接到原完整计划的实施入口。
- `plan/待讨论缺口.md`：未批准候选；未纳入 Demo 或实施范围。
- `review/自审结论.md`、`review/qa-results.json`：本轮判断、验证和明确限制。
- `review/*.jpg`：真实浏览器截图，不是生图冒充运行结果。

本轮只改设计原型和文档，未修改正式 gateway、Web/iOS、官网发布内容；未部署、未创建新执行 Agent、未调用真实外部 Agent。所有交互数据只在页面内，刷新重置。语义解析是有限规则样例，回复是固定文本。生产必须沿原完整计划和本轮合同在真实接入上验收。

品牌直接复制 `docs/brand/anyvia-mark.svg` 和官方 favicon，纸/墨/铜令牌来自本地官网与品牌文档。生图版旧概念稿不再作为本轮品牌与交互标准，以当前浏览器原型为准。


## 后续用户确认的更新

四项产品缺口现已确认，见 `plan/11-外部问答个人空间与成果定稿.md`，其优先级高于旧“待讨论”文档。

新入口：顶部“统一空间”可主动创建空间；“偏好与默认”选择普通问答工作方；“成果”预览/下载/打开产物并交回 Agent 修改；输入框目标选择改为连续点选、任意层级结束、关闭取消。

本轮新增 19 项浏览器验证通过，证据见 `review/qa-spaces-artifacts.json`。旧 28 项是上一轮测试记录，不把两轮数量合称本次完整生产测试。Markdown 实际下载已验证；SVG 图片和 CSV 表格为本地示例，视频是来源不可用样例。dot/Grok bot/OctoDesk 仅为待验证配置候选。

打包文件：`C:/Users/satan/Downloads/Anyvia_Spaces_Artifacts_Demo_Review_2026-10-09.zip`，保留前一轮 ZIP。

## 最新定稿：完整移动场景与设备分层

`plan/14-移动端三场景与设备分层定稿.md` 优先于第 13 章的记录/待回应抽屉设计。手机增加显著的待回应提示、独立记录与详情、完整回应流程和全高路由选择；小平板/展开折叠屏提供双栏，折叠后单列；大平板保留桌面式结构。顶部设备按钮及“模拟收到待回应通知”可直接演练。

本轮 23 项验证保存于 `review/qa-mobile-complete.json`，不能替代原生验收。重打包用 `python build_mobile_complete_review.py`；新包 `C:/Users/satan/Downloads/Anyvia_Mobile_Complete_Review_2026-10-09.zip` 保留此前 ZIP。

## 最新候选：触控输入与 Duo 分区

见 `plan/15-触控输入与Duo分区设计.md`。手机底部改为一体输入与悬浮导航；按住说话可滑入快捷项目，完整预告设备/Agent/工作区，松手模拟发送。保留可见键盘/相机和免按住模式。页面下方可切“Duo · 左看右操作”“Duo · 上看下操作”。这些是候选构图，不是原生 Duo 硬件适配完成证明。

本轮 17 项浏览器验证见 `review/qa-touch-studio.json`；截图 `review/touch-*.png`。打包用 `python build_touch_review.py`；新包为 `C:/Users/satan/Downloads/Anyvia_Touch_Duo_Review_2026-10-09.zip`。之前的包保留。
