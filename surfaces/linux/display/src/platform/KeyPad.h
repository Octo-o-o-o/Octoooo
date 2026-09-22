#pragma once

#include <QObject>
#include <QString>
#include <QStringList>

#include <vector>

namespace anyvia::display {

class KeyPad : public QObject {
    Q_OBJECT
public:
    explicit KeyPad(QObject* parent = nullptr);
    ~KeyPad() override;
    void start();
    bool set_panel(bool on);
    QString report() const { return report_; }
    bool has_volume() const { return has_volume_; }
    bool has_power() const { return has_power_; }

signals:
    void volume_up();
    void volume_down();
    void power();
    void voice();
    void changed();

private:
    void open_devices();
    void loop();

    QString report_;
    std::vector<int> fds_;
    std::vector<int> roles_;
    bool has_volume_ = false;
    bool has_power_ = false;
    bool running_ = false;
};

}  // namespace anyvia::display
