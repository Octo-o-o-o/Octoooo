#include "media/WeatherClient.h"

#include "sync/DisplayAmbient.h"

#include <QProcess>

namespace anyvia::display {

WeatherClient::WeatherClient(QObject* parent) : QObject(parent) {
    timer_.setSingleShot(true);
    QObject::connect(&timer_, &QTimer::timeout, this, [this] { refresh(); });
}

void WeatherClient::start() {
    if (qEnvironmentVariable("ANYVIA_WEATHER_ENABLED") != QStringLiteral("1")) return;
    refresh();
}

void WeatherClient::refresh() {
    if (qEnvironmentVariable("ANYVIA_WEATHER_ENABLED") != QStringLiteral("1")) { timer_.stop(); return; }
    bool lat_ok = false, lon_ok = false;
    const double lat = qEnvironmentVariable("ANYVIA_WEATHER_LAT").toDouble(&lat_ok);
    const double lon = qEnvironmentVariable("ANYVIA_WEATHER_LON").toDouble(&lon_ok);
    if (!lat_ok || !lon_ok || lat < -90 || lat > 90 || lon < -180 || lon > 180 || pending_) return;
    pending_ = true;
    auto* proc = new QProcess(this);
    const QString script = QStringLiteral(
        "import json,urllib.request\n"
        "url='https://api.open-meteo.com/v1/forecast?latitude=%1&longitude=%2&current=temperature_2m,weather_code'\n"
        "raw=urllib.request.urlopen(url, timeout=12).read()\n"
        "cur=json.loads(raw)['current']\n"
        "print(int(cur['weather_code']), float(cur['temperature_2m']))\n")
                               .arg(QString::number(lat), QString::number(lon));
    QObject::connect(proc, QOverload<int, QProcess::ExitStatus>::of(&QProcess::finished), this,
                     [this, proc](int code, QProcess::ExitStatus) {
                         pending_ = false;
                         const auto line = QString::fromUtf8(proc->readAllStandardOutput()).trimmed();
                         proc->deleteLater();
                         if (code != 0 || line.isEmpty()) {
                             timer_.start(2 * 60 * 1000);
                             return;
                         }
                         const auto parts = line.split(QLatin1Char(' '), Qt::SkipEmptyParts);
                         if (parts.size() < 2) {
                             timer_.start(2 * 60 * 1000);
                             return;
                         }
                         bool ok_code = false;
                         bool ok_temp = false;
                         const int weather = parts[0].toInt(&ok_code);
                         const double temp = parts[1].toDouble(&ok_temp);
                         if (!ok_code || !ok_temp) {
                             timer_.start(2 * 60 * 1000);
                             return;
                         }
                         const auto next = QString::fromStdString(weather_text(weather, temp));
                         age_.restart();
                         if (next != text_) {
                             text_ = next;
                             emit changed();
                         }
                         timer_.start(15 * 60 * 1000);
                     });
    proc->start(QStringLiteral("python3"), {QStringLiteral("-c"), script});
}

}  // namespace anyvia::display
