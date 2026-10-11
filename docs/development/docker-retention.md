# Octoooo 本地 Docker 镜像保留契约（v1）

当前模式：`READ_ONLY_REMINDER`。没有经过验证的重建或归档准入，自动删除不适用。
`apply` 重新读取当前 Docker 状态、写回执并返回 `READ_ONLY_NOOP`，没有删除代码。
不得将退出码 0 解读为已经清理，也不得由 heartbeat 根据标签自行调用删除命令。

## 构建入口与标签

在仓库根目录运行 `python3 scripts/docker/build.py avatar-decoder` 或
`python3 scripts/docker/build.py linux-display-tests`。默认生成唯一标签；可用 `--tag`
指定同组件仓库名下的标签，已有标签一律拒绝覆盖。CI 两个工作流已接入此入口。
`--print-command` 只输出命令，不构建。

标签前缀 `io.octoooo.`：`project=Octoooo`、`component`、`commit`（完整 HEAD）、
`purpose=dev-test`、`created-at`（UTC 构建请求时间）、`retention=keep`、`source-dirty`。
脏工作区 HEAD 不代表完整构建来源；此标签不是重建证明。
直接使用 Dockerfile 仍默认 keep，但动态来源字段为 unknown，应使用包装入口。
既有镜像标签不可原地修改；脚本按已核对的精确 ID 记录 legacy 保留状态，不伪造 commit。

## 逐组件规则

| 组件 | 必须保留 | 可删除准入 |
| --- | --- | --- |
| avatar-decoder | 当前离线运行镜像、最新已验候选、前一个已验版本及所有明确要求的回滚版本 | v1 禁用 |
| linux-display-tests | 当前测试环境、最新已验候选、前一个已验环境及验收所引用的全部镜像 | v1 禁用 |
| modular-foundation 历史实验 | 全部验收证据；未知归属镜像/缓存不动 | v1 禁用；历史构建成功不建立镜像归属或重建证明 |

没有已验替代版本时保留唯一离线版本。默认保留全部历史版本，不按时间或数量淘汰。
生产、回滚、验收证据、未知归属永远不能因未引用而转 disposable。
`retention` 的未来语义为 keep/current/rollback/evidence/production/disposable；
任何值在 v1 均只读，缺失或未知值也保留。

未来启用清理需要另行实现并验证证据准入：精确 ID、平台、源快照（包含 dirty 内容）、
依赖/基础镜像摘要、真实重建成功及组件验收日志，或有校验和且完成隔离恢复验证的归档。
Dockerfile、可变 node 标签、apt 在线安装命令、buildx 成功记录都不够。
全部前提满足后，还必须同时为 disposable、严格超过 14×24 小时、无运行或停止容器引用，
且不占用上述保留位置；先 dry-run，apply 时重新按 ID 核对证据、标签、引用和保护状态，
只能无 force 定向删除。不得 prune、删除卷/构建缓存、操作其他项目。

## 原 heartbeat 接入

已有每日 10:00 heartbeat，无需新建。建议只调用 dry-run：

```sh
cd /Users/wangyixiao/WorkSpace/Octoooo
python3 scripts/docker/retention.py dry-run --receipt "artifacts/docker-retention/dry-run-$(date +%Y%m%dT%H%M%S).json"
python3 scripts/docker/retention.py apply --receipt "artifacts/docker-retention/apply-$(date +%Y%m%dT%H%M%S).json"
```

回执使用 exclusive create，拒绝覆盖。JSON `schema_version=1`，`mode`、`result`、
`candidate_count`、`deleted_count`、`reclaimed_bytes` 是机器接口；每个镜像含精确 ID、
标签、虚拟大小、归属、commit、created_at、保留标记、容器引用、保留原因和证据字段。
`rebuild_evidence=null` 表示未验证，不能转为通过。ERROR 非零退出，候选数为 null，
不能解释成没有镜像。仅归属标签或已核对 legacy ID 纳入，其他资源计数并排除。
正常无候选保持安静；仅状态发生有意义变化、检查失败或需要人工补证时提醒。
大小包含共享层，不相加估算释放空间。v1 实际删除和释放均为 0。
