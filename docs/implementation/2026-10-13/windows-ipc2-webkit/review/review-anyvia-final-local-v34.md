# Anyvia 最终本地 v34 独立验收

固定证据支持最终原六文件跨仓11项、Windows WebKit严格Blob13项实际PASS；同字节的Anyvia全三浏览器、独立源码余项与原安装自动化可按下述边界沿用。未发现本次范围内新的P1/P2。Windows原gate:full仍为FAIL，真人、干净机、其他平台设备及GitHub托管CI/push/main合并仍未验，不能称两仓完整交付。

## 固定身份与只读边界

Anyvia `2e7c78146d3314278d1b260f10c1f29f3f89f8e0`，配套Assistant `454430f083485f8ff274ac7e0bde3a63a9bd86ea`。本报告绑定代码提交和实际终态，不把后续证据提交或活动工作树状态当测试SHA。

主manifest：`final-local-v34-review-inputs/manifest.json`，73580 bytes，SHA256 `04d4e443e202f4b431d70a9e34a4abc3f9f698926788572f689a69dc39e8ccd4`。163物理副本、21显式Git blob，加manifest共185项。额外授权的原emoji工具来自显式Assistant454430f：sh76 bytes/`c79d1d0b0a6a39316393ead9d36a2d10fd8a737caf7d3dc2ff2b8703ab2472f3`；mjs5055 bytes/`dc6843517c0423657d4c8d0deeb59584293f15631b300c576faca38a5bbd40cb`。

追加收口manifest和七副本共8项：`final-post-report-v34-review-addendum/manifest.json`，2902 bytes，SHA256 `c4d04aa301893be43997f5e823074577f12e8f666ed609edac2eb5e3a097b670`。共195项另存独立副本，前后原固定副本、reviewer副本和23显式blob逐字节核对，零漂移。显式454430f AGENTS.md/project-profile保持既定双reviewer、只读、日志byte/hash、原emoji、代码/证据分开规则。

未读live HEAD/status、源码、增长日志或凭据；未执行产品/夹具/服务/安装/编译、管理员命令、进程清理、提交或推送。独立解析器最后1133项固定证据一致性检查均通过，不是1133个新增产品测试。首版解析器三项预期写错并保留：异常是实际英文全文、402新文件分两个设计目录、复现未用NOT_RUN字面但明确保留旧失败。最终版只修reviewer解析预期，不改产品、原断言或失败记录。

## 最终配对的真实补验

cross-v34真实命令为原 `python scripts/r6-isolated.py pnpm exec vitest run --project node --maxWorkers=1`，六个原文件：saydo-business-cross、v2-suggestion、http、owner-contract、wiring、native。实际6文件11PASS，exit0，30.317秒。两仓sources_before/sources_after为2e7c/454430f，file_inputs前后相同，项目Node摘要fbed59。它是新配对真实实测，不是旧2c42配套结果改标签，也不是只生成jobs定义。

strict-v34真实执行原v3fixture，exit0，17.411秒。runner空log不能单独证明13项：实际结果JSON为144201 bytes，SHA256 `1a71aafb5e468e739635209a895dc341b1cea9fe0e32484faa83566fe23167fb`，恰13行PASS，无launch/harness/cleanup FAIL。原fixture11915 bytes、SHA256 `e01e0f1b6f2b6dc4398d6f5aaf81ca7e0ede18ce0abefed37ab0c274b01d18c1`，实际输出harnessSHA256相同；五秒等待及原断言未改。

| 原场景 | 实际证据 |
| --- | --- |
| HTTP与Blob | 各duration1、自然ended一次、error=null、事件无error，metadata先于playing再先于ended |
| below/exact/above64MiB | 合法RIFF/JUNK分别67108862/67108864/67108866 bytes；前两实播，超界error4、零clock、无metadata/playing/ended |
| loadstart取消 | 真实readyState0、metadata=false；第一次Promise精确一次rejected AbortError；替代Blob自然ended |
| metadata后取消 | 原metadata回调真实触发，第一次Promise精确结算一次，本次rejected AbortError；替代实播，旧source取消后无playing/ended/error |
| CSP | 无unsafe-inline，object/base为none；media-src去blob时真实violation blockedURI=blob并拒绝 |
| revoked/invalid | 真实error4/Promise拒绝/clock0，无metadata/playing/ended |
| 跨origin/context | owner创建的外来URL正确作为source，receiver ownURLs为空，真实拒绝 |
| 加载frame销毁 | 真实loadstart readyState0无metadata时同步移除，同一父页sentinel未变/无观察到page crash；随后原父页Blob真播ended |

七个正例含存活父页实播，均有至少三次真实clock增长、play Promise成功和一次自然ended；原断言是至少三次增加，不声称全部采样全程单调。负例真实拒绝。浏览器/服务器清理错误会独立新增FAIL，本次无这种行。fixture只有原HTMLMediaElement真实事件与时钟，没有假dispatch、假currentTime、WebAudio或MediaSource替代。公开tone控制不替代产品授权；不能由该fixture独自声称所有格式、无限压力或真人听音验收。

实际项目Node为v22.23.2-anyvia-ipc2；WebKit2370为本机构建，Playwright.exe SHA256 `18513d9f509826f97bfeddea9ba88e607262e2379d27a38c57cee8a26c9e1c14`，不称官方Playwright已发布该补丁版。

## 同字节源码与qualified carry

Anyvia仍2e7c，MFpatch25378 bytes/`d93a04c07328a2de125c1282e66f475e6ce36773e1c1098420ca2b05c112fc51`、orientation1785/`f06350a9724eea0e622154ab48935de72f519ee35f1f4b922b11cd115117d00a`、成果UI22458/`7f94f5ef4a2b6f7ada5ea543c54a7da17e99ab662edab714e8263310e5cfd103`与已评审字节一致。

MF仍经页面原媒体加载器读取Blob，保留CSP/origin/分区、响应和累计64MiB限额、世代取消、异步resolver/COM/session身份，真实成功MESessionStarted才停启动timer。orientation发送/接收遵循相同能力宏，浏览器ON能力已真测。不增加query token/cookie/未认证媒体URL/UA绕过。成果UI useLayoutEffect绘制前清理版本nonce、草稿、consent、pending、sent、instruction，原费用同意和禁止自动重发保留。旧定向PASS不独证根因；同代码后续全三浏览器终态才支撑沿用。

固定Assistant v30→v34 diff恰九个packages/daemon/test路径，相关record明确product/Console/Python/distribution与Anyvia源码不变，Node归档/policy/exe和完整浏览器cache identity不变。所有15个carried logs的实际旧SHA/hash/repeated=false核对一致，不冒称在454430f全部重跑。

| Anyvia实际原范围 | 终态 | 实际配套Assistant / 边界 |
| --- | --- | --- |
| v28 build | PASS57.185秒 | dd97899c；同2e7c代码 |
| v28 tooling | 311PASS33.923秒 | dd97899c |
| v29完整三浏览器 | 465PASS/17原SKIP，127P文件6S文件共133，1334.843秒 | 11f9f50a；原vitest.browser.config.ts，Chromium/Firefox/自建WindowsWebKit |
| v29 smoke | 1PASS27.717秒 | 11f9f50a；独立余项 |
| v29 native | 9PASS、7文件38秒 | 11f9f50a；真实LLVM20/ASan/UBSan；原4条interception_win unhandled instruction warning保留 |
| v29 e2e | PASS10.405秒 | 11f9f50a；source→gateway→双WebSocket→test-inbox真实收敛，reply_side_effect_allowed=false |
| v30原打包/实际安装 | PASS187.209/183.866秒 | 2c42f664；同产品/制品，自动化限定 |

compact三浏览器log没有17项完整逐引擎清单，不虚构分配；原WindowsWebKit offline emulation平台SKIP保持。v29封存沿用不等于454430f下重跑465项。

Windows原gate:full v28 raw FAIL exit1、841.832秒，2484PASS/2FAIL/23原SKIP；351文件1F338P12S。原UPGRADE.T11.995/996在verifyOpenClawClosure/openclaw-linux-closure.ts因OpenClaw closure configuration invalid拒绝，原POSIX mode/UID/O_NOFOLLOW条件在Windows不成立；不是按macOS名字笼统判BLOCKED。rawFAIL保留、能力BLOCKED，未新增skip、降低0500/UID/链接保护；该run的&&后链NOT_RUN。独立v29后续余项另列，不能洗绿整个gate:full。

WSL v28真实原gate（不是gate:full）PASS484.175秒：2422PASS/87原SKIP，325P文件26S文件351总；原closure单独2PASS/1原DarwinSKIP、1.369秒。Linux独立clone/依赖和真实ELFNode支持对应POSIX合同，不转写WindowsPASS，不替代Mac/目标Linux设备。

## 原安装独立封存衔接

v30报告22786 bytes/`ef30ac4b73cee226637a7a85cfd51f72b5a3e786b1751652a60ecad08e2a4078`，closeout6171/`5e4af60100d3037de71f6c24348ecd5fdfb11d8e976aa4f69e9e5f2365a74b80`再次逐字节一致。本轮不重装/不读活动安装目录；沿用已封存独立评审和同制品身份。

那次真实14结果、18程序化walkthrough、原IPC五组84场景PASS。原cp9363971 bytes/`32c5741034949698d77d74b79d5f84664b0f2649766081a67e37a766a62b8449`和UTF8副本2601/`c200fb1398a513595bf1e8508ac4795baf84bc9bd7b33758f070ca51668d978f`曾独立验证往返字节与JSON相同。HKCU已有安装即拒绝，新专属用户目录未覆盖旧SayDo。原150秒walkthrough/五秒单实例/五秒父退子清理、真实installed Node、重装/卸载三类数据hash保持；父终止前严格核PPID/exactnodepath/birth并pin原child HANDLE，原Job和Mutex真实执行，不以裸PID授权删除。

无开发PATH只对应walkthrough及后续；此前IPC通过installed Node绝对路径，不能声称全部阶段缩窄PATH。cp936本体和现场数据不在新增163副本中，不能说本轮重新读现场。真人SmartScreen/UAC、物理点击、干净机仍NOT_RUN。

## Assistant共同边界和重要旧失败

另一既定独立reviewer主审Assistant最终完整源码/分发/新安装qualified84；本文核共同metadata/log/source/input/hash与沿用范围，不替其新增全域代码结论。固定汇总Windowsci4098P46原S、Linux4086P58原S，tools均P；Windows原release仍FAIL/POSIX openat BLOCKED、run后链NOT_RUN，Linux原完整releaseP。不用外层bridge exit0覆盖内层FAIL。Console66P、Sourcebusiness/respond10P、Python sync/ruff/159pytest按原SHA同字节沿用；Node上游Windows115P7原S、Linux121P1原S分列。

Assistant新安装为68原场景+16同安全断言/五秒期限的atomic control-marker场景，称qualified84。保留v30原队列15P1F及观察15P1F，具体旧leaf unknown；只修同目录完整write/fsync/close/rename后发布marker前置，真实350ms等待、Socket/nonce/FIFO/所有权均保持。Anyvia安装原84和Linux原84有各自证据，不能套给Assistant原84。

Windowsv31 4097P1F46S、Linuxv31 4084P2F58S、v33 4085P1F58S及v34观察5P1F全部仍FAIL，与最终新全量分开。故意cleanup-timeout.fixture内层失败由外层安全负例断言验证，不重复算顶层CI失败。更早WebKit Blob/error4、orientation OFF、CacheStorage260路径、成果UI464P1F等旧证据保留；短私有profile条件明确，新终态不改媒体/CSP/deadline或安全断言。

## 保护已有工作与追加附录

固定七root保护比较中HEAD保持，changed_existing均空。Octoooo原307dirty hash不变，709=307+402；新增378个multidevice及24个ai-native-radical路径属于其他会话，保留原树且未入candidate。早期六份示例不等于最新全部。reviewer仅读固定比较记录/候选路径，没有读取live307文件重新hash，不冒称现场核验。

追加44个便携文件原隐私谓词固定记录PASS，不代表Anyvia全树P。额外Assistant工具指向Anyvia全树原FAIL exit1，192 path/category组合/163文件，log19197 bytes/`edb99604fdf3a045f5eb0044169958f99e770a8bc0fb96e6d84a2a015034db5f`。既有平台用户路径/内网端点常量被检出，非Anyvia声明gate；不可为此外来诊断擅改既有合同，也没把FAIL改绿。reviewer未再跑privacy或读取44文件正文。

CLI原build.mjs声明892文件摘要仍`c94049a0857da32d2369e01146f88ca9c9e98d635c2beb4836a098fe3861230c`，固定原calculator blob一致，tgz仍2ce421。docs不在原声明输入，64位canonicalbuild摘要不是40位GitSHA，证据提交不冒充新产品重测。

PS5初次签名查询模块环境FAIL保留，PS7实际查询记录NotSigned，不称签名PASS。ownedTLS记录只删两个精确本任务cert.pem1151/key.pem1704，公开cert摘要保留，私钥内容/摘要未导出；首次mtime错误前置拒绝未删，随后精准归属检查才清理。本文只审核固定终态，不额外删除或查现场；复现需新唯一证书目录。

## 制品与复现限制

下列身份来自固定制品/执行输入/原日志相互绑定；本轮未重读活动EXE/TGZ重新hash。

| 制品 | bytes | SHA256 | 签名/类型 |
| --- | ---: | --- | --- |
| Anyvia-0.1.0-windows-x64-setup.exe | 371445651 | `96ac6ada220624c2ac6427644917c0565b9d61f72a87601b04fc7e3a4946f303` | NotSigned |
| saydo-cli-0.1.0-rc.13.tgz | 37777936 | `2ce421681b3820664486f56a32d193b4d65c493862947c66bd61d8d9103bd06d` | 归档或补丁不适用 |
| windows-x64-node22-ipc2.zip | 36896129 | `a48f154ccd1c4be750b79b95737b3e65884833bf84b8e79bcaeaea1ce900844b` | 归档或补丁不适用 |
| windows-x64-node22-ipc2.zip | 36896129 | `a48f154ccd1c4be750b79b95737b3e65884833bf84b8e79bcaeaea1ce900844b` | 归档或补丁不适用 |
| node.exe | 87026688 | `fbed59a9307c2a37f2c2336d3673c7a36c9fbfa961a2a38d5686d59a28e58bb1` | NotSigned |
| Playwright.exe | 204288 | `18513d9f509826f97bfeddea9ba88e607262e2379d27a38c57cee8a26c9e1c14` | NotSigned |
| webkit-windows-blob.patch | 25378 | `d93a04c07328a2de125c1282e66f475e6ce36773e1c1098420ca2b05c112fc51` | 归档或补丁不适用 |
| webkit-win-orientation-ipc-capability.patch | 1785 | `f06350a9724eea0e622154ab48935de72f519ee35f1f4b922b11cd115117d00a` | 归档或补丁不适用 |

固定REPRODUCTION-IPC2-WEBKIT.md与COMMANDS-IPC2-WEBKIT.json给出原命令与结果入口：显式检出两个SHA、独立clone/依赖、各仓packageManager/frozenlockfile、完整1970文件/privateACL项目Node、各Playwright revision、私有短profile、公开TLS及全新安装结果目录。原内层exit逐条检查；不能运行现有索引覆盖文件、复用已清理证书、接生产.env/付费provider。准备jobs不是实测；本reviewer没有执行复现。

封存时GitHub托管CI/push/main合并、真人一次安装确认/干净Windows用户机器、Mac原生/TouchID真人、目标LinuxVM发行版桌面/升级卸载、Android/iOS/HarmonyOS/watch实体、真实付费模型/推送/长稳定性、官方Release/npm/网站生产部署均NOT_RUN。后续已授权GitHub动作由owner另记录，不能用本地P遮远端失败。新P1=0/P2=0仅适用这些固定证据和本机自动化边界；整体交付INCOMPLETE。

## 引用日志

57条全部核对固定metadata、原command/实际source pair、内层exit、byte/hash，全文命令与SHA见独立check/journal；耗时为runner，非Vitest局部时长。原log不提交Git。本报告落盘后实际执行原check-emoji.sh，记录于同前缀emoji-initial/final JSON。

| 日志 | 状态/exit | 秒 | bytes | SHA256 |
| --- | --- | ---: | ---: | --- |
| logs\assistant-full-ci-node-cleanup-v34-admin.log | PASS/0 | 331.452 | 305075 | `c8338b1592bd622cfee98a7446d06f5b4dc0d89eb40198cec465fa28920ac54b` |
| logs\assistant-full-tools-cleanup-v34-admin.log | PASS/0 | 7.093 | 4855 | `65cea4f302ed9fe3aed96d17c41f98cdfdfabd64dc739b24662ac9ebc37ada1d` |
| logs\assistant-full-release-cleanup-v34-windows.log | FAIL/1 | 0.736 | 1158 | `df3f0e71a32536482c948b7b148a68555982116e732cc900c0c58048a4942505` |
| logs\assistant-emoji-cleanup-v34-independent.log | PASS/0 | 0.765 | 23 | `e97ffbbcc1ec2da64acb2b45cd94178bfa0703a13878c9345ab3f93ff96d7da3` |
| logs\assistant-privacy-cleanup-v34-independent.log | PASS/0 | 1.041 | 67 | `856968e80ab56f52908df96288f8f2bd617b3bd30a1be0605a94ff86cf59cafb` |
| logs\assistant-linux-full-ci-node-native-ipc2-v34.log | PASS/0 | 115.489 | 119033 | `54440bc33c43bd9faf013d74529ce505a282f72c9d6b1ccd74b845f78974d3a5` |
| logs\assistant-linux-tools-native-ipc2-v34.log | PASS/0 | 2.128 | 4823 | `08e9c488dea3b774c4419c0daa60374e448d345a4650bc4c3ef1ccfd93738ed1` |
| logs\assistant-linux-full-release-native-ipc2-v34.log | PASS/0 | 23.694 | 11936 | `77a3cfde9929ae0366f15cd0bc623a36d3bf6608aac1925255a2e8c946ddf9f3` |
| logs\assistant-original-cli-distribution-delivery-v34.log | PASS/0 | 102.138 | 4132 | `df36144d567263e80804415d1b1c256e90fe7321fe222d4719aff6395481b4f4` |
| logs\assistant-immutable-candidate-npm-pack-delivery-v34.log | PASS/0 | 2.108 | 3067 | `bb9b8cef72c7a893fac9c0592c028614e57c3770abc1ca3e5b14705124028158` |
| logs\assistant-isolated-real-candidate-install-v34.log | PASS/0 | 16.936 | 388 | `696bef73b3f09d0d61fda02f3c5cdf4912ee2789317129365509e740879856fd` |
| logs\anyvia-cross-repository-real-delivery-v34.log | PASS/0 | 30.317 | 612 | `124da84a18c2acda9a9d9c5522423b5d1ab5b7d31663b5fa450c10e2e28b65df` |
| logs\anyvia-webkit-blob-original-strict-v34.log | PASS/0 | 17.411 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-installed-ipc-unacked-socket-eof-original-v34.log | PASS/0 | 1.958 | 147 | `9908f393325005e05fbad622de5752b02fa249e67fd39cc845f5fd4a5bf89602` |
| logs\assistant-installed-ipc-unacked-queue-ownership-qualified-atomic-v34.log | PASS/0 | 7.914 | 161 | `abe75a62843269822c75a543c697090f7d13cc371cb1017c0e37abfd6001340b` |
| logs\assistant-installed-ipc-matrix-original-v34.log | PASS/0 | 2.39 | 177 | `eb94978f0b0e5808a6a17c4933ce1a7d99eafd37d6dd81e4efd791df7089cd5d` |
| logs\assistant-installed-ipc-matrix-v5-original-v34.log | PASS/0 | 5.781 | 150 | `f547f72a378608654b3f318c65543a97da3f13bf210ebefa76e91d13680a696b` |
| logs\assistant-installed-ipc-receiver-boundary-v3-original-v34.log | PASS/0 | 1.512 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-v34-precommit-typecheck.log | PASS/0 | 14.42 | 510 | `fcf6423e19c726db445c6e3ff770e2d22f1699b94cf9f01f29543a251824c83d` |
| logs\assistant-v34-precommit-lint.log | PASS/0 | 8.692 | 113 | `80ed256358d49f6208d271bd6b9d40b75fa4eab42f7694e4fbd1709b1c300025` |
| logs\assistant-v34-precommit-original-fixture-scope.log | PASS/0 | 5.751 | 330 | `06350464fd58849fbf0e55aab6c7428c4aa59bcec836e76e09959a52d9f8937f` |
| logs\assistant-linux-v34-precommit-typecheck.log | PASS/0 | 16.14 | 521 | `6cc6258c181087b76eee638ea68971d82951946e480b5a650563a55cd6690dc2` |
| logs\assistant-linux-v34-precommit-lint.log | PASS/0 | 10.406 | 124 | `53001320faf70c89bdf26def924dfd794db4fe020cd44e1989fd94d4448bcb2f` |
| logs\assistant-linux-v34-precommit-original-fixture-scope.log | PASS/0 | 2.729 | 537 | `4a28e0bcc4a065079fc53be166f301296e30fbc375fb351f2144a504fa0f0f1f` |
| logs\assistant-full-ci-node-cleanup-v31-admin.log | FAIL/1 | 346.884 | 321412 | `c4a8781bac50aa960d36850020159cbe062230172d14cf0da332e4e681f45948` |
| logs\assistant-linux-full-ci-node-native-ipc2-v31.log | FAIL/1 | 125.227 | 129684 | `8adf9a37041779ece779e85d13563e6b80138bdb193315e75f23d299977a93ee` |
| logs\assistant-linux-full-ci-node-native-ipc2-v33.log | FAIL/1 | 113.058 | 121459 | `150ef65843c234a053617515150551271653b59bd208bad2961f8058e8bc1cff` |
| logs\assistant-linux-original-round-observation-v34.log | FAIL/1 | 2.979 | 10996 | `8c7851cb03cfa39f993c9e36ebe1e8f9230cda7e3f457dea553204e0946ba946` |
| logs\assistant-installed-ipc-unacked-queue-ownership-v30.log | FAIL/1 | 12.157 | 144 | `5bc08dc8631c4c584af165006bf56a1c4845c2eb5e0c18412e3a16966b5a558f` |
| logs\assistant-installed-ipc-queue-observation-only-v30.log | FAIL/1 | 12.151 | 143 | `49830f05692ef80967e5c53bef188dca783637063aec86b21cd802616f3b62fa` |
| logs\anyvia-delivery-original-three-browser-full-v29.log | PASS/0 | 1334.843 | 3351 | `1a92822e06d0250efcfc9c72e1cdc16fb6d2639304f8bbc38bda5313110a508a` |
| logs\anyvia-smoke-delivery-v29.log | PASS/0 | 27.717 | 635 | `232b608c1af0ad5bda529fc409cdb264bf3be5d7029a1d04aeff7add56f7957f` |
| logs\anyvia-native-original-windows-clang20-delivery-v29.log | PASS/0 | 38.0 | 2148 | `bf20f39801e1026f9a628e054c5d456eafc4bc5b0d6b13556007c031cdc6289e` |
| logs\anyvia-e2e-delivery-v29.log | PASS/0 | 10.405 | 1200 | `64cdb7a38a58136711db4956a6788cd6f4728899f89511c0db4a1a1e25a4fb02` |
| logs\anyvia-webkit-blob-original-strict-v29.log | PASS/0 | 14.683 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-console-browser-delivery-v29.log | PASS/0 | 298.126 | 8314 | `afb6e5d0e8764ff19e1952822d0446a924184d495099fee062351b58c8400c1d` |
| logs\assistant-source-respond-business-owner-delivery-v29.log | PASS/0 | 5.945 | 586 | `85fd19ae7b0f44b4d8c30358b1911bee2bb024d1ee63beab8b43979789e8908c` |
| logs\assistant-release-delivery-v29-supplement-test-public-text-redaction.log | PASS/0 | 0.788 | 832 | `a24e86aa1d4e81347d3200f867a8176c8280e8a1608096a872e42236750b7d8b` |
| logs\assistant-release-delivery-v29-supplement-test-pairing-url-corpus.log | PASS/0 | 0.078 | 4149 | `327ba69ffc23d47bb16c29ecb51c12cf413c931b4cd354aa6fb58790a18bf653` |
| logs\assistant-release-delivery-v29-supplement-third-party-notices.log | PASS/0 | 0.601 | 47 | `948d242b28af1de6a965f98491969711ea796a300a1a96d824cdb05a7080ee4b` |
| logs\anyvia-delivery-original-build-v28.log | PASS/0 | 57.185 | 5174 | `cec6dc5aeb1bd311d85c6b2418eb4f7dc90dee4e127ea87048973e2758f03bba` |
| logs\anyvia-delivery-full-gate-v28-admin.log | FAIL/1 | 841.832 | 224401 | `dfe997bd89698eb2ca9c7206e853f1cc58caae26b1f4c775454c12c109053b06` |
| logs\anyvia-delivery-original-tooling-v28-admin.log | PASS/0 | 33.923 | 1735 | `27f2d15bc1ac06236dfbfd641a5cb65b34cca796e09b35e5987e93d00990b235` |
| logs\anyvia-windows-original-package-build-delivery-v30.log | PASS/0 | 187.209 | 166597 | `ebc1fd8442d28e12e421cbe41a28cf63e885e4a26cf6421cb89d55489cad02eb` |
| logs\anyvia-isolated-installed-acceptance-delivery-v30.log | PASS/0 | 183.866 | 596 | `fae0733d3536ee18e3a43b7bce6448ef95b06c854089de1781e71c225a1fd1be` |
| logs\assistant-python-sync-delivery-v8.log | PASS/0 | 0.298 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| logs\assistant-python-ruff-delivery-v8.log | PASS/0 | 0.261 | 19 | `82b3e6a6c090a57601d22943bd23fca9218d1031dbe5a7b754092f9a156b4f18` |
| logs\assistant-python-full-delivery-admin-v9.log | PASS/0 | 1.307 | 264 | `5407a60874a07e58ed5b2db128933503991eea1086b3b5f92272e13f1f96f6e4` |
| logs\node-upstream-child-process-delivery-admin-v7-valid-shell-path.log | PASS/0 | 13.908 | 11484 | `4d635697856dcde15b8bf9a95f3a2c46228f3882fcc21a2e4e1978ae036818e1` |
| evidence\linux-anyvia-linux-full-source-delivery-v28.log | PASS/0 | 484.175 | 186200 | `ed81516b3d5c37131bca58ff2d567aae714f8ce1080588cd533c30a0a498e3a7` |
| evidence\linux-anyvia-linux-closure-delivery-v28.log | PASS/0 | 1.369 | 597 | `3de45aa8b6af33fc7408b9bcb49cec12e11d24ea022b3162c8235bd3dc01f231` |
| logs\linux-node-upstream-child-process-native-ipc2-v30.log | PASS/0 | 14.777 | 10577 | `46711a531f409c81add3dec1d911239e76b427e5c80f5a22ceb2624b51686f01` |
| logs\linux-ipc-unacked-socket-eof-native-ipc2-v30.log | PASS/0 | 1.879 | 136 | `6633e4da4985d7185c28d461cf12f1e429d0d25584044e859ccdc6a10cd77c71` |
| logs\linux-ipc-unacked-queue-ownership-native-ipc2-v30.log | PASS/0 | 7.048 | 142 | `8cf907e977d65515e0ab697b80ac05ee471ca253878eee6875a52cdcff86dbfc` |
| logs\linux-ipc-matrix-native-ipc2-v30.log | PASS/0 | 1.726 | 166 | `30c7a40df577b62658eac0bd038beb6e71f6715208da85ff86388281dc3368ad` |
| logs\linux-ipc-matrix-v5-native-ipc2-v30.log | PASS/0 | 5.088 | 139 | `b2b2fb9c80f1a3b04542048cbf05f683bb0341ea835134e502dea6d8cf17bc49` |
| logs\linux-ipc-receiver-boundary-v3-native-ipc2-v30.log | PASS/0 | 1.075 | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
