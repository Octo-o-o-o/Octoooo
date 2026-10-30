# 环境与初始失败

1. 初始工作区默认 Node v26.12.1 原生 SQLite 探针失败：better-sqlite3 编译ABI为127，当前Node要求147。没有 rebuild/install。
2. `/Applications/Anyvia.app/Contents/Resources/node/bin/node` v22.23.4 加载工作区 better-sqlite3 失败：mapping process and mapped file (non-platform) have different Team IDs。未改签名。
3. 现有 `/opt/homebrew/opt/node@22/bin/node` v22.23.2 成功加载：SQLite 3.53.2。源码实验显式选择此运行时。它与现网22.23.4不同，不等于产品制品验收。
4. stage初次把仓外绝对路径放files.txt，被规则拒绝，尚未外发；改为已生成研究目录中的相对source-bundle.md，以研究目录为stage repo。源码原路径和摘要由source-manifest.json保留；后续秘密扫描、预览通过。

仅诊断脚本/结果与方案文档新增；产品源码、依赖、数据库和服务配置没有修改。脚本运行中的UNDICI-EHPA警告保留于日志，未影响测试结果。

5. Pro新增配对实验初次失败：复用仓库旧测试fixture的activity.acknowledged事件在当前schema非法；重复配对listEvents实际校验并拒绝，随后等待pairing.required超时。初始脚本/日志保留。该fixture也曾用于journal冷恢复，后者只抽ID、不校验完整事件，虽跑完但不作为有效合法事件基线；初始结果另存.initial-fixture。改用activity.read + payload.status=read并增加当前validateContractAtVersion前置断言，两项重新执行。产品schema/超时/业务实现均未修改。

6. R2首次stage在个人绝对路径检查处拒绝，未发送；仅对外发包将用户home替换为/HOME/OWNER，重新扫描与预览通过。原项目报告、数值和本地证据未改。
