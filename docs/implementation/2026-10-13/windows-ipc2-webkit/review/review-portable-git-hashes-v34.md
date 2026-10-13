# 便携证据 Git 字节哈希修正独立复审 v34

结论 PASS，P1=[]、P2=[]。两仓修正是同一机械变换：仅将 INPUTS 两行 portable 字节数与 SHA256 绑定到已存在的 LF Markdown Git blobs，追加保留旧 CRLF 工作树字节数与哈希、换行说明。原 source_bytes/source_sha256、候选、其他索引行、脱敏说明和全部执行结论不变，没有改 Markdown 内容或产品。

固定范围为 `evidence/portable-git-hash-repair-v34/manifest.json` 的8副本及 manifest，共9个物理输入；另使用明确证据提交 Anyvia `6d23e31befda5c5f40d2b52da4e182c299540c46`、Assistant `bd25d6c65174b3dc52646b9860ab0c29351fda32` 下 INPUTS.json、RESULT.md、REPRODUCTION.md 共6个 Git blobs。没有读取 live HEAD/status、工作树或产品，没有执行产品测试或 Git 写入。

| 两仓相同的 Markdown | 旧 CRLF 字节 | Git LF 字节 | Git LF SHA256 |
|---|---:|---:|---|
| RESULT.md | 19024 | 18905 | `1359bae68717e8716fa1976fb8ac10f743168ce571179e0cf99cdafc58b3e1bd` |
| REPRODUCTION.md | 10997 | 10921 | `f0977f1b605cee7b14de042e41c2f4a9520913a651d1a1e6da7afd51ef90ad72` |

物理 LF 文档与这两个提交中的 Git blobs 完全相同。将 LF 字节逐个还原 CRLF后，RESULT 的旧 SHA256 精确为 `c40a57029a1e52c185d151ffb5892a552a4b28f32212a4626a05d1ec29ba2291`，REPRODUCTION 精确为 `6e99e0d3b609ce9fdc76926a4c5912b0a3c64d9c7a3ef129678bc4d2f4eeac72`，均与旧索引吻合。因此描述差异只有换行字节，没有借修哈希改写正文。旧 INPUTS 副本规范 LF 后与原 Git INPUTS blob 字节相同。

程序从 before 索引仅替换两行 portable字段，再添加 worktree_before_git_normalization 两字段和明确 transport_normalization 说明，结果与 after 索引结构完全相同；两仓 before、after 各自也逐字节相同。原完整本机终审与失败/未验结论沿用，不因本修正扩大。更正后尚未提供的新证据 commit 不在本次固定输入中，其实际 Git blob 核对需要在该 commit 固定后记录，不冒称本次已验新提交或推送。

封存前后9个物理输入及6个显式 blobs 零漂移。自身产物使用已授权的固定 Assistant4544 原 emoji工具实际检查，结果及字节哈希在 closeout/日志中；未重跑产品。
