#pragma once

#include <string>

#include "ui/DisplaySkin.h"

class QPainter;

namespace anyvia::display {

// 待机页背景预设：照片轮播与动效主题互斥，共用同一个切换位。
// 动效为纯时间函数、无内部状态、无 GL/模糊，QPainter 软件光栅即可承担。
// 暮色风铃 / 夜灯列为插画场景主题，素材从 motion_assets_dir() 加载并缓存。
enum class StandbyMotion { Photos, None, Tide, Drift, Orbit, Chimes, Lanterns, Loop };

inline StandbyMotion motion_from_id(const std::string& id) {
    if (id == "photos") return StandbyMotion::Photos;
    if (id == "tide") return StandbyMotion::Tide;
    if (id == "drift") return StandbyMotion::Drift;
    if (id == "orbit") return StandbyMotion::Orbit;
    if (id == "chimes") return StandbyMotion::Chimes;
    if (id == "lanterns") return StandbyMotion::Lanterns;
    if (id == "loop") return StandbyMotion::Loop;
    return StandbyMotion::None;
}

inline const char* motion_id(StandbyMotion motion) {
    if (motion == StandbyMotion::Photos) return "photos";
    if (motion == StandbyMotion::Tide) return "tide";
    if (motion == StandbyMotion::Drift) return "drift";
    if (motion == StandbyMotion::Orbit) return "orbit";
    if (motion == StandbyMotion::Chimes) return "chimes";
    if (motion == StandbyMotion::Lanterns) return "lanterns";
    if (motion == StandbyMotion::Loop) return "loop";
    return "none";
}

inline const char* motion_title(StandbyMotion motion) {
    if (motion == StandbyMotion::Photos) return "照片轮播";
    if (motion == StandbyMotion::Tide) return "夜海潮汐";
    if (motion == StandbyMotion::Drift) return "晨雾流动";
    if (motion == StandbyMotion::Orbit) return "轨道仪";
    if (motion == StandbyMotion::Chimes) return "暮色风铃";
    if (motion == StandbyMotion::Lanterns) return "夜灯列";
    if (motion == StandbyMotion::Loop) return "环线球";
    return "关闭";
}

inline StandbyMotion cycle_motion(StandbyMotion motion) {
    if (motion == StandbyMotion::Photos) return StandbyMotion::Tide;
    if (motion == StandbyMotion::Tide) return StandbyMotion::Drift;
    if (motion == StandbyMotion::Drift) return StandbyMotion::Orbit;
    if (motion == StandbyMotion::Orbit) return StandbyMotion::Chimes;
    if (motion == StandbyMotion::Chimes) return StandbyMotion::Lanterns;
    if (motion == StandbyMotion::Lanterns) return StandbyMotion::Loop;
    if (motion == StandbyMotion::Loop) return StandbyMotion::None;
    return StandbyMotion::Photos;
}

// 是否为需要 33ms 刷新的动效预设（照片/关闭不刷新）。
inline bool motion_animated(StandbyMotion motion) {
    return motion == StandbyMotion::Tide || motion == StandbyMotion::Drift || motion == StandbyMotion::Orbit ||
           motion == StandbyMotion::Chimes || motion == StandbyMotion::Lanterns || motion == StandbyMotion::Loop;
}

// 插画场景主题：自带满幅背景画，文字需像照片模式一样反白。
inline bool motion_scene(StandbyMotion motion) {
    return motion == StandbyMotion::Chimes || motion == StandbyMotion::Lanterns;
}

}  // namespace anyvia::display

class QImage;

namespace anyvia::display {

// 设置页选择器的预设预览图：<motion_assets_dir>/previews/<id>.png，缓存常驻。
QImage motion_preview_image(StandbyMotion motion);

// 插画素材目录：默认 /var/lib/anyvia-display/motion，可用 ANYVIA_MOTION_DIR 覆盖。
std::string motion_assets_dir();

// t 为秒（含小数）；w/h 为逻辑分辨率。视觉参数见 artifacts/standby-motion-20261002/。
void draw_standby_motion(QPainter* p, int w, int h, StandbyMotion motion, double t, const DisplayPalette& pal);

}  // namespace anyvia::display
