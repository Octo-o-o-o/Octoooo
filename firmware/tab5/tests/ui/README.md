# Tab5 实际 LVGL 显示帧回归

使用实际 `octo_ui.c`、助手页面、字体与 LVGL；仅桩化硬件、网络和设备状态读数。捕获 display flush 的完整显示帧，包含 `lv_layer_top()`，不能用仅含 active screen 的 snapshot 替代。

```sh
cmake -S firmware/tab5/tests/ui -B artifacts/tab5-ui-test \
  -DLVGL_SOURCE="$PWD/firmware/tab5/managed_components/lvgl__lvgl"
cmake --build artifacts/tab5-ui-test -j8
mkdir -p artifacts/tab5-ui-frames
artifacts/tab5-ui-test/tab5-capture artifacts/tab5-ui-frames
artifacts/tab5-ui-test/tab5-capture artifacts/tab5-ui-frames cold-start
```

LVGL 来源须与固件依赖锁一致。测试包括最大 96×96 头像前后状态区域像素不变、页面与皮肤矩阵、后台采样状态投影、导航及草稿明确发送；输出 PPM。头像遮挡反例在修复前会报告 `POSTER_STATUS_CHANGED_PIXELS=640` 并退出 2，修复后必须为 0。这里的电量和业务内容均为合成值，不证明真实电池校准、触摸、功耗或刷写验收。
