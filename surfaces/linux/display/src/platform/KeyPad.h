#pragma once

#include <QObject>
#include <QString>
#include <QStringList>

#include <vector>
#include <atomic>
#include <thread>

namespace anyvia::display {

class KeyPad : public QObject {
    Q_OBJECT
public:
    explicit KeyPad(QObject* parent = nullptr);
    ~KeyPad() override;
    void start();
    bool set_panel(bool on);
    bool adjust_brightness(int direction);
    int brightness() const;
    QString report() const { return report_; }
    bool has_volume() const { return has_volume_; }
    bool has_power() const { return has_power_; }

signals:
    void adjustment_pressed(int direction);
    void volume_up();
    void volume_down();
    void brightness_step(int direction);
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
    std::atomic<bool> running_{false};
    std::thread worker_;
    int saved_brightness_ = 100;
};

}  // namespace anyvia::display
