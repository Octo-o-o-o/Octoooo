#include "audio/DoubaoResponse.h"
#include <QTest>
using namespace anyvia::display;
class TtsTest : public QObject {
    Q_OBJECT
private slots:
    void chunkBoundaries() {
        DoubaoResponse d;
        const QByteArray body = "{\"code\":0,\"data\":\"AQACAAMA\"}\n{\"code\":0,\"data\":null}\n{\"code\":20000000}\n";
        for (auto c : body) QVERIFY(d.append(QByteArray(1,c)));
        const auto wav = d.finish();
        QCOMPARE(wav.size(),50);
        QCOMPARE(wav.left(4),QByteArray("RIFF"));
        QCOMPARE(wav.mid(44),QByteArray::fromHex("010002000300"));
        QCOMPARE(wav.mid(24,4),QByteArray::fromHex("c05d0000"));
    }
    void terminalWithoutNewline() {
        DoubaoResponse d;
        QVERIFY(d.append("{\"code\":0,\"data\":\"AAA=\"}\n{\"code\":20000000}"));
        QCOMPARE(d.finish().size(),46);
    }
    void truncatedStream() {
        DoubaoResponse d;
        QVERIFY(d.append("{\"code\":0,\"data\":\"AAA=\"}\n"));
        QVERIFY(d.finish().isEmpty());
    }
    void serviceErrorAfterAudio() {
        DoubaoResponse d;
        QVERIFY(!d.append("{\"code\":0,\"data\":\"AAA=\"}\n{\"code\":45000000}\n"));
        QVERIFY(d.finish().isEmpty());
    }
    void badData() {
        for (const auto& body : {QByteArray("not json\n"),QByteArray("{\"code\":0,\"data\":\"%%%\"}\n"),QByteArray("{\"data\":\"AAA=\"}\n")}) {
            DoubaoResponse d; QVERIFY(!d.append(body)); QVERIFY(d.finish().isEmpty());
        }
    }
    void boundedMemory() {
        DoubaoResponse d; QVERIFY(!d.append(QByteArray(4*1024*1024+1,'x'))); QVERIFY(d.finish().isEmpty());
    }
};
QTEST_GUILESS_MAIN(TtsTest)
#include "test_tts.moc"
