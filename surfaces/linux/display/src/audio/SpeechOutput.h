#pragma once
#include "audio/DoubaoResponse.h"
#include "audio/SpeechMode.h"
#include <algorithm>
#include "audio/MusicPlayer.h"
#include "session/GatewaySession.h"
#include <QDateTime>
#include <QDebug>
#include <QHash>
#include <QImage>
#include <QVector>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkRequest>
#include <QPointer>
#include <QSet>
#include <QRegularExpression>
#include <QTimer>
#include <QUrl>
#include <QUuid>
#include <memory>

namespace anyvia::display {

class SpeechOutput : public QObject {
    friend class SpeechOutputTest;
    enum class Mode { None, Direct, Gateway };
public:
    SpeechOutput(GatewaySession* session, MusicPlayer* music, QObject* parent)
        : QObject(parent), session_(session), music_(music), http_(this),
          key_(qgetenv("VOLCENGINE_SPEECH_API_KEY")) {
        const auto source = qgetenv("ANYVIA_SPEECH_SOURCE");
        const auto selected = select_speech_mode(source.constData(), !key_.isEmpty());
        mode_ = selected == SpeechSourceMode::Direct ? Mode::Direct : selected == SpeechSourceMode::Gateway ? Mode::Gateway : Mode::None;
        connect(session, &GatewaySession::speech_requested, this,
                [this](const QString& text, const QString& id) {
                    if (ui_muted_ || id == last_reply_) return;
                    last_reply_ = id;
                    id_suffix_ = id;
                    speak(text);
                });
        connect(session, &GatewaySession::speech_cancelled, this, [this] { pending_hitl_.clear(); cancel(); });
        connect(music, &MusicPlayer::speech_finished, this, [this](bool done) { finish_job(done); cancel(); });
        connect(music, &MusicPlayer::speech_blocked, this, [this] { pending_hitl_.clear(); cancel(); });
        connect(session, &GatewaySession::changed, this, [this] {
            if (!session_->is_authenticated()) { ++link_epoch_; hitl_baselined_ = false; pending_hitl_.clear(); seen_jobs_.clear(); clear_avatar(); cancel(); return; }
            if (!manual_result_id_.isEmpty() && !live(epoch_)) cancel();
            if (!ui_muted_ && mode_ == Mode::Direct) announce_attention();
        });
        connect(session, &GatewaySession::speech_assigned, this, [this](const QJsonObject& cue) {
            if (ui_muted_ || mode_ != Mode::Gateway || cue.value("intent").toString() != QLatin1String("hitl") || !session_->is_authenticated()) return;
            const auto id = cue.value("job_id").toString();
            if (!QRegularExpression(QStringLiteral("^[0-9a-f]{32}$")).match(id).hasMatch() || seen_jobs_.contains(id) || pending_hitl_.size() >= 64) return;
            for (const auto& pending : pending_hitl_) if (pending.value("job_id").toString() == id) return;
            pending_hitl_.append(cue);
        });
        auto* hitl_poll = new QTimer(this);
        connect(hitl_poll, &QTimer::timeout, this, [this] {
            if (ui_muted_ || !hitl_baselined_ || !active_job_.isEmpty() || reply_ || !music_->speech_allowed() || !session_->is_authenticated() || pending_hitl_.isEmpty()) return;
            const auto cue = pending_hitl_.takeFirst(); const auto id = cue.value("job_id").toString();
            if (seen_jobs_.contains(id) || cue.value("generation").toInt(-1) != device_generation_) return;
            seen_jobs_.insert(id);
            if (seen_jobs_.size() > 128) { pending_hitl_.clear(); hitl_baselined_ = false; discover_jobs(); return; }
            poll_job(id, cue.value("client_generation").toInt(), epoch_, 0);
        });
        hitl_poll->start(100);
        auto* avatar_refresh = new QTimer(this);
        connect(avatar_refresh, &QTimer::timeout, this, [this] {
            if (session_->is_authenticated()) refresh_avatar();
        });
        avatar_refresh->start(10000);
        connect(session, &GatewaySession::authenticated, this, [this] {
            ++link_epoch_; pending_hitl_.clear(); seen_jobs_.clear(); hitl_baselined_ = false;
            if (mode_ == Mode::Gateway) discover_jobs();
            refresh_avatar();
        });
    }
    ~SpeechOutput() override {
        if (reply_) { reply_->disconnect(this); reply_->abort(); }
    }
    // A local privacy boundary may only remove playback permission, never grant it.
    void set_ui_muted(bool muted) {
        if (ui_muted_ == muted) { if (muted) cancel(); return; }
        ui_muted_ = muted;
        ++link_epoch_;
        hitl_baselined_ = false;
        pending_hitl_.clear(); seen_jobs_.clear(); pending_sources_.clear();
        clear_avatar(); cancel();
        if (!muted && session_->is_authenticated()) {
            if (mode_ == Mode::Gateway) discover_jobs();
            refresh_avatar();
        }
    }
    void cancel() {
        finish_job(false);
        manual_result_id_.clear(); manual_result_revision_ = 0;
        epoch_ += 1;
        if (reply_) {
            auto* old = reply_.data();
            reply_.clear();
            old->disconnect(this);
            old->abort();
            old->deleteLater();
        }
        music_->stop_speech();
    }
    bool listening() const { return !manual_result_id_.isEmpty() && (reply_ || !active_job_.isEmpty()); }
    bool speaking() const { return music_->speech_position_ms() >= 0 || reply_ != nullptr || !active_job_.isEmpty(); }
    QString listen_notice() const { return listen_notice_; }
    void listen_to_result() {
        cancel();
        listen_notice_ = QStringLiteral("尚无可收听的授权结果");
        if (mode_ != Mode::Gateway || !session_->is_authenticated() || !music_->speech_allowed() || session_->project_result_id().isEmpty()) return;
        manual_result_id_ = session_->project_result_id();
        manual_result_revision_ = session_->project_result_revision();
        listen_notice_ = QStringLiteral("正在核对当前版本的收听权限");
        const int epoch = epoch_;
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/references"))); auth(&request);
        auto* current = http_.get(request); reply_ = current; bound_avatar_reply(current, 256 * 1024);
        connect(current, &QNetworkReply::finished, this, [this, current, epoch] {
            current->deleteLater();
            if (!live(epoch) || reply_ != current) return;
            reply_.clear();
            if (current->error() != QNetworkReply::NoError) { listen_notice_ = QStringLiteral("收听权限未取得，请稍后重试"); cancel(); return; }
            const auto refs = QJsonDocument::fromJson(current->readAll()).object().value(QStringLiteral("references")).toArray();
            for (const auto& value : refs) {
                const auto ref = value.toObject(); const auto origin = ref.value(QStringLiteral("origin")).toObject();
                const auto opaque = ref.value(QStringLiteral("opaque_ref")).toString();
                if (origin.value(QStringLiteral("kind")).toString() == QLatin1String("agent_result") &&
                    origin.value(QStringLiteral("message_id")).toString() == manual_result_id_ &&
                    origin.value(QStringLiteral("result_revision")).toInt() == manual_result_revision_ &&
                    ref.value(QStringLiteral("expires_at")).toDouble() > QDateTime::currentMSecsSinceEpoch() &&
                    QRegularExpression(QStringLiteral("^[0-9a-f]{32}$")).match(opaque).hasMatch()) {
                    listen_notice_ = QStringLiteral("准备收听当前结果 · 可随时停止"); post_job(opaque, true); return;
                }
            }
            listen_notice_ = QStringLiteral("当前版本没有授权音频，继续阅读文字"); cancel();
        });
    }
    void speak(const QString& text) {
        if (ui_muted_ || mode_ == Mode::None || text.trimmed().isEmpty() || !music_->speech_allowed()) return;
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
        bound_avatar_reply(current, request.url().path().contains(QStringLiteral("/audio/")) ? 4 * 1024 * 1024 : 256 * 1024);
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
    QString active_job_, active_root_, active_token_, active_device_;
    bool active_started_ = false;
    void track_job(const QString& id) {
        active_job_ = id; active_root_ = session_->endpoint();
        active_token_ = session_->device_token(); active_device_ = session_->device_id();
        active_started_ = false;
    }
    void finish_job(bool done) {
        if (active_job_.isEmpty()) return;
        QNetworkRequest request(QUrl(active_root_ + QStringLiteral("/v2/presentation/speech-jobs/") + active_job_ + (active_started_ ? QStringLiteral("/playback") : QStringLiteral("/cancel"))));
        request.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
        request.setRawHeader("Authorization", QByteArray("Bearer ") + active_token_.toUtf8());
        request.setRawHeader("x-octo-device-id", active_device_.toUtf8());
        request.setTransferTimeout(3000);
        request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
        const auto body = active_started_ ? QJsonObject{{QStringLiteral("state"), done ? QStringLiteral("done") : QStringLiteral("cancelled")}} : QJsonObject{};
        active_job_.clear(); active_token_.clear(); active_started_ = false;
        auto* reply = http_.post(request, QJsonDocument(body).toJson(QJsonDocument::Compact));
        connect(reply, &QNetworkReply::finished, reply, &QObject::deleteLater);
    }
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
            if (!hitl_baselined_) pending_sources_.insert(newest.id);
            else if (mode_ == Mode::Gateway) discover_jobs();
            else speak(QStringLiteral("有一项需要你处理"));
        }
    }
    void speak_gateway() {
        if (session_->device_token().isEmpty()) return;
        cancel();
        const int epoch = epoch_;
        const QString root = session_->endpoint();
        QNetworkRequest request(QUrl(root + QStringLiteral("/v2/presentation/references")));
        auth(&request);
        auto* current = http_.get(request);
        reply_ = current;
        bound_avatar_reply(current, request.url().path().contains(QStringLiteral("/audio/")) ? 4 * 1024 * 1024 : 256 * 1024);
        connect(current, &QNetworkReply::finished, this, [this, current, epoch] {
            current->deleteLater();
            if (!live(epoch) || reply_ != current) return;
            reply_.clear();
            const auto raw = current->readAll();
            if (raw.size() > 256 * 1024) return;
            const auto doc = QJsonDocument::fromJson(raw);
            const auto refs = doc.object().value(QStringLiteral("references")).toArray();
            QString ref;
            const auto turn = session_->turn_id();
            for (const auto& item : refs) {
                const auto origin = item.toObject().value(QStringLiteral("origin")).toObject();
                const auto kind = id_suffix_.endsWith(QLatin1String("action")) ? QStringLiteral("action_result") : QStringLiteral("reply");
                if (!turn.isEmpty() && origin.value(QStringLiteral("turn")).toString() == turn
                    && origin.value(QStringLiteral("kind")).toString() == QLatin1String("assistant_reply")
                    && origin.value(QStringLiteral("result_kind")).toString() == kind) {
                    ref = item.toObject().value(QStringLiteral("opaque_ref")).toString();
                    break;
                }
            }
            if (!ref.isEmpty()) post_job(ref);
        });
    }
    void post_job(const QString& ref, bool manual = false) {
        const int epoch = epoch_;
        const int generation = ++client_generation_;
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs")));
        request.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
        auth(&request);
        const auto kind = id_suffix_.endsWith(QLatin1String("action")) ? QStringLiteral("x") : QStringLiteral("r");
        const auto nonce = manual ? QUuid::createUuid().toString(QUuid::Id128) : (kind + session_->turn_id().remove(QLatin1Char('-')) + QString::number(generation)).left(80);
        const QJsonObject body{{QStringLiteral("opaque_ref"), ref}, {QStringLiteral("nonce"), nonce},
                               {QStringLiteral("client_generation"), generation}, {QStringLiteral("intent"), manual ? QStringLiteral("manual") : QStringLiteral("auto")}};
        auto* current = http_.post(request, QJsonDocument(body).toJson(QJsonDocument::Compact));
        reply_ = current;
        bound_avatar_reply(current, request.url().path().contains(QStringLiteral("/audio/")) ? 4 * 1024 * 1024 : 256 * 1024);
        connect(current, &QNetworkReply::finished, this, [this, current, epoch, generation] {
            current->deleteLater();
            if (!live(epoch) || reply_ != current) return;
            reply_.clear();
            const auto id = QJsonDocument::fromJson(current->readAll()).object().value(QStringLiteral("id")).toString();
            if (current->error() == QNetworkReply::NoError && QRegularExpression(QStringLiteral("^[0-9a-f]{32}$")).match(id).hasMatch()) poll_job(id, generation, epoch, 0);
            else { listen_notice_ = QStringLiteral("当前策略未允许收听，继续阅读文字"); cancel(); }
        });
    }
    void poll_job(const QString& id, int generation, int epoch, int attempt) {
        if (!live(epoch) || attempt > 48) { if (epoch == epoch_) finish_job(false); return; }
        if (attempt == 0 && active_job_ != id) { finish_job(false); track_job(id); }
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs/") + id));
        auth(&request);
        auto* current = http_.get(request);
        reply_ = current;
        bound_avatar_reply(current, request.url().path().contains(QStringLiteral("/audio/")) ? 4 * 1024 * 1024 : 256 * 1024);
        connect(current, &QNetworkReply::finished, this, [this, current, id, generation, epoch, attempt] {
            current->deleteLater();
            if (!live(epoch) || reply_ != current) return;
            reply_.clear();
            const auto state = QJsonDocument::fromJson(current->readAll()).object().value(QStringLiteral("state")).toString();
            if (state == QLatin1String("ready")) download_audio(id, generation, epoch);
            else if (state == QLatin1String("queued") || state == QLatin1String("submitting")) {
                QTimer::singleShot(500, this, [this, id, generation, epoch, attempt] {
                    if (live(epoch)) poll_job(id, generation, epoch, attempt + 1);
                });
            } else finish_job(false);
        });
    }
    void download_audio(const QString& id, int generation, int epoch) {
        if (!live(epoch)) return;
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/audio/") + id));
        auth(&request);
        auto* current = http_.get(request);
        reply_ = current;
        bound_avatar_reply(current, request.url().path().contains(QStringLiteral("/audio/")) ? 4 * 1024 * 1024 : 256 * 1024);
        connect(current, &QNetworkReply::readyRead, this, [this, current, epoch] {
            if (!live(epoch) || current->bytesAvailable() > 4 * 1024 * 1024) current->abort();
        });
        connect(current, &QNetworkReply::finished, this, [this, current, id, generation, epoch] {
            current->deleteLater();
            if (!live(epoch) || reply_ != current || current->error() != QNetworkReply::NoError) return;
            reply_.clear();
            const auto wav = current->readAll();
            if (wav.isEmpty() || wav.size() > 4 * 1024 * 1024) return;
            QNetworkRequest start(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs/") + id + QStringLiteral("/start")));
            start.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
            auth(&start);
            auto* ack = http_.post(start, QJsonDocument(QJsonObject{{QStringLiteral("client_generation"), generation}}).toJson(QJsonDocument::Compact));
            reply_ = ack;
            bound_avatar_reply(ack, 256 * 1024);
            connect(ack, &QNetworkReply::finished, this, [this, ack, wav, id, epoch] {
                ack->deleteLater();
                if (!live(epoch) || reply_ != ack) return;
                reply_.clear();
                const auto body = QJsonDocument::fromJson(ack->readAll()).object();
                if (!body.value(QStringLiteral("may_play")).toBool()) return;
                const qint64 deadline = body.value(QStringLiteral("expires_at")).toVariant().toLongLong();
                const QString fence = body.value(QStringLiteral("fence_id")).toString();
                if (fence.isEmpty() || deadline <= QDateTime::currentMSecsSinceEpoch()) return;
                active_started_ = true;
                arm_deadline(deadline, epoch);
                music_->play_speech(wav);
                QNetworkRequest envelope(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/envelopes/") + id));
                auth(&envelope);
                auto* energy = http_.get(envelope);
                connect(energy, &QNetworkReply::finished, this, [this, energy, epoch] {
                    energy->deleteLater();
                    if (!live(epoch)) return;
                    const auto body = QJsonDocument::fromJson(energy->readAll()).object();
                    envelope_.clear();
                    const auto values = body.value(QStringLiteral("values")).toArray();
                    for (const auto& value : values) envelope_.append(value.toDouble());
                    const double hop = body.value(QStringLiteral("hop_ms")).toDouble();
                    if (hop > 0) hop_ms_ = hop;
                });
                QTimer::singleShot(1000, this, [this, id, fence, deadline, epoch] { renew_until(id, fence, deadline, epoch); });
            });
        });
    }
    void arm_deadline(qint64 deadline, int epoch) {
        lease_deadline_ = qMin(deadline, QDateTime::currentMSecsSinceEpoch() + 5000);
        const int delay = static_cast<int>(qMax<qint64>(0, lease_deadline_ - QDateTime::currentMSecsSinceEpoch()));
        QTimer::singleShot(delay, this, [this, epoch] {
            if (epoch == epoch_ && QDateTime::currentMSecsSinceEpoch() >= lease_deadline_) cancel();
        });
    }
    void renew_until(const QString& id, const QString& fence, qint64 deadline, int epoch) {
        if (!live(epoch)) return;
        if (QDateTime::currentMSecsSinceEpoch() >= deadline) {
            cancel();
            return;
        }
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs/") + id + QStringLiteral("/renew")));
        request.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
        auth(&request);
        auto* current = http_.post(request, QJsonDocument(QJsonObject{{QStringLiteral("fence_id"), fence}}).toJson(QJsonDocument::Compact));
        connect(current, &QNetworkReply::finished, this, [this, current, id, fence, epoch] {
            current->deleteLater();
            if (!live(epoch)) return;
            const auto body = QJsonDocument::fromJson(current->readAll()).object();
            const qint64 next = body.value(QStringLiteral("expires_at")).toVariant().toLongLong();
            if (current->error() != QNetworkReply::NoError || next <= QDateTime::currentMSecsSinceEpoch()) {
                cancel();
                return;
            }
            arm_deadline(next, epoch);
            QTimer::singleShot(1000, this, [this, id, fence, next, epoch] { if (live(epoch)) renew_until(id, fence, next, epoch); });
        });
    }
    qint64 lease_deadline_ = 0;
    GatewaySession* session_;
    MusicPlayer* music_;
    QNetworkAccessManager http_;
    QPointer<QNetworkReply> reply_;
    QByteArray key_;
    QString last_reply_;
    QString id_suffix_;
    bool ui_muted_ = false;
    QString manual_result_id_, listen_notice_;
    int manual_result_revision_ = 0;
    bool live(int epoch) const {
        const bool manual = !manual_result_id_.isEmpty() && manual_result_id_ == session_->project_result_id() && manual_result_revision_ == session_->project_result_revision();
        return (manual || (!ui_muted_ && manual_result_id_.isEmpty())) && epoch == epoch_ && session_->is_authenticated() && music_->speech_allowed();
    }
    void auth(QNetworkRequest* request) const {
        request->setRawHeader("Authorization", QByteArray("Bearer ") + session_->device_token().toUtf8());
        request->setRawHeader("x-octo-device-id", session_->device_id().toUtf8());
        request->setTransferTimeout(8000);
        request->setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
    }
    int link_epoch_ = 0, device_generation_ = -1;
    QList<QJsonObject> pending_hitl_;
    QSet<QString> seen_jobs_;
    void discover_jobs() {
        if (ui_muted_ || !session_->is_authenticated()) return;
        const int link = link_epoch_;
        QNetworkRequest boot(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/bootstrap"))); auth(&boot);
        auto* first = http_.get(boot); bound_avatar_reply(first, 256 * 1024);
        connect(first, &QNetworkReply::finished, this, [this, first, link] {
            first->deleteLater(); if (link != link_epoch_ || !session_->is_authenticated()) return;
            const auto body = QJsonDocument::fromJson(first->readAll()).object();
            device_generation_ = body.value("generation").toInt(-1);
            if (first->error() != QNetworkReply::NoError || device_generation_ < 0) { retry_baseline(link); return; }
            QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/speech-jobs"))); auth(&request);
            auto* current = http_.get(request); bound_avatar_reply(current, 256 * 1024);
            connect(current, &QNetworkReply::finished, this, [this, current, link] {
                current->deleteLater(); if (link != link_epoch_ || !session_->is_authenticated()) return;
                const auto body = QJsonDocument::fromJson(current->readAll()).object();
                if (current->error() != QNetworkReply::NoError || !body.value("jobs").isArray()) { retry_baseline(link); return; }
                seen_jobs_.clear();
                for (const auto& item : body.value("jobs").toArray()) seen_jobs_.insert(item.toObject().value("id").toString());
                hitl_baselined_ = true;
            });
        });
    }
    void retry_baseline(int link) {
        QTimer::singleShot(1000, this, [this, link] { if (link == link_epoch_ && !hitl_baselined_) discover_jobs(); });
    }
    void bound_avatar_reply(QNetworkReply* reply, qint64 maximum) {
        reply->setReadBufferSize(maximum + 1);
        QTimer::singleShot(8000, reply, [reply] { if (!reply->isFinished()) reply->abort(); });
        connect(reply, &QNetworkReply::readyRead, reply, [reply, maximum] {
            if (reply->bytesAvailable() > maximum) reply->abort();
        });
    }
    void clear_avatar() {
        avatar_epoch_ += 1;
        avatar_ = QImage();
        frames_.clear();
        mouth_assets_.clear();
        poster_name_.clear();
        avatar_id_.clear();
        avatar_version_ = -1;
    }
    void refresh_avatar() {
        if (ui_muted_ || mode_ != Mode::Gateway || session_->device_token().isEmpty()) { clear_avatar(); return; }
        const int epoch = ++avatar_epoch_;
        const QString root = session_->endpoint();
        const QByteArray token = session_->device_token().toUtf8();
        const QByteArray device = session_->device_id().toUtf8();
        QNetworkRequest request(QUrl(session_->endpoint() + QStringLiteral("/v2/presentation/bootstrap")));
        request.setRawHeader("Authorization", QByteArray("Bearer ") + token);
        request.setRawHeader("x-octo-device-id", device);
        request.setTransferTimeout(8000);
        request.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
        auto* current = http_.get(request);
        bound_avatar_reply(current, 256 * 1024);
        connect(current, &QNetworkReply::finished, this, [this, current, epoch, root, token, device] {
            current->deleteLater();
            if (epoch != avatar_epoch_) return;
            if (current->error() != QNetworkReply::NoError) { clear_avatar(); return; }
            const auto avatar = QJsonDocument::fromJson(current->readAll()).object().value(QStringLiteral("avatar")).toObject();
            if (!avatar.value(QStringLiteral("effective_enabled")).toBool()) { clear_avatar(); return; }
            const auto id = avatar.value(QStringLiteral("id")).toString();
            const int version = avatar.value(QStringLiteral("version")).toInt();
            if (id != avatar_id_ || version != avatar_version_) { frames_.clear(); avatar_ = QImage(); }
            QNetworkRequest manifest(QUrl(root + QStringLiteral("/v2/presentation/avatars/") + id + QStringLiteral("/manifest")));
            manifest.setRawHeader("Authorization", QByteArray("Bearer ") + token);
            manifest.setRawHeader("x-octo-device-id", device);
            manifest.setTransferTimeout(8000);
            manifest.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
            auto* body = http_.get(manifest);
            bound_avatar_reply(body, 256 * 1024);
            connect(body, &QNetworkReply::finished, this, [this, body, epoch, root, id, version, token, device] {
                body->deleteLater();
                if (epoch != avatar_epoch_) return;
                if (body->error() != QNetworkReply::NoError) { clear_avatar(); return; }
                const auto doc = QJsonDocument::fromJson(body->readAll()).object();
                if (doc.value(QStringLiteral("version")).toInt() != version) { clear_avatar(); return; }
                poster_name_ = doc.value(QStringLiteral("poster")).toString();
                avatar_id_ = id;
                avatar_version_ = version;
                const auto assets = doc.value(QStringLiteral("assets")).toArray();
                for (const auto& asset : assets) {
                    const auto path = asset.toObject().value(QStringLiteral("path")).toString();
                    if (path != poster_name_) continue;
                    QNetworkRequest file(QUrl(root + QStringLiteral("/v2/presentation/avatars/") + id + QStringLiteral("/assets/") + path));
                    file.setRawHeader("Authorization", QByteArray("Bearer ") + token);
                    file.setRawHeader("x-octo-device-id", device);
                    file.setTransferTimeout(8000);
                    file.setAttribute(QNetworkRequest::RedirectPolicyAttribute, QNetworkRequest::ManualRedirectPolicy);
                    auto* image = http_.get(file);
                    bound_avatar_reply(image, 4 * 1024 * 1024);
                    connect(image, &QNetworkReply::finished, this, [this, image, epoch, path, version] {
                        image->deleteLater();
                        if (epoch != avatar_epoch_ || avatar_version_ != version) return;
                        if (image->error() != QNetworkReply::NoError) { clear_avatar(); return; }
                        QImage decoded;
                        decoded.loadFromData(image->readAll());
                        if (decoded.isNull()) { clear_avatar(); return; }
                        frames_.insert(path, decoded);
                        avatar_ = decoded;
                    });
                }
            });
        });
    }
public:
    QImage avatar_frame() const { return avatar_; }
private:
    QHash<QString, bool> attention_;
    QSet<QString> seen_episodes_;
    QSet<QString> pending_sources_;
    QImage avatar_;
    QString poster_name_;
    QString avatar_id_;
    int avatar_version_ = -1;
    int avatar_epoch_ = 0;
    QHash<QString, QString> mouth_assets_;
    QHash<QString, QImage> frames_;
    QVector<double> envelope_;
    double hop_ms_ = 20;
    bool hitl_baselined_ = false;
    Mode mode_ = Mode::None;
    int epoch_ = 0;
    int client_generation_ = 0;
};

} // namespace anyvia::display
