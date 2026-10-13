#include "audio/MusicPlayer.h"

#include "media/Library.h"
#include "sync/DisplayAmbient.h"

#include <QFileInfo>
#include <QRandomGenerator>
#include <QStandardPaths>

#include <algorithm>

namespace anyvia::display {

MusicPlayer::MusicPlayer(QString music_root, QObject* parent)
    : QObject(parent), music_root_(std::move(music_root)), folder_(QString::fromUtf8(kFilterAll)), volume_(kVolumeDefault) {
    persist_status();
}

void MusicPlayer::load(const QString& folder, int volume, bool shuffle, bool want_play) {
    folder_ = folder.isEmpty() ? QString::fromUtf8(kFilterAll) : folder;
    volume_ = clamp_volume(volume);
    shuffle_ = shuffle;
    want_play_ = want_play;
    rescan();
}

void MusicPlayer::rescan() {
    const auto home = QString::fromLocal8Bit(qgetenv("HOME"));
    auto music_roots = default_music_roots(home.toStdString());
    if (!music_root_.isEmpty()) music_roots.insert(music_roots.begin(), music_root_.toStdString());
    const auto lib = scan_media(default_photo_roots(home.toStdString()), music_roots);
    folders_.clear();
    tracks_.clear();
    for (const auto& name : lib.folders) folders_.push_back(QString::fromStdString(name));
    for (const auto& track : lib.tracks) {
        Track item;
        item.folder = QString::fromStdString(track.folder);
        item.path = QString::fromStdString(track.path);
        item.name = QString::fromStdString(track.name);
        tracks_.push_back(item);
    }
    if (!folder_.isEmpty() && folder_ != QLatin1String(kFilterAll) && !folders_.contains(folder_)) {
        folder_ = QString::fromUtf8(kFilterAll);
    }
    if (index_ >= visible().size()) index_ = 0;
    persist_status();
    if (want_play_ && !recording_) ensure_playing();
    emit changed();
}

void MusicPlayer::toggle() {
    want_play_ = !want_play_;
    if (!want_play_) stop_player();
    else ensure_playing();
    persist_status();
    emit changed();
}

void MusicPlayer::next_track() { advance(); }

void MusicPlayer::prev_folder() {
    if (folders_.isEmpty()) return;
    if (folder_ == QLatin1String(kFilterAll)) folder_ = folders_.last();
    else {
        const int at = folders_.indexOf(folder_);
        folder_ = at <= 0 ? QString::fromUtf8(kFilterAll) : folders_[at - 1];
    }
    index_ = 0;
    persist_status();
    if (want_play_ && !recording_) start_current();
    else emit changed();
}

void MusicPlayer::next_folder() {
    if (folders_.isEmpty()) return;
    if (folder_ == QLatin1String(kFilterAll)) folder_ = folders_.first();
    else {
        const int at = folders_.indexOf(folder_);
        folder_ = (at < 0 || at + 1 >= folders_.size()) ? QString::fromUtf8(kFilterAll) : folders_[at + 1];
    }
    index_ = 0;
    persist_status();
    if (want_play_ && !recording_) start_current();
    else emit changed();
}

void MusicPlayer::toggle_shuffle() {
    shuffle_ = !shuffle_;
    persist_status();
    emit changed();
}

void MusicPlayer::volume_up() {
    volume_ = clamp_volume(volume_ + kVolumeStep);
    persist_status();
    if (want_play_ && !recording_ && proc_ && proc_->state() != QProcess::NotRunning) start_current();
    else emit changed();
}

void MusicPlayer::volume_down() {
    volume_ = clamp_volume(volume_ - kVolumeStep);
    persist_status();
    if (want_play_ && !recording_ && proc_ && proc_->state() != QProcess::NotRunning) start_current();
    else emit changed();
}

void MusicPlayer::set_recording(bool recording) {
    if (recording_ == recording) return;
    recording_ = recording;
    if (recording_) stop_player();
    else if (want_play_ && !blanked_) ensure_playing();
    persist_status();
    emit changed();
}

void MusicPlayer::set_blanked(bool blanked) {
    if (blanked_ == blanked) return;
    blanked_ = blanked;
    if (blanked_) stop_player();
    else if (want_play_ && !recording_) ensure_playing();
    persist_status();
    emit changed();
}

void MusicPlayer::persist_status() {
    const auto queue = visible();
    const auto current = (!queue.isEmpty() && index_ >= 0 && index_ < queue.size()) ? queue[index_] : Track{};
    const bool playing = proc_ && proc_->state() != QProcess::NotRunning && !recording_;
    status_.available = !tracks_.isEmpty();
    status_.playing = playing;
    status_.paused = !want_play_;
    status_.filter_all = folder_ == QLatin1String(kFilterAll);
    status_.shuffle = shuffle_;
    status_.volume = volume_;
    status_.folder = status_.filter_all ? QString() : folder_;
    status_.track = current.name;
    if (tracks_.isEmpty()) status_.status = folders_.isEmpty() ? QStringLiteral("没有音乐文件夹") : QStringLiteral("文件夹为空");
    else if (recording_) status_.status = QStringLiteral("语音占用");
    else if (!want_play_) status_.status = QStringLiteral("已暂停");
    else if (playing) status_.status = status_.filter_all ? QStringLiteral("全部循环") : QStringLiteral("循环播放");
    else status_.status = QStringLiteral("准备播放");
}

void MusicPlayer::ensure_playing() {
    if (recording_ || blanked_ || !want_play_) return;
    if (visible().isEmpty()) {
        persist_status();
        emit changed();
        return;
    }
    if (proc_ && proc_->state() != QProcess::NotRunning) {
        persist_status();
        emit changed();
        return;
    }
    start_current();
}

void MusicPlayer::start_current() {
    stop_player();
    const auto queue = visible();
    if (queue.isEmpty()) {
        persist_status();
        emit changed();
        return;
    }
    if (index_ < 0 || index_ >= queue.size()) index_ = 0;
    const auto cmd = play_command(queue[index_].path);
    if (cmd.isEmpty()) {
        advance();
        return;
    }
    proc_ = new QProcess(this);
    QObject::connect(proc_, QOverload<int, QProcess::ExitStatus>::of(&QProcess::finished), this,
                     [this](int, QProcess::ExitStatus) {
                         proc_->deleteLater();
                         proc_ = nullptr;
                         if (want_play_ && !recording_) advance();
                         else {
                             persist_status();
                             emit changed();
                         }
                     });
    proc_->start(QStringLiteral("/bin/sh"), {QStringLiteral("-c"), cmd});
    persist_status();
    emit changed();
}

void MusicPlayer::stop_player() {
    if (!proc_) return;
    proc_->disconnect(this);
    proc_->kill();
    proc_->waitForFinished(400);
    proc_->deleteLater();
    proc_ = nullptr;
}

void MusicPlayer::advance() {
    const auto queue = visible();
    if (queue.isEmpty()) {
        stop_player();
        persist_status();
        emit changed();
        return;
    }
    if (shuffle_ && queue.size() > 1) {
        int next = index_;
        while (next == index_) next = static_cast<int>(QRandomGenerator::global()->bounded(queue.size()));
        index_ = next;
    } else {
        index_ = (index_ + 1) % queue.size();
    }
    if (want_play_ && !recording_) start_current();
    else {
        persist_status();
        emit changed();
    }
}

QVector<MusicPlayer::Track> MusicPlayer::visible() const {
    if (folder_ == QLatin1String(kFilterAll)) return tracks_;
    QVector<Track> out;
    for (const auto& track : tracks_) {
        if (track.folder == folder_) out.push_back(track);
    }
    return out;
}

QString MusicPlayer::play_command(const QString& path) const {
    if (!QFileInfo::exists(path)) return {};
    const qreal gain = std::max(0.0, std::min(1.0, volume_ / 100.0));
    const QString quoted = shell_quote(path);
    const QString ffmpeg = QStandardPaths::findExecutable(QStringLiteral("ffmpeg"));
    if (!ffmpeg.isEmpty()) {
        return QStringLiteral("%1 -hide_banner -loglevel error -i %2 -filter:a volume=%3 -f wav - | aplay -q -D plughw:0,0")
            .arg(shell_quote(ffmpeg), quoted)
            .arg(gain, 0, 'f', 2);
    }
    const QString mpg = QStandardPaths::findExecutable(QStringLiteral("mpg123"));
    if (path.endsWith(QLatin1String(".mp3"), Qt::CaseInsensitive) && !mpg.isEmpty()) {
        return QStringLiteral("%1 -q -f %2 %3").arg(shell_quote(mpg)).arg(static_cast<int>(gain * 32768)).arg(quoted);
    }
    if (path.endsWith(QLatin1String(".wav"), Qt::CaseInsensitive)) {
        return QStringLiteral("aplay -q -D plughw:0,0 %1").arg(quoted);
    }
    return {};
}

QString MusicPlayer::shell_quote(const QString& value) {
    QString out = value;
    out.replace(QLatin1Char('\''), QStringLiteral("'\\''"));
    return QLatin1Char('\'') + out + QLatin1Char('\'');
}

}  // namespace anyvia::display
