#include "session/GatewaySession.h"
#include <cmath>
#include <exception>

#include "audio/PcmMix.h"
#include "platform/Endpoint.h"
#include "platform/Uuid.h"
#include "session/Credentials.h"
#include "session/PairingPolicy.h"
#include "session/PersonalInputContract.h"

#include <QAbstractSocket>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QNetworkReply>
#include <QNetworkInterface>
#include <QDebug>
#include <QFile>
#include <QSaveFile>
#include <memory>
#include <QMap>
#include <cstring>
#include <QFileInfo>
#include <QCryptographicHash>
#include <QSslCertificate>
#include <QSslConfiguration>
#include <QSslError>
#include <QUuid>
#include <QUrl>
#include <QUrlQuery>

namespace anyvia::display {
namespace {

const char* kProtocol = "1.1.0";

// QNetworkAccessManager can replay a QByteArray POST when the peer closes before
// response headers. Personal dispatch is explicitly single-attempt; only status
// may follow an ambiguous response. A sequential, non-resettable body prevents
// the HTTP backend from silently rewinding and retransmitting it.
class OnceUploadBody final : public QIODevice {
public:
    explicit OnceUploadBody(QByteArray bytes, QObject* parent):QIODevice(parent),bytes_(std::move(bytes)) { open(QIODevice::ReadOnly); }
    bool isSequential() const override { return true; }
    bool reset() override { return false; }
    bool atEnd() const override { return offset_==bytes_.size(); }
    qint64 bytesAvailable() const override { return bytes_.size()-offset_+QIODevice::bytesAvailable(); }
protected:
    qint64 readData(char* data,qint64 maximum) override {
        const auto count=qMin(maximum,static_cast<qint64>(bytes_.size())-offset_);
        if (count>0) { std::memcpy(data,bytes_.constData()+offset_,static_cast<size_t>(count)); offset_+=count; }
        return count;
    }
    qint64 writeData(const char*,qint64) override { return -1; }
private:
    QByteArray bytes_;
    qint64 offset_=0;
};

QString json_text(const QJsonObject& object, const char* key) {
    return object.value(QLatin1String(key)).toString();
}

QString usage_value_line(const QJsonObject& value) {
    if (value.value(QLatin1String("stale")).toBool()) return QStringLiteral("无法确认");
    const auto metric = value.value(QLatin1String("metric")).toString();
    const auto raw = value.value(QLatin1String("value"));
    if (!raw.isDouble()) return QStringLiteral("未知");
    const double number = raw.toDouble();
    const auto window = value.value(QLatin1String("window")).toString();
    if (window.startsWith(QLatin1String("money:"))) {
        return (window.endsWith(QLatin1String(":usd")) ? QStringLiteral("$") : QStringLiteral("¥")) + QString::number(number, 'f', 2);
    }
    if (metric == QLatin1String("token_count")) {
        return QStringLiteral("%1 token").arg(static_cast<qint64>(number + 0.5));
    }
    return QStringLiteral("已用 %1%").arg(number, 0, 'f', number == static_cast<int>(number) ? 0 : 1);
}

QUrl snapshot_url(const Endpoint& parsed, const QString& page) {
    QUrl url(QString("%1://%2:%3/v2/sync/snapshot")
                 .arg(QString::fromStdString(parsed.scheme), QString::fromStdString(parsed.host))
                 .arg(parsed.port));
    QUrlQuery query;
    query.addQueryItem(QStringLiteral("limit"), QStringLiteral("50"));
    if (!page.isEmpty()) query.addQueryItem(QStringLiteral("page"), page);
    url.setQuery(query);
    return url;
}

}  // namespace

GatewaySession::GatewaySession(SessionIdentity identity, QString creds_file, QObject* parent)
    : QObject(parent), identity_(std::move(identity)), creds_file_(std::move(creds_file)) {
    connect(&socket_, &QWebSocket::connected, this, &GatewaySession::on_connected);
    connect(&socket_, &QWebSocket::textMessageReceived, this, &GatewaySession::on_text);
    connect(&socket_, &QWebSocket::binaryMessageReceived, this, [this](const QByteArray& data) {
        handle_payload(data);
    });
    connect(&socket_,
            static_cast<void (QWebSocket::*)(QAbstractSocket::SocketError)>(&QWebSocket::error),
            this, [this](QAbstractSocket::SocketError) {
                reconnect(QStringLiteral("无法连接网关"));
            });
    connect(&socket_, &QWebSocket::disconnected, this, &GatewaySession::on_closed);
    reconnect_timer_.setSingleShot(true);
    connect(&reconnect_timer_, &QTimer::timeout, this, &GatewaySession::open_connection);
    health_timer_.setInterval(1000);
    connect(&health_timer_, &QTimer::timeout, this, &GatewaySession::check_connection);
    connect(&socket_, &QWebSocket::pong, this, [this](quint64, const QByteArray& payload) {
        if (!pending_ping_.isEmpty() && payload == pending_ping_) {
            pending_ping_.clear();
            ping_clock_.restart();
        }
    });
    consumption_timer_.setInterval(60000);
    connect(&consumption_timer_, &QTimer::timeout, this, &GatewaySession::pull_consumption);
    consumption_timer_.start();
    summary_timer_.setInterval(5000);
    connect(&summary_timer_,&QTimer::timeout,this,[this]{if(summary_visible_)refresh_summaries();});
    summary_timer_.start();
    voice_timer_.setSingleShot(true);
    connect(&voice_timer_, &QTimer::timeout, this, &GatewaySession::finish_voice_timeout);
}

GatewaySession::~GatewaySession() {
    running_ = false;
    suppress_close_ = true;
    disconnect(&socket_, nullptr, this, nullptr);
    ++epoch_;
    ++snap_epoch_;
    abort_http();
    socket_.abort();
}

void GatewaySession::start(const QString& endpoint) {
    running_ = false;
    reconnect_timer_.stop();
    health_timer_.stop();
    ++epoch_;
    ++snap_epoch_;
    abort_http();
    suppress_close_ = true;
    socket_.abort();
    suppress_close_ = false;
    authenticated_ = false;
    pairing_receipt_pending_ = false;
    pairing_completed_ = false;
    voice_appending_=false;append_base_.clear();
    consumption_ = {}; consumption_pending_ = false;
    endpoint_ = endpoint;
    usages_.clear(); activities_.clear(); sources_.clear();
    usage_line_.clear(); inbox_line_.clear(); task_line_.clear();
    pairing_code_.clear();
    daily_ok_ = false;
    has_reply_ = false;
    token_.clear();
    pending_request_.clear(); pending_request_session_.clear(); pending_request_body_ = {};
    request_in_flight_ = retry_allowed_ = false;
    clear_personal_view();
    if (const auto saved = load_credentials(creds_file_.toStdString())) {
        if (saved->device_id == identity_.device_id.toStdString()) {
            if (endpoint_.isEmpty()) endpoint_ = QString::fromStdString(saved->endpoint);
            // A saved device token belongs only to the gateway that issued it.
            if (endpoint_ == QString::fromStdString(saved->endpoint)) token_ = QString::fromStdString(saved->token);
        }
    }
    const auto parsed = parse_endpoint(endpoint_.toStdString());
    if (!parsed) {
        status_ = QStringLiteral("地址无效");
        emit changed();
        return;
    }
    running_ = true;
    retry_ms_ = 1000;
    open_connection();
}

void GatewaySession::request_pair() {
    if (!token_.isEmpty()) {
        status_ = QStringLiteral("已有配对，请先明确清除后再重新配对");
        emit changed();
        return;
    }
    start(endpoint_);
}

void GatewaySession::cancel_pairing() {
    if (!pairing_in_progress()) return;
    const bool saved = pairing_receipt_pending_;
    running_ = false; reconnect_timer_.stop(); health_timer_.stop();
    ++epoch_; ++snap_epoch_; abort_http();
    suppress_close_ = true; socket_.abort(); suppress_close_ = false;
    pairing_code_.clear(); pairing_receipt_pending_ = false;
    status_ = saved ? QStringLiteral("配对已保存，可在设置中恢复连接") : QStringLiteral("已取消配对");
    emit changed();
}

void GatewaySession::acknowledge_pairing() { pairing_completed_ = false; emit changed(); }

void GatewaySession::clear_pair() {
    pending_request_.clear(); pending_request_session_.clear(); pending_request_body_ = {};
    request_in_flight_ = retry_allowed_ = false;
    emit speech_cancelled();
    running_ = false;
    authenticated_ = false;
    pairing_receipt_pending_ = false; pairing_completed_ = false;
    consumption_ = {}; consumption_pending_ = false;
    reconnect_timer_.stop();
    health_timer_.stop();
    ++epoch_;
    ++snap_epoch_;
    abort_http();
    suppress_close_ = true;
    socket_.abort();
    suppress_close_ = false;
    clear_credentials(creds_file_.toStdString());
    token_.clear();
    pairing_code_.clear();
    daily_ok_ = false;
    has_reply_ = false;
    usages_.clear();
    activities_.clear();
    sources_.clear();
    usage_line_ = QStringLiteral("未配对，还没有用量。");
    inbox_line_ = QStringLiteral("未配对，还没有事项。");
    task_line_ = QStringLiteral("没有进行中的任务。");
    cancel_voice();
    status_ = QStringLiteral("已清除本机配对");
    emit changed();
}

void GatewaySession::refresh() {
    if (token_.isEmpty()) return;
    pull_consumption();
    pull_snapshot();
}

void GatewaySession::on_connected() {
    if (token_.isEmpty()) send_pair_request();
    else send_auth();
}

void GatewaySession::on_closed() {
    emit speech_cancelled();
    if (!suppress_close_) reconnect(QStringLiteral("连接中断"));
}

void GatewaySession::abort_http() {
    personal_busy_ = false;
    const auto replies = http_.findChildren<QNetworkReply*>();
    for (auto* reply : replies) reply->abort();
    http_.clearConnectionCache();
}

void GatewaySession::open_connection() {
    if (!running_) return;
    const auto parsed = parse_endpoint(endpoint_.toStdString());
    if (!parsed) return;
    authenticated_ = false;
    consumption_ = {}; consumption_pending_ = false;
    handshake_done_ = false;
    pending_ping_.clear();
    attempt_clock_.start();
    ping_clock_.start();
    health_timer_.start();
    status_ = token_.isEmpty() ? QStringLiteral("正在请求配对") : QStringLiteral("正在验证设备授权");
    emit changed();
    qInfo() << "gateway connecting";
    socket_.open(QUrl(QString::fromStdString(parsed->ws_url())));
}

void GatewaySession::reconnect(const QString& reason) {
    if (suppress_close_ || !running_) return;
    if (reconnect_timer_.isActive()) { emit changed(); return; }
    health_timer_.stop();
    authenticated_ = false;
    voice_appending_=false;append_base_.clear();
    consumption_ = {}; consumption_pending_ = false;
    ++epoch_;
    ++snap_epoch_;
    suppress_close_ = true;
    socket_.abort();
    suppress_close_ = false;
    abort_http();
    daily_ok_ = false;
    has_reply_ = false;
    pairing_code_.clear();
    usages_.clear();
    activities_.clear();
    sources_.clear();
    snap_acc_ = QJsonArray();
    usage_line_ = inbox_line_ = task_line_ = QStringLiteral("连接中断，等待重新同步。");
    const bool interrupted = voice_ui_ == VoiceUi::Uploading || voice_ui_ == VoiceUi::Recognizing ||
                             voice_ui_ == VoiceUi::Processing || voice_ui_ == VoiceUi::Confirm;
    voice_timer_.stop();
    ++voice_generation_;
    audio_id_.clear();
    turn_id_.clear();
    confirmation_id_.clear();
    if (interrupted) {
        fail_voice(QStringLiteral("网络已中断，本轮结果未确认。连接恢复后请检查结果，再决定是否重试。"));
    }
    status_ = reason + QStringLiteral(" · 正在自动重连");
    qInfo() << "gateway reconnect:" << reason << "retry_ms=" << retry_ms_;
    reconnect_timer_.start(retry_ms_);
    retry_ms_ = qMin(retry_ms_ * 2, 10000);
    emit changed();
}

void GatewaySession::check_connection() {
    if (socket_.state() != QAbstractSocket::ConnectedState) {
        if (attempt_clock_.elapsed() >= 10000) reconnect(QStringLiteral("连接超时"));
        return;
    }
    bool address_available = false;
    for (const auto& iface : QNetworkInterface::allInterfaces()) {
        if (!(iface.flags() & QNetworkInterface::IsUp) || !(iface.flags() & QNetworkInterface::IsRunning)) continue;
        for (const auto& entry : iface.addressEntries()) {
            if (entry.ip() == socket_.localAddress()) address_available = true;
        }
    }
    if (!address_available) {
        reconnect(QStringLiteral("网络接口已切换"));
    } else if (!handshake_done_ && attempt_clock_.elapsed() >= 10000) {
        reconnect(QStringLiteral("网关认证超时"));
    } else if (!pending_ping_.isEmpty() && ping_clock_.elapsed() >= 10000) {
        reconnect(QStringLiteral("网关心跳超时"));
    } else if (pending_ping_.isEmpty() && ping_clock_.elapsed() >= 5000) {
        pending_ping_ = QByteArray::number(epoch_) + ':' + QByteArray::number(++ping_sequence_);
        ping_clock_.restart();
        socket_.ping(pending_ping_);
    }
}

void GatewaySession::on_text(const QString& text) {
    handle_payload(text.toUtf8());
}

void GatewaySession::handle_payload(const QByteArray& raw) {
    const auto doc = QJsonDocument::fromJson(raw);
    if (!doc.isObject()) return;
    handle(doc.object());
}

void GatewaySession::send_json(const QJsonObject& object) {
    socket_.sendTextMessage(QString::fromUtf8(QJsonDocument(object).toJson(QJsonDocument::Compact)));
}

void GatewaySession::send_pair_request() {
    QJsonObject profile{
        {QStringLiteral("form_factor"), identity_.form_factor},
        {QStringLiteral("occasion"), identity_.occasion},
        {QStringLiteral("mobility"), identity_.mobility},
        {QStringLiteral("presentation_cap"), identity_.presentation_cap},
        {QStringLiteral("auth_class"), identity_.auth_class},
    };
    QJsonArray capabilities{QStringLiteral("device_profile"), QStringLiteral("presentation_tiers")};
    QJsonObject message{
        {QStringLiteral("type"), QStringLiteral("pair.request")},
        {QStringLiteral("device_id"), identity_.device_id},
        {QStringLiteral("label"), identity_.label},
        {QStringLiteral("protocol_version"), QLatin1String(kProtocol)},
        {QStringLiteral("capabilities"), capabilities},
        {QStringLiteral("profile"), profile},
    };
    send_json(message);
}

void GatewaySession::send_auth() {
    QJsonArray capabilities{QStringLiteral("device_profile"), QStringLiteral("presentation_tiers")};
    QJsonObject message{
        {QStringLiteral("type"), QStringLiteral("auth")},
        {QStringLiteral("device_id"), identity_.device_id},
        {QStringLiteral("token"), token_},
        {QStringLiteral("protocol_version"), QLatin1String(kProtocol)},
        {QStringLiteral("capabilities"), capabilities},
    };
    send_json(message);
}

void GatewaySession::handle(const QJsonObject& object) {
    const auto type = json_text(object, "type");
    if (type == QLatin1String("presentation.speech")) {
        if (authenticated_) emit speech_assigned(object);
        return;
    }
    if (type == QLatin1String("hello")) return;
    if (type == QLatin1String("pairing.required")) {
        handshake_done_ = true;
        retry_ms_ = 1000;
        pairing_code_ = json_text(object, "code");
        status_ = QStringLiteral("请用弱屏预设批准配对码");
        emit changed();
        return;
    }
    if (type == QLatin1String("pairing.approved")) {
        const auto id = json_text(object, "device_id");
        const auto token = json_text(object, "token");
        if (id != identity_.device_id || token.isEmpty()) return;
        try {
            save_credentials(creds_file_.toStdString(),
                             Credentials{endpoint_.toStdString(), identity_.device_id.toStdString(), token.toStdString()});
        } catch (const std::exception&) {
            running_ = false; health_timer_.stop(); reconnect_timer_.stop();
            suppress_close_ = true; socket_.abort(); suppress_close_ = false;
            pairing_code_.clear(); status_ = QStringLiteral("配对已获批准，但凭据保存失败，请在网关核对");
            emit changed(); return;
        }
        token_ = token; pairing_receipt_pending_ = true;
        pairing_code_.clear();
        handshake_done_ = false;
        attempt_clock_.restart();
        send_auth();
        status_ = QStringLiteral("配对已保存，正在认证");
        emit changed();
        return;
    }
    if (type == QLatin1String("auth.ok")) {
        authenticated_ = true;
        pairing_completed_ = pairing_receipt_pending_; pairing_receipt_pending_ = false;
        handshake_done_ = true;
        retry_ms_ = 1000;
        qInfo() << "gateway authenticated, local address" << socket_.localAddress().toString();
        std::vector<std::string> scopes;
        const auto device = object.value(QLatin1String("device")).toObject();
        const auto listed = device.value(QLatin1String("scopes")).toArray();
        for (const auto& item : listed) scopes.push_back(item.toString().toStdString());
        const auto decision = inspect_scopes(scopes);
        daily_ok_ = decision.daily_ok;
        has_reply_ = decision.has_reply;
        if (has_reply_) status_ = QStringLiteral("授权带了回发，请改成弱屏预设");
        else if (!daily_ok_) status_ = QStringLiteral("授权不完整，请用弱屏预设");
        else status_ = QStringLiteral("已连接 · 仅设备授权范围");
        emit changed();
        emit authenticated();
        pull_consumption();
        if (!has_reply_) pull_snapshot();
        return;
    }
    if (type == QLatin1String("error")) {
        const auto code = json_text(object, "code");
        if (code == QLatin1String("device_revoked") || code == QLatin1String("auth_failed")) {
            clear_pair();
            status_ = QStringLiteral("授权已失效，请重新配对");
            emit changed();
        } else if (code == QLatin1String("authorization_changed") && !token_.isEmpty()) {
            start(endpoint_);
        } else if (voice_ui_ == VoiceUi::Uploading || voice_ui_ == VoiceUi::Recognizing ||
                   voice_ui_ == VoiceUi::Processing) {
            fail_voice(QStringLiteral("没有完成，请重试。"));
        }
        return;
    }
    if (type == QLatin1String("audio.accepted")) {
        if (json_text(object, "audio_id") == audio_id_) {
            voice_ui_ = VoiceUi::Recognizing;
            voice_headline_ = QStringLiteral("正在识别");
            voice_support_ = QStringLiteral("网关已收到录音，正在转成文字。");
            emit changed();
        }
        return;
    }
    if (type == QLatin1String("audio.result")) {
        handle_audio_result(object);
        return;
    }
    if (type == QLatin1String("assistant.reply")) {
        handle_assistant_reply(object);
        return;
    }
    if (type == QLatin1String("assistant.action_result")) {
        if (turn_id_.isEmpty() || json_text(object, "turn_id") != turn_id_) return;
        voice_timer_.stop();
        reply_text_ = json_text(object, "text");
        if (reply_text_.isEmpty()) reply_text_ = QStringLiteral("网关返回了空回复。");
        voice_ui_ = VoiceUi::Reply;
        const auto speech = json_text(object, "speech");
        emit speech_requested(speech.isEmpty() ? reply_text_ : speech, turn_id_ + QStringLiteral(":action"));
        voice_headline_ = QStringLiteral("已完成");
        voice_support_.clear();
        emit changed();
        pull_snapshot();
        return;
    }
    if (type == QLatin1String("sync") || type == QLatin1String("quota.updated") ||
        type == QLatin1String("activity.created") || type == QLatin1String("activity.updated")) {
        pull_snapshot();
    }
}

void GatewaySession::handle_audio_result(const QJsonObject& object) {
    if (audio_id_.isEmpty() || json_text(object, "audio_id") != audio_id_) return;
    const auto status = json_text(object, "status");
    if (status == QLatin1String("recognized")) {
        const bool appended=voice_appending_;
        const QString recognized=json_text(object,"text");
        if(appended){
            if(recognized.trimmed().isEmpty()){fail_voice(QStringLiteral("没有听到有效内容，原草稿已保留。"));return;}
            const QString joined=append_base_+(append_base_.isEmpty()?QString():QStringLiteral("\n"))+recognized;
            if(joined.toUtf8().size()>4000){fail_voice(QStringLiteral("文字过长，原草稿已保留，请分次发送。"));return;}
            transcript_=joined;voice_appending_=false;append_base_.clear();
        }else transcript_=recognized;
        qInfo()<<"voice transcription received"<<transcript_.toUtf8().size()<<"bytes project"<<project_voice_<<"personal"<<personal_voice_;
        voice_timer_.stop();
        if (project_voice_ || personal_voice_) {
            if (transcript_.trimmed().isEmpty()) {
                fail_voice(QStringLiteral("没有听到有效内容，请再说一次。"));
                return;
            }
            if (voice_review_required_ || personal_voice_ || appended) {
                audio_id_.clear(); // A duplicate recognition result cannot create another draft/send.
                voice_ui_ = VoiceUi::Draft;
                voice_headline_ = QStringLiteral("核对你要发送的话");
                voice_support_ = QStringLiteral("尚未发送；确认后才交给原接收方。");
                emit changed();
                return;
            }
            voice_ui_ = VoiceUi::Processing;
            voice_headline_ = QStringLiteral("已识别 · 正在提交");
            voice_support_ = QStringLiteral("识别文字直接送入所选项目。");
            emit changed();
            submit_project(transcript_, pending_project_id_, pending_project_revision_, pending_project_session_);
            return;
        }
        voice_ui_ = VoiceUi::Processing;
        voice_headline_ = QStringLiteral("已识别 · 等待回复");
        voice_support_ = QStringLiteral("正在等待网关回复。");
        emit changed();
        return;
    }
    voice_timer_.stop();
    if (status == QLatin1String("unconfigured")) {
        fail_voice(QStringLiteral("语音识别服务未配置，请在电脑端设置。"));
        return;
    }
    if (status == QLatin1String("cancelled")) {
        voice_ui_ = VoiceUi::Idle;
        voice_headline_ = QStringLiteral("想了解哪项任务？");
        voice_support_ = QStringLiteral("已取消，本轮不会继续处理。");
        emit changed();
        return;
    }
    const auto error = json_text(object, "error");
    fail_voice(error.isEmpty() ? QStringLiteral("没有完成，请重试。") : error);
}

void GatewaySession::handle_assistant_reply(const QJsonObject& object) {
    if (turn_id_.isEmpty() || json_text(object, "turn_id") != turn_id_) return;
    voice_timer_.stop();
    const auto status = json_text(object, "status");
    if (status == QLatin1String("needs_confirmation")) {
        const auto confirmation = object.value(QLatin1String("confirmation")).toObject();
        confirmation_id_ = json_text(confirmation, "id");
        confirm_question_ = json_text(object, "text");
        if (confirm_question_.isEmpty()) confirm_question_ = json_text(confirmation, "prompt");
        confirm_target_ = json_text(confirmation, "title");
        voice_ui_ = VoiceUi::Confirm;
        voice_headline_ = QStringLiteral("需要你确认");
        voice_support_ = QStringLiteral("默认停在取消；口头确认不会执行。");
        const auto speech = json_text(object, "speech");
        emit speech_requested(speech.isEmpty() ? confirm_question_ : speech, turn_id_ + QStringLiteral(":confirm:" ) + confirmation_id_);
        emit changed();
        return;
    }
    if (status == QLatin1String("failed") || status == QLatin1String("cancelled")) {
        auto text = json_text(object, "text");
        const auto error = object.value(QLatin1String("error")).toObject();
        if (text.isEmpty()) text = json_text(error, "message");
        fail_voice(text.isEmpty() ? QStringLiteral("没有完成，请重试。") : text);
        return;
    }
    reply_text_ = json_text(object, "text");
    if (reply_text_.isEmpty()) reply_text_ = QStringLiteral("网关返回了空回复。");
    voice_ui_ = VoiceUi::Reply;
    const auto speech = json_text(object, "speech");
    emit speech_requested(speech.isEmpty() ? reply_text_ : speech, turn_id_ + QStringLiteral(":reply"));
    voice_headline_ = QStringLiteral("已完成");
    voice_support_.clear();
    emit changed();
}

void GatewaySession::show_summaries(bool visible) {
    if(summary_visible_==visible)return;
    summary_visible_=visible;
    if(visible)refresh_summaries();
    else {++summary_generation_;summary_pending_=false;summaries_={};summary_acc_={};summary_catalog_={};}
}
QJsonArray GatewaySession::summaries() const {
    if(!authenticated_||!summary_age_.isValid()||summary_age_.elapsed()>=12000)return {};
    for(const auto &entry:summaries_)if(entry.toObject()["expiresAt"].toDouble()<=QDateTime::currentMSecsSinceEpoch())return {};
    return summaries_;
}
void GatewaySession::refresh_summaries(){
    if(!authenticated_||summary_pending_)return;
    summary_pending_=true;summary_acc_={};summary_catalog_={};summary_node_.clear();
    summary_notice_=QStringLiteral("正在核对共享许可");
    fetch_summary_part(-1,++summary_generation_);
}
void GatewaySession::fetch_summary_part(int index,int generation){
    const auto parsed=parse_endpoint(endpoint_.toStdString());
    if(!parsed||!authenticated_||generation!=summary_generation_)return;
    QString path=QStringLiteral("/v3/device/personal/catalog");
    if(index>=0)path=QStringLiteral("/v3/device/personal/summary?grantId=")+summary_catalog_[index].toObject()["grantId"].toString();
    QNetworkRequest req(QUrl(QString("%1://%2:%3").arg(QString::fromStdString(parsed->scheme),QString::fromStdString(parsed->host)).arg(parsed->port)+path));
    req.setRawHeader("Authorization",QByteArray("Bearer ")+token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id",identity_.device_id.toUtf8());req.setRawHeader("Octoooo-Protocol-Version",kProtocol);
    req.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);
    auto *reply=http_.get(req);reply->setReadBufferSize(131073);const int epoch=epoch_;
    connect(reply,&QNetworkReply::readyRead,reply,[reply]{if(reply->bytesAvailable()>131072)reply->abort();});
    QTimer::singleShot(8000,reply,[reply]{if(!reply->isFinished())reply->abort();});
    connect(reply,&QNetworkReply::finished,this,[this,reply,epoch,generation,index]{
        reply->deleteLater();if(epoch!=epoch_||generation!=summary_generation_||!authenticated_){if(generation==summary_generation_)summary_pending_=false;return;}
        const auto raw=reply->readAll();const auto o=QJsonDocument::fromJson(raw).object();
        bool ok=reply->error()==QNetworkReply::NoError&&reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt()==200&&raw.size()<=131072&&o["version"].toInt()==1;
        const auto validId=[](const QString &id){return id.size()==36&&!QUuid(id).isNull()&&QUuid(id).toString(QUuid::WithoutBraces)==id;};
        if(index<0){
            summary_catalog_=o["grants"].toArray();ok=ok&&o["grants"].isArray()&&summary_catalog_.size()<=32;
            QSet<QString> seen;
            for(const auto &value:summary_catalog_){const auto g=value.toObject();const auto id=g["grantId"].toString();ok=ok&&validId(id)&&!seen.contains(id)&&g["expiresAt"].toDouble()>QDateTime::currentMSecsSinceEpoch();seen.insert(id);}
        }else{
            const auto g=summary_catalog_[index].toObject(),handoff=o["handoff"].toObject();
            const auto node=o["nodeId"].toString();const auto cases=o["cases"].toArray();
            ok=ok&&o["grantId"]==g["grantId"]&&validId(node)&&(summary_node_.isEmpty()||summary_node_==node)&&o["expiresAt"]==g["expiresAt"]&&o["expiresAt"].toDouble()>QDateTime::currentMSecsSinceEpoch()&&o["disclosure"].toString()=="owner_shared_summary"&&o["actions"].isArray()&&o["actions"].toArray().isEmpty()&&handoff["kind"].toString()=="trusted_device_required"&&handoff["credentialsIncluded"].isBool()&&!handoff["credentialsIncluded"].toBool()&&o["cases"].isArray()&&cases.size()<=32;
            summary_node_=node;
            const QStringList states{"open","active","waiting","paused","closed","abandoned"};
            for(const auto &value:cases){auto item=value.toObject();const auto revision=item["revision"].toDouble();ok=ok&&validId(item["caseId"].toString())&&!item["label"].toString().isEmpty()&&item["label"].toString().size()<=512&&states.contains(item["state"].toString())&&revision>=1&&std::floor(revision)==revision;
                item["expiresAt"]=o["expiresAt"];summary_acc_.append(item);}
        }
        if(!ok){summaries_={};summary_acc_={};summary_catalog_={};summary_pending_=false;summary_notice_=QStringLiteral("连接或共享许可不可用，旧内容已清除");emit changed();return;}
        if(index+1<summary_catalog_.size()){fetch_summary_part(index+1,generation);return;}
        summaries_=summary_acc_;summary_acc_={};summary_pending_=false;summary_age_.restart();summary_notice_=summaries_.isEmpty()?QStringLiteral("暂无已共享事项摘要"):QStringLiteral("仅含共享名称、状态和原版本 · 后续操作请回可信设备");emit changed();
    });
}

void GatewaySession::pull_consumption() {
    const auto parsed = parse_endpoint(endpoint_.toStdString());
    if (!parsed || !authenticated_ || consumption_pending_) return;
    QUrl url(QString("%1://%2:%3/v2/consumption/glance")
        .arg(QString::fromStdString(parsed->scheme), QString::fromStdString(parsed->host)).arg(parsed->port));
    QNetworkRequest req(url);
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol);
    req.setRawHeader("Octoooo-Consumption-Version", "1");
    req.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);
    auto *reply=http_.get(req);reply->setReadBufferSize(65537);
    consumption_pending_=true;const int epoch=epoch_;
    connect(reply,&QNetworkReply::readyRead,reply,[reply]{if(reply->bytesAvailable()>65536)reply->abort();});
    QTimer::singleShot(8000,reply,[reply]{if(!reply->isFinished())reply->abort();});
    connect(reply,&QNetworkReply::finished,this,[this,reply,epoch]{
        reply->deleteLater();if(epoch!=epoch_||!authenticated_)return;
        consumption_pending_=false;consumption_={};
        if(reply->error()==QNetworkReply::NoError&&reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt()==200){
            const auto bytes=reply->readAll();const auto object=QJsonDocument::fromJson(bytes).object();
            if(bytes.size()<=65536&&object.value("schema_version").toString()=="consumption-glance/1"&&object.value("sources").toArray().size()<=12)consumption_=object;
        }
        emit changed();
    });
}

void GatewaySession::pull_snapshot() {
    const auto parsed = parse_endpoint(endpoint_.toStdString());
    if (!parsed || token_.isEmpty() || !authenticated_) return;
    fetch_snapshot_page(QString(), 0, ++snap_epoch_);
}

void GatewaySession::fetch_snapshot_page(const QString& page, int index, int epoch) {
    const auto parsed = parse_endpoint(endpoint_.toStdString());
    if (!parsed) return;
    QNetworkRequest req(snapshot_url(*parsed, page));
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("x-octo-device-id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol);
    auto* reply = http_.get(req);
    QTimer::singleShot(15000, reply, [reply] { if (!reply->isFinished()) reply->abort(); });
    connect(reply, &QNetworkReply::finished, this, [this, reply, index, epoch] {
        reply->deleteLater();
        if (epoch != snap_epoch_) return;
        if (reply->error() != QNetworkReply::NoError) {
            status_ = QStringLiteral("同步未完成 · 请重试");
            emit changed();
            return;
        }
        const auto doc = QJsonDocument::fromJson(reply->readAll());
        const auto object = doc.object();
        if (index == 0) snap_acc_ = QJsonArray();
        const auto part = object.value(QLatin1String("items")).toArray();
        for (const auto& item : part) snap_acc_.append(item);
        const auto next = object.value(QLatin1String("next_page")).toString();
        if (!next.isEmpty() && index < 24) {
            fetch_snapshot_page(next, index + 1, epoch);
            return;
        }
        apply_snapshot(snap_acc_);
    });
}

void GatewaySession::apply_snapshot(const QJsonArray& items) {
    usages_.clear();
    activities_.clear();
    sources_.clear();
    int unread = 0;
    int healthy = 0;
    QString first_unread;
    for (const auto& item : items) {
        const auto obj = item.toObject();
        const auto kind = obj.value(QLatin1String("kind")).toString();
        const auto value = obj.value(QLatin1String("value")).toObject();
        if (kind == QLatin1String("usage")) {
            UsageRow row;
            row.provider = value.value(QLatin1String("provider")).toString();
            row.account_raw = value.value(QLatin1String("account")).toString();
            row.account = value.value(QLatin1String("account_label")).toString();
            if (row.account.isEmpty()) row.account = row.account_raw;
            row.window = value.value(QLatin1String("window")).toString();
            row.title = value.value(QLatin1String("title")).toString();
            row.metric = value.value(QLatin1String("metric")).toString();
            row.stale = value.value(QLatin1String("stale")).toBool();
            if (value.contains(QLatin1String("window_minutes")) && value.value(QLatin1String("window_minutes")).isDouble()) {
                row.window_minutes = value.value(QLatin1String("window_minutes")).toInt();
            }
            const auto raw = value.value(QLatin1String("value"));
            if (raw.isDouble()) {
                row.has_value = true;
                row.value = raw.toDouble();
            }
            row.line = QStringLiteral("%1 · %2 · %3")
                           .arg(row.provider, row.window, usage_value_line(value));
            usages_.push_back(row);
        } else if (kind == QLatin1String("activity")) {
            ActivityRow row;
            row.id = obj.value(QLatin1String("id")).toString();
            if (row.id.isEmpty()) row.id = value.value(QLatin1String("id")).toString();
            row.title = value.value(QLatin1String("title")).toString();
            row.body = value.value(QLatin1String("body")).toString();
            row.status = value.value(QLatin1String("status")).toString();
            row.source = value.value(QLatin1String("source")).toObject().value(QLatin1String("id")).toString();
            if (row.source.isEmpty()) row.source = value.value(QLatin1String("source")).toString();
            row.availability = value.value(QLatin1String("availability")).toString();
            row.created_at = value.value(QLatin1String("created_at")).toString();
            row.observed_at = value.value(QLatin1String("received_at")).toString();
            if (value.contains(QLatin1String("read_at")) && !value.value(QLatin1String("read_at")).isNull()) {
                row.read_at = value.value(QLatin1String("read_at")).toString();
            }
            const bool closed = row.status == QLatin1String("read") || row.status == QLatin1String("dismissed") ||
                                !row.read_at.isEmpty();
            if (!closed) {
                unread += 1;
                if (first_unread.isEmpty()) first_unread = row.title;
            }
            if (row.status != QLatin1String("dismissed")) activities_.push_back(row);
        } else if (kind == QLatin1String("source")) {
            ActivityRow row;
            row.id = obj.value(QLatin1String("id")).toString();
            row.title = value.value(QLatin1String("title")).toString();
            if (row.title.isEmpty()) row.title = value.value(QLatin1String("source_id")).toString();
            row.body = value.value(QLatin1String("instance_id")).toString();
            row.status = value.value(QLatin1String("status")).toString();
            row.source = value.value(QLatin1String("source_id")).toString();
            if (row.source.isEmpty()) row.source = value.value(QLatin1String("source")).toString();
            row.availability = value.value(QLatin1String("availability")).toString();
            row.native_id = value.value(QLatin1String("native_id")).toString();
            row.parent_native_id = value.value(QLatin1String("parent_native_id")).toString();
            row.observed_at = value.value(QLatin1String("source_observed_at")).toString();
            if (row.observed_at.isEmpty()) row.observed_at = value.value(QLatin1String("received_at")).toString();
            if (row.availability == QLatin1String("healthy")) healthy += 1;
            sources_.push_back(row);
        }
    }
    usage_line_ = usages_.isEmpty() ? QStringLiteral("已授权，暂无用量窗口。")
                                    : QStringLiteral("%1 个用量窗口").arg(usages_.size()) +
                                          QStringLiteral(" · ") + usages_.front().line;
    inbox_line_ = unread == 0 ? QStringLiteral("没有未读事项。")
                              : QStringLiteral("%1 条未读").arg(unread) +
                                    (first_unread.isEmpty() ? QString() : QStringLiteral(" · ") + first_unread);
    task_line_ = healthy == 0 ? QStringLiteral("没有进行中的任务。")
                              : QStringLiteral("%1 项进行中 · %2 个来源").arg(healthy).arg(sources_.size());
    status_ = QStringLiteral("已同步 · 设备授权范围");
    emit changed();
}

void GatewaySession::mark_read(const QString& id) {
    const auto parsed = parse_endpoint(endpoint_.toStdString());
    if (!parsed || token_.isEmpty() || !authenticated_ || id.isEmpty()) return;
    QUrl url(QString("%1://%2:%3/v1/activities/%4/read")
                 .arg(QString::fromStdString(parsed->scheme), QString::fromStdString(parsed->host),
                      QString::number(parsed->port), id));
    QNetworkRequest req(url);
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("x-octo-device-id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol);
    auto* reply = http_.post(req, QByteArray());
    const int epoch = epoch_;
    QTimer::singleShot(15000, reply, [reply] { if (!reply->isFinished()) reply->abort(); });
    connect(reply, &QNetworkReply::finished, this, [this, reply, epoch] {
        reply->deleteLater();
        if (epoch != epoch_) return;
        if (reply->error() == QNetworkReply::NoError) pull_snapshot();
    });
}

void GatewaySession::upload_voice(const QByteArray& mono_pcm, bool project, const QString& project_id,
                                  const QString& revision, const QString& session_id) {
    emit speech_cancelled();
    if (personal_selected() && !personal_can_input()) { fail_voice(QStringLiteral("个人许可不可用或原请求尚待核对，录音未上传。")); return; }
    if (token_.isEmpty() || !authenticated_ || socket_.state() != QAbstractSocket::ConnectedState) {
        fail_voice(token_.isEmpty() ? QStringLiteral("请先完成本机配对。") : QStringLiteral("网络尚未连接，请等待自动恢复。"));
        return;
    }
    if (mono_pcm.isEmpty()) {
        fail_voice(QStringLiteral("麦克风暂时不可用，请稍后重试。"));
        return;
    }
    const auto* samples = reinterpret_cast<const std::int16_t*>(mono_pcm.constData());
    const auto count = static_cast<std::size_t>(mono_pcm.size() / 2);
    const int ms = duration_ms(count);
    if (ms < kMinVoiceMs) {
        fail_voice(QStringLiteral("录音过短，请按住说完整一句话"));
        return;
    }
    if (pcm_silent(samples, count)) {
        fail_voice(QStringLiteral("没有听到声音，请靠近麦克风再说一次"));
        return;
    }
    const QString target_project=voice_appending_?pending_project_id_:project_id;
    const QString target_revision=voice_appending_?pending_project_revision_:revision;
    const QString target_session=voice_appending_?pending_project_session_:session_id;
    if(voice_appending_)project=project_voice_||personal_voice_;
    personal_voice_ = personal_selected();
    project_voice_ = project && !personal_voice_;
    qInfo()<<"voice upload bytes"<<mono_pcm.size()<<"project"<<project_voice_;
    pending_project_id_ = target_project;
    pending_project_revision_ = target_revision;
    pending_project_session_ = target_session;
    conversation_id_ = conversation_id_.isEmpty() ? QString::fromStdString(make_uuid()) : conversation_id_;
    turn_id_ = QString::fromStdString(make_uuid());
    audio_id_ = QString::fromStdString(make_uuid());
    ++voice_generation_;
    if(!voice_appending_)transcript_.clear();
    reply_text_.clear();
    confirmation_id_.clear();
    voice_ui_ = VoiceUi::Uploading;
    voice_headline_ = QStringLiteral("正在发送");
    voice_support_ = voice_review_required_ && project
        ? QStringLiteral("只生成文字草稿，核对后再发送。")
        : QStringLiteral("识别后自动提交，可以取消本轮。");
    emit changed();
    QJsonObject begin{
        {QStringLiteral("type"), project && !personal_voice_ ? QStringLiteral("agent-input.audio.begin") : QStringLiteral("audio.begin")},
        {QStringLiteral("audio_id"), audio_id_},
        {QStringLiteral("codec"), QStringLiteral("pcm-s16le")},
        {QStringLiteral("sample_rate"), kSampleRate},
        {QStringLiteral("channels"), 1},
        {QStringLiteral("duration_ms"), ms},
        {QStringLiteral("conversation_id"), conversation_id_},
        {QStringLiteral("turn_id"), turn_id_},
    };
    if (personal_voice_) begin.insert(QStringLiteral("submit"), false);
    send_json(begin);
    constexpr int chunk = 12000;
    int seq = 0;
    for (int offset = 0; offset < mono_pcm.size(); offset += chunk, ++seq) {
        const auto piece = mono_pcm.mid(offset, chunk);
        send_json({
            {QStringLiteral("type"), QStringLiteral("audio.chunk")},
            {QStringLiteral("audio_id"), audio_id_},
            {QStringLiteral("seq"), seq},
            {QStringLiteral("data"), QString::fromLatin1(piece.toBase64())},
        });
    }
    send_json({
        {QStringLiteral("type"), QStringLiteral("audio.end")},
        {QStringLiteral("audio_id"), audio_id_},
    });
    voice_timer_.start(90000);
}

bool GatewaySession::edit_voice_draft(const QString& text) {
    if (!authenticated_ || voice_ui_ != VoiceUi::Draft || (!project_voice_ && !personal_selected()) || text.toUtf8().size() > 4000) return false;
    transcript_ = text;
    emit changed();
    return true;
}

bool GatewaySession::begin_voice_append() {
    if(!authenticated_||voice_ui_!=VoiceUi::Draft||voice_appending_||project_request_unresolved()||
       (!project_voice_&&!personal_selected())||(personal_selected()&&!personal_can_input()))return false;
    append_base_=transcript_;voice_appending_=true;personal_voice_=personal_selected();
    voice_ui_=VoiceUi::Idle;voice_headline_=QStringLiteral("继续录音");
    voice_support_=QStringLiteral("原草稿会保留，结束后继续核对。");emit changed();return true;
}

void GatewaySession::cancel_voice_append() {
    if(!voice_appending_)return;
    const QString retained=append_base_,project=pending_project_id_,revision=pending_project_revision_,session=pending_project_session_;
    const bool project_voice=project_voice_,personal_voice=personal_voice_;
    voice_appending_=false;append_base_.clear();cancel_voice();
    transcript_=retained;pending_project_id_=project;pending_project_revision_=revision;pending_project_session_=session;
    project_voice_=project_voice;personal_voice_=personal_voice;voice_ui_=VoiceUi::Draft;
    voice_headline_=QStringLiteral("核对后发送");voice_support_=QStringLiteral("已取消继续录音，原草稿已保留。");emit changed();
}

bool GatewaySession::begin_text_draft(const QString& project_id, const QString& revision, const QString& session_id) {
    if (!authenticated_ || project_request_unresolved() ||
        (session_id.isEmpty() == project_id.isEmpty()) ||
        (!project_id.isEmpty() && revision.isEmpty())) return false;
    cancel_voice();
    project_voice_ = true;
    pending_project_id_ = project_id; pending_project_revision_ = revision; pending_project_session_ = session_id;
    transcript_.clear();
    voice_ui_ = VoiceUi::Draft;
    emit changed();
    return true;
}

void GatewaySession::send_voice_draft() {
    qInfo()<<"voice draft confirm authenticated"<<authenticated_<<"project"<<project_voice_<<"personal"<<personal_selected()<<"text bytes"<<transcript_.toUtf8().size();
    if (personal_selected()) { submit_personal_draft(); return; }
    if (!authenticated_ || voice_ui_ != VoiceUi::Draft || !project_voice_ || transcript_.trimmed().isEmpty()) return;
    // Retain the target captured with this recording, not the current catalog selection.
    voice_ui_ = VoiceUi::Processing;
    voice_headline_ = QStringLiteral("正在提交");
    voice_support_ = QStringLiteral("正在等待原接收方的回执。");
    emit changed();
    submit_project(transcript_, pending_project_id_, pending_project_revision_, pending_project_session_);
}

void GatewaySession::clear_personal_view() {
    voice_appending_=false;append_base_.clear();
    show_summaries(false);
    ++personal_view_generation_;
    if (personal_http_) { personal_http_->abort(); personal_http_.clear(); }
    ++voice_generation_;
    personal_inputs_ = {}; personal_permission_ = {}; personal_original_ = {}; personal_boundary_ = {};
    personal_notice_.clear(); personal_busy_ = false;
    transcript_.clear(); reply_text_.clear(); confirm_question_.clear(); confirm_target_.clear();
    project_queue_text_.clear(); active_project_session_.clear(); active_project_request_.clear(); project_result_revision_ = 0; project_notice_.clear();
    projects_ = QJsonArray(); project_sessions_ = QJsonArray();
    // Keep only the opaque receipt binding across the privacy curtain, never draft text.
    pending_request_body_ = {};
    request_in_flight_ = retry_allowed_ = false;
    cancel_voice();
    conversation_id_.clear();
}

void GatewaySession::cancel_voice() {
    voice_appending_=false;append_base_.clear();
    emit speech_cancelled();
    voice_timer_.stop();
    if (!audio_id_.isEmpty() && socket_.state() == QAbstractSocket::ConnectedState) {
        send_json({
            {QStringLiteral("type"), QStringLiteral("audio.cancel")},
            {QStringLiteral("audio_id"), audio_id_},
        });
    }
    if (!conversation_id_.isEmpty() && socket_.state() == QAbstractSocket::ConnectedState) {
        QJsonObject message{
            {QStringLiteral("type"), QStringLiteral("assistant.cancel")},
            {QStringLiteral("conversation_id"), conversation_id_},
        };
        if (!turn_id_.isEmpty()) message.insert(QStringLiteral("turn_id"), turn_id_);
        send_json(message);
    }
    audio_id_.clear();
    turn_id_.clear();
    confirmation_id_.clear();
    project_voice_ = false;
    personal_voice_ = false;
    pending_project_id_.clear();
    pending_project_revision_.clear();
    pending_project_session_.clear();
    voice_ui_ = VoiceUi::Idle;
    voice_headline_ = QStringLiteral("想了解哪项任务？");
    voice_support_ = QStringLiteral("已取消，本轮不会继续处理。");
    emit changed();
}

void GatewaySession::confirm_voice(const QString& option) {
    if (conversation_id_.isEmpty() || turn_id_.isEmpty() || confirmation_id_.isEmpty()) return;
    if (option != QLatin1String("confirm") && option != QLatin1String("cancel")) return;
    send_json({
        {QStringLiteral("type"), QStringLiteral("assistant.confirm")},
        {QStringLiteral("conversation_id"), conversation_id_},
        {QStringLiteral("turn_id"), turn_id_},
        {QStringLiteral("confirmation_id"), confirmation_id_},
        {QStringLiteral("option"), option},
    });
    voice_ui_ = VoiceUi::Processing;
    voice_headline_ = QStringLiteral("正在提交修改。");
    voice_support_ = QStringLiteral("切换页面不会撤销已提交的操作。");
    emit changed();
    voice_timer_.start(45000);
}

QString GatewaySession::voice_phase_label() const {
    if (voice_ui_ == VoiceUi::Draft) return QStringLiteral("待核对 · 未发送");
    if (voice_ui_ == VoiceUi::Failed) return QStringLiteral("没有完成");
    if (voice_ui_ == VoiceUi::Uploading) return QStringLiteral("正在发送");
    if (voice_ui_ == VoiceUi::Recognizing) return QStringLiteral("正在识别");
    if (voice_ui_ == VoiceUi::Processing) return QStringLiteral("等待回复");
    if (voice_ui_ == VoiceUi::Reply) return QStringLiteral("已完成");
    if (voice_ui_ == VoiceUi::Confirm) return QStringLiteral("需要你确认");
    return QStringLiteral("待命");
}

void GatewaySession::show_voice_error(const QString& text) { fail_voice(text); }

void GatewaySession::fail_voice(const QString& text) {
    if(voice_appending_&&authenticated_){cancel_voice_append();voice_support_=text;emit changed();return;}
    qWarning()<<"voice failed"<<text;
    emit speech_cancelled();
    voice_timer_.stop();
    voice_ui_ = VoiceUi::Failed;
    voice_headline_ = QStringLiteral("这次没有完成");
    voice_support_ = text;
    emit changed();
}

void GatewaySession::finish_voice_timeout() {
    fail_voice(QStringLiteral("没有完成，请重试。"));
}

namespace {
QUrl project_base(const QString& endpoint) {
    const auto parsed = parse_endpoint(endpoint.toStdString());
    if (!parsed) return {};
    QUrl url;
    url.setScheme(QStringLiteral("https"));
    url.setHost(QString::fromStdString(parsed->host));
    url.setPort(9443);
    return url;
}
QSslConfiguration project_ssl() {
    QSslConfiguration config = QSslConfiguration::defaultConfiguration();
    const auto certs = QSslCertificate::fromPath(QStringLiteral("/var/lib/anyvia-display/lan-device.pem"), QSsl::Pem);
    if (!certs.isEmpty()) config.setCaCertificates(config.caCertificates() + certs);
    return config;
}
void trust_pinned(QNetworkReply* reply) {
    const auto pinned = QSslCertificate::fromPath(QStringLiteral("/var/lib/anyvia-display/lan-device.pem"), QSsl::Pem);
    QObject::connect(reply, &QNetworkReply::sslErrors, reply, [reply, pinned](const QList<QSslError>&) {
        const auto peer = reply->sslConfiguration().peerCertificate();
        if (!pinned.isEmpty() && !peer.isNull() && peer == pinned.first()) reply->ignoreSslErrors();
    });
}
}


QString GatewaySession::personal_binding() const {
    const QByteArray value=endpoint_.toUtf8()+QByteArray(1,'\0')+identity_.device_id.toUtf8()+QByteArray(1,'\0')+token_.toUtf8();
    return QString::fromLatin1(QCryptographicHash::hash(value,QCryptographicHash::Sha256).toHex());
}

bool GatewaySession::save_personal_receipt() {
    // Receipt identity only: no plaintext draft, token, model or target content on disk.
    QSaveFile file(creds_file_+QStringLiteral(".personal-receipt"));
    if (!file.open(QIODevice::WriteOnly) || !file.setPermissions(QFile::ReadOwner|QFile::WriteOwner)) return false;
    const QJsonObject value{{"version",1},{"binding",personal_binding()},{"original",personal_original_},{"expected",personal_boundary_}};
    const auto bytes=QJsonDocument(value).toJson(QJsonDocument::Compact);
    if (file.write(bytes)!=bytes.size()) return false;
    return file.commit();
}

void GatewaySession::restore_personal_receipt() {
    if (!personal_original_.isEmpty()) return;
    QFile file(creds_file_+QStringLiteral(".personal-receipt"));
    personal_storage_error_=false;
    if (!file.exists()) return;
    if (QFileInfo(file).isSymLink() || !file.open(QIODevice::ReadOnly) || file.size()>4096) {
        personal_storage_error_=true; personal_notice_=QStringLiteral("原请求记录无法核对，已阻止新发送。"); return;
    }
    const auto object=QJsonDocument::fromJson(file.readAll()).object();
    const auto original=object["original"].toObject(), expected=object["expected"].toObject();
    if (object["version"]!=QJsonValue(1) || object["binding"].toString()!=personal_binding()) {
        personal_storage_error_=true; personal_notice_=QStringLiteral("原请求属于另一设备身份，请先在主人端核对。"); return;
    }
    if (original.isEmpty() && expected.isEmpty()) return;
    if (original.size()!=3 || !personal_input::uuid(original["id"]) || !personal_input::uuid(original["requestId"]) ||
        !personal_input::uuid(original["permissionId"]) || !personal_input::boundary(expected)) {
        personal_storage_error_=true; personal_notice_=QStringLiteral("原请求记录损坏，已阻止新发送。"); return;
    }
    personal_original_=original; personal_boundary_=expected;
    personal_notice_=QStringLiteral("有待核对的原请求。只能查询回执，不会自动重发。");
}

QString GatewaySession::personal_description() const {
    const auto p=personal_permission_, t=p["target"].toObject(), c=p["caseScope"].toObject(), cost=p["perSubmission"].toObject();
    if (p.isEmpty()) return QStringLiteral("个人事项 · 精确许可 v3");
    return QStringLiteral("%1 · 事项 %2 / v%3\n%4 · %5\n每次最多 %6 %7 · 许可到 %8")
        .arg(p["label"].toString(),c["caseId"].toString(),QString::number(c["caseRevision"].toDouble(),'f',0),t["provider"].toString(),t["hostId"].toString(),
             QString::number(cost["maxCostMicros"].toDouble(),'f',0),cost["costUnit"].toString(),
             QDateTime::fromMSecsSinceEpoch(static_cast<qint64>(p["expiresAt"].toDouble())).toString("HH:mm"))
        +QStringLiteral("\n连接 %1 / v%2\n模型 %3").arg(t["connectionId"].toString(),QString::number(t["connectionRevision"].toDouble(),'f',0),
          t["modelTarget"].isObject()?t["modelTarget"].toObject()["modelId"].toString():QStringLiteral("原生订阅会话"));
}
bool GatewaySession::personal_can_input() const {
    return authenticated_ && !personal_busy_ && !personal_pending() && !personal_storage_error_ && personal_input::permission(personal_permission_);
}

void GatewaySession::refresh_personal_inputs() {
    if (!authenticated_ || personal_busy_) return;
    restore_personal_receipt();
    personal_request({{"action","catalog"}},true);
}

bool GatewaySession::select_personal_input(const QString& id) {
    if (!authenticated_ || personal_busy_ || personal_pending() || personal_storage_error_ || project_request_unresolved()) return false;
    if (voice_ui_==VoiceUi::Uploading || voice_ui_==VoiceUi::Recognizing || voice_ui_==VoiceUi::Processing || voice_ui_==VoiceUi::Draft) return false;
    for (const auto& v:personal_inputs_) {
        const auto p=v.toObject();
        if (p["id"].toString()!=id || !personal_input::permission(p)) continue;
        cancel_voice(); clear_project_result(); personal_permission_=p;
        personal_notice_=QStringLiteral("接着说。\n这次想推进什么？"); emit changed(); return true;
    }
    return false;
}
void GatewaySession::leave_personal_input() {
    cancel_voice(); personal_permission_={}; transcript_.clear();
}
bool GatewaySession::begin_personal_draft() {
    if (!authenticated_ || personal_busy_ || personal_pending() || personal_storage_error_ || !personal_input::permission(personal_permission_)) return false;
    cancel_voice(); transcript_.clear(); voice_ui_=VoiceUi::Draft; emit changed(); return true;
}
void GatewaySession::submit_personal_draft() {
    if (!authenticated_ || personal_busy_ || personal_pending() || personal_storage_error_ || voice_ui_!=VoiceUi::Draft ||
        !personal_input::permission(personal_permission_) || transcript_.trimmed().isEmpty() || transcript_.toUtf8().size()>4000) return;
    const auto id=[] {return QUuid::createUuid().toString(QUuid::WithoutBraces);};
    const auto target=personal_permission_["target"].toObject();
    QJsonObject input{{"id",id()},{"permissionId",personal_permission_["id"]},{"requestId",id()},
        {"draftId",id()},{"draftRevision",1},{"text",transcript_},
        {"route",QJsonObject{{"hostId",target["hostId"]},{"connectionId",target["connectionId"]}}}};
    personal_original_={{"id",input["id"]},{"permissionId",input["permissionId"]},{"requestId",input["requestId"]}};
    personal_boundary_=personal_permission_["expected"].toObject();
    if (!save_personal_receipt()) {
        personal_storage_error_=true; personal_notice_=QStringLiteral("未发送：无法保存原请求编号。请保留草稿并检查本机存储。"); emit changed(); return;
    }
    voice_ui_=VoiceUi::Idle; transcript_.clear();
    personal_request({{"action","submit"},{"input",input},{"expected",personal_boundary_}},false);
}
void GatewaySession::check_personal_receipt() {
    if (!authenticated_ || personal_busy_) return;
    restore_personal_receipt();
    if (!personal_pending() || personal_storage_error_) { emit changed(); return; }
    personal_request({{"action","status"},{"requestId",personal_original_["requestId"]},{"expected",personal_boundary_}},false);
}
void GatewaySession::personal_request(const QJsonObject& body, bool catalog) {
    if (!authenticated_ || personal_busy_) return;
    const auto base=project_base(endpoint_); if (!base.isValid()) return;
    QNetworkRequest req(base.resolved(QUrl(QStringLiteral("/v3/device/personal/input"))));
    req.setRawHeader("Authorization",QByteArray("Bearer ")+token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id",identity_.device_id.toUtf8());
    req.setRawHeader("Content-Type","application/json"); req.setRawHeader("Cache-Control","no-store");
    req.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);
    req.setSslConfiguration(project_ssl());
    personal_busy_=true;
    personal_notice_=catalog ? QStringLiteral("正在读取明确授予本机的事项许可…") : QStringLiteral("正在核对原请求；不代表 Agent 已完成。"); emit changed();
    const auto payload=QJsonDocument(body).toJson(QJsonDocument::Compact);
    req.setAttribute(QNetworkRequest::DoNotBufferUploadDataAttribute,true);
    req.setHeader(QNetworkRequest::ContentLengthHeader,payload.size());
    auto* upload=new OnceUploadBody(payload,this);
    auto* reply=http_.post(req,upload); upload->setParent(reply);
    personal_http_=reply; reply->setReadBufferSize(65537); trust_pinned(reply);
    const auto generation=personal_view_generation_; const int epoch=epoch_;
    const auto original=personal_original_;
    auto bytes=std::make_shared<QByteArray>();
    connect(reply,&QIODevice::readyRead,reply,[reply,bytes] {
        bytes->append(reply->readAll()); if (bytes->size()>65536) reply->abort();
    });
    QTimer::singleShot(20000,reply,[reply]{if(!reply->isFinished())reply->abort();});
    connect(reply,&QNetworkReply::finished,this,[this,reply,bytes,catalog,generation,epoch,original]{
        reply->deleteLater();
        if (generation!=personal_view_generation_ || epoch!=epoch_ || !authenticated_) return;
        personal_busy_=false; bytes->append(reply->readAll());
        const auto value=QJsonDocument::fromJson(*bytes).object();
        if (reply->error()!=QNetworkReply::NoError || reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt()!=200 || bytes->size()>65536) {
            if (catalog) personal_inputs_={};
            personal_notice_=catalog ? QStringLiteral("无法读取个人许可；不会替换成其他接收方。") : QStringLiteral("原请求回执未知。保留原编号，仅允许继续核对。");
            emit changed(); return;
        }
        if (catalog) {
            const auto permissions=value["permissions"].toArray(); QSet<QString> seen;
            bool valid=value["version"]==QJsonValue(1) && value["permissions"].isArray() && permissions.size()<=32;
            for (const auto& v:permissions) {
                const auto p=v.toObject(); const auto id=p["id"].toString();
                if (!personal_input::permission(p) || seen.contains(id)) valid=false;
                seen.insert(id);
            }
            personal_inputs_=valid ? permissions : QJsonArray();
            personal_notice_=valid ? QStringLiteral("请选择精确事项、接收方与费用许可；不默认选择。") : QStringLiteral("许可目录不完整或已过期，未接受。");
        } else if (!personal_input::receipt(value,original)) {
            personal_notice_=QStringLiteral("回执与原请求不匹配；状态仍未知。");
        } else {
            const auto state=value["state"].toString();
            const QMap<QString,QString> labels{{"prepared","准备中"},{"pending","等待接收"},{"admitted","已准入"},{"acknowledged","已确认接收"},{"unknown","未知"},{"cancelled","已取消"},{"failed","未发送成功"}};
            personal_notice_=QStringLiteral("%1\n原请求 %2\n执行结果未证实；这不是完成回执。").arg(labels.value(state),original["requestId"].toString());
            if (QStringList{"acknowledged","cancelled","failed"}.contains(state)) {
                personal_original_={}; personal_boundary_={};
                if (!save_personal_receipt()) { personal_original_=original; personal_storage_error_=true; personal_notice_+=QStringLiteral("\n本机回执记录未更新，暂不允许新发送。"); }
            }
        }
        emit changed();
    });
}

void GatewaySession::refresh_projects() {
    const QUrl base = project_base(endpoint_);
    if (!base.isValid() || token_.isEmpty()) {
        project_notice_ = QStringLiteral("尚未连接，不能读取项目");
        emit changed();
        return;
    }
    QNetworkRequest req(base.resolved(QUrl(QStringLiteral("/v2/agent-input/catalog"))));
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol);
    req.setSslConfiguration(project_ssl());
    auto* reply = http_.get(req);
    trust_pinned(reply);
    const auto view_generation = personal_view_generation_;
    const int epoch = epoch_;
    connect(reply, &QNetworkReply::finished, this, [this, reply, view_generation, epoch] {
        reply->deleteLater();
        if (view_generation != personal_view_generation_ || epoch != epoch_) return;
        const auto object = QJsonDocument::fromJson(reply->readAll()).object();
        if (reply->error() != QNetworkReply::NoError || reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt() != 200) {
            project_notice_ = QStringLiteral("无法读取项目");
        } else {
            projects_ = object.value(QStringLiteral("projects")).toArray();
            project_sessions_ = object.value(QStringLiteral("sessions")).toArray();
            project_notice_ = projects_.isEmpty() ? QStringLiteral("尚无项目提问授权") : QStringLiteral("选择项目后再说");
        }
        emit changed();
    });
}

void GatewaySession::submit_project(const QString& text, const QString& project_id, const QString& revision, const QString& session_id) {
    const QUrl base = project_base(endpoint_);
    if (!authenticated_ || !pending_request_.isEmpty() || !base.isValid() || token_.isEmpty() || text.trimmed().isEmpty()) return;
    if (session_id.isEmpty() && (project_id.isEmpty() || revision.isEmpty())) return;
    QJsonObject body{{QStringLiteral("request_id"), QUuid::createUuid().toString(QUuid::WithoutBraces)}, {QStringLiteral("text"), text.trimmed()}};
    if (!session_id.isEmpty()) body.insert(QStringLiteral("session_id"), session_id);
    else {
        body.insert(QStringLiteral("project_id"), project_id);
        body.insert(QStringLiteral("workspace_revision"), revision);
    }
    pending_request_ = body.value(QStringLiteral("request_id")).toString();
    pending_request_session_ = session_id;
    pending_request_body_ = body;
    qInfo()<<"project request confirmed"<<pending_request_;
    post_project_request();
}

bool GatewaySession::accept_project_receipt(const QJsonObject& object) {
    const QString session = object.value(QStringLiteral("session_id")).toString();
    const QString state = object.value(QStringLiteral("state")).toString();
    const QStringList states{QStringLiteral("queued"), QStringLiteral("dispatching"), QStringLiteral("delivered"),
        QStringLiteral("completed"), QStringLiteral("delivery_unknown"), QStringLiteral("cancelled"),
        QStringLiteral("expired"), QStringLiteral("failed")};
    if (pending_request_.isEmpty() || object.value(QStringLiteral("id")).toString() != pending_request_ ||
        session.isEmpty() || (!pending_request_session_.isEmpty() && session != pending_request_session_) || !states.contains(state)) return false;
    active_project_session_ = session;
    project_result_revision_ = 0;
    active_project_request_ = pending_request_;
    pending_request_.clear(); pending_request_session_.clear(); pending_request_body_ = {};
    retry_allowed_ = false;
    project_notice_ = state == QLatin1String("completed") ? QStringLiteral("原请求已完成")
        : state == QLatin1String("delivery_unknown") ? QStringLiteral("送达待核对 · 不会自动重发")
        : state == QLatin1String("delivered") ? QStringLiteral("接收方已收到 · 尚不代表完成")
        : state == QLatin1String("failed") ? QStringLiteral("原请求未完成")
        : state == QLatin1String("expired") ? QStringLiteral("原请求已过期")
        : state == QLatin1String("cancelled") ? QStringLiteral("原请求已撤回") : QStringLiteral("原请求已入队 · 等待执行");
    voice_headline_ = project_notice_; voice_support_.clear();
    voice_ui_ = VoiceUi::Reply;
    reply_text_ = project_notice_;
    refresh_project_queue(session);
    return true;
}

void GatewaySession::post_project_request() {
    if (!authenticated_ || request_in_flight_ || pending_request_body_.isEmpty()) return;
    request_in_flight_ = true; retry_allowed_ = false;
    const QUrl base = project_base(endpoint_);
    QNetworkRequest req(base.resolved(QUrl(QStringLiteral("/v2/agent-input/requests"))));
    req.setHeader(QNetworkRequest::ContentTypeHeader, QStringLiteral("application/json"));
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol);
    req.setSslConfiguration(project_ssl());
    auto* reply = http_.post(req, QJsonDocument(pending_request_body_).toJson(QJsonDocument::Compact));
    QTimer::singleShot(30000, reply, [reply] { if (!reply->isFinished()) reply->abort(); });
    trust_pinned(reply);
    const auto view_generation = personal_view_generation_;
    const int epoch = epoch_;
    connect(reply, &QNetworkReply::finished, this, [this, reply, view_generation, epoch] {
        reply->deleteLater();
        if (view_generation != personal_view_generation_ || epoch != epoch_) return;
        request_in_flight_ = false;
        const auto object = QJsonDocument::fromJson(reply->readAll()).object();
        project_voice_ = false;
        if (reply->error() != QNetworkReply::NoError || !accept_project_receipt(object)) {
            project_notice_ = QStringLiteral("结果未知 · 先核对原请求，不会自动重发");
            voice_ui_ = VoiceUi::Reply;
            voice_headline_ = QStringLiteral("正在等待可靠回执");
            voice_support_ = project_notice_;
            reply_text_ = project_notice_;
        }
        emit changed();
    });
}

void GatewaySession::check_project_receipt() {
    if (!authenticated_ || pending_request_.isEmpty() || request_in_flight_) return;
    QUrl url = project_base(endpoint_).resolved(QUrl(QStringLiteral("/v2/agent-input/request")));
    QUrlQuery query; query.addQueryItem(QStringLiteral("request_id"), pending_request_); url.setQuery(query);
    QNetworkRequest req(url);
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol); req.setSslConfiguration(project_ssl());
    request_in_flight_ = true; retry_allowed_ = false;
    auto* reply = http_.get(req); trust_pinned(reply);
    QTimer::singleShot(30000, reply, [reply] { if (!reply->isFinished()) reply->abort(); });
    const auto view_generation = personal_view_generation_; const int epoch = epoch_;
    connect(reply, &QNetworkReply::finished, this, [this, reply, view_generation, epoch] {
        reply->deleteLater();
        if (view_generation != personal_view_generation_ || epoch != epoch_) return;
        request_in_flight_ = false;
        const int status = reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt();
        const auto object = QJsonDocument::fromJson(reply->readAll()).object();
        if (status == 404) {
            retry_allowed_ = !pending_request_body_.isEmpty();
            project_notice_ = retry_allowed_ ? QStringLiteral("原请求不存在 · 可明确重试同一请求")
                : QStringLiteral("原请求不存在 · 原草稿已随公共待机清除");
            if (!retry_allowed_) { pending_request_.clear(); pending_request_session_.clear(); }
        } else if (reply->error() != QNetworkReply::NoError || status != 200 || !accept_project_receipt(object)) {
            project_notice_ = QStringLiteral("回执仍未知 · 保留原请求，不会自动重发");
        }
        reply_text_ = project_notice_;
        emit changed();
    });
}

void GatewaySession::retry_project_request() {
    if (project_retry_allowed()) post_project_request();
}

void GatewaySession::clear_project_result() {
    if (project_request_unresolved()) return;
    cancel_voice();
    reply_text_.clear(); transcript_.clear(); project_queue_text_.clear();
    active_project_session_.clear(); active_project_request_.clear(); project_result_revision_ = 0;
    emit changed();
}

void GatewaySession::refresh_project_queue(const QString& session_id) {
    const QUrl base = project_base(endpoint_);
    if (!base.isValid() || token_.isEmpty() || session_id.isEmpty()) return;
    QUrl url = base.resolved(QUrl(QStringLiteral("/v2/agent-input/queue")));
    QUrlQuery query; query.addQueryItem(QStringLiteral("session_id"), session_id); url.setQuery(query);
    QNetworkRequest req(url);
    req.setRawHeader("Authorization", QByteArray("Bearer ") + token_.toUtf8());
    req.setRawHeader("X-Octo-Device-Id", identity_.device_id.toUtf8());
    req.setRawHeader("Octoooo-Protocol-Version", kProtocol);
    req.setSslConfiguration(project_ssl());
    auto* reply = http_.get(req);
    trust_pinned(reply);
    const auto view_generation = personal_view_generation_;
    const int epoch = epoch_;
    connect(reply, &QNetworkReply::finished, this, [this, reply, view_generation, epoch, session_id] {
        reply->deleteLater();
        if (view_generation != personal_view_generation_ || epoch != epoch_) return;
        const auto object = QJsonDocument::fromJson(reply->readAll()).object();
        if (reply->error() != QNetworkReply::NoError ||
            object.value(QStringLiteral("session")).toObject().value(QStringLiteral("id")).toString() != session_id ||
            session_id != active_project_session_) return;
        const auto messages = object.value(QStringLiteral("messages")).toArray();
        QJsonObject last;
        for (const auto& value : messages) {
            const auto message = value.toObject();
            if (message.value(QStringLiteral("id")).toString() == active_project_request_ &&
                message.value(QStringLiteral("session_id")).toString() == session_id) last = message;
        }
        if (last.isEmpty()) return;
        const auto state = last.value(QStringLiteral("state")).toString();
        const QString label = state == QLatin1String("queued") ? QStringLiteral("已排队")
            : state == QLatin1String("dispatching") ? QStringLiteral("正在发送")
            : state == QLatin1String("delivered") ? QStringLiteral("项目已接收")
            : state == QLatin1String("completed") ? QStringLiteral("已完成")
            : state == QLatin1String("delivery_unknown") ? QStringLiteral("送达待核对 · 不会自动重发")
            : state == QLatin1String("cancelled") ? QStringLiteral("已撤回")
            : state == QLatin1String("expired") ? QStringLiteral("已过期")
            : state == QLatin1String("failed") ? QStringLiteral("未完成")
            : state;
        const auto result = last.value(QStringLiteral("result")).toString();
        const int revision = state == QLatin1String("completed") && !result.isEmpty() ? last.value(QStringLiteral("revision")).toInt() : 0;
        if (project_result_revision_ != revision) emit speech_cancelled();
        project_result_revision_ = revision;
        project_queue_text_ = result.isEmpty() ? label : label + QStringLiteral(" · ") + result;
        emit changed();
    });
}

}  // namespace anyvia::display
