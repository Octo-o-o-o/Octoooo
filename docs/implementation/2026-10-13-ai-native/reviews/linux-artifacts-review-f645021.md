# Linux artifact incremental review — f645021

结论：范围内发现 1 项 P2 隐私清理缺陷，暂不接受为完整通过。固定候选 `f6450217d8b7d300aa388ee28299d4885e590417`，仅审 `bcda976..f645021` 六个变更文件；完整 PLAN 仍未完成。

## 方法与证据

Fresh、只读复评，使用固定提交 diff / git show 核对实现，并补读现有 Gateway artifact HTTP 合同及 Qt 输入分发。没有运行模型 CLI、真实 Gateway、远端设备，也没有修改产品文件。唯一输出为本报告。

独立从 WSL 文件系统读取 `/tmp/anyvia-linux-artifacts-02.log`，SHA256 实测为 `54d6213ba6a23b46845801012669dd4fc02e0a93a5bf2083eddea21be736e074`。日志明确 HEAD 为 `3aa7c00d`，Qt 5.15.8 / Debian 12；CTest 1/1、ReconnectTest 10、SpeechOutputTest 16、TtsTest 8、motion 程序成功，隔离脚本 `set -eu` 且继续完成预览生成。`3aa7c00..f645021` 仅 main.cpp 的版本短标签和正文顶部对齐 9 行 diff。此为作者运行证据的独立核验，不是评审者重跑；最后渲染增量没有本轮独立运行证据。

## 发现

### P2：公共退出、失权和到期后仍保留完整成果正文的 UI 缓存

位置：`surfaces/linux/display/src/app/main.cpp:379`（reader changed 回调），`:766`（分页正文副本），`:3424`（两份长期成员缓存）。

触发：打开一份文本成果并至少绘制一次，`draw_artifacts` 将完整正文分页复制到 `artifact_text_pages_[i]`；目录还复制进 `artifact_hit_refs_`。然后通过 canvas 的公共出口、屏幕关闭、闲置退出，或通过鉴权丢失 / grant 到期调用 `PersonalArtifactReader::clear()`。

结果：reader 的 previews/refs 被清空，但 changed 回调只清 `artifact_layout_key_` 并 update，没有清两份正文页或引用数组。`return_to_public()` 清其他个人缓存却也没有清这些新成员。public/非 active 绘制分支不会再进入 draw_artifacts，因此这些正文可一直保留到窗口退出或被后续预览覆盖；比较后仅重新打开一份时第二份页缓存也不会被循环覆盖。

这是应用仍持有可访问 QStringList / QJsonObject 的确定性引用保留，不是 allocator 已释放内存是否覆写的推测。不声称旧正文会直接重现于公共画面；当前 active/public 绘制守卫可阻止显示。但它违反该退出路径清个人展示缓存的既有行为和“内容已清除”的实现承诺。应在 reader 失效/清除时同步清正文页及目录引用，并覆盖公共退出、auth loss、到期和比较后单份预览的 ShellWindow 缓存断言。现有 motion 测试只断言 reader.active 为 false，无法发现此处残留。

## 已核对的有效边界

- 列表和内容都使用独立 `/v3/device/personal/artifacts` grant；输入 permission 仅选定当前 space/case，不作为字节授权。列表过滤精确 space/case；grantId 是 UUID，内容地址无任意 URL 输入。
- 每次打开先请求完整 metadata，并用 QJsonObject 全量相等核对；内容严格核 byteLength 与 SHA256，之后再次核 metadata。比较时还重新核对原已打开版本的 grant，不直接把旧预览与新结果拼接。真实 TLS fixture 覆盖当前 case 过滤、正常读、两份对比、错误字节、读后 grantRevision 改变和 auth 清除。
- 读取上限 1 MiB；目录 256 KiB/64 条，metadata 16 KiB；readyRead 超限 abort，20 秒超时，手动 redirect。图片解码先限制尺寸至每边 4096；不会执行 HTML/附件脚本。未做图像解析器 fuzz 或目标设备内存压力测试。
- reader clear 先增 generation 再 abort，异步 finished 校验 generation、鉴权及当前 scope，旧回调不能恢复 preview。Qt connections 的上下文绑定 reader/reply，timeout 绑定 reply；未发现新增的明显悬空回调路径。
- 当前 public、屏幕关闭及闲置调用链会清 reader；auth/scope 改变也清 reader，预览到期按一秒 timer 清 reader。没有观察到通用 QGuiApplication 后台/失焦回调；Linux kiosk 的后台/挂起语义本轮未验，不能从这些测试推导为通过。
- 实际画布按钮、两列固定版本及文字分页接入 ShellWindow。motion 用例直接调用 draw_artifacts/hit_artifacts 并核下一页，未覆盖 QMouseEvent 入口或目标触屏。metadata/full UUID 可访问，短版本标签不承诺唯一。

## 未验与交付边界

真实 Gateway 与真实授权撤回推送、目标 Linux 安装/硬件/触控、挂起恢复、真实模型输入输出、图片异常负载、整项 PLAN 不在本次通过声明之内。该报告不覆盖或清除旧报告，也不把作者 fixture 的成功扩大为系统验收。

