# Fresh 只读验收：source7 macOS native walkthrough 增量与最终制品

状态：源码增量 PASS；最终制品验收待完成（INCOMPLETE）。本报告不替代 source6 整体门禁、其他平台或日用验收。

## 固定候选

- 源码：`<HOME>/WorkSpace/Anyvia-mac-continuation-20261010`
- source7 manifest SHA-256：`66cc8d6e9ef779f631bb15a2b0df6b2897b77c4df733b0a2f0c776165727e84a`。
- 独立逐文件计算：2909 项全部匹配；与 source6 比较仅 `surfaces/desktop/macos/DesktopWalkthrough.swift` 改变。
- source6 该文件 SHA-256 `a951a81eb8859f7084ff022474f696846c15ebc18a15f0cc19de42404f61c789`，与 Git HEAD 取出的原稿一致；source7 为 `d1837024aab7097dec6e26e3df20f9448891bff2e24bca5b88d09e116dd984d9`。

## 源码及既有运行证据核验

1. `apps/web/src/owner/main.tsx:64` 的 refresh 在个人资料库未初始化时选择 onboarding；该页的 OwnerProductMenu 位于折叠 details 内（同文件第76行附近）。新脚本第38–51行先展开实际 summary，检查按钮存在、非 disabled 且具有布局矩形，再点击菜单；没有改 hash 直达、修改权限或注入已批准身份。
2. 第68–76行新增默认节点入口及 token==nil 检查，随后保留设备同意页面与显式配对原断言。逐行与 source6 比较，既有30项检查全部保留，新增1项；重开、撤销与reset分别在117、139、145行走相同可见菜单。第136–146行还等待真实新文档，避免旧DOM抢跑。
3. 第201–211行先关闭面板、shutdown owned host、终止自己创建的外部fixture，再原子写报告并按结果退出。失败报告、非法参数和报告写失败均非零；`AnyviaApp.swift:32`仅在显式 walkthrough 模式调用，不改变普通产品退出路径。
4. 阅读并核对 repair 目录正例31项passed=true/exit0与错误端口负例passed=false/exit1；负例外层runner exit0表示断言“App非零退出”本身成功，不等于App通过。截图与UI JSON显示 `/owner#o-onboarding` 三入口和 `/owner#o-device` 显式配对要求。作者临时ad-hoc副本证据只能证明该副本，不作为最终公证包验收。

结论：本增量没有发现实质阻塞缺陷或弱化既有验收。它修正默认入口假设并收紧失败终态。菜单点击属于WKWebView内DOM驱动；不代表完整鼠标/键盘辅助功能验收。节点页三入口仅检查展示，不能据此宣称创建资料库、连接远程节点或备份恢复已端到端通过。

## 旧失败及覆盖边界

source6 `source6-known-failure.json` 的5检查后 `Timed out: native onboarding` / passed=false 继续保留，其当时错误零退出不算通过。该失败由新候选修复后复验，不能倒改旧结果。其他历史RED保持原状态，本报告没有重审或清除它们。未运行整套Swift测试；未访问真实凭据、Keychain或用户DB，未日用安装或停止日用服务。

## 最终制品

等待最终签名、公证、staple完成路径及同包实际运行证据；此阶段不发整体GREEN。

## 最终更新：范围内 GREEN

前述 INCOMPLETE 是最终制品尚待核验时的进展记录，保留原文。现补齐以下独立实际证据，本次增量及指定最终制品范围内 GREEN，无阻塞发现；不改变其他历史RED或尚未完成的整体交付项。

- 最终App：`artifacts/architecture-delivery-01pHYi/desktop/Anyvia.app`；最终DMG：同目录上级的 `Anyvia-0.1.0-notarized-arm64.dmg`，SHA-256 `d20f350fca95cf26b3a1838ae8a74cd6b653542926552cf887c471fff7499028`。
- 独立执行 codesign `--verify --deep --strict` 通过，App与DMG stapler validate均通过。App标识 `org.anyvia.gateway.desktop`、Team `<redacted-team-id>`、Developer ID Application签名、arm64、hardened runtime；CDHash `08037bd6e6a77ec8a10d01a10c11f90f4a9a5eee`。
- spctl输出 accepted / Notarized Developer ID，同时出现 `override=security disabled`。此项仅记录当前机器结果，不能代表启用Gatekeeper的干净机安装验收。未挂载DMG执行其内部App，不声称DMG安装路径已端到端验收。
- 独立重新执行上述最终App（原路径、无拷贝/重签名），新临时home、随机空闲端口、清除产品/Node环境覆盖并限制PATH：24.086秒，App真实exit0、passed=true、31项检查全部完成。
- 同一最终App独立错误端口负例：1.054秒，真实exit1、passed=false。两个运行前后可执行文件SHA均为 `9a6797d17c981aacfdbf0410bbfc4db2eb18cbac68f4d5dd0bb1daf924bd0e96`。运行后再次deep/strict签名与两份staple校验通过，source7 2909文件仍零漂移。
- 独立证据：tools目录下 `review-native-release-source7/results.json`、`identity.json`、`positive/walkthrough.json`、`negative/walkthrough.json` 以及对应原始日志/截图。fixture保留在独立临时目录，不读取日用DB、Keychain或凭据。
- 主协调同包运行另有31检查passed=true与runner exit0；其 `desktop-source7.log` SHA独立核算为 `7aa8924856d69c02c86859f1fedde57d64d7c5414598ec6c5482d877902bd99e`，与原始runner终态一致。该证据与本次独立复跑一致，未用其替代独立运行。
