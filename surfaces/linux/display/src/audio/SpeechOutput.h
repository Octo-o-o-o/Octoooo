#pragma once
#include "audio/DoubaoResponse.h"
#include "audio/MusicPlayer.h"
#include "session/GatewaySession.h"
#include <QDateTime>
#include <QDebug>
#include <QHash>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QPointer>
#include <QTimer>
#include <QUrl>
#include <memory>

namespace anyvia::display {

class SpeechOutput : public QObject {
    enum class Mode { None, Direct, Gateway };
public:
    SpeechOutput(GatewaySession* session, MusicPlayer* music, QObject* parent)
        : QObject(parent), session_(session), music_(music), http_(this),
          key_(qgetenv("VOLCENGINE_SPEECH_API_KEY")) {
        const auto source = qgetenv("ANYVIA_SPEECH_SOURCE");
        const bool direct = source == "direct" || (source.isEmpty() && !key_.isEmpty());
        const bool gateway = source == "gateway" || (source.isEmpty() && key_.isEmpty());
        if (direct && gateway) mode_ = Mode::None;
        else if (source == "gateway" && !key_.isEmpty()) mode_ = Mode::None;
        else if (direct) mode_ = Mode::Direct;
        else mode_ = Mode::Gateway;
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
        if (mode_ == Mode::None || text.trimmed().isEmpty() || !music_->speech_allowed()) return;
        if (mode_ == Mode::Gateway) { speak_gateway(); return; }
        if (key_.isEmpty()) return;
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
            speak(QStringLiteral("有一项需要你处理"));
        }
    }
    void speak_gateway() {
        if (session_->device_token().isEmpty()) return;
        cancel();
        const QString root = session_->endpoint();
        QNetworkRequest request(QUrl(root + QStringLiteral("/v2/presentation/references")));
        request.setRawHeader("Authorization", QByteArray("Bearer ") + session_->device_token().toUtf8());
        request.setRawHeader("x-octo-device-id", session_->device_id().toUtf8());
        auto* current = http_.get(request);
        reply_ = current;
        connect(current, &QNetworkReply::finished, this, [this, current] {
            current->deleteLater();
            if (reply_ != current) return;
            reply_.clear();
            const auto doc = QJsonDocument::fromJson(current->readAll());
            const auto refs = doc.object().value(QStringLiteral("references")).toArray();
            QString ref;
            const auto turn = session_->turn_id();
            for (const auto& item : refs) {
                const auto origin = item.toObject().value(QStringLiteral("origin")).toObject();
                if (!turn.isEmpty() && origin.value(QStringLiteral("turn")).toString() == turn) {
                    ref = item.toObject().value(QStringLiteral("opaque_ref")).toString();
                    break;
                }
                if (ref.isEmpty() && origin.value(QStringLiteral("kind")).toString() == QLatin1String("attention")) {
                    ref = item.toObject().value(QStringLiteral("opaque_ref")).toString();
                }
            }
            if (!ref.isEmpty()) post_job(ref);
        });
    }
    void post_job(const QString& ref) {
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs")));
        request.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
        request.setRawHeader("Authorization", QByteArray("Bearer ") + session_->device_token().toUtf8());
        request.setRawHeader("x-octo-device-id", session_->device_id().toUtf8());
        const QJsonObject body{{QStringLiteral("opaque_ref"), ref}, {QStringLiteral("nonce"), ref},
                               {QStringLiteral("client_generation"), 1}, {QStringLiteral("intent"), QStringLiteral("auto")}};
        auto* current = http_.post(request, QJsonDocument(body).toJson(QJsonDocument::Compact));
        reply_ = current;
        connect(current, &QNetworkReply::finished, this, [this, current] {
            current->deleteLater();
            if (reply_ != current) return;
            reply_.clear();
            const auto job = QJsonDocument::fromJson(current->readAll()).object();
            const auto id = job.value(QStringLiteral("id")).toString();
            if (!id.isEmpty()) poll_job(id, 0);
        });
    }
    void poll_job(const QString& id, int attempt) {
        if (attempt > 8) return;
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs/") + id));
        request.setRawHeader("Authorization", QByteArray("Bearer ") + session_->device_token().toUtf8());
        request.setRawHeader("x-octo-device-id", session_->device_id().toUtf8());
        auto* current = http_.get(request);
        reply_ = current;
        connect(current, &QNetworkReply::finished, this, [this, current, id, attempt] {
            current->deleteLater();
            if (reply_ != current) return;
            reply_.clear();
            const auto state = QJsonDocument::fromJson(current->readAll()).object().value(QStringLiteral("state")).toString();
            if (state == QLatin1String("ready")) download_audio(id);
            else if (state == QLatin1String("queued") || state == QLatin1String("submitting")) {
                QTimer::singleShot(400, this, [this, id, attempt] { poll_job(id, attempt + 1); });
            }
        });
    }
    void download_audio(const QString& id) {
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/audio/") + id));
        request.setRawHeader("Authorization", QByteArray("Bearer ") + session_->device_token().toUtf8());
        request.setRawHeader("x-octo-device-id", session_->device_id().toUtf8());
        auto* current = http_.get(request);
        reply_ = current;
        connect(current, &QNetworkReply::finished, this, [this, current, id] {
            current->deleteLater();
            if (reply_ != current) return;
            reply_.clear();
            const auto wav = current->readAll();
            if (wav.isEmpty()) return;
            QNetworkRequest start(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs/") + id + QStringLiteral("/start")));
            start.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
            start.setRawHeader("Authorization", QByteArray("Bearer ") + session_->device_token().toUtf8());
            start.setRawHeader("x-octo-device-id", session_->device_id().toUtf8());
            auto* ack = http_.post(start, QByteArrayLiteral("{\"client_generation\":1}"));
            reply_ = ack;
            connect(ack, &QNetworkReply::finished, this, [this, ack, wav] {
                ack->deleteLater();
                if (reply_ != ack) return;
                reply_.clear();
                const auto body = QJsonDocument::fromJson(ack->readAll()).object();
                if (body.value(QStringLiteral("may_play")).toBool() && music_->speech_allowed()) music_->play_speech(wav);
            });
        });
    }
    GatewaySession* session_;
    MusicPlayer* music_;
    QNetworkAccessManager http_;
    QPointer<QNetworkReply> reply_;
    QByteArray key_;
    QString last_reply_;
    QHash<QString, bool> attention_;
    Mode mode_ = Mode::None;
};

} // namespace anyvia::display
