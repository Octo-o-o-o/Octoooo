#pragma once

#include <string>
#include <vector>

namespace anyvia::display {

inline constexpr int kIdleDefault = 60;
inline constexpr int kPhotoIntervalMs = 20000;
inline constexpr int kPhotoMax = 50;
inline constexpr int kVolumeDefault = 36;
inline constexpr int kVolumeStep = 5;
inline constexpr int kVolumeMax = 100;
inline constexpr const char* kFilterAll = "*";
inline constexpr const char* kWeatherLat = "31.23";
inline constexpr const char* kWeatherLon = "121.47";

inline constexpr int kIdleOptions[] = {30, 60, 90, 0};

std::string idle_label(int sec);
int cycle_idle(int sec);
int clamp_volume(int value);

bool is_library_name(const std::string& name);
bool is_photo_name(const std::string& name);
bool is_track_name(const std::string& name);
std::string track_title(const std::string& name);
std::string weather_word(int code);
std::string weather_text(int code, double temp);
std::string join_meta(const std::vector<std::string>& parts);

}  // namespace anyvia::display
