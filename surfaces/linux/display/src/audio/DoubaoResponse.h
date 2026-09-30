#pragma once
#include <QByteArray>
#include <QDataStream>
#include <QIODevice>
#include <QJsonDocument>
#include <QJsonObject>

namespace anyvia::display {

class DoubaoResponse {
public:
    bool append(const QByteArray& bytes) {
        if (failed_) return false;
        received_ += bytes.size();
        if (received_ > 4 * 1024 * 1024) return fail();
        pending_ += bytes;
        int end;
        while ((end = pending_.indexOf('\n')) >= 0) {
            const auto line = pending_.left(end).trimmed();
            pending_.remove(0, end + 1);
            if (!parse(line)) return false;
        }
        return true;
    }
    QByteArray finish() {
        if (!pending_.trimmed().isEmpty() && !parse(pending_.trimmed())) return {};
        pending_.clear();
        if (failed_ || !complete_ || pcm_.isEmpty() || pcm_.size() % 2) return {};
        QByteArray wav;
        QDataStream stream(&wav, QIODevice::WriteOnly);
        stream.setByteOrder(QDataStream::LittleEndian);
        stream.writeRawData("RIFF", 4); stream << quint32(36 + pcm_.size());
        stream.writeRawData("WAVEfmt ", 8);
        stream << quint32(16) << quint16(1) << quint16(1) << quint32(24000)
               << quint32(48000) << quint16(2) << quint16(16);
        stream.writeRawData("data", 4); stream << quint32(pcm_.size());
        wav += pcm_;
        return wav;
    }
private:
    bool fail() { failed_ = true; pcm_.clear(); return false; }
    bool parse(const QByteArray& line) {
        if (line.isEmpty()) return true;
        if (complete_) return fail();
        QJsonParseError error;
        const auto doc = QJsonDocument::fromJson(line, &error);
        if (error.error != QJsonParseError::NoError || !doc.isObject()) return fail();
        const auto obj = doc.object();
        const int code = obj.value(QStringLiteral("code")).toInt(-1);
        if (code != 0 && code != 20000000) return fail();
        const auto data = obj.value(QStringLiteral("data"));
        if (!data.isNull() && !data.isUndefined()) {
            if (!data.isString()) return fail();
            const auto encoded = data.toString().toLatin1();
            const auto decoded = QByteArray::fromBase64(encoded, QByteArray::AbortOnBase64DecodingErrors);
            if (!encoded.isEmpty() && decoded.isEmpty()) return fail();
            pcm_ += decoded;
        }
        complete_ = code == 20000000;
        return true;
    }
    QByteArray pending_, pcm_;
    qint64 received_ = 0;
    bool complete_ = false, failed_ = false;
};

} // namespace anyvia::display
