#include "media/WeatherClient.h"

#include "sync/DisplayAmbient.h"

#include <QNetworkReply>
#include <QNetworkRequest>
#include <QUrl>

namespace anyvia::display {
namespace {

int json_int_near(const QByteArray& raw, const char* key, int fallback) {
    const QByteArray needle = QByteArray("\"") + key + "\":";
    const int start = raw.indexOf(needle);
    if (start < 0) return fallback;
    bool ok = false;
    const int value = raw.mid(start + needle.size()).trimmed().toInt(&ok);
    return ok ? value : fallback;
}

double json_double_near(const QByteArray& raw, const char* key) {
    const QByteArray needle = QByteArray("\"") + key + "\":";
    const int start = raw.indexOf(needle);
    if (start < 0) return 0.0 / 0.0;
    bool ok = false;
    const double value = raw.mid(start + needle.size()).trimmed().toDouble(&ok);
    return ok ? value : 0.0 / 0.0;
}

}  // namespace

WeatherClient::WeatherClient(QObject* parent) : QObject(parent) {
    timer_.setSingleShot(true);
    QObject::connect(&timer_, &QTimer::timeout, this, [this] { refresh(); });
}

void WeatherClient::start() { refresh(); }

void WeatherClient::refresh() {
    if (pending_) return;
    pending_ = true;
    QUrl url(QStringLiteral("https://api.open-meteo.com/v1/forecast?latitude=%1&longitude=%2&current=temperature_2m,weather_code")
                 .arg(QString::fromUtf8(kWeatherLat), QString::fromUtf8(kWeatherLon)));
    QNetworkRequest req(url);
    req.setRawHeader("Accept", "application/json");
    auto* reply = http_.get(req);
    QObject::connect(reply, &QNetworkReply::finished, this, [this, reply] {
        pending_ = false;
        reply->deleteLater();
        if (reply->error() != QNetworkReply::NoError) {
            timer_.start(2 * 60 * 1000);
            return;
        }
        const auto raw = reply->readAll();
        const int code = json_int_near(raw, "weather_code", -1);
        const double temp = json_double_near(raw, "temperature_2m");
        if (code < 0) {
            timer_.start(2 * 60 * 1000);
            return;
        }
        const auto next = QString::fromStdString(weather_text(code, temp));
        if (next != text_) {
            text_ = next;
            emit changed();
        }
        timer_.start(15 * 60 * 1000);
    });
}

}  // namespace anyvia::display
