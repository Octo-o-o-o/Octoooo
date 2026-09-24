#pragma once

#include <QByteArray>
#include <QElapsedTimer>
#include <QObject>
#include <QProcess>
#include <QString>
#include <QVector>

namespace anyvia::display {

struct MusicStatus {
    bool available = false;
    bool playing = false;
    bool paused = true;
    bool filter_all = true;
    bool shuffle = false;
    int volume = 36;
    QString folder;
    QString track;
    QString status;
};

class MusicPlayer : public QObject {
    Q_OBJECT
public:
    MusicPlayer(QString music_root, QObject* parent = nullptr);
    void load(const QString& folder, int volume, bool shuffle, bool want_play);
    void rescan();
    void toggle();
    void next_track();
    void prev_folder();
    void next_folder();
    void toggle_shuffle();
    void volume_up();
    void volume_down();
    void apply_softvol();
    void set_recording(bool recording);
    void set_blanked(bool blanked);
    void play_alert(const QString& id);
    void play_speech(const QByteArray& wav);
    qint64 speech_position_ms() const;
    void stop_speech();
    bool speech_allowed() const { return !recording_ && !blanked_; }
    MusicStatus status() const { return status_; }
    int volume() const { return volume_; }
    QString folder() const { return folder_; }
    bool shuffle() const { return shuffle_; }
    bool want_play() const { return want_play_; }
    float meter_level(int band) const;

signals:
    void changed();
    void speech_blocked();
    void speech_finished(bool completed);

private:
    struct Track {
        QString folder;
        QString path;
        QString name;
    };

    void persist_status();
    void ensure_playing();
    void ensure_asound();
    void start_current();
    void stop_player();
    void stop_chime();
    void start_chime(const QByteArray& wav, bool speech = false);
    void ingest_meter(const QByteArray& chunk);
    void advance();
    QVector<Track> visible() const;
    QString play_command(const QString& path) const;
    static QString shell_quote(const QString& value);

    QString music_root_;
    QProcess* proc_ = nullptr;
    QProcess* chime_ = nullptr;
    QElapsedTimer speech_clock_;
    bool speech_playing_ = false;
    int alert_token_ = 0;
    bool meter_pipe_ = true;
    QByteArray meter_pcm_;
    float meter_[5] = {};
    float meter_peak_ = 0.02f;
    QVector<Track> tracks_;
    QStringList folders_;
    QString folder_;
    int index_ = 0;
    int volume_ = 36;
    bool shuffle_ = false;
    bool want_play_ = false;
    bool recording_ = false;
    bool blanked_ = false;
    bool direct_alsa_ = false;
    MusicStatus status_;
};

}  // namespace anyvia::display
