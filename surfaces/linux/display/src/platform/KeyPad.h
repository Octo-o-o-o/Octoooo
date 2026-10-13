#pragma once

#include <QObject>
#include <QString>
#include <QStringList>

namespace anyvia::display {

class KeyPad : public QObject {
    Q_OBJECT
public:
    explicit KeyPad(QObject* parent = nullptr);
    ~KeyPad() override;
    void start();
    QString report() const { return report_; }
    bool has_volume() const { return has_volume_; }
    bool has_power() const { return has_power_; }

signals:
    void volume_up();
    void volume_down();
    void power();
    void changed();

private:
    void loop();

    QString report_;
    bool has_volume_ = false;
    bool has_power_ = false;
    bool running_ = false;
};

}  // namespace anyvia::display
