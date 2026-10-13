#include "audio/SpeechOutput.h"
#include "session/PersonalInputContract.h"
#include "session/PersonalArtifactReader.h"
#include <QTest>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryDir>
#include <QFile>
#include <QBuffer>
#include <QSslSocket>
#include <QSslKey>
#include <QProcess>
#include <QNetworkInterface>
#include <QDir>
#include <functional>

namespace anyvia::display {
class PersonalTlsFixture : public QTcpServer {
public:
    QSslCertificate certificate; QSslKey key;
    QList<QJsonObject> requests;
    QJsonObject submitted;
    std::function<QByteArray(const QString&)> getResponse;
    QStringList gets;
    bool loseSubmit=false;
    int delay=0;
    std::function<QJsonObject(const QJsonObject&)> response;
protected:
    void incomingConnection(qintptr descriptor) override {
        auto* socket=new QSslSocket(this); socket->setSocketDescriptor(descriptor);
        socket->setLocalCertificate(certificate); socket->setPrivateKey(key);
        socket->setPeerVerifyMode(QSslSocket::VerifyNone);
        auto bytes=std::make_shared<QByteArray>(); auto handled=std::make_shared<bool>(false);
        connect(socket,&QSslSocket::readyRead,socket,[this,socket,bytes,handled] {
            if (*handled) return;
            bytes->append(socket->readAll()); const int split=bytes->indexOf("\r\n\r\n"); if(split<0)return;
            const auto header=bytes->left(split); int length=header.startsWith("GET ")?0:-1;
            for(const auto& line:header.split('\n')) if(line.toLower().startsWith("content-length:")) length=line.mid(15).trimmed().toInt();
            if(length<0 || bytes->size()<split+4+length)return;
            *handled=true;
            if(!header.contains("Bearer synthetic-token")){socket->abort();return;}
            if(header.startsWith("GET ") && getResponse) {
                const auto path=QString::fromLatin1(header.split(' ').value(1));gets.append(path);const auto body=getResponse(path);
                QTimer::singleShot(delay,socket,[socket,body]{socket->write("HTTP/1.1 200 OK\r\nContent-Length: "+QByteArray::number(body.size())+"\r\nConnection: close\r\n\r\n"+body);socket->disconnectFromHost();});
                return;
            }
            if(!header.startsWith("POST /v3/device/personal/input ")) {socket->abort(); return;}
            const auto request=QJsonDocument::fromJson(bytes->mid(split+4,length)).object(); requests.append(request);
            if(request["action"]==QJsonValue("submit")) {
                submitted=request;
                if(loseSubmit){socket->abort();return;}
            }
            const auto body=QJsonDocument(response(request)).toJson(QJsonDocument::Compact);
            QTimer::singleShot(delay,socket,[socket,body]{
                socket->write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: "+QByteArray::number(body.size())+"\r\n\r\n"+body);
                socket->disconnectFromHost();
            });
        });
        connect(socket,&QSslSocket::disconnected,socket,&QObject::deleteLater);
        socket->startServerEncryption();
    }
};
class SpeechOutputTest : public QObject {
    Q_OBJECT
    QTcpServer server;
    QStringList paths;
    QByteArray references = "{}";
    QList<QJsonObject> submissions;
    bool holdReferences = false;
    bool enabled = true;
    bool holdRenew = false;
    QByteArray png;
    QString root() const { return QStringLiteral("http://127.0.0.1:%1").arg(server.serverPort()); }
    void bind(GatewaySession& session) {
        session.endpoint_ = root(); session.token_ = QStringLiteral("synthetic-token"); session.authenticated_ = true;
    }
    QJsonObject personalPermission() const {
        return {{"id","10000000-0000-4000-8000-000000000001"},{"revision",1},{"label","Synthetic case"},{"spaceId","synthetic-space"},
          {"expected",QJsonObject{{"nodeId","synthetic-node"},{"authorityEpoch",1},{"vaultGeneration",1},{"restrictionSequence",0}}},
          {"target",QJsonObject{{"hostId","synthetic-host"},{"connectionId","10000000-0000-4000-8000-000000000002"},{"connectionRevision",1},{"connectionEpoch",1},{"provider","claude"}}},
          {"caseScope",QJsonObject{{"caseId","10000000-0000-4000-8000-000000000003"},{"caseRevision",2},{"controlGeneration",1},{"hardConstraintsRevision",1}}},
          {"expiresAt",static_cast<double>(QDateTime::currentMSecsSinceEpoch()+60000)},{"maxSubmissions",2},
          {"perSubmission",QJsonObject{{"maxRequests",1},{"maxCostMicros",1000000},{"costUnit","prompt-request"}}}};
    }
private slots:
    void personalTlsLostReceiptRestartAndPrivacy() {
        QVERIFY(qEnvironmentVariable("ANYVIA_ISOLATED_NATIVE_TEST")=="1");
        QTemporaryDir dir; const auto certPath=dir.filePath("certificate.pem"),keyPath=dir.filePath("key.pem");
        QProcess openssl;
        openssl.start("openssl",{"req","-x509","-newkey","rsa:2048","-nodes","-keyout",keyPath,"-out",certPath,"-days","1","-subj","/CN=isolated-anyvia-test"});
        QVERIFY(openssl.waitForFinished(15000)); QCOMPARE(openssl.exitCode(),0);
        QFile certFile(certPath), keyFile(keyPath); QVERIFY(certFile.open(QIODevice::ReadOnly)); QVERIFY(keyFile.open(QIODevice::ReadOnly));
        const auto cert=certFile.readAll();
        QFile pinned("/var/lib/anyvia-display/lan-device.pem"); QVERIFY(pinned.open(QIODevice::WriteOnly|QIODevice::Truncate)); QCOMPARE(pinned.write(cert),qint64(cert.size())); pinned.close();
        PersonalTlsFixture tls; tls.certificate=QSslCertificate(cert); tls.key=QSslKey(keyFile.readAll(),QSsl::Rsa);
        QHostAddress address;
        for(const auto& candidate:QNetworkInterface::allAddresses()) if(candidate.protocol()==QAbstractSocket::IPv4Protocol && !candidate.isLoopback()) {address=candidate;break;}
        QVERIFY(!address.isNull()); QVERIFY(tls.listen(address,9443));
        auto permission=personalPermission();
        tls.response=[&](const QJsonObject& request)->QJsonObject {
            if(request["action"]==QJsonValue("catalog"))return {{"version",1},{"permissions",QJsonArray{permission}}};
            const auto input=tls.submitted["input"].toObject();
            return {{"version",1},{"requestId",input["requestId"]},{"submissionId",input["id"]},{"permissionId",input["permissionId"]},
              {"dispatchId",input["id"]},{"execution","not_attested"},{"state","acknowledged"}};
        };
        const auto file=dir.filePath("credentials"); const auto endpoint=QString("http://%1:8787").arg(address.toString());
        GatewaySession session({},file); bind(session); session.endpoint_=endpoint;
        session.refresh_personal_inputs(); QTRY_VERIFY_WITH_TIMEOUT(!session.personal_busy_,5000); QCOMPARE(session.personal_inputs().size(),1);
        QVERIFY(!session.personal_selected()); QVERIFY(session.select_personal_input(permission["id"].toString()));
        QVERIFY(session.begin_personal_draft()); QVERIFY(session.edit_voice_draft("private text for exact case"));
        tls.loseSubmit=true; session.send_voice_draft();
        QTRY_VERIFY_WITH_TIMEOUT(!tls.submitted.isEmpty(),5000); QTRY_VERIFY_WITH_TIMEOUT(!session.personal_busy_,5000);
        QVERIFY(session.personal_pending()); QCOMPARE(tls.submitted["expected"],permission["expected"]);
        QCOMPARE(tls.submitted["input"].toObject()["route"].toObject()["connectionId"],permission["target"].toObject()["connectionId"]);
        session.send_voice_draft(); QCOMPARE(tls.requests.size(),2);
        const auto original=session.personal_original_;
        session.clear_personal_view();
        GatewaySession restarted({},file); bind(restarted); restarted.endpoint_=endpoint;
        restarted.check_personal_receipt(); QTRY_VERIFY_WITH_TIMEOUT(!restarted.personal_busy_,5000);
        QCOMPARE(tls.requests.size(),3); QCOMPARE(tls.requests.last()["action"],QJsonValue("status"));
        QCOMPARE(tls.requests.last()["requestId"],original["requestId"]); QVERIFY(!restarted.personal_pending());
        QVERIFY(restarted.personal_notice().contains(QStringLiteral("执行结果未证实")));
        tls.delay=150; restarted.refresh_personal_inputs();
        QTRY_COMPARE_WITH_TIMEOUT(tls.requests.size(),4,5000); restarted.clear_personal_view(); QTest::qWait(200);
        QVERIFY(restarted.personal_inputs().isEmpty()); QVERIFY(restarted.personal_notice().isEmpty());
        tls.delay=0; restarted.personal_inputs_={permission}; QVERIFY(restarted.select_personal_input(permission["id"].toString()));
        const QByteArray content="fixed original text";
        QJsonObject first{{"grantId","20000000-0000-4000-8000-000000000001"},{"grantRevision",1},{"spaceId",permission["spaceId"]},
            {"caseId",permission["caseScope"].toObject()["caseId"]},{"artifactId","20000000-0000-4000-8000-000000000002"},
            {"versionId","20000000-0000-4000-8000-000000000003"},{"sha256",QString::fromLatin1(QCryptographicHash::hash(content,QCryptographicHash::Sha256).toHex())},
            {"title","Synthetic artifact"},{"fileName","result.txt"},{"mimeType","text/plain"},{"byteLength",content.size()},
            {"expiresAt",static_cast<double>(QDateTime::currentMSecsSinceEpoch()+60000)},{"sourceKind","agent_output"},{"sourceControl","unverified"}};
        auto second=first;second["grantId"]="20000000-0000-4000-8000-000000000004";second["versionId"]="20000000-0000-4000-8000-000000000005";
        auto other=first;other["grantId"]="20000000-0000-4000-8000-000000000006";other["caseId"]="20000000-0000-4000-8000-000000000007";
        bool corruptBytes=false,revokeAfterBytes=false;int byteReads=0;
        tls.getResponse=[&](const QString& path)->QByteArray {
            if(!path.contains('?'))return QJsonDocument(QJsonObject{{"version",1},{"artifacts",QJsonArray{first,second,other}}}).toJson();
            if(path.contains("content=1")){++byteReads;return corruptBytes?QByteArray("wrong fixed bytes"):content;}
            auto ref=path.contains(second["grantId"].toString())?second:first;
            if(revokeAfterBytes && byteReads>0)ref["grantRevision"]=2;
            return QJsonDocument(ref).toJson();
        };
        PersonalArtifactReader reader(&restarted);reader.refresh();QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);QCOMPARE(reader.refs().size(),2);
        reader.open(first);QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);QCOMPARE(reader.previews().size(),1);QCOMPARE(reader.previews()[0].text,QString::fromUtf8(content));
        reader.open(second,true);QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);QCOMPARE(reader.previews().size(),2);
        const auto lastCheck=QString("/v3/device/personal/artifacts?grantId=")+first["grantId"].toString();
        QCOMPARE(tls.gets.last(),lastCheck); // Compare revalidates the already-open version too.
        corruptBytes=true;reader.open(first);QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);QVERIFY(reader.previews().isEmpty());
        corruptBytes=false;byteReads=0;revokeAfterBytes=true;reader.refresh();QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);
        reader.open(first);QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);QVERIFY(reader.previews().isEmpty());
        revokeAfterBytes=false;reader.refresh();QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);
        reader.open(first);QTRY_VERIFY_WITH_TIMEOUT(!reader.busy(),5000);QVERIFY(!reader.previews().isEmpty());
        restarted.authenticated_=false;emit restarted.changed();QVERIFY(!reader.active());QVERIFY(reader.previews().isEmpty());
        pinned.remove();
    }
    void personalExactPermissionAndReceiptContract() {
        auto p=personalPermission(); QVERIFY(personal_input::permission(p));
        auto expired=p; expired["expiresAt"]=1; QVERIFY(!personal_input::permission(expired));
        auto changed=p; auto target=changed["target"].toObject(); target["connectionEpoch"]=0;
        changed["target"]=target; QVERIFY(!personal_input::permission(changed));
        changed=p; changed["allowedParts"]=QJsonArray{"image"}; QVERIFY(!personal_input::permission(changed));
        const QJsonObject original{{"id","10000000-0000-4000-8000-000000000004"},{"requestId","10000000-0000-4000-8000-000000000005"},{"permissionId",p["id"]}};
        QJsonObject receipt{{"version",1},{"requestId",original["requestId"]},{"submissionId",original["id"]},{"permissionId",p["id"]},{"dispatchId",QJsonValue(QJsonValue::Null)},{"execution","not_attested"},{"state","acknowledged"}};
        QVERIFY(personal_input::receipt(receipt,original));
        receipt["execution"]="completed"; QVERIFY(!personal_input::receipt(receipt,original));
        receipt["execution"]="not_attested"; receipt["requestId"]=original["id"]; QVERIFY(!personal_input::receipt(receipt,original));
    }
    void personalReceiptRestartKeepsOnlyOpaqueIdentityAndBlocksCorruption() {
        QTemporaryDir dir; const auto file=dir.filePath("credentials");
        GatewaySession session({},file); bind(session);
        session.personal_inputs_={personalPermission()};
        QVERIFY(session.select_personal_input(personalPermission()["id"].toString()));
        QVERIFY(session.begin_personal_draft()); QVERIFY(session.edit_voice_draft("PRIVATE_DRAFT_NEVER_PERSIST"));
        session.personal_original_={{"id","10000000-0000-4000-8000-000000000004"},{"requestId","10000000-0000-4000-8000-000000000005"},{"permissionId",personalPermission()["id"]}};
        session.personal_boundary_=personalPermission()["expected"].toObject(); QVERIFY(session.save_personal_receipt());
        QFile record(file+".personal-receipt"); QVERIFY(record.open(QIODevice::ReadOnly)); const auto bytes=record.readAll(); record.close();
        QVERIFY(!bytes.contains("PRIVATE_DRAFT_NEVER_PERSIST")); QVERIFY(!bytes.contains("synthetic-token"));
        GatewaySession restored({},file); bind(restored); restored.restore_personal_receipt();
        QCOMPARE(restored.personal_original_,session.personal_original_); QVERIFY(restored.personal_pending());
        restored.personal_inputs_={personalPermission()}; QVERIFY(!restored.select_personal_input(personalPermission()["id"].toString()));
        session.clear_personal_view(); QVERIFY(session.transcript().isEmpty()); QVERIFY(!session.personal_selected());
        QVERIFY(record.open(QIODevice::WriteOnly|QIODevice::Truncate)); record.write("bad"); record.close();
        GatewaySession corrupt({},file); bind(corrupt); corrupt.restore_personal_receipt();
        QVERIFY(corrupt.personal_storage_error_); corrupt.personal_inputs_={personalPermission()};
        QVERIFY(!corrupt.select_personal_input(personalPermission()["id"].toString()));
    }
    void personalRecognitionIsEditableAndNeverDispatches() {
        QTemporaryDir dir; GatewaySession session({},dir.filePath("credentials")); bind(session);
        session.personal_inputs_={personalPermission()}; QVERIFY(session.select_personal_input(personalPermission()["id"].toString()));
        session.personal_voice_=true; session.audio_id_="personal-audio";
        const int before=paths.size();
        session.handle_audio_result({{"audio_id","personal-audio"},{"status","recognized"},{"text","核对否定词，不要发布"}});
        QCOMPARE(session.voice_ui(),VoiceUi::Draft); QVERIFY(session.edit_voice_draft("只改草稿，不发布"));
        QTest::qWait(30); QCOMPARE(paths.size(),before); QVERIFY(!session.personal_pending());
        session.clear_personal_view(); session.send_voice_draft(); QTest::qWait(30); QCOMPARE(paths.size(),before);
    }
    void keyboard_draft_requires_one_target_and_explicit_dispatch() {
        QTemporaryDir dir;
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        const int before = paths.size();
        QVERIFY(!session.begin_text_draft({}, {}, {}));
        QVERIFY(!session.begin_text_draft("project", "revision", "session"));
        QVERIFY(session.begin_text_draft({}, {}, "chosen-session"));
        QVERIFY(session.edit_voice_draft(QStringLiteral("修订后🙂")));
        QCOMPARE(session.transcript(), QStringLiteral("修订后🙂"));
        QVERIFY(!session.edit_voice_draft(QString(4001, QChar('x'))));
        QCOMPARE(session.transcript(), QStringLiteral("修订后🙂"));
        QTest::qWait(30);
        QCOMPARE(paths.size(), before);
        session.clear_personal_view();
        QVERIFY(!session.edit_voice_draft("late edit"));
        QVERIFY(session.transcript().isEmpty());
        session.send_voice_draft();
        QTest::qWait(30);
        QCOMPARE(paths.size(), before);
        session.pending_request_ = "unresolved";
        QVERIFY(!session.begin_text_draft({}, {}, "another-session"));
    }
    void project_receipt_is_bound_to_original_request_and_session() {
        QTemporaryDir dir;
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        session.pending_request_ = QStringLiteral("original-request");
        session.pending_request_session_ = QStringLiteral("original-session");
        session.pending_request_body_ = {{"request_id", "original-request"}, {"text", "private draft"}};
        QVERIFY(!session.accept_project_receipt({{"id", "other-request"}, {"session_id", "original-session"}, {"state", "queued"}}));
        QVERIFY(!session.accept_project_receipt({{"id", "original-request"}, {"session_id", "other-session"}, {"state", "queued"}}));
        QVERIFY(!session.accept_project_receipt({{"id", "original-request"}, {"session_id", "original-session"}, {"state", "invented"}}));
        QVERIFY(session.project_request_unresolved());
        session.cancel_voice();
        QVERIFY(session.project_request_unresolved());
        session.clear_personal_view();
        QVERIFY(session.pending_request_body_.isEmpty());
        QVERIFY(session.project_request_unresolved());
        QVERIFY(!session.project_retry_allowed());
        QVERIFY(session.accept_project_receipt({{"id", "original-request"}, {"session_id", "original-session"}, {"state", "delivered"}}));
        QVERIFY(!session.project_request_unresolved());
        QVERIFY(session.reply_text().contains(QStringLiteral("尚不代表完成")));
        QCOMPARE(session.active_project_request_, QStringLiteral("original-request"));
    }
    void explicit_voice_draft_does_not_send_on_recognition() {
        QTemporaryDir dir;
        GatewaySession session({QStringLiteral("draft-test"), QStringLiteral("test"), {}, {}, {}, {}, {}}, dir.filePath("credentials"));
        bind(session);
        session.set_voice_review_required(true);
        session.project_voice_ = true;
        session.audio_id_ = QStringLiteral("draft-audio");
        session.pending_project_session_ = QStringLiteral("00000000-0000-4000-8000-000000000001");
        const int before = paths.size();
        const QJsonObject result{{"audio_id", "draft-audio"}, {"status", "recognized"}, {"text", "请整理当前事项"}};
        session.handle_audio_result(result);
        QCOMPARE(session.voice_ui(), VoiceUi::Draft);
        QTest::qWait(30);
        QCOMPARE(paths.size(), before);
        session.handle_audio_result(result);
        QCOMPARE(session.voice_ui(), VoiceUi::Draft);
        QCOMPARE(session.transcript(), QStringLiteral("请整理当前事项"));
        session.cancel_voice();
        session.send_voice_draft();
        QTest::qWait(30);
        QCOMPARE(paths.size(), before);
        session.handle_audio_result(result);
        QCOMPARE(session.voice_ui(), VoiceUi::Idle);
    }
    void initTestCase() {
        qputenv("ANYVIA_SPEECH_SOURCE", "gateway");
        QImage img(2, 2, QImage::Format_ARGB32); img.fill(Qt::red);
        QBuffer buffer(&png); buffer.open(QIODevice::WriteOnly); img.save(&buffer, "PNG");
        QVERIFY(server.listen(QHostAddress::LocalHost));
        connect(&server, &QTcpServer::newConnection, this, [this] {
            auto* socket = server.nextPendingConnection();
            connect(socket, &QTcpSocket::disconnected, socket, &QObject::deleteLater);
            auto bytes = std::make_shared<QByteArray>();
            connect(socket, &QTcpSocket::readyRead, this, [this, socket, bytes] {
                *bytes += socket->readAll();
                if (!bytes->contains("\r\n\r\n")) return;
                const int headerEnd = bytes->indexOf("\r\n\r\n");
                const auto length = QRegularExpression(QStringLiteral("(?i)content-length: ([0-9]+)")).match(QString::fromLatin1(bytes->left(headerEnd)));
                if (length.hasMatch() && bytes->size() < headerEnd + 4 + length.captured(1).toInt()) return;
                const QString path = QString::fromLatin1(bytes->split(' ').value(1));
                socket->disconnect(this); paths.append(path);
                if (holdRenew && path.endsWith("/renew")) return;
                if (holdReferences && path.endsWith("/references")) return;
                if (bytes->startsWith("POST ") && path.endsWith("/speech-jobs")) submissions.append(QJsonDocument::fromJson(bytes->mid(bytes->indexOf("\r\n\r\n") + 4)).object());
                QByteArray body = "{}";
                if (path.endsWith("/references")) body = references;
                else if (path.endsWith("/bootstrap")) body = enabled ? "{\"generation\":1,\"avatar\":{\"desired_enabled\":true,\"effective_enabled\":true,\"id\":\"fixture\",\"version\":1}}" : "{\"avatar\":{\"desired_enabled\":false,\"effective_enabled\":false}}";
                else if (path.endsWith("/speech-jobs")) body = "{\"jobs\":[{\"id\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"}]}";
                else if (path.endsWith("/manifest")) body = "{\"version\":1,\"poster\":\"poster.png\",\"assets\":[{\"path\":\"poster.png\"}]}";
                else if (path.contains("/assets/")) body = png;
                else if (path.contains("/audio/")) body = QByteArray(48, '\0');
                else if (path.endsWith("/start") || path.endsWith("/renew")) body = QJsonDocument(QJsonObject{{"may_play", true}, {"fence_id", "fixture-fence"}, {"expires_at", double(QDateTime::currentMSecsSinceEpoch()+1500)}}).toJson();
                else if (path.contains("/speech-jobs/")) body = "{\"state\":\"ready\"}";
                socket->write("HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: " + QByteArray::number(body.size()) + "\r\n\r\n" + body);
                socket->disconnectFromHost();
            });
        });
    }
    void init() { paths.clear(); enabled = true; holdRenew = false; holdReferences = false; references = "{}"; submissions.clear(); }
    void manualResultRequiresExactAuthorizedRevisionAndStaysAutoMuted() {
        QTemporaryDir dir;
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        session.active_project_request_ = "current-result"; session.project_result_revision_ = 3;
        MusicPlayer music(dir.path()); SpeechOutput speech(&session, &music, nullptr);
        speech.set_ui_muted(true);
        auto reference = [](int revision) { return QJsonObject{{"opaque_ref", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},
            {"origin", QJsonObject{{"kind", "agent_result"}, {"message_id", "current-result"}, {"result_revision", revision}}},
            {"expires_at", double(QDateTime::currentMSecsSinceEpoch()+60000)}}; };
        references = QJsonDocument(QJsonObject{{"references", QJsonArray{reference(2)}}}).toJson();
        speech.listen_to_result();
        QTRY_VERIFY(!speech.listening());
        QCOMPARE(submissions.size(), 0);
        references = QJsonDocument(QJsonObject{{"references", QJsonArray{reference(3)}}}).toJson();
        speech.listen_to_result();
        QTRY_COMPARE(submissions.size(), 1);
        QCOMPARE(submissions.first().value("intent").toString(), QStringLiteral("manual"));
        QCOMPARE(submissions.first().value("opaque_ref").toString(), QStringLiteral("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"));
        QVERIFY(speech.ui_muted_);
        emit session.speech_requested("auto", "new-reply");
        QTest::qWait(50); QCOMPARE(submissions.size(), 1);
        holdReferences = true;
        speech.listen_to_result(); QVERIFY(speech.listening());
        speech.set_ui_muted(true); QVERIFY(!speech.listening());
        QVERIFY(!speech.live(speech.epoch_));
        speech.listen_to_result(); QVERIFY(speech.listening());
        session.project_result_revision_ = 4; emit session.changed();
        QVERIFY(!speech.listening());
        music.set_blanked(true); speech.listen_to_result(); QVERIFY(!speech.listening());
    }
    void authorizationRestartClearsOldProjectionAndVoice() {
        QTemporaryDir dir;
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        session.activities_.append(ActivityRow{});
        session.sources_.append(ActivityRow{});
        session.usage_line_ = QStringLiteral("old private usage");
        session.reply_text_ = QStringLiteral("old private response");
        session.project_queue_text_ = QStringLiteral("old private queue");
        session.start(QStringLiteral("invalid endpoint"));
        QVERIFY(!session.is_authenticated());
        QVERIFY(session.activities_.isEmpty()); QVERIFY(session.sources_.isEmpty());
        QVERIFY(session.usages_.isEmpty()); QVERIFY(session.usage_line_.isEmpty());
        QVERIFY(session.reply_text_.isEmpty()); QVERIFY(session.project_queue_text_.isEmpty());
    }
    void localPrivacyMuteRejectsQueuedAndLateWork() {
        QTemporaryDir dir;
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        MusicPlayer music(dir.path()); SpeechOutput speech(&session, &music, nullptr);
        speech.refresh_avatar();
        QTRY_VERIFY(!speech.avatar_frame().isNull());
        speech.discover_jobs(); QTRY_VERIFY(speech.hitl_baselined_);
        const int oldEpoch = speech.epoch_;
        speech.refresh_avatar(); // An already-started callback must not restore the avatar.
        speech.set_ui_muted(true);
        paths.clear();
        emit session.speech_requested("private text", "private-id");
        emit session.speech_assigned(QJsonObject{{"intent", "hitl"}, {"job_id", "cccccccccccccccccccccccccccccccc"}, {"generation", 1}, {"client_generation", 0}});
        emit session.authenticated();
        speech.speak("private text");
        speech.poll_job("cccccccccccccccccccccccccccccccc", 0, oldEpoch, 0);
        QTest::qWait(200);
        QVERIFY(speech.avatar_frame().isNull());
        QVERIFY(speech.pending_hitl_.isEmpty());
        QVERIFY(speech.active_job_.isEmpty());
        QVERIFY(!speech.live(speech.epoch_));
        for (const auto& path : paths) QVERIFY(!path.contains("speech-jobs") && !path.contains("previews") && !path.contains("/assets/"));
        speech.set_ui_muted(false);
        QTRY_VERIFY(speech.hitl_baselined_);
        QVERIFY(speech.pending_hitl_.isEmpty());
    }
    void avatarIndependentAndRevoked() {
        QTemporaryDir dir;
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        MusicPlayer music(dir.path()); SpeechOutput speech(&session, &music, nullptr);
        speech.refresh_avatar();
        QTRY_VERIFY(!speech.avatar_frame().isNull());
        enabled = false; speech.refresh_avatar();
        QTRY_VERIFY(speech.avatar_frame().isNull());
    }
    void deadlineAndTerminalWhileRenewHangs() {
        QTemporaryDir dir;
        QFile ffmpeg(dir.filePath("ffmpeg")); QVERIFY(ffmpeg.open(QIODevice::WriteOnly));
        ffmpeg.write("#!/bin/sh\ncat >/dev/null\nsleep 5\n"); ffmpeg.close();
        ffmpeg.setPermissions(QFile::ReadOwner|QFile::WriteOwner|QFile::ExeOwner|QFile::ReadGroup|QFile::ExeGroup|QFile::ReadOther|QFile::ExeOther);
        const auto oldPath = qgetenv("PATH"); qputenv("PATH", dir.path().toUtf8()+":"+oldPath);
        GatewaySession session({}, dir.filePath("credentials")); bind(session);
        MusicPlayer music(dir.path()); SpeechOutput speech(&session, &music, nullptr);
        holdRenew = true;
        speech.poll_job(QStringLiteral("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), 0, speech.epoch_, 0);
        QTRY_VERIFY(speech.active_started_);
        QTRY_VERIFY(paths.contains("/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/renew"));
        QTRY_VERIFY(speech.active_job_.isEmpty());
        QTRY_VERIFY(paths.contains("/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/playback"));
        qputenv("PATH", oldPath);
    }
    void hitlBaselineAndOldEpochCannotReplay() {
        QTemporaryDir dir; GatewaySession session({}, dir.filePath("credentials")); bind(session);
        MusicPlayer music(dir.path()); SpeechOutput speech(&session, &music, nullptr);
        speech.discover_jobs(); QTRY_VERIFY(speech.hitl_baselined_);
        emit session.speech_assigned(QJsonObject{{"intent", "hitl"}, {"job_id", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}, {"generation", 1}, {"client_generation", 0}});
        QTest::qWait(150);
        QVERIFY(!paths.contains("/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/start"));
        speech.track_job("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
        speech.poll_job("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 0, speech.epoch_-1, 0);
        QCOMPARE(speech.active_job_, QStringLiteral("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"));
        speech.cancel();
        emit session.speech_assigned(QJsonObject{{"intent", "hitl"}, {"job_id", "cccccccccccccccccccccccccccccccc"}, {"generation", 1}, {"client_generation", 0}});
        QTRY_VERIFY(paths.contains("/v2/presentation/speech-jobs/cccccccccccccccccccccccccccccccc/start"));
    }
    void cancellationBeforeStartSettlesJob() {
        QTemporaryDir dir; GatewaySession session({}, dir.filePath("credentials")); bind(session);
        MusicPlayer music(dir.path()); SpeechOutput speech(&session, &music, nullptr);
        speech.track_job("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"); speech.cancel();
        QTRY_VERIFY(paths.contains("/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/cancel"));
    }
};
}
QTEST_MAIN(anyvia::display::SpeechOutputTest)
#include "test_presentation.moc"
