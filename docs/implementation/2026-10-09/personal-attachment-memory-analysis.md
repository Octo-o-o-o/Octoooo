# 附件上传内存异常：只读分析

2026-10-09，未改代码/未执行并行负载。实际报告 `artifacts/complete-upgrade-attachment-benchmark/2026-10-09T13-49-34-578Z/upload-2026-10-09T13-55-05-057Z.json`：10×1GiB完成，283724ms；RSS峰2375462912、external峰2204004462、heapUsed峰93313960。三项独立取max，不保证同一采样点，不能直接相减推导构成。客户端fetch与Gateway同进程；128MiB只是服务logical reservation，不是总内存通过证据。独立oracle报告RSS133369856/external48205733，仅说明相同生成器单独运行未出现2GiB峰，不排除它与HTTP/GC组合的影响。

已读当前Node22.23.2内置Undici的实际源码（只读取process.binding('natives')['internal/deps/undici/undici']）。ReadableStreamFrom按pull调用iterator.next，复制为Uint8Array；writeIterable遇writer.write/socket.write返回false等待drain。基准没有Request.clone/body.tee；不能将异常无证据归因于Undici必然缓存整个文件。需要实验分离，不应先换Node版本或关闭生产加密。

生产upload每次只请求一个iterator.next，复制进入1MiB工作buffer，flush后await setImmediate再继续；每chunk创建AEAD cipher output、concat、base64字符串、JSON字符串、UTF8 Buffer，writePrivateFileExclusive又Buffer.from复制frame，并同步write/fsync。文件manifest最多1024个短元数据条目，不持正文。此链存在明显allocation churn，未见累计正文数组，但未证明短期对象均已回收。外部Buffer/大字符串GC延迟、allocator保留和HTTP客户端/内核缓冲是不同假设，现有三个峰不能区分。

upload路径不调用readFrame、hashRegularFileNoFollow或下载wholefile consume；HTTP直接request.iterator进入服务，未走readJson收整包；request错误后的resume仅丢弃输入。基准producedBytesNotYetAcknowledged字段是从文件开始累计生成字节，不是实时待发队列大小，不能拿它当背压失败证据。samples只存每64MiB少量数字，state只存附件元数据。

下一窄诊断（须root安排窗口，不与完整压测并行）：
1. 同固定运行时/输入/2并发，server与client拆两个进程，连续采样各自rss/heapUsed/external/arrayBuffers和phase时间序列；server记录无正文的bytesAccepted/bytesPersisted/currentChunks、request.readableLength，client记录produced与socket可得writableLength。包含启动空载、2×64MiB、2×256MiB及完成后30秒空闲；大小递增用于诊断，不能代替10GiB验收。
2. 对照client fetch→有背压的最小discard HTTP server，和node:http client严格write(false) await drain→真实Gateway；单独真实service直供受控生成器→加密文件。各用相同输入和2并发，区分client/WebStreams、server加密/文件与网络耦合。不得用mock服务结果宣布生产内存通过。
3. 仅隔离诊断进程允许--expose-gc，在自然空闲后记录一次显式GC前后external/arrayBuffers/RSS；这帮助区分尚活跃对象/延迟回收/allocator，不能把强制GC作为生产修复或压低最终验收。必要用合成数据heap snapshot确认ArrayBuffer/外部字符串retainer；snapshot本身会加内存，另阶段执行。

随后才针对证实原因做窄优化，例如减少每chunk重复副本/格式膨胀、修客户端排队或对象持有；不得移除AEAD/身份验证/私有写/安全取消来降低数字。修复后固定10GiB完整流程重跑，独立记录服务器与客户端峰值及合计。当前不满足任何以128MiB宣称真实总内存有界的结论。
