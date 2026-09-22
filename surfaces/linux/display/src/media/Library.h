#pragma once

#include <filesystem>
#include <string>
#include <vector>

namespace anyvia::display {

struct PhotoFile {
    std::string path;
    std::string name;
};

struct TrackFile {
    std::string folder;
    std::string path;
    std::string name;
};

struct MediaLibrary {
    std::vector<PhotoFile> photos;
    std::vector<std::string> folders;
    std::vector<TrackFile> tracks;
};

std::vector<std::filesystem::path> default_photo_roots(const std::filesystem::path& home);
std::vector<std::filesystem::path> default_music_roots(const std::filesystem::path& home);
MediaLibrary scan_media(const std::vector<std::filesystem::path>& photo_roots,
                        const std::vector<std::filesystem::path>& music_roots);

}  // namespace anyvia::display
