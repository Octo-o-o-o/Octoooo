# 平台凭据与导航正式整合

基底提交 a44469e（轮换、受控工具、Windows凭据）；上一批gate1919 pass/3 skip与实际delivery通过，不是RC/上线。当前27路径来自冻结平台19、Mac退出码4路径delta、导航5路径，以及root凭据并发测试/修复的去重整合。前像/哈希在artifacts/platform-navigation-root-stage/apply-manifest.json；原冻结包不改写。

平台独立审查修复：原Mac退出码公式将SIGTERM/SIGKILL报告0，实际Mac原生探针213629621314Z红、213629618847Z绿，完整fixed launcher213821713603Z编译通过。远程当前输入/二进制SHA另存remote-current-hashes.txt（事后记录，不冒充执行前后快照）。

cleanup重复pending请求可跨连接删除新登录密钥；迟到commit在CAS前生成孤立密钥。原源复制仅改相对import，214414087179Z两项真实SQLite连接＋显式软件OS故障注入红，214414099875Z绿。先持久化pending，再在IMMEDIATE事务中重验ticket、执行有界同步本地OS操作、更新状态与审计；阻止另一个writer穿插，OS/审计错误回滚仍pending。commit在同事务CAS通过后才protect。网络仍在事务外。最初214323/214355因未前置Node22 PATH而SQLite ABI错误，未到oracle，不当作业务反例。

正式验证：214619424703Z Windows8文件20/20；214805388556Z真实Linux7/7（正式源码bundle、实际Node22/SQLite/OAuth/stdin，远端bundle前后SHA一致）；215022305765Z真实Mac未签名宿主拒绝1/1＋实际退出码四种探针。均正式source/artifact稳定。实际Mac签名正向Keychain尚缺签名/profile条件，未宣称通过。Linux仅明确外部32B secret挂载，不假称SecretService已实现。

214611823194Z正式类型发现Linux子进程fixture可选参数undefined，修为缺参明确拒绝，214649091092Z完整类型通过；214649109654Z架构边界通过。214649079691Z lint发现新Mac CJS测试格式不符，待转现有ESM惯例补验，不添加豁免。

导航：原冻结包真实三project15项通过、原WebKit Case422一次超时仍待原因闭环。正式测试ID由历史T06.810–814纠正为T07.810–814，截图解析同步修改；冻结历史日志不改写，后续正式运行单独绑定新ID。导航只做真实Owner Back/Forward/子历史与独立加密草稿，不声称完整W06、onboarding或品牌已完成。当前三project新导航＋Case/Obligation/draft回归运行中。Windows WebKit既有Blob音频两失败保留开放。

W07连接中心、官方Codex0.162.1空账号实例握手/配对/明确授权试运行继续；W08各真实官方ACP初始化研究与生产接线继续。所有真实账户、设备、审核、签名和最终观察/统一验收要求保留。

正式补验：214737217042Z三个明确project，12文件63/63通过，292.70秒，源码/制品双稳定。包括新导航15项、Case/Obligation/加密草稿；Case422本次绿但保留原未归因超时。390px真实截图检查确认仍旧Console视觉，未算完整品牌/移动验收。Mac测试按现有ESM惯例改为macos-unsigned.test.mjs，215255222003Z全lint通过，215310647545Z实际Mac1/1再验通过；未豁免规则。完整gate/实际delivery待本批最终快照验证。

整合门禁215507323244Z通过：199文件pass/1skip，1921测试pass/3skip，403.70秒。源码稳定；artifactChanged=true为实际新Gateway制品重建。220244784475Z实际delivery通过，源码/制品双稳定。先前215407追踪检查仅因完成的browser run尚未归档索引失败；归档后本gate追踪检查通过，无关闭需求以绕过检查。仍非完整候选、未部署。
