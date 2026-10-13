#pragma once

#include <QNetworkAccessManager>
#include <QObject>
#include <QString>
#include <QTimer>

namespace anyvia::display {

class WeatherClient : public QObject {
    Q_OBJECT
public:
    explicit WeatherClient(QObject* parent = nullptr);
    void start();
    QString text() const { return text_; }

signals:
    void changed();

private:
    void refresh();

    QNetworkAccessManager http_;
    QTimer timer_;
    QString text_;
    bool pending_ = false;
};

}  // namespace anyvia::display
