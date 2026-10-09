# 轮换、受控工具与凭据生命周期集成记录

2026-10-10。状态：in_progress；不是完整 W03/W05、签名候选或真实产品验收。

## 不可变输入与暂存

正式基底为 `227097a02e5f983ffc696665031fa889bd201e05`。主线只读核验每个输入 SHA、原始基底和 ZIP CRC 后，在 `artifacts/rotation-controlled-root-stage` 合并；`before` 保存正式前像，`merge-inputs` 保存双方及共同基底，`merge-resolutions.json` 记录加法冲突。123 路径已正式应用，准确前后哈希见该目录 `apply-manifest.json`；后续 API 元数据修正另由正式 diff 保留。此前 `artifacts/key-rotation-root-stage` 是早期暂存，不能用作最终应用目录。

- 轮换 55 路径：`personal-key-rotation-merge-ready-20261010T045503`，manifest SHA256 `ac28797e37e3f5b602db8d24b7f10500a180f09b846194fe848148bb68586bf8`。源码归档 `evidence/key-rotation/merge-reviewed-snapshot.zip`，SHA256 `991dd0584b0313d47b6f3aca72d0a3b84503460297fe156bf3790c85602d2b7d`。
- 第五轮换复验快照 `personal-key-rotation-review-20261010T0455`，manifest SHA256 `7cb3809405f606544c30563634eef4c7b6b1382246ab4acafac2a797aaff2b8a`；主线独立核对全部 417 文件。
- 五代全部原始快照和独立 review 源码归档：`evidence/key-rotation/five-snapshots-and-independent-review.zip`，2091 成员，SHA256 `f98b3ac6d71f72a64db3ef3831ce13ed20afe7c0b285f36b9971ab05f9cffd5d`；归档时逐成员验证原 manifest 并检查 ZIP CRC，原始失败源码可恢复。
- 受控工具 57 路径：manifest SHA256 `afc5f802654687c7407919c0940763e2056a3ffd7ce04ed39c5e9bc713e621d0`。`evidence/mcp-controlled/controlled-tools-review.zip`，SHA256 `fc1ecc6b8f61f18ee5ba42f3e0d79da631feb164755e993d62463575f144ded5`，220 个成员，CRC 通过。
- Windows 凭据生命周期初始 15 路径：`evidence/mcp-stdio-lifecycle/windows-lifecycle-review.zip`，SHA256 `4d403cfec5512d6cfd56877a49ef24149e48db036d69c0a9b94dca27d5d67d29`，49 个成员，CRC 及各输入通过。**该初始包有已复现身份移植缺陷，必须叠加后续修复，不能单独应用或验收。**
- 已叠加的 5 路径修复：`evidence/mcp-stdio-lifecycle/credential-review-fix.zip`，SHA256 `9f5ec86c3a0875ae9062573faa7beb1d6fca7cf6ad5d11fdda01a8f1195ae517`，manifest SHA256 `0ca3a04c673f6ad7f58dfd781d87e1ea20e9a17eeeb35ad2ee19c204a5564f55`。全部原始基底与暂存父包逐字节核对，29 成员 CRC 通过。

轮换与受控工具共有 9 个路径；7 个文件的 8 处文本冲突均为注册/导入/路由的加法，保留双方条目。Windows stdio 增量只在精确匹配受控三工具版本后叠加，不能用旧版本覆盖三个工具。

## 本次独立发现与复验

- MCP 候选来源原先包含 grant ID。真实 T04.814 证明删除来源后更换授权可使同一来源复活；修为 installation + 外部 event，族/授权变化不重命名来源，T04.815 还拒绝相同来源改正文。红 `203725738285Z`，绿 `203749364922Z`。
- 待同意 OAuth 请求原先只有发 token/手动操作才清理。T04.816 真实 5 代过期请求累积 320 行；有效已登记客户端授权入口现在执行有界清理并检查总上限，非法客户端不能触发清理；单次最多考察 32 个候选，存活族的重放检测材料保留。红 `204028700908Z`，绿 `204118959264Z`。审计/删除元数据仍按保留策略增长，不宣称零磁盘增长。
- 轮换原 ROT-01/02/03（水位回退、损坏新帧后删除旧副本、缺映射误认空文件）修复保留原始红快照。明确修复流程又发现开始/出版缺少同事务审计；真实故障注入红 `204822132919Z`。第五快照独立 `205529549281Z` 8 文件 10 项通过，包含原 688/689、690–694 和新增 695–697；真实文件变化、SQL 出版回滚、审计故障均拒绝错误完成，417 文件不变。
- 主线对 Windows CredentialStore 复核发现：只验证配置格式，未将配置 profile ID 绑定 SQL 行 ID。T04.865 将 A 的配置和 DPAPI 密文一并移入 B 行后，B 引用实际可取 A token；红 `205514820143Z`，加强合法投影红 `210024429782Z`。已修复稳定 ID 和投影检查；T04.866 的外域 absolute-form callback 曾返回 200（`205848982542Z`，不代表有效 code 被窃取），现与重复 Host 一并 400 拒绝、随后真正 PKCE 仍完成。`210218078938Z` 初始 16 项加这两项共 18 pass，原包不改写。

## 已得到的增量证据

- 轮换小型 Node：`205016917939Z`，17 文件 40 pass，资源用例默认 1 skip。**浏览器证据更正：`205247060129Z`、`205315111470Z`、`205338869055Z` 实际均为 Chromium 各 3/3，不能作为 Firefox/WebKit 通过。** 原执行在包装器外设置 OCTO_BROWSER_ENGINE，但包装器会移除 OCTO_*，隔离 Vitest 配置没有引擎 project/env。主线与实现方复核实际命令、冻结测试第 7 行默认值和配置共同确认；先前报告、冻结 README/ZIP 和旧台账中的轮换三引擎说法均被本更正覆盖，原证据文件不改写。当前正式三 project 回归才提供后续真正跨引擎证据。
- `203316344389Z` 实际 1 GiB / 1024 帧轮换→破坏新帧→拒绝退休→第三代修复→完整下载 SHA 一致，1 项通过，约 13.5 分钟。帧文件租约最高 2048、结束为 0。该运行没有保留下可核实的 RSS 数值，不提供内存峰值结论；它早于仅审计的最后增量，不能冒称重测最后版本。
- 受控工具新服务 `205308321053Z` 27/27；已有消费者/交付/Gateway `205345372157Z` 27/27；正确 schema 构建后的三引擎 `205257848408Z`、`205335081234Z`、`205419051748Z` 各 1/1。早期严格 schema 构建失败后误用旧 bundle 的运行保留为诊断，不能证明新 schema。
- Windows 初始包 `205219996049Z` 16 pass、两组类型与 lint 通过；包括真实 DPAPI、两个独立进程争用刷新、实际 HTTP PKCE、刷新提交后丢 ACK 和受保护 stdio。它不覆盖随后新增 T04.865；必须修复后重新验证。
- 正式身份基底完整三引擎 `204754981714Z` 已结束：332 pass / 7 fail / 11 skip，源码/制品双稳定，912.88 秒。三引擎 T03.464 空间创建 fixture 缺当前 expected 边界；Firefox T02.204 在空间选项加载前断言 `unified`；WebKit T02.602 在加密独立草稿列表刷新前断言 2 条。对应三处 fixture 已修并正式重跑，保留全部幂等/隔离/独立草稿断言。另两项为原已记录的 Windows WebKit Blob 音频失败，未跳过、未伪造播放，见 webkit-media-compatibility.md。

## 正式整合验证（持续补充）

- `210540326851Z` 首轮 API 生成因缺轮换 inventory 两条注册失败，守卫正确阻断；已补实际接口、写表上界及候选权限 response contract/真实测试指针。`210652986749Z`、最终 `210746176665Z` 生成通过；sourceChanged=true 为实际生成源码索引。
- `210709377931Z` packages 构建通过；`210751808619Z` Web 构建通过，各 artifactChanged=true 为实际生成制品。
- `210834507706Z` 完整类型检查通过，双稳定。
- `210834514130Z` 正式服务 31 文件 134 pass / 1 资源默认 skip，80.51 秒，双稳定；包括完整轮换小型矩阵、受控工具、安装身份、原消费者及 Windows 修复后的实际子进程/DPAPI/PKCE 链路。
- 定向正式三引擎 `210834513142Z`：15 文件 54/54 pass，266.92 秒，明确三个 project，源码/制品双稳定；包含轮换、受控工具及三处旧 fixture 修复。lint `211003717064Z` 通过，双稳定。
- 边界检查 `211312933122Z` 发现 journal→repair→journal 类型依赖环；已将两个共用类型提取到 personal-key-rotation-types.ts，未豁免规则或改变逻辑。`211355801097Z` 边界检查通过，双稳定。完整 gate、实际 delivery 尚待本次整合后的检查，不沿用前一基底结果。

所有 MCP 结果为软件客户端协议证据；接收/使用声明为经过认证的连接方自述，不是任务完成或独立送达证明，Dispatch unknown 和预算不自动释放。候选必须独立 OAuth scope 和 Owner 窄授权，不能自动确认。Mac/Linux 凭据后端在隔离增量中继续实现和验证，尚未正式集成；真实 dot、Grok Bot、Meta Muse 账号、审核与能力分别未验收。

后续：保存本次检查点提交，继续 W06/W07 和跨平台增量，更新唯一需求/能力/证据台账。保持 W00—W17 全量范围，不将本增量当作全项目完成。

## 全仓门禁发现的旧故障夹具适配

`212134385708Z`：199文件，1911 pass / 8 fail / 3 skip，源码稳定、构建改变制品。历史三项在dispose后故障注入时报writer key generation mismatch；Case418、Mandate485、Obligation470/477/478裸第二连接缺rotation writer function。均未抵达原完整性断言，不是通过证据。

仅测试改动：当前第二写者通过真实PersonalVault构造/解锁；专门旧写者拒绝用例仍裸连接。历史损坏构造明确删除对应新guard以模拟旧库，生产构造会重新安装；不放松生产检查。`213025479037Z` 六文件49/49 pass，双稳定，保留原错误信息/分页失效/关闭证明未消费等断言和轮换旧进程拒绝。完整gate与delivery等待随后结果。应用前像哈希额外保存于evidence/rotation-controlled-apply-manifest.json（SHA256 db78828d41343d6c81255344407c85b52df3a9dd30ede8f7e70fec51db868afd）。

## 本批检查点验证（2026-10-10 05:45）

`213339291803Z-rotation-controlled-fixtures-integrated-gate` 通过：198文件pass / 1文件skip，1919测试pass / 3skip，461.70秒；build、lint、类型、客户端生成、架构边界、追踪检查与Node全集均通过，源码/制品双稳定。`214238617468Z-rotation-controlled-integrated-delivery` 实际交付包构建/验证 passed=true，双稳定，制品证据 artifacts/architecture-delivery-RpZyiR。跳过项不计通过，既有Windows WebKit媒体问题仍开放。

后续平台包独立review发现两项问题，尚未进入本批源码：Mac waitpid信号退出码错误已实际Mac红/绿与完整swift编译；凭据cleanup重复执行可删重新登录的key、迟到commit可在CAS前新建孤立key，真实双SQLite连接＋显式软件OS故障provider测试214414087179Z两红/214414099875Z两绿。后者通过第二个IMMEDIATE事务内先校验ticket、执行同步本地OS操作、同事务审计排除另一个writer；pending在先前事务持久化，OS失败或审计失败仍留pending。网络继续在事务外。未证明签名Keychain正向链路。
