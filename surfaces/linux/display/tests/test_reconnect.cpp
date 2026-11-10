#include "session/GatewaySession.h"
#include "session/Credentials.h"
#include "platform/Endpoint.h"
#include <QNetworkInterface>

#include <QJsonDocument>
#include <QPointer>
#include <QTcpServer>
#include <QTcpSocket>
#include <QTemporaryDir>
#include <QTest>
#include <QSignalSpy>
#include <QWebSocketServer>
#include <memory>

using namespace anyvia::display;

class ReconnectTest : public QObject {
    Q_OBJECT
private:
    QTemporaryDir dir_;
    QWebSocketServer server_{QStringLiteral("test"), QWebSocketServer::NonSecureMode};
    QTcpServer proxy_;
    QList<QPointer<QWebSocket>> peers_;
    std::unique_ptr<GatewaySession> session_;
    QString endpoint_;
    QHostAddress bind_address_;
    bool drop_ = false;
    bool reply_auth_ = true;
    int auth_count_ = 0;
    int audio_count_ = 0;
    QString current_turn_;
    bool glance_forbidden_ = false;
    bool glance_hold_ = false;
    QPointer<QTcpSocket> held_glance_;
    QByteArray glance_headers_;

private slots:
    void init() {
        glance_forbidden_ = glance_hold_ = false; held_glance_.clear(); glance_headers_.clear();
        drop_ = false;
        reply_auth_ = true;
        auth_count_ = audio_count_ = 0;
        QVERIFY(server_.listen(QHostAddress::LocalHost, 0));
        for (const auto& address : QNetworkInterface::allAddresses()) {
            if (parse_endpoint((QStringLiteral("http://") + address.toString()).toStdString())) {
                bind_address_ = address;
                break;
            }
        }
        QVERIFY2(!bind_address_.isNull(), "Tests require a private IPv4 interface, matching the production endpoint policy");
        QVERIFY(proxy_.listen(bind_address_, 0));
        connect(&proxy_, &QTcpServer::newConnection, this, [this] {
            while (proxy_.hasPendingConnections()) {
                auto* client = proxy_.nextPendingConnection();
                auto* upstream = new QTcpSocket(client);
                connect(client, &QTcpSocket::readyRead, upstream, [this, client, upstream] {
                    const auto bytes = client->readAll();
                    if (bytes.startsWith("GET /v2/consumption/glance ")) {
                        glance_headers_=bytes;
                        if(glance_hold_){held_glance_=client;return;}
                        const QByteArray body=glance_forbidden_?QByteArray("{}"):QByteArray("{\"schema_version\":\"consumption-glance/1\",\"configured\":true,\"sources\":[{\"tool\":\"codex\",\"days\":[]}]}" );
                        client->write(QByteArray("HTTP/1.1 ")+(glance_forbidden_?"403 Forbidden":"200 OK")+"\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: "+QByteArray::number(body.size())+"\r\n\r\n"+body);
                        client->disconnectFromHost();return;
                    }
                    if (!drop_) upstream->write(bytes);
                });
                connect(upstream, &QTcpSocket::readyRead, client, [this, client, upstream] {
                    const auto bytes = upstream->readAll();
                    if (!drop_) client->write(bytes);
                });
                connect(client, &QTcpSocket::disconnected, upstream, &QTcpSocket::abort);
                connect(upstream, &QTcpSocket::disconnected, client, &QTcpSocket::abort);
                connect(client, &QTcpSocket::disconnected, client, &QObject::deleteLater);
                upstream->connectToHost(QHostAddress::LocalHost, server_.serverPort());
            }
        });
        connect(&server_, &QWebSocketServer::newConnection, this, [this] {
            auto* peer = server_.nextPendingConnection();
            peers_.append(peer);
            connect(peer, &QWebSocket::disconnected, peer, &QObject::deleteLater);
            connect(peer, &QWebSocket::textMessageReceived, this, [this, peer](const QString& text) {
                const auto obj = QJsonDocument::fromJson(text.toUtf8()).object();
                const auto type = obj.value("type").toString();
                if (type == "auth") {
                    ++auth_count_;
                    if (reply_auth_) peer->sendTextMessage(QStringLiteral(
                        "{\"type\":\"auth.ok\",\"device\":{\"scopes\":[\"activity:view\",\"activity:read\",\"quota:view\"]}}"));
                }
                if (type == "pair.request") peer->sendTextMessage(QStringLiteral(
                    "{\"type\":\"pairing.required\",\"code\":\"123456\"}"));
                if (type == "audio.begin") { ++audio_count_; current_turn_ = obj.value("turn_id").toString(); }
            });
        });
        endpoint_ = QStringLiteral("http://%1:%2").arg(bind_address_.toString()).arg(proxy_.serverPort());
        SessionIdentity identity;
        identity.device_id = QStringLiteral("test-display");
        const auto creds = dir_.filePath("credentials.json");
        save_credentials(creds.toStdString(), {endpoint_.toStdString(), "test-display", "test-token"});
        session_ = std::make_unique<GatewaySession>(identity, creds);
    }

    void cleanup() {
        session_.reset();
        disconnect(&proxy_, nullptr, this, nullptr);
        disconnect(&server_, nullptr, this, nullptr);
        for (auto peer : peers_) if (peer) delete peer;
        peers_.clear();
        const auto sockets = proxy_.findChildren<QTcpSocket*>(QString(), Qt::FindDirectChildrenOnly);
        for (auto* socket : sockets) delete socket;
        proxy_.close();
        server_.close();
    }

    void reply_speech_is_correlated_and_cancelled() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        QByteArray pcm(32000, '\0');
        auto* samples = reinterpret_cast<qint16*>(pcm.data());
        for (int i = 0; i < pcm.size() / 2; ++i) samples[i] = i % 2 ? 4000 : -4000;
        session_->upload_voice(pcm);
        QTRY_VERIFY(!current_turn_.isEmpty());
        QSignalSpy speech(session_.get(), &GatewaySession::speech_requested);
        QSignalSpy cancel(session_.get(), &GatewaySession::speech_cancelled);
        const auto reply = [this](const QString& turn, const QString& status) {
            peers_.last()->sendTextMessage(QString::fromUtf8(QJsonDocument(QJsonObject{
                {"type", "assistant.reply"}, {"turn_id", turn}, {"status", status},
                {"text", "screen text"}, {"speech", "spoken text"},
                {"confirmation", QJsonObject{{"id", "confirm-1"}}}
            }).toJson(QJsonDocument::Compact)));
        };
        reply(QStringLiteral("old-turn"), QStringLiteral("completed"));
        QTest::qWait(100);
        QCOMPARE(speech.count(), 0);
        reply(current_turn_, QStringLiteral("needs_confirmation"));
        QTRY_COMPARE(speech.count(), 1);
        QCOMPARE(speech.at(0).at(0).toString(), QStringLiteral("spoken text"));
        reply(current_turn_, QStringLiteral("completed"));
        QTRY_COMPARE(speech.count(), 2);
        QCOMPARE(session_->reply_text(), QStringLiteral("screen text"));
        session_->cancel_voice();
        QVERIFY(cancel.count() > 0);
        reply(current_turn_, QStringLiteral("completed"));
        QTest::qWait(100);
        QCOMPARE(speech.count(), 2);
    }

    void initial_refusal_recovers() {
        const auto port = proxy_.serverPort();
        proxy_.close();
        session_->start(endpoint_);
        QTest::qWait(1300);
        QVERIFY(!session_->daily_ok());
        QVERIFY(proxy_.listen(bind_address_, port));
        QTRY_VERIFY_WITH_TIMEOUT(session_->daily_ok(), 6000);
        QCOMPARE(auth_count_, 1);
    }

    void repeated_disconnects_reauthenticate_once() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        for (int i = 0; i < 4; ++i) {
            QVERIFY(peers_.last());
            peers_.last()->abort();
            QTRY_VERIFY(!session_->daily_ok());
            QTRY_VERIFY_WITH_TIMEOUT(session_->daily_ok(), 4000);
            QCOMPARE(auth_count_, i + 2);
        }
        QTest::qWait(1500);
        QCOMPARE(auth_count_, 5);
    }

    void silent_blackhole_fails_voice_without_replay() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        QByteArray pcm(32000, '\0');
        auto* samples = reinterpret_cast<qint16*>(pcm.data());
        for (int i = 0; i < pcm.size() / 2; ++i) samples[i] = i % 2 ? 4000 : -4000;
        session_->upload_voice(pcm);
        QTRY_COMPARE(audio_count_, 1);
        drop_ = true;
        QTRY_VERIFY_WITH_TIMEOUT(!session_->daily_ok(), 18000);
        QCOMPARE(session_->voice_ui(), VoiceUi::Failed);
        QVERIFY(session_->voice_support().contains(QStringLiteral("结果未确认")));
        drop_ = false;
        QTRY_VERIFY_WITH_TIMEOUT(session_->daily_ok(), 14000);
        QCOMPARE(session_->voice_ui(), VoiceUi::Failed);
        QCOMPARE(audio_count_, 1);
    }

    void auth_timeout_recovers() {
        reply_auth_ = false;
        session_->start(endpoint_);
        QTRY_COMPARE(auth_count_, 1);
        QTRY_VERIFY_WITH_TIMEOUT(auth_count_ >= 2, 15000);
        reply_auth_ = true;
        QTRY_VERIFY_WITH_TIMEOUT(session_->daily_ok(), 15000);
    }

    void clear_pair_stops_retries() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        peers_.last()->abort();
        QTRY_VERIFY(!session_->daily_ok());
        session_->clear_pair();
        QTest::qWait(2500);
        QCOMPARE(auth_count_, 1);
        QVERIFY(!session_->paired());
    }

    void pairing_wait_has_no_auth_timeout() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        session_->clear_pair();
        session_->request_pair();
        QTRY_COMPARE(session_->pairing_code(), QStringLiteral("123456"));
        QTest::qWait(12000);
        QCOMPARE(session_->pairing_code(), QStringLiteral("123456"));
        QCOMPARE(peers_.size(), 2);
    }
    void requesting_pair_preserves_an_existing_binding() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        const auto before = load_credentials(dir_.filePath("credentials.json").toStdString());
        QVERIFY(before.has_value());
        session_->request_pair();
        QVERIFY(session_->paired());
        const auto after = load_credentials(dir_.filePath("credentials.json").toStdString());
        QVERIFY(after.has_value());
        QCOMPARE(QString::fromStdString(after->token), QString::fromStdString(before->token));
        QCOMPARE(auth_count_, 1);
    }
    void pairing_cancel_closes_the_request() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        session_->clear_pair(); session_->request_pair();
        QTRY_COMPARE(session_->pairing_code(), QStringLiteral("123456"));
        QVERIFY(session_->pairing_in_progress());
        session_->cancel_pairing();
        QVERIFY(!session_->pairing_in_progress());
        QVERIFY(session_->pairing_code().isEmpty());
        QVERIFY(!session_->paired());
        QTest::qWait(1200);
        QCOMPARE(peers_.size(), 2);
    }
    void pairing_success_requires_acknowledgement() {
        session_->start(endpoint_);
        QTRY_VERIFY(session_->daily_ok());
        session_->clear_pair(); session_->request_pair();
        QTRY_COMPARE(session_->pairing_code(), QStringLiteral("123456"));
        peers_.last()->sendTextMessage(QStringLiteral("{\"type\":\"pairing.approved\",\"device_id\":\"test-display\",\"token\":\"new-token\"}"));
        QTRY_VERIFY(session_->is_authenticated());
        QVERIFY(session_->pairing_completed());
        session_->acknowledge_pairing();
        QVERIFY(!session_->pairing_completed());
        QVERIFY(session_->is_authenticated());
    }
    void consumptionPermissionAndLateResponse() {
        session_->start(endpoint_);
        QTRY_VERIFY_WITH_TIMEOUT(!session_->consumption().isEmpty(),3000);
        QVERIFY(glance_headers_.toLower().contains("octoooo-consumption-version: 1"));
        glance_forbidden_=true;session_->refresh();
        QTRY_VERIFY_WITH_TIMEOUT(session_->consumption().isEmpty(),3000);
        glance_forbidden_=false;glance_hold_=true;session_->refresh();
        QTRY_VERIFY_WITH_TIMEOUT(!held_glance_.isNull(),3000);
        session_->clear_pair();
        if(held_glance_)held_glance_->write("HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");
        QTest::qWait(100);QVERIFY(session_->consumption().isEmpty());
    }

};

QTEST_GUILESS_MAIN(ReconnectTest)
#include "test_reconnect.moc"
