#include "media/Library.h"

#include "sync/DisplayAmbient.h"

#include <algorithm>

namespace anyvia::display {
namespace {

std::vector<std::filesystem::path> existing_files(const std::filesystem::path& dir, bool (*ok)(const std::string&)) {
    std::vector<std::filesystem::path> out;
    std::error_code err;
    if (!std::filesystem::is_directory(dir, err)) return out;
    for (const auto& entry : std::filesystem::directory_iterator(dir, err)) {
        if (err) break;
        if (!entry.is_regular_file(err) || err) continue;
        if (entry.file_size(err) == 0 || err) continue;
        const auto name = entry.path().filename().string();
        if (!ok(name)) continue;
        out.push_back(entry.path());
    }
    std::sort(out.begin(), out.end(), [](const auto& a, const auto& b) {
        return a.filename().string() < b.filename().string();
    });
    return out;
}

}  // namespace

std::vector<std::filesystem::path> default_photo_roots(const std::filesystem::path& home) {
    return {
        home / "octoooo" / "photos",
        std::filesystem::path("/var/lib/anyvia-display/octoooo/photos"),
        std::filesystem::path("/var/lib/anyvia-display/photos"),
    };
}

std::vector<std::filesystem::path> default_music_roots(const std::filesystem::path& home) {
    return {
        home / "octoooo" / "music",
        std::filesystem::path("/var/lib/anyvia-display/octoooo/music"),
        std::filesystem::path("/var/lib/anyvia-display/music"),
    };
}

MediaLibrary scan_media(const std::vector<std::filesystem::path>& photo_roots,
                        const std::vector<std::filesystem::path>& music_roots) {
    MediaLibrary lib;
    for (const auto& root : photo_roots) {
        const auto files = existing_files(root, is_photo_name);
        if (files.empty()) continue;
        for (const auto& file : files) {
            if (static_cast<int>(lib.photos.size()) >= kPhotoMax) break;
            PhotoFile photo;
            photo.path = file.string();
            photo.name = file.filename().string();
            lib.photos.push_back(photo);
        }
        if (!lib.photos.empty()) break;
    }
    for (const auto& root : music_roots) {
        std::error_code err;
        if (!std::filesystem::is_directory(root, err)) continue;
        std::vector<std::filesystem::path> dirs;
        for (const auto& entry : std::filesystem::directory_iterator(root, err)) {
            if (err) break;
            if (!entry.is_directory(err) || err) continue;
            if (!is_library_name(entry.path().filename().string())) continue;
            dirs.push_back(entry.path());
        }
        std::sort(dirs.begin(), dirs.end(), [](const auto& a, const auto& b) {
            return a.filename().string() < b.filename().string();
        });
        for (const auto& dir : dirs) {
            const auto files = existing_files(dir, is_track_name);
            if (files.empty()) continue;
            lib.folders.push_back(dir.filename().string());
            int taken = 0;
            for (const auto& file : files) {
                if (taken >= 32) break;
                TrackFile track;
                track.folder = dir.filename().string();
                track.path = file.string();
                track.name = file.filename().string();
                lib.tracks.push_back(track);
                taken += 1;
            }
        }
        if (!lib.tracks.empty()) break;
    }
    return lib;
}

}  // namespace anyvia::display
