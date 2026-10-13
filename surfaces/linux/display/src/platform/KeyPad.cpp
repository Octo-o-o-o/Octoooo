#include "platform/KeyPad.h"
#include "platform/VolumeKeyGesture.h"
#include <chrono>

#include <QDir>
#include <QFile>
#include <QMetaObject>

#include <fcntl.h>
#include <linux/input.h>
#include <poll.h>
#include <sys/ioctl.h>
#include <unistd.h>

#include <thread>
#include <vector>

namespace anyvia::display {
namespace {

bool has_bit(const unsigned long* bits, int bit) {
    return (bits[bit / (static_cast<int>(sizeof(unsigned long)) * 8)] >>
            (bit % (static_cast<int>(sizeof(unsigned long)) * 8))) &
           1UL;
}

bool panel_command(const QByteArray& body) {
    const int fd = ::open("/run/anyvia-panel", O_WRONLY | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) return false;
    const auto wrote = ::write(fd, body.constData(), static_cast<size_t>(body.size()));
    ::close(fd);
    return wrote == static_cast<ssize_t>(body.size());
}

bool write_sysfs(const QString& path, const QByteArray& body) {
    const int fd = ::open(path.toLocal8Bit().constData(), O_WRONLY | O_CLOEXEC);
    if (fd < 0) return false;
    const auto wrote = ::write(fd, body.constData(), static_cast<size_t>(body.size()));
    ::close(fd);
    return wrote == static_cast<ssize_t>(body.size());
}

int read_sysfs_int(const QString& path) {
    QFile file(path);
    if (!file.open(QIODevice::ReadOnly)) return -1;
    bool ok = false;
    const int value = file.readAll().trimmed().toInt(&ok);
    return ok ? value : -1;
}

}  // namespace

KeyPad::KeyPad(QObject* parent) : QObject(parent) {}

KeyPad::~KeyPad() {
    running_ = false;
    if (worker_.joinable()) worker_.join();
}

void KeyPad::start() {
    if (running_) return;
    open_devices();
    running_ = true;
    worker_ = std::thread(&KeyPad::loop, this);
}

int KeyPad::brightness() const {
    const auto dirs = QDir(QStringLiteral("/sys/class/backlight")).entryList(QDir::Dirs | QDir::NoDotAndDotDot);
    for (const auto& name : dirs) {
        const QString base = QStringLiteral("/sys/class/backlight/") + name;
        const int maximum = read_sysfs_int(base + QStringLiteral("/max_brightness"));
        const int current = read_sysfs_int(base + QStringLiteral("/brightness"));
        if (maximum > 0 && current >= 0) return (current * 100 + maximum / 2) / maximum;
    }
    return -1;
}

bool KeyPad::adjust_brightness(int direction) {
    const int current = brightness();
    if (current < 0) return false;
    const int target = qBound(5, (current > 0 ? current : saved_brightness_) + direction * 5, 100);
    const bool wrote = panel_command("brightness " + QByteArray::number(target) + '\n');
    if (wrote) saved_brightness_ = target;
    return wrote;
}

bool KeyPad::set_panel(bool on) {
    const int current = brightness();
    if (!on && current > 0) saved_brightness_ = current;
    if (panel_command(on ? "1\n" : "0\n")) return true;
    bool wrote = false;
    const auto dirs = QDir(QStringLiteral("/sys/class/backlight")).entryList(QDir::Dirs | QDir::NoDotAndDotDot);
    for (const auto& name : dirs) {
        const QString base = QStringLiteral("/sys/class/backlight/") + name;
        const int maximum = read_sysfs_int(base + QStringLiteral("/max_brightness"));
        if (maximum <= 0) continue;
        const int value = on ? qMax(1, (maximum * saved_brightness_ + 50) / 100) : 0;
        wrote = write_sysfs(base + QStringLiteral("/brightness"), QByteArray::number(value) + '\n') || wrote;
    }
    return wrote;
}

void KeyPad::open_devices() {
    QStringList names;
    const QStringList nodes = QDir(QStringLiteral("/dev/input")).entryList({QStringLiteral("event*")}, QDir::System);
    for (const auto& node : nodes) {
        const QString path = QStringLiteral("/dev/input/") + node;
        const int fd = ::open(path.toLocal8Bit().constData(), O_RDONLY | O_NONBLOCK);
        if (fd < 0) continue;
        unsigned long bits[(KEY_MAX + 8 * sizeof(unsigned long) - 1) / (8 * sizeof(unsigned long))] = {};
        if (ioctl(fd, EVIOCGBIT(EV_KEY, sizeof(bits)), bits) < 0) {
            ::close(fd);
            continue;
        }
        const bool vol = has_bit(bits, KEY_VOLUMEUP) || has_bit(bits, KEY_VOLUMEDOWN);
        const bool pwr = has_bit(bits, KEY_POWER);
        char name[256] = {};
        ioctl(fd, EVIOCGNAME(sizeof(name)), name);
        const QString label = QString::fromLocal8Bit(name);
        const bool volume_key = vol && label.contains(QLatin1String("adc-keys"));
        const bool power_key = pwr && label.contains(QLatin1String("gpio-keys-polled"));
        const bool call_key = label == QLatin1String("gpio-keys");
        if (!volume_key && !power_key && !call_key) {
            ::close(fd);
            continue;
        }
        const int grabbed = ioctl(fd, EVIOCGRAB, 1);
        has_volume_ = has_volume_ || volume_key;
        has_power_ = has_power_ || power_key;
        names << QStringLiteral("%1 %2 grab=%3")
                     .arg(node, label, grabbed == 0 ? QStringLiteral("1") : QStringLiteral("0"));
        fds_.push_back(fd);
        roles_.push_back(call_key ? 3 : power_key ? 2 : 1);
    }
    report_ = names.isEmpty() ? QStringLiteral("no volume/power evdev") : names.join(QLatin1Char(';'));
}

void KeyPad::loop() {
    std::vector<pollfd> pfds;
    pfds.reserve(fds_.size());
    for (int fd : fds_) pfds.push_back(pollfd{fd, POLLIN, 0});
    std::vector<VolumeKeyGesture> up(fds_.size()), down(fds_.size());
    const auto now_ms = [] {
        return std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now().time_since_epoch()).count();
    };
    const auto dispatch = [this](VolumeKeyGesture::Action action, int direction) {
        if (action == VolumeKeyGesture::Action::None) return;
        QMetaObject::invokeMethod(this, [this, action, direction] {
            if (action == VolumeKeyGesture::Action::Brightness) emit brightness_step(direction);
            else if (direction > 0) emit volume_up();
            else emit volume_down();
        }, Qt::QueuedConnection);
    };
    while (running_) {
        if (pfds.empty()) {
            ::usleep(250000);
            continue;
        }
        const int n = ::poll(pfds.data(), pfds.size(), 50);
        if (n < 0) continue;
        for (size_t i = 0; i < pfds.size(); ++i) {
            auto& p = pfds[i];
            if (p.revents & (POLLHUP | POLLERR | POLLNVAL)) {
                up[i].reset();
                down[i].reset();
                continue;
            }
            if (p.revents & POLLIN)
            while (true) {
                input_event ev{};
                const auto got = ::read(p.fd, &ev, sizeof(ev));
                if (got != static_cast<ssize_t>(sizeof(ev))) break;
                if (ev.type == EV_SYN && ev.code == SYN_DROPPED) {
                    up[i].reset();
                    down[i].reset();
                }
                if (ev.type != EV_KEY) continue;
                const int role = roles_[i];
                if (role == 1 && (ev.code == KEY_VOLUMEUP || ev.code == KEY_VOLUMEDOWN)) {
                    const int direction = ev.code == KEY_VOLUMEUP ? 1 : -1;
                    auto& gesture = direction > 0 ? up[i] : down[i];
                    if (ev.value == 1) {
                        QMetaObject::invokeMethod(this, [this, direction] { emit adjustment_pressed(direction); },
                                                  Qt::QueuedConnection);
                        gesture.press(now_ms());
                    }
                    else if (ev.value == 0) dispatch(gesture.release(now_ms()), direction);
                    continue;
                }
                const bool call_code = ev.code == KEY_PHONE || ev.code == KEY_F11 || ev.code == KEY_MENU || ev.code == KEY_BACK;
                if (role == 3 && ev.value == 1) {
                    QMetaObject::invokeMethod(this, [this] { emit voice(); }, Qt::QueuedConnection);
                } else if (role == 1 && call_code && ev.value == 1) {
                    QMetaObject::invokeMethod(this, [this] { emit voice(); }, Qt::QueuedConnection);
                } else if (ev.code == KEY_POWER && ev.value == 1) {
                    QMetaObject::invokeMethod(this, [this] { emit power(); }, Qt::QueuedConnection);
                }
            }
            dispatch(up[i].tick(now_ms()), 1);
            dispatch(down[i].tick(now_ms()), -1);
        }
    }
    for (int fd : fds_) ::close(fd);
    fds_.clear();
    roles_.clear();
}

}  // namespace anyvia::display
