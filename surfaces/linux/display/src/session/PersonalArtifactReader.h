#pragma once
#include "session/GatewaySession.h"
#include "session/PersonalInputContract.h"
#include "platform/Endpoint.h"
#include <QBuffer>
#include <QCryptographicHash>
#include <QImageReader>
#include <QJsonDocument>
#include <QNetworkReply>
#include <QSslCertificate>
#include <QSslConfiguration>
#include <QSslError>
#include <QUrlQuery>
#include <functional>
#include <memory>

namespace anyvia::display {
// A personal input permission never grants file bytes. Every preview below uses
// a separate device artifact grant, its fixed hash, and pre/post read checks.
class PersonalArtifactReader final : public QObject {
    friend class SpeechOutputTest;
public:
    struct Preview { QJsonObject ref; QString text; QImage image; };
    explicit PersonalArtifactReader(GatewaySession* session,QObject* parent=nullptr):QObject(parent),session_(session) {
        connect(session_,&GatewaySession::changed,this,[this] {
            if(active_ && (!session_->is_authenticated() || session_->personal_case()!=case_ || session_->personal_space()!=space_)) clear();
        });
        expiry_.setInterval(1000);
        connect(&expiry_,&QTimer::timeout,this,[this] {
            for(const auto& p:previews_) if(!valid(p.ref)){clear();return;}
        }); expiry_.start();
    }
    std::function<void()> changed;
    bool active() const{return active_;}
    bool busy() const{return busy_;}
    QString notice() const{return notice_;}
    const QJsonArray& refs() const{return refs_;}
    const QVector<Preview>& previews() const{return previews_;}
    void clear() {
        ++generation_; if(reply_){reply_->abort();reply_.clear();}
        active_=busy_=false; refs_={}; previews_.clear(); notice_.clear(); space_.clear(); case_.clear(); notify();
    }
    void refresh() {
        clear(); if(!session_->is_authenticated() || !session_->personal_selected())return;
        space_=session_->personal_space(); case_=session_->personal_case(); active_=busy_=true; notice_=QStringLiteral("正在读取单独授予本机的成果…"); notify();
        get(QStringLiteral("/v3/device/personal/artifacts"),262144,[this](const QByteArray& bytes) {
            const auto object=QJsonDocument::fromJson(bytes).object(); const auto list=object["artifacts"].toArray();
            if(object["version"]!=QJsonValue(1) || !object["artifacts"].isArray() || list.size()>64){fail();return;}
            QSet<QString> ids;
            for(const auto& v:list){const auto ref=v.toObject();
                if(!valid(ref) || ids.contains(ref["grantId"].toString())){fail();return;} ids.insert(ref["grantId"].toString());
                if(matches(ref))refs_.append(ref);
            }
            busy_=false; notice_=refs_.isEmpty()?QStringLiteral("这件事尚未取得本机成果读取许可。"):QStringLiteral("选择固定版本；不推断哪个版本最新。"); notify();
        });
    }
    void open(const QJsonObject& ref,bool compare=false) {
        if(busy_ || !active_ || !valid(ref) || !matches(ref))return;
        if(ref["byteLength"].toDouble()>1048576){notice_=QStringLiteral("超过 1 MiB，请在本人电脑成果页查看。");notify();return;}
        const QString mime=ref["mimeType"].toString().section(';',0,0).trimmed().toLower();
        if(!QStringList{"text/plain","text/markdown","text/csv","application/json","image/png","image/jpeg","image/webp"}.contains(mime)) {
            notice_=QStringLiteral("此格式请在本人电脑成果页查看；智慧屏不会执行附件。");notify();return;
        }
        const bool pair=compare && previews_.size()==1 && previews_[0].ref["artifactId"]==ref["artifactId"] && previews_[0].ref["versionId"]!=ref["versionId"];
        const auto previous=pair?std::make_shared<Preview>(previews_[0]):std::shared_ptr<Preview>();
        previews_.clear(); busy_=true; notice_=QStringLiteral("正在核对原版本与读取许可…");notify();
        verify(ref,[this,ref,mime,previous] {
            get(path(ref)+QStringLiteral("&content=1"),ref["byteLength"].toInt(),[this,ref,mime,previous](const QByteArray& bytes) {
                if(bytes.size()!=ref["byteLength"].toInt() || QString::fromLatin1(QCryptographicHash::hash(bytes,QCryptographicHash::Sha256).toHex())!=ref["sha256"].toString()){fail();return;}
                auto next=std::make_shared<Preview>();next->ref=ref;
                if(mime.startsWith("image/")) {
                    QBuffer input;input.setData(bytes);input.open(QIODevice::ReadOnly);QImageReader reader(&input);
                    const auto size=reader.size();
                    if(!size.isValid() || size.width()>4096 || size.height()>4096){fail();return;}
                    next->image=reader.read();if(next->image.isNull()){fail();return;}
                } else next->text=QString::fromUtf8(bytes);
                verify(ref,[this,next,previous]{
                    if(previous)verify(previous->ref,[this,next,previous]{previews_={*previous,*next};busy_=false;notice_=QStringLiteral("两个固定版本；均已复核读取许可。");notify();});
                    else{previews_={*next};busy_=false;notice_=QStringLiteral("固定版本已校验；来源是否受控见版本信息。");notify();}
                });
            });
        });
    }
private:
    static bool valid(const QJsonObject& ref) {
        static const QRegularExpression hash(QStringLiteral("^[a-f0-9]{64}$"));
        return personal_input::uuid(ref["grantId"]) && personal_input::integer(ref["grantRevision"],1) &&
            personal_input::text(ref["spaceId"]) && (ref["caseId"].isNull() || personal_input::uuid(ref["caseId"])) &&
            personal_input::uuid(ref["artifactId"]) && personal_input::uuid(ref["versionId"]) && hash.match(ref["sha256"].toString()).hasMatch() &&
            personal_input::text(ref["title"],4096) && personal_input::text(ref["fileName"],4096) && personal_input::text(ref["mimeType"],128) &&
            personal_input::integer(ref["byteLength"],1) && ref["byteLength"].toDouble()<=16777216 && personal_input::integer(ref["expiresAt"],1) && ref["expiresAt"].toDouble()>QDateTime::currentMSecsSinceEpoch() &&
            QStringList{"owner_import","agent_output"}.contains(ref["sourceKind"].toString()) && QStringList{"verified","unverified"}.contains(ref["sourceControl"].toString());
    }
    bool matches(const QJsonObject& ref)const{return ref["spaceId"].toString()==space_ && ref["caseId"].toString()==case_;}
    QString path(const QJsonObject& ref)const{return QStringLiteral("/v3/device/personal/artifacts?grantId=")+ref["grantId"].toString();}
    void verify(const QJsonObject& ref,std::function<void()> next) {
        if(!valid(ref) || !matches(ref)){fail();return;}
        get(path(ref),16384,[this,ref,next](const QByteArray& bytes){
            if(QJsonDocument::fromJson(bytes).object()!=ref || !valid(ref)){fail();return;}next();
        });
    }
    void get(const QString& path,int maximum,std::function<void(const QByteArray&)> done) {
        const auto endpoint=parse_endpoint(session_->endpoint().toStdString());
        if(!endpoint || !session_->is_authenticated() || session_->personal_space()!=space_ || session_->personal_case()!=case_){fail();return;}
        QUrl base; base.setScheme("https");base.setHost(QString::fromStdString(endpoint->host));base.setPort(9443);
        QNetworkRequest request(base.resolved(QUrl(path)));
        request.setRawHeader("Authorization",QByteArray("Bearer ")+session_->device_token().toUtf8());request.setRawHeader("X-Octo-Device-Id",session_->device_id().toUtf8());
        request.setRawHeader("Cache-Control","no-store");request.setAttribute(QNetworkRequest::RedirectPolicyAttribute,QNetworkRequest::ManualRedirectPolicy);
        const auto pinned=QSslCertificate::fromPath(QStringLiteral("/var/lib/anyvia-display/lan-device.pem"));
        auto ssl=QSslConfiguration::defaultConfiguration();ssl.setCaCertificates(ssl.caCertificates()+pinned);request.setSslConfiguration(ssl);
        auto* reply=network_.get(request);reply_=reply;reply->setReadBufferSize(maximum+1);
        connect(reply,&QNetworkReply::sslErrors,reply,[reply,pinned](const QList<QSslError>&){if(!pinned.isEmpty() && reply->sslConfiguration().peerCertificate()==pinned.first())reply->ignoreSslErrors();});
        const auto generation=generation_;auto bytes=std::make_shared<QByteArray>();
        connect(reply,&QIODevice::readyRead,reply,[reply,bytes,maximum]{bytes->append(reply->readAll());if(bytes->size()>maximum)reply->abort();});
        QTimer::singleShot(20000,reply,[reply]{if(!reply->isFinished())reply->abort();});
        connect(reply,&QNetworkReply::finished,this,[this,reply,bytes,maximum,generation,done]{
            reply->deleteLater();if(generation!=generation_)return;bytes->append(reply->readAll());
            if(!session_->is_authenticated() || session_->personal_space()!=space_ || session_->personal_case()!=case_ ||
                reply->error()!=QNetworkReply::NoError || reply->attribute(QNetworkRequest::HttpStatusCodeAttribute).toInt()!=200 || bytes->size()>maximum){fail();return;}
            done(*bytes);
        });
    }
    void fail(){previews_.clear();refs_={};busy_=false;notice_=QStringLiteral("成果未取得或读取许可已变化；内容已清除。");notify();}
    void notify(){if(changed)changed();}
    GatewaySession* session_;
    QNetworkAccessManager network_;
    QPointer<QNetworkReply> reply_;
    QTimer expiry_;
    quint64 generation_=0;
    QString space_,case_,notice_;
    bool active_=false,busy_=false;
    QJsonArray refs_;
    QVector<Preview> previews_;
};
} // namespace anyvia::display
