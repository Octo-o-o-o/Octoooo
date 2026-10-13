#include "audio/MusicPlayer.h"

#include "audio/HitlChime.h"
#include "media/Library.h"
#include "sync/DisplayAmbient.h"

#include <QDir>
#include <QFile>
#include <QFileInfo>
#include <QProcessEnvironment>
#include <QRandomGenerator>
#include <QStandardPaths>
#include <QDateTime>
#include <QTimer>

#include <algorithm>
#include <cmath>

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
    if (proc_ && proc_->state() != QProcess::NotRunning) {
        want_play_ = false;
        stop_player();
    } else {
        want_play_ = true;
        direct_alsa_ = false;
        meter_pipe_ = true;
        ensure_playing();
    }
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
    if (want_play_ && !recording_ && !blanked_ && proc_ && proc_->state() != QProcess::NotRunning) {
        if (direct_alsa_) start_current();
        else apply_softvol();
    }
    emit changed();
}

void MusicPlayer::volume_down() {
    volume_ = clamp_volume(volume_ - kVolumeStep);
    persist_status();
    if (want_play_ && !recording_ && !blanked_ && proc_ && proc_->state() != QProcess::NotRunning) {
        if (direct_alsa_) start_current();
        else apply_softvol();
    }
    emit changed();
}

void MusicPlayer::ensure_asound() {
    const QString home = QStringLiteral("/var/lib/anyvia-display");
    QDir().mkpath(home);
    QFile file(home + QStringLiteral("/.asoundrc"));
    if (!file.open(QIODevice::WriteOnly | QIODevice::Truncate)) return;
    file.write(
        "pcm.anyvia {\n"
        "    type softvol\n"
        "    slave.pcm \"plughw:0,0\"\n"
        "    control { name \"Anyvia\"; card 0 }\n"
        "    min_dB -45.0\n"
        "    max_dB 0.0\n"
        "    resolution 101\n"
        "}\n");
}

void MusicPlayer::apply_softvol() {
    auto* mix = new QProcess(this);
    QObject::connect(mix, QOverload<int, QProcess::ExitStatus>::of(&QProcess::finished), mix, &QProcess::deleteLater);
    mix->start(QStringLiteral("amixer"),
               {QStringLiteral("-c"), QStringLiteral("0"), QStringLiteral("sset"), QStringLiteral("Anyvia"),
                QString::number(volume_)});
}

void MusicPlayer::set_recording(bool recording) {
    if (recording_ == recording) return;
    recording_ = recording;
    if (recording_) {
        emit speech_blocked();
        alert_token_ += 1;
        stop_chime();
        stop_player();
    } else if (want_play_ && !blanked_) ensure_playing();
    persist_status();
    emit changed();
}

void MusicPlayer::set_blanked(bool blanked) {
    if (blanked_ == blanked) return;
    blanked_ = blanked;
    if (blanked_) {
        emit speech_blocked();
        stop_chime();
        stop_player();
    }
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
    if (recording_ || blanked_ || !want_play_ || chime_) return;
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

void MusicPlayer::play_alert(const QString& id) {
    const auto pcm = synth_hitl_wav(id.toStdString());
    if (pcm.empty() || recording_) return;
    stop_chime();
    const bool busy = proc_ && proc_->state() != QProcess::NotRunning;
    if (busy) stop_player();
    const int token = ++alert_token_;
    const QByteArray wav(reinterpret_cast<const char*>(pcm.data()), static_cast<int>(pcm.size()));
    QTimer::singleShot(busy ? 140 : 0, this, [this, token, wav] {
        if (token != alert_token_ || recording_) return;
        start_chime(wav);
    });
}

void MusicPlayer::play_speech(const QByteArray& wav) {
    if (!speech_allowed() || wav.isEmpty()) return;
    stop_chime();
    const bool busy = proc_ && proc_->state() != QProcess::NotRunning;
    if (busy) stop_player();
    const int token = ++alert_token_;
    QTimer::singleShot(busy ? 140 : 0, this, [this, token, wav] {
        if (token != alert_token_ || !speech_allowed()) return;
        start_chime(wav, true);
    });
}

qint64 MusicPlayer::speech_position_ms() const {
    return speech_playing_ ? speech_clock_.elapsed() : -1;
}

void MusicPlayer::stop_speech() {
    ++alert_token_;
    speech_playing_ = false;
    stop_chime();
    if (want_play_ && !recording_ && !blanked_) ensure_playing();
}

void MusicPlayer::start_chime(const QByteArray& wav, bool speech) {
    QString ffmpeg = QStandardPaths::findExecutable(QStringLiteral("ffmpeg"));
    if (ffmpeg.isEmpty()) ffmpeg = QStringLiteral("/usr/bin/ffmpeg");
    if (!QFileInfo::exists(ffmpeg) || wav.isEmpty()) {
        if (want_play_ && !recording_ && !blanked_) ensure_playing();
        return;
    }
    if (speech) {
        speech_playing_ = true;
        speech_clock_.start();
        ensure_asound();
        QFile config(QStringLiteral("/var/lib/anyvia-display/speech-asound.conf"));
        if (!config.open(QIODevice::WriteOnly | QIODevice::Truncate)) return;
        config.write("</usr/share/alsa/alsa.conf>\n</var/lib/anyvia-display/.asoundrc>\n");
    }
    chime_ = new QProcess(this);
    if (speech) {
        auto env = QProcessEnvironment::systemEnvironment();
        env.remove(QStringLiteral("VOLCENGINE_SPEECH_API_KEY"));
        env.insert(QStringLiteral("ALSA_CONFIG_PATH"), QStringLiteral("/var/lib/anyvia-display/speech-asound.conf"));
        chime_->setProcessEnvironment(env);
    }
    auto* current = chime_;
    QObject::connect(current, QOverload<int, QProcess::ExitStatus>::of(&QProcess::finished), this,
                     [this, current, speech](int code, QProcess::ExitStatus exit) {
                         if (chime_ != current) return;
                         if (speech) {
                             speech_playing_ = false;
                             emit speech_finished(code == 0 && exit == QProcess::NormalExit);
                             qInfo("Speech playback finished; exit=%d status=%d", code, int(exit));
                         }
                         if (speech && code != 0) qWarning("Speech playback error: %s", current->readAllStandardError().left(512).constData());
                         current->deleteLater();
                         chime_ = nullptr;
                         if (want_play_ && !recording_ && !blanked_) ensure_playing();
                     });
    const double db = speech ? 0 : (std::max(volume_, 55) - 100) * 0.45;
    current->start(ffmpeg, {QStringLiteral("-hide_banner"), QStringLiteral("-loglevel"), QStringLiteral("error"),
                            QStringLiteral("-f"), QStringLiteral("wav"), QStringLiteral("-i"), QStringLiteral("pipe:0"),
                            QStringLiteral("-filter:a"), QStringLiteral("volume=%1dB").arg(db, 0, 'f', 1),
                            QStringLiteral("-f"), QStringLiteral("alsa"),
                            speech ? QStringLiteral("anyvia") : QStringLiteral("plughw:0,0")});
    if (!current->waitForStarted(400)) {
        stop_chime();
        if (speech) emit speech_finished(false);
        if (want_play_ && !recording_ && !blanked_) ensure_playing();
        return;
    }
    if (speech) {
        QTimer::singleShot(120, this, [this] { apply_softvol(); });
        qInfo("Speech playback started");
    }
    current->write(wav);
    current->closeWriteChannel();
}

void MusicPlayer::stop_chime() {
    if (!chime_) return;
    chime_->disconnect(this);
    chime_->kill();
    chime_->waitForFinished(40);
    chime_->deleteLater();
    chime_ = nullptr;
}

void MusicPlayer::start_current() {
    alert_token_ += 1;
    stop_chime();
    stop_player();
    const auto queue = visible();
    if (queue.isEmpty()) {
        persist_status();
        emit changed();
        return;
    }
    if (index_ < 0 || index_ >= queue.size()) index_ = 0;
    QString ffmpeg = QStandardPaths::findExecutable(QStringLiteral("ffmpeg"));
    if (ffmpeg.isEmpty()) ffmpeg = QStringLiteral("/usr/bin/ffmpeg");
    if (!QFileInfo::exists(ffmpeg) || !QFileInfo::exists(queue[index_].path)) {
        advance();
        return;
    }
    ensure_asound();
    proc_ = new QProcess(this);
    auto env = QProcessEnvironment::systemEnvironment();
    env.insert(QStringLiteral("HOME"), QStringLiteral("/var/lib/anyvia-display"));
    env.remove(QStringLiteral("ALSA_CONFIG_PATH"));
    proc_->setProcessEnvironment(env);
    const qint64 started = QDateTime::currentMSecsSinceEpoch();
    auto* current = proc_;
    const bool used_meter = meter_pipe_;
    QObject::connect(current, &QProcess::readyReadStandardOutput, this, [this, current] {
        if (proc_ != current) return;
        ingest_meter(current->readAllStandardOutput());
    });
    QObject::connect(current, QOverload<int, QProcess::ExitStatus>::of(&QProcess::finished), this,
                     [this, current, started, used_meter](int code, QProcess::ExitStatus) {
                         if (proc_ != current) return;
                         current->deleteLater();
                         proc_ = nullptr;
                         const bool brief = QDateTime::currentMSecsSinceEpoch() - started < 1500;
                         if (code != 0 || brief) {
                             if (used_meter) {
                                 meter_pipe_ = false;
                                 if (want_play_ && !recording_ && !blanked_) start_current();
                                 return;
                             }
                             if (!direct_alsa_) {
                                 direct_alsa_ = true;
                                 if (want_play_ && !recording_ && !blanked_) start_current();
                                 return;
                             }
                         }
                         if (brief) {
                             persist_status();
                             emit changed();
                             return;
                         }
                         if (want_play_ && !recording_ && !blanked_) advance();
                         else {
                             persist_status();
                             emit changed();
                         }
                     });
    const double db = (volume_ - 100) * 0.45;
    const QString volume = QStringLiteral("volume=%1dB").arg(db, 0, 'f', 1);
    const QString device = direct_alsa_ ? QStringLiteral("plughw:0,0") : QStringLiteral("anyvia");
    QStringList args{QStringLiteral("-hide_banner"), QStringLiteral("-loglevel"), QStringLiteral("error"),
                     QStringLiteral("-i"), queue[index_].path};
    if (meter_pipe_) {
        const QString graph = QStringLiteral("[0:a]asplit=2[play][viz];[play]%1[out];"
                                             "[viz]aresample=8000,aformat=sample_fmts=s16:channel_layouts=mono[v]")
                                  .arg(volume);
        args << QStringLiteral("-filter_complex") << graph << QStringLiteral("-map") << QStringLiteral("[out]")
             << QStringLiteral("-f") << QStringLiteral("alsa") << device << QStringLiteral("-map")
             << QStringLiteral("[v]") << QStringLiteral("-f") << QStringLiteral("s16le") << QStringLiteral("pipe:1");
    } else {
        args << QStringLiteral("-filter:a") << volume << QStringLiteral("-f") << QStringLiteral("alsa") << device;
    }
    meter_pcm_.clear();
    proc_->start(ffmpeg, args);
    if (!direct_alsa_) {
        QTimer::singleShot(120, this, [this] { apply_softvol(); });
        QTimer::singleShot(400, this, [this] {
            if (proc_ && proc_->state() != QProcess::NotRunning) apply_softvol();
        });
    }
    persist_status();
    emit changed();
}

float MusicPlayer::meter_level(int band) const {
    if (band < 0 || band >= 5) return 0;
    return meter_[band];
}

void MusicPlayer::ingest_meter(const QByteArray& chunk) {
    if (chunk.isEmpty()) return;
    meter_pcm_.append(chunk);
    constexpr int count = 512;
    constexpr float rate = 8000;
    constexpr float freq[5] = {90, 220, 540, 1400, 3200};
    while (meter_pcm_.size() >= count * 2) {
        const auto* samples = reinterpret_cast<const qint16*>(meter_pcm_.constData());
        float raw[5];
        float loud = 0;
        for (int band = 0; band < 5; ++band) {
            const float coeff = 2 * std::cos(2 * 3.14159265f * freq[band] / rate);
            float q0 = 0;
            float q1 = 0;
            float q2 = 0;
            for (int i = 0; i < count; ++i) {
                q0 = coeff * q1 - q2 + samples[i] / 32768.f;
                q2 = q1;
                q1 = q0;
            }
            raw[band] = std::sqrt(std::max(0.f, q1 * q1 + q2 * q2 - coeff * q1 * q2)) / count;
            loud = std::max(loud, raw[band]);
        }
        meter_pcm_.remove(0, count * 2);
        meter_peak_ = std::max(loud, meter_peak_ * 0.992f);
        const float scale = std::max(0.012f, meter_peak_);
        for (int band = 0; band < 5; ++band) {
            const float target = std::pow(std::min(1.f, raw[band] / scale), 0.7f);
            const float glide = target > meter_[band] ? 0.62f : 0.16f + band * 0.035f;
            meter_[band] += (target - meter_[band]) * glide;
        }
    }
    if (meter_pcm_.size() > 24000) meter_pcm_.remove(0, meter_pcm_.size() - 8000);
}

void MusicPlayer::stop_player() {
    if (!proc_) return;
    proc_->disconnect(this);
    proc_->kill();
    proc_->waitForFinished(80);
    proc_->deleteLater();
    proc_ = nullptr;
    meter_pcm_.clear();
    meter_peak_ = 0.02f;
    for (float& level : meter_) level = 0;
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
    const double db = (volume_ - 100) * 0.4;
    const QString quoted = shell_quote(path);
    QString ffmpeg = QStandardPaths::findExecutable(QStringLiteral("ffmpeg"));
    if (ffmpeg.isEmpty() && QFileInfo::exists(QStringLiteral("/usr/bin/ffmpeg"))) {
        ffmpeg = QStringLiteral("/usr/bin/ffmpeg");
    }
    if (!ffmpeg.isEmpty()) {
        return QStringLiteral("%1 -hide_banner -loglevel error -i %2 -filter:a volume=%3dB -f wav - | aplay -q -D plughw:0,0")
            .arg(shell_quote(ffmpeg), quoted)
            .arg(db, 0, 'f', 1);
    }
    const QString mpg = QStandardPaths::findExecutable(QStringLiteral("mpg123"));
    if (path.endsWith(QLatin1String(".mp3"), Qt::CaseInsensitive) && !mpg.isEmpty()) {
        const int scale = static_cast<int>(std::max(0, std::min(100, volume_)) / 100.0 * 32768);
        return QStringLiteral("%1 -q -f %2 %3").arg(shell_quote(mpg)).arg(scale).arg(quoted);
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
