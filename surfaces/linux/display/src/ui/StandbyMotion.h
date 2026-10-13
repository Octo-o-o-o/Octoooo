#pragma once

#include <string>

#include "ui/DisplaySkin.h"

class QPainter;

namespace anyvia::display {

// 待机页动效主题：只画背景层与细节动效，信息布局不变。
// 纯时间函数、无内部状态、无 GL/模糊，QPainter 软件光栅即可承担。
enum class StandbyMotion { None, Tide, Drift, Orbit };

inline StandbyMotion motion_from_id(const std::string& id) {
    if (id == "tide") return StandbyMotion::Tide;
    if (id == "drift") return StandbyMotion::Drift;
    if (id == "orbit") return StandbyMotion::Orbit;
    return StandbyMotion::None;
}

inline const char* motion_id(StandbyMotion motion) {
    if (motion == StandbyMotion::Tide) return "tide";
    if (motion == StandbyMotion::Drift) return "drift";
    if (motion == StandbyMotion::Orbit) return "orbit";
    return "none";
}

inline const char* motion_title(StandbyMotion motion) {
    if (motion == StandbyMotion::Tide) return "夜海潮汐";
    if (motion == StandbyMotion::Drift) return "晨雾流动";
    if (motion == StandbyMotion::Orbit) return "轨道仪";
    return "关闭";
}

inline StandbyMotion cycle_motion(StandbyMotion motion) {
    if (motion == StandbyMotion::None) return StandbyMotion::Tide;
    if (motion == StandbyMotion::Tide) return StandbyMotion::Drift;
    if (motion == StandbyMotion::Drift) return StandbyMotion::Orbit;
    return StandbyMotion::None;
}

// t 为秒（含小数）；w/h 为逻辑分辨率。视觉参数见 artifacts/standby-motion-20261002/。
void draw_standby_motion(QPainter* p, int w, int h, StandbyMotion motion, double t, const DisplayPalette& pal);

}  // namespace anyvia::display
