#include "platform/KeyPad.h"

#include <QDir>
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

}  // namespace

KeyPad::KeyPad(QObject* parent) : QObject(parent) {}

KeyPad::~KeyPad() { running_ = false; }

void KeyPad::start() {
    if (running_) return;
    running_ = true;
    std::thread(&KeyPad::loop, this).detach();
}

void KeyPad::loop() {
    QStringList names;
    std::vector<int> fds;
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
        if (!vol && !pwr) {
            ::close(fd);
            continue;
        }
        has_volume_ = has_volume_ || vol;
        has_power_ = has_power_ || pwr;
        names << QStringLiteral("%1 %2 vol=%3 pwr=%4")
                     .arg(node, QString::fromLocal8Bit(name), vol ? QStringLiteral("1") : QStringLiteral("0"),
                          pwr ? QStringLiteral("1") : QStringLiteral("0"));
        fds.push_back(fd);
    }
    report_ = names.isEmpty() ? QStringLiteral("no volume/power evdev") : names.join(QLatin1Char(';'));
    QMetaObject::invokeMethod(this, [this] { emit changed(); }, Qt::QueuedConnection);

    std::vector<pollfd> pfds;
    pfds.reserve(fds.size());
    for (int fd : fds) pfds.push_back(pollfd{fd, POLLIN, 0});
    while (running_) {
        if (pfds.empty()) {
            ::usleep(250000);
            continue;
        }
        const int n = ::poll(pfds.data(), pfds.size(), 250);
        if (n <= 0) continue;
        for (auto& p : pfds) {
            if (!(p.revents & POLLIN)) continue;
            input_event ev{};
            const auto got = ::read(p.fd, &ev, sizeof(ev));
            if (got != sizeof(ev)) continue;
            if (ev.type != EV_KEY || ev.value != 1) continue;
            if (ev.code == KEY_VOLUMEUP) {
                QMetaObject::invokeMethod(this, [this] { emit volume_up(); }, Qt::QueuedConnection);
            } else if (ev.code == KEY_VOLUMEDOWN) {
                QMetaObject::invokeMethod(this, [this] { emit volume_down(); }, Qt::QueuedConnection);
            } else if (ev.code == KEY_POWER) {
                QMetaObject::invokeMethod(this, [this] { emit power(); }, Qt::QueuedConnection);
            }
        }
    }
    for (int fd : fds) ::close(fd);
}

}  // namespace anyvia::display
