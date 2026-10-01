# 公开许可候选与权利决定

状态：待 owner 批准，不构成授权。推荐项目自有源码采用 [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)。在明确历史贡献和第三方资产权利前，不新增根 LICENSE，也不将包统一标为 Apache-2.0。

最终制品盘点须覆盖：直接与传递 JS 依赖、外置 better-sqlite3/bindings/file-uri-to-path、官方 Node runtime、原生 App 资源、字体/图标/头像、vendored cJSON、ESP-IDF/BSP/LVGL、Qt、移动 SDK 及 Mosaico 来源（固件已归档 artifacts/mosaico-firmware/，若发行闭包含归档目录仍需盘点，不含则剔除）。每项记录来源、精确版本/哈希、许可原文、修改情况及再分发义务；未决项保持 UNKNOWN，不能被根许可证覆盖。

公开发行前还须核清将发布的 Git 历史和资产范围。发现私人材料时先保存仓外恢复证据，由 owner 决定处理；本次施工不授权重写历史。SBOM、NOTICE 和来源证明提供追溯信息，不替代权利核验。

确认后操作：将获批许可原文和适用范围加入根目录；逐包填写许可证；对第三方保留原 NOTICE/LICENSE；重新生成最终制品闭包、SBOM 和哈希；在干净 release HEAD 上运行发行门禁。未获批准时只交付 private 本地候选。

当前[资产清单](asset-rights-inventory.json)由 `scripts/inventory-assets.ts` 对明确列出的图像、音频、字体和二进制扩展全量枚举，并记录文件哈希及附近许可候选。所有权项保留 UNVERIFIED；附近 LICENSE 不能自动证明某项资产适用该许可。该清单不覆盖全部源码许可或历史 Git 对象，不能代替发行权利决定。
