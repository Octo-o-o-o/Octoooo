# 移动端实施 Prompt

请在当前 Anyvia/Octoooo checkout 实施 `docs/review/2026-10-13-security-performance/plans/mobile.md`，以 `02-findings-and-decisions.md` 和 `raw/mobile-cross-review.md` 的最终裁决为准。先读适用 AGENTS.md、surfaces/README.md、CONTRIBUTING；当前宿主不具备的平台验收如实标未验，不擅自远程、签名或真机安装。

审计基线是 HEAD `578de7478fb8336ff016e688c6efff92e18f1372` 加 dirty 工作区，先核当前实现和在途工作，不覆盖已有改动。问题已修则补当前证据而非重复施工。此 prompt 被用户派发后授权范围内修复与隔离验证；计划中提到其他机器不等于授权连接或修改它们。

主要工作：

1. M-01 Android：统一 store factory 与允许目录，修复 media index/outbox require 失败导致 open/restore及媒体操作失败。保留白名单、AEAD/Keystore、AAD、noBackup、CAS/锁与旧数据；错误分类不能把程序配置错误都说成未解锁。用真实Android构造/controller链验证无图片旧文字恢复、图片持久化与原outbox核对，未知路径仍拒绝。不把独立共享文字路径误说成同样失败。
2. M-02 Harmony：录音启动和取消共用代次/单飞状态，权限/create/start每次await后检查；取消或后台后的迟到capturer立即stop/release，不得启动录音/转写。捕获层限制字节/时间，失败释放，旧readData不进入新录音。用延迟AudioKit夹具和平台测试验证各竞争窗口；不要用Node mock冒充真机。
3. M-03 Harmony：清理/隔离旧身份的远端目录、对话、queue，后台停止轮询/请求，单飞且所有响应核原session/epoch。保留本地草稿与未知原请求ID，绝不自动重新提交。未启用项目能力的产品把此项作为启用前门槛，不借修复扩大弱屏/GT3权限。
4. M-04 Apple/Android/Harmony：pending snapshot增量维护去重Set，失效/失败/提交清理保持一致；共用跨页重复、offset、epoch等向量，累计key处理近线性。与Web W-03共享测试语义，服务端优化交后端独占，不重复改Gateway。

M-05 Apple大图/PDF预览、M-06 Android429只按合并裁决进入对应条件批次：先核真实目标入口/平台，保留绑定与有界资源的正确语义；不得把未经平台验证的OOM或默认网关不会产生的429写成现网故障。条件不满足时交验证计划，不扩范围重写整个网络/渲染层。

使用合成凭据/草稿/媒体，不读取或上传用户真实数据，不调用模型。先定向回归，再按实际修改跑各平台可用核心检查。交付每项实际修改、候选/文件hash、测试命令与退出码、Node算法证据和原生运行证据的区分、未验签名/设备/背景行为、保留数据的回退方案。不得自动 commit/push、签名、安装、远程部署或发布。需要独立复评时交 fresh 只读 reviewer，作者不自审。
