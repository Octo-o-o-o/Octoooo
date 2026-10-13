本轮 Windows IPC close 和 WebKit Blob 音频修复已通过本机可执行验收；Windows 与 WSL 完整 Assistant 源码门禁、实际分发和隔离安装复测通过。缺平台条件的范围仍单列。此报告封存时尚未推送或合并，实际 GitHub CI 与 main 结果须以后续独立记录为准。

代码候选固定为 Anyvia `2e7c78146d3314278d1b260f10c1f29f3f89f8e0`、Assistant `454430f083485f8ff274ac7e0bde3a63a9bd86ea`，分支均为 `codex/windows-runtime-repair-20261012`。根目录 `${TEST_ROOT}`，两个源码子目录 `Anyvia` / `Assistant`；Linux 使用 `${LINUX_TEST_ROOT}` 的独立 clone、依赖和原生产物。报告证据提交与代码提交分开，不将证据提交 SHA 冒充原测试 SHA。

交接为 Anyvia `578de7478fb8336ff016e688c6efff92e18f1372`、Assistant `65d4320870864501cfb9931934edaf02d046e5c4`。复核远程 main 分别为 `f7196890767e3fe377f2c90d6053d22583e8281c`、`65d4320870864501cfb9931934edaf02d046e5c4`。Anyvia 主线六项更新含 PR4、多设备/Apple voice、原生 CI 工具链、Harmony 握手及 Mac 夹具修正；Assistant 主线未离开交接提交。完整主线与本地整合提交列表及差异在 `evidence/delivery-v29-integration-checkpoint.json`，最后候选添加的测试修正在各阶段 code-candidate JSON 中。

原 Octoooo 的已有本地网站/Windows 工作、旧修复副本的两仓变更均以冻结快照整合进隔离分支。原目录、旧 SayDo、已有安装和其他会话继续编辑的设计文件受保护。最终只读保护比对中，Octoooo原有307份未提交文件哈希不变，另有402份其他会话新增设计文件保留在原目录；这些新文件没有混入本次候选，完整路径清单见 `evidence/protected-final-v34-comparison.json`。其余受保护仓的HEAD及原dirty文件也未变。使用已有 GitHub 身份，没有输出凭据、部署生产、调用付费 provider 或发布 Release/npm。

结果标记：PASS 是该命令和限定范围实际通过；FAIL 保留原非零/断言失败；SKIP 是测试自身原条件跳过；NOT_RUN 是没有执行；BLOCKED 是条件阻塞。不能把 SKIP、未运行或缺平台能力换算为通过。

| 范围 | 实际结果与边界 |
|---|---|
| Assistant Windows 原 `pnpm ci:node` | PASS，4098 PASS / 46 原 SKIP，exit 0；原默认 workers 和 deadline 保持 |
| Assistant WSL 原 `pnpm ci:node` | PASS，4086 PASS / 58 原 SKIP，exit 0；实际 Linux ELF Node，独立源码与私有短 TMP |
| Assistant tools | Windows / Linux 均 PASS |
| Assistant release | Windows 原命令 FAIL，缺 POSIX openat 为 BLOCKED，后续 `&&` 项在该 run 内 NOT_RUN；Linux 原完整命令 PASS，不转写 Windows PASS |
| Assistant Python | 原 sync、ruff、159 pytest PASS；pipeline 输入未变，明确沿用原实际 SHA 与日志 |
| Assistant 浏览器 | 原 Console 66 PASS；Source respond 三文件10 PASS；最终全 CI 内 Owner 真实浏览器另有新记录，Console 产品/配置无变化证明沿用 |
| Assistant 当前 CLI | 原 `verify:distribution` PASS，实际安装包运行时、原 startup/restart/resume 原断言，9 pinned HANDLE 实际 signaled、9 closed，无孤儿 |
| Assistant 实际新隔离安装 | PASS，当前源码构建 tgz 的摘要固定，PS7 委托系统 PS5 安装到新 ac34，实际 Node 版本、ABI、execPath 与 SHA 复核；68 原 IPC +16 原安全断言/期限的原子控制标记夹具，qualified84 PASS |
| Anyvia build / tooling | 原 build PASS、tooling311 PASS，源码始终2e7 |
| Anyvia Windows 原 gate:full | 原 FAIL，2484 PASS /2 FAIL /23原SKIP；两个 OpenClaw macOS closure POSIX平台前置在 Windows BLOCKED。原退出及该 run 后链 NOT_RUN 保留 |
| Anyvia WSL 原 gate | PASS，2422 PASS /87原SKIP；原 closure2 PASS /1原DarwinSKIP；不是 gate:full 或 macOS/目标Linux机验收 |
| Anyvia 完整三浏览器 | 原 Chromium/Firefox/WebKit 465 PASS /17原SKIP，133文件；同源码、原浏览器配置与媒体安全断言。compact日志没有17项分引擎逐案清单，不虚构分配；原WindowsWebKit T02.610 offline emulation仍SKIP |
| WebKit Blob 最终严格复测 | 原13 PASS，真实 MF ByteStream、媒体时钟、自然ended、取消换源、撤销URL、CSP、origin/context/frame及64MiB边界；没有HTTP回退或伪造媒体事件 |
| Anyvia smoke/native/e2e | 原smoke1 PASS、LLVM20 Windows真实ASan/UBSan native9 PASS、e2e PASS；原4条非致命拦截警告保留 |
| 最终两仓联动 | 原六文件11 PASS，双方SQLite、摘要拒绝、suggestion prepare/commit、原审批pending、撤权/过期/重放及真实命名管道/CredMan/DPAPI/TLS B1；源树固定最新代码对 |
| Anyvia安装包 | 原构建PASS，真实隔离安装/重装/卸载原结果14 PASS、walkthrough18步骤PASS、安装后的原IPC84 PASS；固定HKCU原无安装，旧安装未覆盖。无开发PATH仅对应实际walkthrough阶段，不冒称所有IPC子阶段PATH都收缩 |

Node 修复在真实 `internal/child_process.js`：EOF/主动断开共用一次原生关闭完成器，已转交的未ACK句柄必须释放，未发送队列按FIFO回调 `ERR_IPC_CHANNEL_CLOSED`，未转交Socket继续归调用方。IPC close 由真实原生回调收口，没有改私有close计数或伪造事件。Node 真版本 `v22.23.2-anyvia-ipc2`、ABI127；Windows上游115 PASS/7原SKIP，Linux上游121 PASS/1原WindowsSKIP；两平台原Node失败现场保留。

WebKit 修复走页面原媒体加载器和真实内存ByteStream，保留CSP/origin/分区/世代取消/64MiB限额，真正MESessionStarted才停启动计时器。orientation发送与接收遵循相同能力宏，构建显式启用原移动仿真能力。Windows WebKit 是本机构建的固定源码候选，未冒称官方Playwright发布。成果UI绘制前清理原版本绑定nonce/草稿/费用确认/输入，原费用同意和禁止自动重发断言保留。

剩余门禁修复均通过冻结独立评审后实施。Windows进程/SQLite清理依据实际资源关闭状态，Linux自重启夹具只关闭实际捕获、同nonce/exe${LINUX_HOME}出生证据的owned成员，身份不明继续保留错误。HF两个文件以真实跨WebSocket mode/VAD/barge转发保证原序，保持原assertion及1200ms/3000ms/全局15s等原截止；Linux原生文件名254字节经真实Dirent解码为256UTF8字节，触达原name合同和实际奠基拒绝，无staging/current。Windows/macOS有效UTF8名原写法未变；Linux无法创建有效UTF8的原生256字节名仍是NAME_MAX平台条件，绝不声称该物理名在Linux通过。

保留的重要失败：Windows v31原全量4097 PASS/1 FAIL/46 SKIP；Linux v31原4084 PASS/2 FAIL/58 SKIP；v33原4085 PASS/1 FAIL/58 SKIP。它们未覆盖或改写，最终候选的全量新结果单列。v34观察版原六用例5 PASS/1 FAIL复现最后HF原1→2安全断言，记录了settle(gen1)/provider2前未观察到s2打断接收；跨case peer尾消息限制及旧full精确现场unknown如实保留。修正真实接收因果后，原整文件与两平台全量分别重跑。

Assistant v30原队列检查15 PASS/1 FAIL，观察副本也15 PASS/1 FAIL；新观察明确看到了父读到未完成控制标记、尚未send句柄，旧失败的具体leaf仍unknown。原子夹具仅把同目录标记完整write/fsync/close后rename再发布，保留真实350ms非ACK等待、5秒close期限、FIFO、nonce与Socket所有权负例。不把qualified84写成“原84全部通过”。Anyvia原84和Linux原84确有各自不变夹具通过证据。

完整门禁中的 `cleanup-timeout.fixture` 原内层失败是外层cleanup-state负例的预期证据；外层验证真实失败记录与pending不假绿，不计作最终全量顶层失败。

未签名方式已获用户选择，产品自带项目运行时有固定源码/归档/全部文件SHA/ABI和私有ACL检查，原官方工具供应商签名检查继续保留。自动隔离安装不等于实际真人SmartScreen/UAC点击；没有改UAC、系统trust、全局PATH或覆盖旧SayDo。

仍需验收：真人一次安装确认/干净Windows用户或机器；Mac原生与Touch ID/生物识别真人；Android/iOS/HarmonyOS/watch实体与通知；目标Linux VM/发行版安装、桌面/升级/卸载；真实付费模型、推送和长时间稳定性均NOT_RUN。Mac历史通过不代表本轮Windows通过，合成审批字段不代表真人生物识别。真实供应商签名/官方Release/npm/安装网站部署NOT_RUN；本地main代码候选不是正式发布。GitHub托管CI在此报告封存时NOT_RUN，不能用本地PASS遮盖后续远端失败。

日志与复现入口为 `REPRODUCTION-IPC2-WEBKIT.md`、`COMMANDS-IPC2-WEBKIT.json`。日志表逐项记录命令、原SHA、状态、exit、实际耗时、字节与SHA256；原始log留在本机，禁止提交Git。制品见 `evidence/final-artifacts-v34.json`：

| 制品 | 字节 | SHA256 | 签名 |
|---|---:|---|---|
| Anyvia-0.1.0-windows-x64-setup.exe | 371445651 | `96ac6ada220624c2ac6427644917c0565b9d61f72a87601b04fc7e3a4946f303` | NotSigned |
| saydo-cli-0.1.0-rc.13.tgz | 37777936 | `2ce421681b3820664486f56a32d193b4d65c493862947c66bd61d8d9103bd06d` | 不适用 |
| windows-x64-node22-ipc2.zip | 36896129 | `a48f154ccd1c4be750b79b95737b3e65884833bf84b8e79bcaeaea1ce900844b` | 不适用 |
| windows-x64-node22-ipc2.zip | 36896129 | `a48f154ccd1c4be750b79b95737b3e65884833bf84b8e79bcaeaea1ce900844b` | 不适用 |
| node.exe | 87026688 | `fbed59a9307c2a37f2c2336d3673c7a36c9fbfa961a2a38d5686d59a28e58bb1` | NotSigned |
| Playwright.exe | 204288 | `18513d9f509826f97bfeddea9ba88e607262e2379d27a38c57cee8a26c9e1c14` | NotSigned |
| webkit-windows-blob.patch | 25378 | `d93a04c07328a2de125c1282e66f475e6ce36773e1c1098420ca2b05c112fc51` | 不适用 |
| webkit-win-orientation-ipc-capability.patch | 1785 | `f06350a9724eea0e622154ab48935de72f519ee35f1f4b922b11cd115117d00a` | 不适用 |

CLI metadata.sourceRevision 是64位 canonical build-input SHA256，不能将它写成40位Git代码SHA；源码代码候选与构建摘要各自记录。

| 日志 | 状态 / exit | 秒 | 字节 | SHA256 |
|---|---|---:|---:|---|
| logs\assistant-full-ci-node-cleanup-v34-admin.log | PASS / 0 | 331.452 | 305075 | `c8338b1592bd622cfee98a7446d06f5b4dc0d89eb40198cec465fa28920ac54b` |
| logs\assistant-full-tools-cleanup-v34-admin.log | PASS / 0 | 7.093 | 4855 | `65cea4f302ed9fe3aed96d17c41f98cdfdfabd64dc739b24662ac9ebc37ada1d` |
| logs\assistant-full-release-cleanup-v34-windows.log | FAIL / 1 | 0.736 | 1158 | `df3f0e71a32536482c948b7b148a68555982116e732cc900c0c58048a4942505` |
| logs\assistant-emoji-cleanup-v34-independent.log | PASS / 0 | 0.765 | 23 | `e97ffbbcc1ec2da64acb2b45cd94178bfa0703a13878c9345ab3f93ff96d7da3` |
| logs\assistant-privacy-cleanup-v34-independent.log | PASS / 0 | 1.041 | 67 | `856968e80ab56f52908df96288f8f2bd617b3bd30a1be0605a94ff86cf59cafb` |
| logs\assistant-linux-full-ci-node-native-ipc2-v34.log | PASS / 0 | 115.489 | 119033 | `54440bc33c43bd9faf013d74529ce505a282f72c9d6b1ccd74b845f78974d3a5` |
| logs\assistant-linux-tools-native-ipc2-v34.log | PASS / 0 | 2.128 | 4823 | `08e9c488dea3b774c4419c0daa60374e448d345a4650bc4c3ef1ccfd93738ed1` |
| logs\assistant-linux-full-release-native-ipc2-v34.log | PASS / 0 | 23.694 | 11936 | `77a3cfde9929ae0366f15cd0bc623a36d3bf6608aac1925255a2e8c946ddf9f3` |
| logs\assistant-original-cli-distribution-delivery-v34.log | PASS / 0 | 102.138 | 4132 | `df36144d567263e80804415d1b1c256e90fe7321fe222d4719aff6395481b4f4` |
| logs\assistant-immutable-candidate-npm-pack-delivery-v34.log | PASS / 0 | 2.108 | 3067 | `bb9b8cef72c7a893fac9c0592c028614e57c3770abc1ca3e5b14705124028158` |
| logs\assistant-isolated-real-candidate-install-v34.log | PASS / 0 | 16.936 | 388 | `696bef73b3f09d0d61fda02f3c5cdf4912ee2789317129365509e740879856fd` |
| logs\anyvia-cross-repository-real-delivery-v34.log | PASS / 0 | 30.317 | 612 | `124da84a18c2acda9a9d9c5522423b5d1ab5b7d31663b5fa450c10e2e28b65df` |
| logs\anyvia-webkit-blob-original-strict-v34.log | PASS / 0 | 17.411 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-installed-ipc-unacked-socket-eof-original-v34.log | PASS / 0 | 1.958 | 147 | `9908f393325005e05fbad622de5752b02fa249e67fd39cc845f5fd4a5bf89602` |
| logs\assistant-installed-ipc-unacked-queue-ownership-qualified-atomic-v34.log | PASS / 0 | 7.914 | 161 | `abe75a62843269822c75a543c697090f7d13cc371cb1017c0e37abfd6001340b` |
| logs\assistant-installed-ipc-matrix-original-v34.log | PASS / 0 | 2.39 | 177 | `eb94978f0b0e5808a6a17c4933ce1a7d99eafd37d6dd81e4efd791df7089cd5d` |
| logs\assistant-installed-ipc-matrix-v5-original-v34.log | PASS / 0 | 5.781 | 150 | `f547f72a378608654b3f318c65543a97da3f13bf210ebefa76e91d13680a696b` |
| logs\assistant-installed-ipc-receiver-boundary-v3-original-v34.log | PASS / 0 | 1.512 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-v34-precommit-typecheck.log | PASS / 0 | 14.42 | 510 | `fcf6423e19c726db445c6e3ff770e2d22f1699b94cf9f01f29543a251824c83d` |
| logs\assistant-v34-precommit-lint.log | PASS / 0 | 8.692 | 113 | `80ed256358d49f6208d271bd6b9d40b75fa4eab42f7694e4fbd1709b1c300025` |
| logs\assistant-v34-precommit-original-fixture-scope.log | PASS / 0 | 5.751 | 330 | `06350464fd58849fbf0e55aab6c7428c4aa59bcec836e76e09959a52d9f8937f` |
| logs\assistant-linux-v34-precommit-typecheck.log | PASS / 0 | 16.14 | 521 | `6cc6258c181087b76eee638ea68971d82951946e480b5a650563a55cd6690dc2` |
| logs\assistant-linux-v34-precommit-lint.log | PASS / 0 | 10.406 | 124 | `53001320faf70c89bdf26def924dfd794db4fe020cd44e1989fd94d4448bcb2f` |
| logs\assistant-linux-v34-precommit-original-fixture-scope.log | PASS / 0 | 2.729 | 537 | `4a28e0bcc4a065079fc53be166f301296e30fbc375fb351f2144a504fa0f0f1f` |
| logs\assistant-full-ci-node-cleanup-v31-admin.log | FAIL / 1 | 346.884 | 321412 | `c4a8781bac50aa960d36850020159cbe062230172d14cf0da332e4e681f45948` |
| logs\assistant-linux-full-ci-node-native-ipc2-v31.log | FAIL / 1 | 125.227 | 129684 | `8adf9a37041779ece779e85d13563e6b80138bdb193315e75f23d299977a93ee` |
| logs\assistant-linux-full-ci-node-native-ipc2-v33.log | FAIL / 1 | 113.058 | 121459 | `150ef65843c234a053617515150551271653b59bd208bad2961f8058e8bc1cff` |
| logs\assistant-linux-original-round-observation-v34.log | FAIL / 1 | 2.979 | 10996 | `8c7851cb03cfa39f993c9e36ebe1e8f9230cda7e3f457dea553204e0946ba946` |
| logs\assistant-installed-ipc-unacked-queue-ownership-v30.log | FAIL / 1 | 12.157 | 144 | `5bc08dc8631c4c584af165006bf56a1c4845c2eb5e0c18412e3a16966b5a558f` |
| logs\assistant-installed-ipc-queue-observation-only-v30.log | FAIL / 1 | 12.151 | 143 | `49830f05692ef80967e5c53bef188dca783637063aec86b21cd802616f3b62fa` |
| logs\anyvia-delivery-original-three-browser-full-v29.log | PASS / 0 | 1334.843 | 3351 | `1a92822e06d0250efcfc9c72e1cdc16fb6d2639304f8bbc38bda5313110a508a` |
| logs\anyvia-smoke-delivery-v29.log | PASS / 0 | 27.717 | 635 | `232b608c1af0ad5bda529fc409cdb264bf3be5d7029a1d04aeff7add56f7957f` |
| logs\anyvia-native-original-windows-clang20-delivery-v29.log | PASS / 0 | 38.0 | 2148 | `bf20f39801e1026f9a628e054c5d456eafc4bc5b0d6b13556007c031cdc6289e` |
| logs\anyvia-e2e-delivery-v29.log | PASS / 0 | 10.405 | 1200 | `64cdb7a38a58136711db4956a6788cd6f4728899f89511c0db4a1a1e25a4fb02` |
| logs\anyvia-webkit-blob-original-strict-v29.log | PASS / 0 | 14.683 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-console-browser-delivery-v29.log | PASS / 0 | 298.126 | 8314 | `afb6e5d0e8764ff19e1952822d0446a924184d495099fee062351b58c8400c1d` |
| logs\assistant-source-respond-business-owner-delivery-v29.log | PASS / 0 | 5.945 | 586 | `85fd19ae7b0f44b4d8c30358b1911bee2bb024d1ee63beab8b43979789e8908c` |
| logs\assistant-release-delivery-v29-supplement-test-public-text-redaction.log | PASS / 0 | 0.788 | 832 | `a24e86aa1d4e81347d3200f867a8176c8280e8a1608096a872e42236750b7d8b` |
| logs\assistant-release-delivery-v29-supplement-test-pairing-url-corpus.log | PASS / 0 | 0.078 | 4149 | `327ba69ffc23d47bb16c29ecb51c12cf413c931b4cd354aa6fb58790a18bf653` |
| logs\assistant-release-delivery-v29-supplement-third-party-notices.log | PASS / 0 | 0.601 | 47 | `948d242b28af1de6a965f98491969711ea796a300a1a96d824cdb05a7080ee4b` |
| logs\anyvia-delivery-original-build-v28.log | PASS / 0 | 57.185 | 5174 | `cec6dc5aeb1bd311d85c6b2418eb4f7dc90dee4e127ea87048973e2758f03bba` |
| logs\anyvia-delivery-full-gate-v28-admin.log | FAIL / 1 | 841.832 | 224401 | `dfe997bd89698eb2ca9c7206e853f1cc58caae26b1f4c775454c12c109053b06` |
| logs\anyvia-delivery-original-tooling-v28-admin.log | PASS / 0 | 33.923 | 1735 | `27f2d15bc1ac06236dfbfd641a5cb65b34cca796e09b35e5987e93d00990b235` |
| logs\anyvia-windows-original-package-build-delivery-v30.log | PASS / 0 | 187.209 | 166597 | `ebc1fd8442d28e12e421cbe41a28cf63e885e4a26cf6421cb89d55489cad02eb` |
| logs\anyvia-isolated-installed-acceptance-delivery-v30.log | PASS / 0 | 183.866 | 596 | `fae0733d3536ee18e3a43b7bce6448ef95b06c854089de1781e71c225a1fd1be` |
| logs\assistant-python-sync-delivery-v8.log | PASS / 0 | 0.298 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-python-ruff-delivery-v8.log | PASS / 0 | 0.261 | 19 | `82b3e6a6c090a57601d22943bd23fca9218d1031dbe5a7b754092f9a156b4f18` |
| logs\assistant-python-full-delivery-admin-v9.log | PASS / 0 | 1.307 | 264 | `5407a60874a07e58ed5b2db128933503991eea1086b3b5f92272e13f1f96f6e4` |
| logs\node-upstream-child-process-delivery-admin-v7-valid-shell-path.log | PASS / 0 | 13.908 | 11484 | `4d635697856dcde15b8bf9a95f3a2c46228f3882fcc21a2e4e1978ae036818e1` |
| evidence\linux-anyvia-linux-full-source-delivery-v28.log | PASS / 0 | 484.175 | 186200 | `ed81516b3d5c37131bca58ff2d567aae714f8ce1080588cd533c30a0a498e3a7` |
| evidence\linux-anyvia-linux-closure-delivery-v28.log | PASS / 0 | 1.369 | 597 | `3de45aa8b6af33fc7408b9bcb49cec12e11d24ea022b3162c8235bd3dc01f231` |
| logs\linux-node-upstream-child-process-native-ipc2-v30.log | PASS / 0 | 14.777 | 10577 | `46711a531f409c81add3dec1d911239e76b427e5c80f5a22ceb2624b51686f01` |
| logs\linux-ipc-unacked-socket-eof-native-ipc2-v30.log | PASS / 0 | 1.879 | 136 | `6633e4da4985d7185c28d461cf12f1e429d0d25584044e859ccdc6a10cd77c71` |
| logs\linux-ipc-unacked-queue-ownership-native-ipc2-v30.log | PASS / 0 | 7.048 | 142 | `8cf907e977d65515e0ab697b80ac05ee471ca253878eee6875a52cdcff86dbfc` |
| logs\linux-ipc-matrix-native-ipc2-v30.log | PASS / 0 | 1.726 | 166 | `30c7a40df577b62658eac0bd038beb6e71f6715208da85ff86388281dc3368ad` |
| logs\linux-ipc-matrix-v5-native-ipc2-v30.log | PASS / 0 | 5.088 | 139 | `b2b2fb9c80f1a3b04542048cbf05f683bb0341ea835134e502dea6d8cf17bc49` |
| logs\linux-ipc-receiver-boundary-v3-native-ipc2-v30.log | PASS / 0 | 1.075 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
