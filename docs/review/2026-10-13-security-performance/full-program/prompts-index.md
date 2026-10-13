# 逐项 Prompt 派发索引

每个文件含共同执行边界、设计入口和现成prompt。先调查的包也已提供条件实施分支；这些是待派发文本，本轮没有实施。

| ID | 工作 | Prompt | 类型 |
| --- | --- | --- | --- |
| FP-01 | 可信候选与可重现基线 | [打开](prompts/FP-01.md) | foundation |
| FP-02 | 可复用的合成性能实验与最小观测 | [打开](prompts/FP-02.md) | foundation |
| FP-03 | 长期资源稳定性与失败矩阵 | [打开](prompts/FP-03.md) | foundation |
| FP-04 | 分组实施、独立验收与集成 | [打开](prompts/FP-04.md) | foundation |
| B-01 | 配对挑战唯一拥有者 | [打开](prompts/B-01.md) | formal |
| B-02 | 空增量、游标和可见集合有界化 | [打开](prompts/B-02.md) | formal |
| B-03 | JSONL 追加只读取安全尾部 | [打开](prompts/B-03.md) | formal |
| A-02 | 在线备份完整校验可取消且不占主循环 | [打开](prompts/A-02.md) | formal |
| PB-01 | 有 Devin 候选才枚举进程 | [打开](prompts/PB-01.md) | formal |
| PB-02 | 快照按页存储、按变更复核 | [打开](prompts/PB-02.md) | formal |
| PB-03 | 文件型 token 扫描复用解析事实 | [打开](prompts/PB-03.md) | formal |
| PF-F2 | 公开构建资产的缓存、预压缩和异步交付 | [打开](prompts/PF-F2.md) | formal |
| W-01 | 普通 JSON 请求的总期限和代次取消 | [打开](prompts/W-01.md) | formal |
| W-02 | 保留单飞同步期间的尾随事件 | [打开](prompts/W-02.md) | formal |
| W-03 | 分页去重索引增量维护 | [打开](prompts/W-03.md) | formal |
| A-01 | Office worker 展开前预算，以及解析韧性回归 | [打开](prompts/A-01.md) | formal |
| PF-F1 | 合同生成拆分和页面按需加载 | [打开](prompts/PF-F1.md) | formal |
| PF-F3 | Owner 周期刷新不抢占仍有效的本轮 | [打开](prompts/PF-F3.md) | formal |
| D-01 | 实例信任与实际请求通道 | [打开](prompts/D-01.md) | formal |
| D-02 | 有界偏好保存与关闭 flush | [打开](prompts/D-02.md) | formal |
| D-03 | 准确的最终 staging 与升级清单 | [打开](prompts/D-03.md) | formal |
| M-01 | Android 加密草稿命名空间 | [打开](prompts/M-01.md) | formal |
| M-02 | Harmony 录音启动事务 | [打开](prompts/M-02.md) | formal |
| M-03 | Harmony 投影清理和完成后轮询 | [打开](prompts/M-03.md) | formal |
| M-04 | 跨端快照线性去重 | [打开](prompts/M-04.md) | formal |
| M-05 | Apple 成果预览预算与缓存 | [打开](prompts/M-05.md) | formal |
| M-06 | Android 限流兼容 | [打开](prompts/M-06.md) | formal |
| N-01 | 授权内的形象资源版本复用 | [打开](prompts/N-01.md) | formal |
| N-02 | 有界坏曲遍历与局部播放器释放 | [打开](prompts/N-02.md) | formal |
| PK-01 | 运行制品与诊断 map 分离 | [打开](prompts/PK-01.md) | formal |
| PK-02 | Windows native 运行文件闭包 | [打开](prompts/PK-02.md) | formal |
| MB-01 | 500ms 空队列与索引——先测再选分支 | [打开](prompts/MB-01.md) | investigation-and-conditional-implementation |
| MB-02 | 目录遍历、每轮预算与昂贵适配隔离 | [打开](prompts/MB-02.md) | investigation-and-conditional-implementation |
| MB-03 | Codex session_index 名称索引 | [打开](prompts/MB-03.md) | investigation-and-conditional-implementation |
| MB-04 | captureLegacy 扫描与权限账本增量 | [打开](prompts/MB-04.md) | investigation-and-conditional-implementation |
| MB-05 | 匿名配对资源预算 | [打开](prompts/MB-05.md) | investigation-and-conditional-implementation |
| WA-M1 | 官网访问、样式与资产预算 | [打开](prompts/WA-M1.md) | investigation-and-conditional-implementation |
| WA-M2 | 隐藏 Device 的保活与多标签/同页轮询协作 | [打开](prompts/WA-M2.md) | investigation-and-conditional-implementation |
| WA-M3 | 离线 shell 内容摘要和升级原子性 | [打开](prompts/WA-M3.md) | investigation-and-conditional-implementation |
| WA-M4 | 长列表、图片与媒体缓存的 trace 驱动立项 | [打开](prompts/WA-M4.md) | investigation-and-conditional-implementation |
| NP-01 | macOS 菜单每秒分配 | [打开](prompts/NP-01.md) | investigation-and-conditional-implementation |
| NP-02 | display 天气任务所有者 | [打开](prompts/NP-02.md) | investigation-and-conditional-implementation |
| NP-03 | Harmony 音乐 FD 所有权 | [打开](prompts/NP-03.md) | investigation-and-conditional-implementation |
| NP-04 | Harmony 形象缓存垃圾与配额 | [打开](prompts/NP-04.md) | investigation-and-conditional-implementation |
| NP-05 | runtime 多入口重复与模块初始化 | [打开](prompts/NP-05.md) | investigation-and-conditional-implementation |
| NP-06 | legacy 发行选装与可恢复回退 | [打开](prompts/NP-06.md) | investigation-and-conditional-implementation |
| NP-07 | macOS 工具双管道 drain | [打开](prompts/NP-07.md) | investigation-and-conditional-implementation |
| NP-08 | Android lost 摘要短暂残留 | [打开](prompts/NP-08.md) | investigation-and-conditional-implementation |
| NP-09 | 已下载成果的单独 grant 撤权 | [打开](prompts/NP-09.md) | investigation-and-conditional-implementation |
| NP-10 | 同步与响应全局预算 | [打开](prompts/NP-10.md) | investigation-and-conditional-implementation |
| NP-11 | Harmony 前台弱网恢复 | [打开](prompts/NP-11.md) | investigation-and-conditional-implementation |
| NP-12 | 推送退订、重连和长稳平台矩阵 | [打开](prompts/NP-12.md) | investigation-and-conditional-implementation |
| NP-13 | Apple 本地图片读取与 normalize 主线程 | [打开](prompts/NP-13.md) | investigation-and-conditional-implementation |
