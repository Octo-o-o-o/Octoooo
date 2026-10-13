#include <QCoreApplication>
#include <QGuiApplication>
#include <QPainter>
#include <QRasterWindow>
#include <QTimer>

// cw90 made the desk view 180° off. Opposite 90° is cw270.
static void apply_cw270(QPainter* p, int fb_h) {
    p->translate(0, fb_h);
    p->rotate(-90);
}

class ProbeWindow : public QRasterWindow {
protected:
    void paintEvent(QPaintEvent*) override {
        QPainter p(this);
        const int fb_w = width();
        const int fb_h = height();
        apply_cw270(&p, fb_h);
        const int w = fb_h;
        const int h = fb_w;
        p.fillRect(0, 0, w, h / 4, QColor(0xcc, 0x22, 0x22));
        p.fillRect(0, h / 4, w, h / 4, QColor(0x22, 0x99, 0x33));
        p.fillRect(0, h / 2, w, h / 4, QColor(0x22, 0x44, 0xcc));
        p.fillRect(0, (h * 3) / 4, w, h - (h * 3) / 4, QColor(0xf2, 0xf2, 0xf2));
        p.setPen(Qt::black);
        p.setFont(QFont(QStringLiteral("WenQuanYi Micro Hei"), 28));
        p.drawText(QRect(0, 0, w, h), Qt::AlignCenter, QStringLiteral("Anyvia 横屏 cw270"));
        p.setFont(QFont(QStringLiteral("WenQuanYi Micro Hei"), 22));
        p.drawText(QRect(0, 8, w, 48), Qt::AlignHCenter | Qt::AlignTop, QStringLiteral("顶"));
    }
};

int main(int argc, char** argv) {
    qputenv("QT_QPA_PLATFORM", "linuxfb:nographicsmodeswitch");
    qputenv("QT_QUICK_BACKEND", "software");
    qputenv("QT_QPA_FB_HIDECURSOR", "1");
    qputenv("QT_QPA_PRESERVE_CONSOLE_STATE", "1");
    QGuiApplication app(argc, argv);
    ProbeWindow window;
    window.showFullScreen();
    QTimer::singleShot(12000, &app, &QCoreApplication::quit);
    return app.exec();
}
