#include "platform/KeyPad.h"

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

KeyPad::~KeyPad() { running_ = false; }

void KeyPad::start() {
    if (running_) return;
    open_devices();
    running_ = true;
    std::thread(&KeyPad::loop, this).detach();
}

bool KeyPad::set_panel(bool on) {
    static int saved = -1;
    bool wrote = false;
    const auto dirs = QDir(QStringLiteral("/sys/class/backlight")).entryList(QDir::Dirs | QDir::NoDotAndDotDot);
    for (const auto& name : dirs) {
        const QString base = QStringLiteral("/sys/class/backlight/") + name;
        if (saved <= 0) {
            saved = read_sysfs_int(base + QStringLiteral("/brightness"));
            if (saved <= 0) saved = read_sysfs_int(base + QStringLiteral("/max_brightness"));
            if (saved <= 0) saved = 200;
        }
        const QByteArray body = (on ? QByteArray::number(saved) : QByteArray("0")) + '\n';
        wrote = write_sysfs(base + QStringLiteral("/brightness"), body) || wrote;
    }
    if (!wrote) {
        const int fd = ::open("/run/anyvia-panel", O_WRONLY | O_CLOEXEC);
        if (fd >= 0) {
            const char* msg = on ? "1\n" : "0\n";
            wrote = ::write(fd, msg, 2) == 2;
            ::close(fd);
        }
    }
    const auto leds = QDir(QStringLiteral("/sys/class/leds")).entryList(QDir::Dirs | QDir::NoDotAndDotDot);
    for (const auto& name : leds) {
        if (!name.contains(QLatin1String("backlight")) && !name.contains(QLatin1String("lcd"))) continue;
        const QString base = QStringLiteral("/sys/class/leds/") + name;
        if (saved <= 0) {
            saved = read_sysfs_int(base + QStringLiteral("/max_brightness"));
            if (saved <= 0) saved = 255;
        }
        const QByteArray body = (on ? QByteArray::number(saved) : QByteArray("0")) + '\n';
        wrote = write_sysfs(base + QStringLiteral("/brightness"), body) || wrote;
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
    while (running_) {
        if (pfds.empty()) {
            ::usleep(250000);
            continue;
        }
        const int n = ::poll(pfds.data(), pfds.size(), 250);
        if (n <= 0) continue;
        for (auto& p : pfds) {
            if (!(p.revents & POLLIN)) continue;
            while (true) {
                input_event ev{};
                const auto got = ::read(p.fd, &ev, sizeof(ev));
                if (got != static_cast<ssize_t>(sizeof(ev))) break;
                if (ev.type != EV_KEY || ev.value <= 0) continue;
                int role = 0;
                for (size_t i = 0; i < fds_.size() && i < roles_.size(); ++i) {
                    if (fds_[static_cast<int>(i)] == p.fd) role = roles_[static_cast<int>(i)];
                }
                const bool call_code = ev.code == KEY_PHONE || ev.code == KEY_F11 || ev.code == KEY_MENU || ev.code == KEY_BACK;
                if (role == 3 && ev.value == 1) {
                    QMetaObject::invokeMethod(this, [this] { emit voice(); }, Qt::QueuedConnection);
                } else if (role == 1 && ev.code == KEY_VOLUMEUP) {
                    QMetaObject::invokeMethod(this, [this] { emit volume_up(); }, Qt::QueuedConnection);
                } else if (role == 1 && ev.code == KEY_VOLUMEDOWN) {
                    QMetaObject::invokeMethod(this, [this] { emit volume_down(); }, Qt::QueuedConnection);
                } else if (role == 1 && call_code && ev.value == 1) {
                    QMetaObject::invokeMethod(this, [this] { emit voice(); }, Qt::QueuedConnection);
                } else if (ev.code == KEY_POWER && ev.value == 1) {
                    QMetaObject::invokeMethod(this, [this] { emit power(); }, Qt::QueuedConnection);
                }
            }
        }
    }
    for (int fd : fds_) ::close(fd);
    fds_.clear();
    roles_.clear();
}

}  // namespace anyvia::display
