# Mandate Owner 与认证保留维护增量

状态 in_progress；不是整体 W04 验收、真实 provider conformance 或发布候选。

正式组合根将 Mandate 接到 Human 已有的同一 WebAuthn 凭据与操作认证服务。120 秒呈现绑定原 Owner/节点/安装/session、四字段写边界、Case 控制与规则、主持及委托版本、实际效果与资料呈现摘要。最终激活在同一事务重新编译、核对并消费证明，保存不可变证据及审计；无可信 compiler/主持能力时明确拒绝，不允许以草案或客户端 verified 字段代替。

完整 Owner 页面接真实 API，覆盖保存/修订/历史/分页/预算/撤销、事项暂停/接管/恢复与主持交接；CAS 冲突保留输入，读取并核对后才能手动重试。真实编译动作引用及授权引用选择器仍需后续 registry 接线。默认生产 compiler 仍 unsupported，不称已实现自主原生代表动作。

根新增 T03.617 使用实际共享运行时和软件 P256 WebAuthn 签名，经过恢复因子登记、原会话、操作认证、激活审计故障回滚与同一证明重试；失败不消费 challenge，成功保存 exact proofRef。软件认证器与受信测试编译器不等于实体认证器或外部 Agent 验收。

认证保留维护随 PersonalHumanRuntime 启停。持久 HMAC 图与跨连接触发序列按最多32对象事务扫描/追踪/清理，每批让出事件循环，8ms是软目标。保留已消费 Human/Mandate challenge、不可变决定/激活、Grant 和相关 session/proof/presentation；unknown 和预算不释放。只擦除七天宽限后可证明不可达的临时密文。损坏/旧激活缺 exact evidence 时保守保留并失败封闭；持续写入可能延迟清理，历史无固定总容量声明。

独立复查发现 sweep 过滤查询可能扫描大量保留根；根核验两文件原始 SHA 后接入按主键无条件32行分页，再判断擦除资格。T03.658 实际一万 AEAD 保留 session、真实索引 EXPLAIN 和过期 session 清理。根还将 activation cleanup 改为窄存储 port，消除 Vault 类型循环，未放宽架构检查。

## 正式证据

- 183747813399Z API、183802481095Z packages、184321263478Z Web 构建通过；生成产物变化如实记录。
- 183836008880Z 服务89项87通过2失败：旧 HTTP 激活请求缺 approval，新合同400正确。修正并增加真实配置/真实 session 下默认 compiler422明确消息，184413266896Z四文件38通过。
- 184433725542Z架构边界、184622392875Z全lint通过。184612941135Z类型失败为测试代理URL未收窄undefined，窄修后184739477103Z通过。
- 初始映射测试仍引用 ignored schema/bundle，根改正式schema、正式dist、真实登录导航；184423564581Z三引擎失败因测试代理漏转发登录API。修正后184530958533Z三引擎3/3通过且源码/产物稳定。覆盖草案CRUD、历史、实际预算、未接通激活拒绝、另一设备修订冲突、撤销与暂停。390px截图根已目视检查；品牌与全产品界面仍非完成状态。
- 184729304612Z维护两文件19项通过且稳定。完整gate待本轮执行，不沿用历史全绿。

原始Mandate包 ZIP SHA256 57de42b08d7ab5159b99b285aa762789298bf189b19adef4c15006efdf6047b4 已核验CRC；37路径原始三方合并与应用前备份见 artifacts/mandate-maintenance-root-stage/applied-20261010T023627。维护/分页原始文件与正式浏览器截图39成员归档 SHA256 28fdce7f77b335a947951c23c0768eee9aaedde2a8178d6fcb2537deb035f70e，逐成员SHA及CRC已核验。归档位于 evidence/mandate-maintenance/。后续根窄修以正式代码与记录源码指纹为准。

185025873754Z完整gate稳定源码通过：build/lint/typecheck/Webclient/boundaries/traceability、163 Node文件1754pass/2平台skip。构建引起artifactChanged=true；未执行全浏览器/原生/交付或外部provider验收。
