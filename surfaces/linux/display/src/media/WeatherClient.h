#pragma once

#include <QObject>
#include <QString>
#include <QTimer>
#include <QElapsedTimer>

namespace anyvia::display {

class WeatherClient : public QObject {
    Q_OBJECT
public:
    explicit WeatherClient(QObject* parent = nullptr);
    void start();
    QString text() const { return age_.isValid() && age_.elapsed() < 30 * 60 * 1000 ? text_ : QString(); }

signals:
    void changed();

private:
    void refresh();

    QTimer timer_;
    QString text_;
    bool pending_ = false;
    QElapsedTimer age_;
};

}  // namespace anyvia::display
