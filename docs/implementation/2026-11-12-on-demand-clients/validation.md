# 软件验证与剩余边界（2026-11-12）

最终更新：2026-11-13（Asia/Shanghai）。合并前审查、修复及下列复验已执行，详见[审查记录](review.md)。owner已明确选择“保留红项，作为软件候选合入main”；这是有边界的合并决定，**完整gate:full仍未通过，不是发布或真机验收完成**。初次实施结果单列为历史，不替代最终候选。日志目录为本机忽略区 `artifacts/on-demand-20261112-tools`；下列PASS只覆盖列出的源码候选与范围，不代表固件/真机/真实服务。原始失败记录保留，不覆盖为成功。

## 合并前审查复验（最新候选）

基线已快进至`d28a7f24`。先前77/77专项（`review-client-tests-1.log`）在未来状态两项回归加入前完成；最新六文件的**79项**已在下述全仓Node运行中全部通过，其中49项为新增按需/审查回归，30项为已有DeviceClient/DeviceSession回归。

| 检查 | 结果 | 证据/范围 |
| --- | --- | --- |
| 全量构建、lint、根/examples/Web类型、策略/生成/边界/追溯 | PASS | `review-gate-full-1.log`在进入Node前全部通过；随后文本域aria-label和journal补强的最终静态复验另记 |
| 最终串行全仓Node | **3992通过、91失败、31跳过**；590文件通过、5失败、16跳过 | `review-node-serial.log`；所有生成器/构建结束后单独执行，无其他构建重叠。87个symlink EPERM、1个固定端口占用、3个fixture时间早于价格validFrom；原浏览器启动阻断已在本次全集中通过。没有干净基线复跑，不宣称全部失败已证明与候选无关 |
| 仓库外npm消费者 | **9阶段PASS** | `review-package-consumer.log`、`artifacts/workspace-packages-Wj3uhh`；此次在任务目录复制已有固定Node与npm，Node SHA256仍为`924eca1bd91574420acda41a00121d480d3da5547e28ab289ac0ed81e51b0d9c`，未安装新工具或修改原运行时 |
| 离仓交付包 | PASS | `review-delivery.log`、`artifacts/architecture-delivery-SvcRAW/smoke.json`：`passed=true`、`failures=[]`、临时目录已清除、`realAgent=false`；不等于按需硬件交付 |
| tooling | **332通过、1失败** | `review-tooling.log`；仍为firmware manifest的symlink夹具EPERM，无新增timeout |
| smoke | **7/7 PASS** | `review-smoke.log`，原限时未变 |
| native | **6通过、2失败、2条件跳过**，另1个suite收集失败 | `review-native.log`；三个失败位置均`spawnSync cc ENOENT`；已有VS Build Tools未找到Clang，不安装编译器/不换弱断言 |
| 合成e2e | PASS | `review-e2e.log`，原source→Gateway→两个WS→test-inbox链路，`reply_side_effect_allowed=false` |
| Chromium第一次审查复验 | **221通过、1失败** | `review-browser-full-1.log`；新UTF8边界用例在再次定位已填文本域时超时。为文本域补与可见label一致的显式aria-label，未放宽定位或超时；重建后结果如下 |
| 最终Chromium全集 | **222/222 PASS，49文件** | `review-browser-full-2.log`，包括按需10项与既有共享Microphone场景；此前重建后按需10/10专项亦通过（`review-browser-focused-2.log`），没有扩大timeout |
| 独立架构包 | **整体FAIL：前9阶段通过，C阶段未能启动** | `review-architecture.log`、`artifacts/architecture-package-hu6AXc/result.json`：确定性构建、打包/安装、Node、缺资源负例、浏览器通过；`spawn cc ENOENT`，整体passed=false，临时目录已清除，不外推C消费者通过 |
| 最终静态复验与凭据扫描 | PASS | `review-final-static-2.log`：lint、根/examples/Web类型、文档/分类/生成镜像、29个候选文件高置信凭据扫描与git diff空白检查；不是完整秘密/历史审计。提交前另扫staged精确字节 |

### 验证执行顺序纠正

首次审查全仓运行（`review-gate-full-1.log`，同样3992/91/31）后段与离仓交付的Web重建重叠，不符合贡献指南的串行要求；不以该次作为最终Node证据。所有构建/架构包生成结束后，已再完整串行执行`pnpm test`，以上表中的`review-node-serial.log`为最终结果。该次启动前候选清单/指纹保存为`review-node-source-manifest.json`，提交前再次核对运行源码没有变化。

第一次收尾静态复验与架构包的确定性重建重叠，遇到临时缺少`@anyvia/contracts/browser/owner-lazy`（`review-final-static.log`）。架构包生成器会先移除再生成共享输出；改为等待重建结束后再运行同一静态链，`review-final-static-2.log`全部通过，没有改合同、检查或超时。原始日志保留，执行顺序错误不归因于产品或系统权限。

### 明确范围的owner决定

2026-11-13用户在列明全仓Node/工具链/平台/远端CI未解决项后，选择**“保留红项，作为软件候选合入main”**：提交并推送本轮源码与证据摘要，如实保留FAIL/NOT_RUN，不作为发布验收，不部署墨伴。该决定不允许扩大授权、降低门禁、删除未知记录、安装未批准工具或调整系统权限。后续责任工作包与下一步见[审查记录](review.md)。

## 初次实施记录（审查修复前）

| 检查 | 结果 | 证据/解释 |
|---|---|---|
| 全量构建（contracts/client/connector-api/Web/Gateway/Agent Host） | PASS | `gate-full-2.log`、`gate-full-3.log`；不包括墨伴固件或应用安装 |
| lint、根+examples+Web类型检查 | PASS | `gate-full-3.log`；后续测试断言微调须收尾复验 |
| 开发策略、UI palette、测试分类、文档、生成合同/账本/价格证据检查 | PASS | `gate-full-3.log`前置阶段；价格门禁通过不代表所有历史测试所固定日期都有效 |
| Web SDK生成镜像、架构边界、升级可追溯 | PASS | `gate-full-3.log`；镜像通过canonical `build:web-client`生成，未手改 |
| 按需SDK+短时音频+既有DeviceClient/DeviceSession | **该轮56/56 PASS** | `client-tests-final.log`：20按需控制器、6合成音频、21旧SDK、9持续Session；最后追加真实网关坏页metadata/邻页重复/伪终页五种注入负例。此前`client-tests-3.log`为55/55 |
| 该轮源码静态复验 | PASS | `final-static-2.log`：lint、根/examples/Web类型、文档、测试分类、Web SDK生成镜像及git diff空白检查 |
| 全仓Node测试 | **FAIL：3967通过、92失败、31跳过** | `gate-full-3.log`：587文件通过、6失败、16跳过；既有条件跳过未更改；完整gate:full不可记PASS |
| 新按需Node用例在全仓运行中 | 25/25 PASS | 同一全仓日志中的19+6；合成Agent/STT，不是实际模型 |
| 默认Chromium全集 | **216/216 PASS，49文件** | `browser-full-1.log`；包括新增4项按需浏览器用例，不推广至Firefox/WebKit |
| 原缺浏览器的renewal回归 | **2/2 PASS** | `renewal-browser-recheck.log`；只解决该浏览器启动阻断，不更改原全仓92失败计数 |
| 仓库外安装包消费者 | **PASS，9阶段exit 0** | `package-consumer-4.log`，完整证据`artifacts/workspace-packages-IoBdHA`；tarball打包、隔离安装、运行时新增on-demand子路径、外部Host/source/OpenCode导入及声明类型检查 |

## 全仓失败的直接证据

- `preflight/ops/private-fs/consumption`共87项在创建测试symlink时收到Windows `EPERM`，尚未进入目标业务断言。FIFO负例也是建立指向命名管道的symlink时失败。只能确认该次环境未能建立测试夹具，不能未经OS策略核验具体归因Developer Mode/管理员/ACL。本轮未启用系统开发者模式、提权或改ACL，也未放宽no-follow规则。
- `private-fs`另有一项安全profile断言得到“目标端口已被占用”。没有停止任何不属于本轮的服务；不能据此给产品功能判定通过。
- `integration-connection-renewal-ui`因缺Playwright锁定的`chromium_headless_shell-1248`而无法启动。新按需4个浏览器测试第一次也都停在相同启动前置，没有执行页面行为。
- `media/provider-media-encoding`三项返回`OpenCode price evidence unavailable or expired`。独立源码归因后确认：[fixture](../../../tests/media/provider-media-encoding.test.ts#L5)固定时间为2026-10-10，早于[价格证据](../../../apps/gateway/src/modules/shared/anthropic-price-evidence.json#L7)的2026-11-05 validFrom；[校验器](../../../apps/gateway/src/modules/shared/model-price-evidence.ts#L7)明确拒绝早于窗口的时间。失败在fixture构造阶段，尚未进入媒体断言；**不是当前价格证据已过期或需要放宽权威检查**。本轮没有改该fixture/价格证据。

这些文件不在本轮功能改动范围，但**未在基线checkout完整重跑**，所以不声称所有失败已实证“修改前也失败”。保留失败并分别归因，不能用55项专项通过替代全仓门禁。

## 已修正的本轮失败

1. 初始读态集成测试给第二设备配对后没有授予历史对象权限，断言拿不到事项。改成owner显式grant原Activity后再验证共享read；没有放松生产授权。
2. 音频未配置STT的合法失败回执不包含conversation/turn。成功结果仍严格核对这两个ID；失败结果核对audio_id与所有实际返回的可选ID，保留“未配置”而非误判成功。
3. 取消CONNECTING状态的`ws`曾移除error监听过早，触发未处理异常；现在监听保留到close。撤权先完成音频错误再通知统一授权失效，避免被自身cancel覆盖。
4. `gate-full-1.log`停在新测试未使用identity变量，补齐实际撤权断言后lint通过。
5. `gate-full-2.log`停在SDK生成镜像陈旧；使用既有生成命令刷新两份镜像后检查通过。
6. 外部包消费者初测用仅含Node的项目运行时，缺旁边npm-cli；改用已有完整官方Node22工具链。第二次npm install超时；改为仅该进程的官方registry、零重试/30秒网络限时后完成安装。第三次发现新加入的中文节选测试把“3字符+省略号”错写成“2字符+省略号”，已依API语义修正。第四次安装/运行/类型验证全部通过，未修改生产节选逻辑。

## 新按需浏览器验证

`browser-tests-3.log`：**Chromium 4/4 PASS**，实际构建产物 + 隔离Gateway + 合成Codex对端 + 真实IndexedDB，涵盖：

1. 初次打开/本地恢复及180秒本地时间推进没有Gateway HTTP/WS；点击才取有限页；新查询替换旧投影并重新建立租约；到期、隐藏和隐私清屏；320/390px中文与200%缩放无横向溢出。
2. 已授权项目必须选定接收方、填写全文、勾选确认才POST一次；原回执/结果查询；事项只有显式点击后变read。
3. 真实Gateway已接纳POST但浏览器丢ACK，reload不自动联网或重发；404保留同ID未知；之后仅GET原request_id恢复。
4. 两tab对生产IndexedDB journal进行并发CAS，只有一个初始写者成功；旧queued不能覆新未知、版本不能倒退、无token/正文/额外字段落盘。

安装后的第一轮进入页面但失败：项目select包在label内，选项文字影响精确可访问名称；已为项目/会话select添加与中文label一致的aria-label。journal测试中的动态import被Vitest转换成SSR helper，不能在浏览器evaluate执行；改为fixture HTML加载esbuild打包的**实际生产journal**模块，未复制journal逻辑或放宽CSP的脚本执行规则。重建后4项通过。

实际390px截图在`artifacts/on-demand-20261112-tools/preview-chromium.png`；它是Web参考产品和合成数据，不是墨伴照片或固件验收。随后默认Chromium全量套件216/216通过，包含这4项；完整截图及卡片裁框截图均来自该次真实浏览器运行（浏览器CSS盒为176×264，截图边缘可能因亚像素取整多一像素）。

## 浏览器补齐许可

用户明确选择仅下载匹配Chromium。使用现有锁定Playwright CLI、默认浏览器缓存，设置`PLAYWRIGHT_SKIP_BROWSER_GC=1`保留旧版本；没有安装Firefox/WebKit、升级依赖或改变系统策略。官方命令/缓存行为依据：[Playwright CLI](https://github.com/microsoft/playwright/blob/main/docs/src/test-cli-js.md)。下载不代表测试通过，页面验证另记。

## 单独补跑的完整门禁阶段

`gate:full`的`&&`链在Node失败后停止，以下是另行执行，不与原完整门禁混记：

- tooling：首轮331通过、2失败；固件manifest的symlink夹具EPERM，typed scheduler promise-policy用例30秒超时。原限时单文件复测为1/1 PASS（16.12秒，`tooling-timeout-recheck.log`），没有改超时阈值；manifest环境失败仍保留。
- smoke：首轮6通过、1失败，真实legacy入口子进程15秒ETIMEDOUT。原限时整组复测为**7/7 PASS**（`test-smoke-2.log`）；保留初次超时，不以复测解释未证实的负载原因。
- native：5文件通过、3文件失败；6项通过、2项失败、2项条件跳过，另有一个suite在收集阶段失败。三个失败位置均为`spawnSync cc ENOENT`，没有C编译器入口；未下载或安装新编译工具链。
- e2e：PASS，见`e2e-1.log`。链路为source→Gateway→两个WS Surface→test-inbox，包含共享read/dismiss、离线收敛与合成STT。是既有合成端到端测试，不是墨伴或真实Agent端到端；日志毫秒数不推广为Anyvia真机性能。
- 收尾静态检查：`final-static.log`记录lint、根/examples/Web类型、文档及生成Web SDK一致性再次通过；`git diff --check`无报错。

## 尚未验收的范围

- 墨伴：仅USB枚举和官方硬件/源码核对。板型、已装固件/分区/安全状态未实读；无Flash备份、编译、刷机、恢复、触控、实体按键或真实录放音测试。
- 实际STT/LLM/Agent账户：NOT_RUN；合成PCM的固定字符串输出不是中文真实识别准确率。
- 功耗/续航/入网/TLS/墨水刷新耗时与残影：NOT_RUN；不引用厂商参数当Anyvia测量结果。
- 目标端跨屏交付：未实现新合同；保留原Agent会话提示与设备回执隔离，不宣称“已发到电脑”。
- Firefox/WebKit：用例已注册，但本机未安装、未运行，不把Chromium结果推广。
- 现有日用服务：没有部署、注册真实Connector、扩大grant、改凭据、解绑原厂账号或启动新内容中转云。
