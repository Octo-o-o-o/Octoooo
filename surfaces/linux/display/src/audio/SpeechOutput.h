#pragma once
#include "audio/DoubaoResponse.h"
#include "audio/MusicPlayer.h"
#include "session/GatewaySession.h"
#include <QDateTime>
#include <QDebug>
#include <QHash>
#include <QNetworkReply>
#include <QPointer>
#include <QTimer>
#include <memory>

namespace anyvia::display {

class SpeechOutput : public QObject {
public:
    SpeechOutput(GatewaySession* session, MusicPlayer* music, QObject* parent)
        : QObject(parent), session_(session), music_(music), http_(this),
          key_(qgetenv("VOLCENGINE_SPEECH_API_KEY")) {
        connect(session, &GatewaySession::speech_requested, this,
                [this](const QString& text, const QString& id) {
                    if (id == last_reply_) return;
                    last_reply_ = id;
                    speak(text);
                });
        connect(session, &GatewaySession::speech_cancelled, this, [this] { cancel(); });
        connect(music, &MusicPlayer::speech_blocked, this, [this] { cancel(); });
        connect(session, &GatewaySession::changed, this, [this] { announce_attention(); });
    }
    ~SpeechOutput() override {
        if (reply_) { reply_->disconnect(this); reply_->abort(); }
    }
    void cancel() {
        if (reply_) {
            auto* old = reply_.data();
            reply_.clear();
            old->disconnect(this);
            old->abort();
            old->deleteLater();
        }
        music_->stop_speech();
    }
    void speak(const QString& text) {
        if (key_.isEmpty() || text.trimmed().isEmpty() || !music_->speech_allowed()) return;
        cancel();
        QNetworkRequest request(QUrl(QStringLiteral("https://openspeech.bytedance.com/api/v3/tts/unidirectional")));
        request.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
        request.setRawHeader("X-Api-Key", key_);
        request.setRawHeader("X-Api-Resource-Id", "seed-tts-2.0");
        const QJsonObject body{
            {QStringLiteral("user"), QJsonObject{{QStringLiteral("uid"), QStringLiteral("gm800-display")}}},
            {QStringLiteral("req_params"), QJsonObject{
                {QStringLiteral("text"), text.trimmed().left(300)},
                {QStringLiteral("speaker"), QStringLiteral("zh_female_vv_uranus_bigtts")},
                {QStringLiteral("audio_params"), QJsonObject{
                    {QStringLiteral("format"), QStringLiteral("pcm")},
                    {QStringLiteral("sample_rate"), 24000}}}}}};
        auto* current = http_.post(request, QJsonDocument(body).toJson(QJsonDocument::Compact));
        reply_ = current;
        current->setReadBufferSize(256 * 1024);
        const auto decoder = std::make_shared<DoubaoResponse>();
        connect(current, &QNetworkReply::readyRead, this, [this, current, decoder] {
            if (reply_ != current) return;
            if (!decoder->append(current->readAll())) current->abort();
        });
        QTimer::singleShot(20000, current, [current] { if (!current->isFinished()) current->abort(); });
        connect(current, &QNetworkReply::finished, this, [this, current, decoder] {
            current->deleteLater();
            if (reply_ != current) return;
            reply_.clear();
            const int status = current->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
            decoder->append(current->readAll());
            const auto wav = decoder->finish();
            if (current->error() != QNetworkReply::NoError || status != 200 || wav.isEmpty()) {
                qWarning() << "Doubao TTS failed; HTTP" << status << "network" << int(current->error());
                return;
            }
            if (music_->speech_allowed()) {
                qInfo() << "Doubao TTS ready; PCM bytes" << wav.size() - 44;
                music_->play_speech(wav);
            }
        });
    }
private:
    void announce_attention() {
        ActivityRow newest;
        for (const auto& row : session_->sources()) {
            if (!row.parent_native_id.isEmpty()) continue;
            const auto stamp = QDateTime::fromString(row.observed_at, Qt::ISODateWithMs);
            const auto age = stamp.msecsTo(QDateTime::currentDateTimeUtc());
            const bool attention = row.status == QLatin1String("needs_attention") &&
                row.availability == QLatin1String("healthy") && stamp.isValid() &&
                age >= -60000 && age <= 30 * 60 * 1000;
            const bool prior = attention_.value(row.id, false);
            attention_[row.id] = attention;
            if (!attention || prior) continue;
            if (newest.id.isEmpty() || row.observed_at > newest.observed_at) newest = row;
        }
        if (!newest.id.isEmpty() && session_->voice_ui() == VoiceUi::Idle && !reply_) {
            speak(QStringLiteral("有任务需要你处理。%1。请查看屏幕上的问题，再选择或语音回复。")
                      .arg(newest.title.left(100)));
        }
    }
    GatewaySession* session_;
    MusicPlayer* music_;
    QNetworkAccessManager http_;
    QPointer<QNetworkReply> reply_;
    QByteArray key_;
    QString last_reply_;
    QHash<QString, bool> attention_;
};

} // namespace anyvia::display
