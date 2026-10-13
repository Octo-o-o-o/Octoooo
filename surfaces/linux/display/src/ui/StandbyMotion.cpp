#include "ui/StandbyMotion.h"

#include <QLinearGradient>
#include <QPainter>
#include <QPolygonF>
#include <QRadialGradient>

#include <cmath>
#include <cstdint>

namespace anyvia::display {
namespace {

constexpr double kTau = 6.283185307179586;

// 确定性伪随机：同一索引/时间槽永远得到同一结果，画面无跳变。
double hash01(std::uint64_t n) {
    n = (n ^ 61) ^ (n >> 16);
    n = n + (n << 3);
    n = n ^ (n >> 4);
    n = n * 0x27d4eb2d;
    n = n ^ (n >> 15);
    return static_cast<double>(n & 0xffffff) / 16777216.0;
}

QColor pc(std::uint32_t hex, double alpha) {
    QColor c = QColor::fromRgb(hex);
    c.setAlphaF(qBound(0.0, alpha, 1.0));
    return c;
}

void dot(QPainter* p, double x, double y, double r, const QColor& c) {
    p->setPen(Qt::NoPen);
    p->setBrush(c);
    p->drawEllipse(QPointF(x, y), r, r);
}

// 夜海潮汐：星野闪烁 + 三条正弦光带 + 18 秒一颗的确定性流星。
void draw_tide(QPainter* p, int w, int h, double t, const DisplayPalette& pal, bool light) {
    for (int i = 0; i < 150; ++i) {
        const double x0 = hash01(i * 7 + 1) * w;
        const double y = hash01(i * 7 + 2) * h * 0.72;
        const double r = 0.4 + hash01(i * 7 + 3) * 1.1;
        const double ph = hash01(i * 7 + 4) * kTau;
        const double sp = 0.25 + hash01(i * 7 + 5) * 0.65;
        const double drift = 0.6 + hash01(i * 7 + 6) * 1.6;
        double x = std::fmod(x0 - t * drift, static_cast<double>(w));
        if (x < -4) x += w + 8;
        const double tw = 0.28 + 0.6 * (0.5 + 0.5 * std::sin(t * sp * 2 + ph));
        const double sel = hash01(i * 7 + 7);
        const std::uint32_t hex =
            light ? pal.meta : sel < 0.12 ? pal.wave : sel < 0.22 ? pal.amber : 0xd2e6f5;
        dot(p, x, y, r, pc(hex, tw * (light ? 0.5 : 1.0)));
        if (r > 1.15) dot(p, x, y, r * 3.2, pc(hex, tw * 0.06));
    }

    struct Ribbon {
        double base;
        double amp[3];
        double len[3];
        double spd[3];
        double phase;
        double alpha;
        std::uint32_t hex;
    };
    const double sy = h / 800.0;
    const double sx = w / 1280.0;
    const Ribbon ribbons[3] = {
        {585, {26, 14, 7}, {640, 320, 170}, {.050, .083, .13}, 0.0, .075, pal.accent},
        {640, {30, 16, 9}, {720, 360, 200}, {.042, .070, .11}, 2.1, .060, pal.wave},
        {700, {24, 12, 6}, {560, 300, 160}, {.058, .091, .14}, 4.2, .035, pal.danger},
    };
    if (!light) p->setCompositionMode(QPainter::CompositionMode_Plus);
    for (const auto& r : ribbons) {
        QPolygonF poly;
        poly << QPointF(-20, h + 20);
        for (double x = -20; x <= w + 20; x += 10) {
            double y = r.base * sy;
            for (int i = 0; i < 3; ++i) {
                y += r.amp[i] * sy * std::sin(kTau * x / (r.len[i] * sx) + t * r.spd[i] * kTau * 0.16 + r.phase + i * 1.7);
            }
            poly << QPointF(x, y);
        }
        poly << QPointF(w + 20, h + 20);
        QLinearGradient g(0, r.base * sy - 40, 0, h);
        const double a = r.alpha * (light ? 0.6 : 1.0);
        g.setColorAt(0.0, pc(r.hex, a));
        g.setColorAt(0.55, pc(r.hex, a * 0.32));
        g.setColorAt(1.0, pc(r.hex, 0.0));
        p->setPen(Qt::NoPen);
        p->setBrush(g);
        p->drawPolygon(poly);
    }
    p->setCompositionMode(QPainter::CompositionMode_SourceOver);

    // 流星：每个 18 秒时间槽一颗，参数由槽号 hash 决定，生命 1.3 秒。
    const double slot = std::floor(t / 18.0);
    const double life = t - slot * 18.0;
    if (life > 0 && life <= 1.3) {
        const std::uint64_t s = static_cast<std::uint64_t>(slot);
        const double x0 = (0.25 + 0.7 * hash01(s * 4 + 1)) * w;
        const double y0 = (0.05 + 0.25 * hash01(s * 4 + 2)) * h;
        const double vx = -(180 + 80 * hash01(s * 4 + 3));
        const double vy = 90 + 40 * hash01(s * 4 + 4);
        const double x = x0 + vx * life, y = y0 + vy * life;
        const double fade = std::sin(M_PI * life / 1.3) * (light ? 0.3 : 1.0);
        const double tail = 90, ang = std::atan2(vy, vx);
        QLinearGradient g(x, y, x - std::cos(ang) * tail, y - std::sin(ang) * tail);
        g.setColorAt(0.0, pc(pal.ink, 0.85 * fade));
        g.setColorAt(1.0, pc(pal.ink, 0.0));
        QPen pen(QBrush(g), 1.4);
        pen.setCapStyle(Qt::RoundCap);
        p->setPen(pen);
        p->drawLine(QPointF(x, y), QPointF(x - std::cos(ang) * tail, y - std::sin(ang) * tail));
    }
}

// 晨雾流动：四团预渲染径向光斑走 Lissajous 慢路径（半分辨率缓存，放大绘制）。
struct DriftBlob {
    double x, y, w, h;   // 基准位置（相对 1280×800 的像素）
    double dx, dy;       // 位移幅度
    double period;       // 秒
    double dscale;
    bool reverse;
    std::uint32_t hex_light;
    double alpha_light;
    std::uint32_t hex_dark;
    double alpha_dark;
};

void draw_drift(QPainter* p, int w, int h, double t, const DisplayPalette& pal, bool light) {
    const std::uint32_t white = light ? 0xffffff : pal.ink;
    const DriftBlob blobs[4] = {
        {-220, -160, 900, 560, 150, 60, 74, .12, false, white, .80, white, .10},
        {720, 120, 820, 620, -190, -50, 96, -.04, false, pal.accent, .13, pal.accent, .07},
        {205, 560, 760, 520, 120, -70, 118, .08, false, pal.amber, .12, pal.amber, .06},
        {538, -200, 640, 480, 150, 60, 88, .12, true, 0xe9eef2, .80, pal.wave, .06},
    };
    // 光斑是无特征径向渐变：按 颜色+透明度 缓存 160×160 小图，绘制时拉伸到目标尺寸。
    static QImage tinted[8];
    static std::uint64_t tinted_key[8] = {};
    if (!light) p->setCompositionMode(QPainter::CompositionMode_Plus);
    const double sx = w / 1280.0, sy = h / 800.0;
    for (const auto& b : blobs) {
        const std::uint32_t hex = light ? b.hex_light : b.hex_dark;
        const double alpha = light ? b.alpha_light : b.alpha_dark;
        const std::uint64_t key =
            (static_cast<std::uint64_t>(hex) << 8) ^ static_cast<std::uint64_t>(alpha * 100) ^ (light ? 0xa5 : 0);
        int slot_i = -1, free_i = -1;
        for (int i = 0; i < 8; ++i) {
            if (tinted_key[i] == key) slot_i = i;
            if (tinted_key[i] == 0 && free_i < 0) free_i = i;
        }
        if (slot_i < 0) {
            if (free_i < 0) continue;
            slot_i = free_i;
            QImage img(160, 160, QImage::Format_ARGB32_Premultiplied);
            img.fill(Qt::transparent);
            QPainter ip(&img);
            QRadialGradient g(80, 80, 80);
            g.setColorAt(0.0, pc(hex, alpha));
            g.setColorAt(1.0, pc(hex, 0.0));
            ip.fillRect(0, 0, 160, 160, g);
            ip.end();
            tinted[slot_i] = img;
            tinted_key[slot_i] = key;
        }
        const double k = 0.5 + 0.5 * std::sin(kTau * t / b.period + (b.reverse ? M_PI : 0.0));
        const double scale = 1.0 + b.dscale * k;
        const QRectF base(b.x * sx, b.y * sy, b.w * sx, b.h * sy);
        const QPointF c = base.center() + QPointF(b.dx * sx * k, b.dy * sy * k);
        const QSizeF size = base.size() * scale;
        p->drawImage(QRectF(c.x() - size.width() / 2, c.y() - size.height() / 2, size.width(), size.height()),
                     tinted[slot_i]);
    }
    p->setCompositionMode(QPainter::CompositionMode_SourceOver);
}

// 轨道仪：三条信息轨道各载一颗卫星，最外环是真实秒针彗星。
void draw_orbit(QPainter* p, int w, int h, double t, const DisplayPalette& pal, bool light) {
    const double cx = w / 2.0, cy = h * 0.45;
    const double s = std::min(w / 1280.0, h / 800.0);

    for (int i = 0; i < 90; ++i) {
        const double x = hash01(i * 3 + 1) * w;
        const double y = hash01(i * 3 + 2) * h;
        const double r = 0.3 + hash01(i * 3 + 3) * 1.1;
        const double ph = hash01(i * 3 + 4) * kTau;
        const double sp = 0.2 + hash01(i * 3 + 5) * 0.6;
        const double a = 0.12 + 0.3 * (0.5 + 0.5 * std::sin(t * sp + ph));
        dot(p, x, y, r, pc(light ? pal.meta : pal.secondary, a * (light ? 0.5 : 1.0)));
    }

    struct Sat {
        double r, speed, phase, trail, size;
        std::uint32_t hex;
    };
    const Sat sats[3] = {
        {232, kTau / 180, 0.6, .5, 3.4, pal.amber},
        {274, -kTau / 240, 2.8, .45, 3.0, pal.accent},
        {316, kTau / 300, 4.6, .4, 2.6, pal.danger},
    };
    if (!light) p->setCompositionMode(QPainter::CompositionMode_Plus);
    for (int i = 0; i < 3; ++i) {
        const auto& sat = sats[i];
        const double r = sat.r * s;
        const double breathe = 0.05 + 0.03 * std::sin(t * 0.5 + i * 1.3);
        QPen ring(pc(pal.ink, 0.07 + breathe), 1);
        p->setPen(ring);
        p->setBrush(Qt::NoBrush);
        p->drawEllipse(QPointF(cx, cy), r, r);
        const double a0 = sat.phase + t * sat.speed;
        QPen arc(pc(sat.hex, 0.55), 1.6);
        arc.setCapStyle(Qt::RoundCap);
        p->setPen(arc);
        p->drawArc(QRectF(cx - r, cy - r, r * 2, r * 2), static_cast<int>((a0 - sat.trail) * 16 * 180 / M_PI),
                   static_cast<int>(sat.trail * 16 * 180 / M_PI));
        const double x = cx + std::cos(a0) * r, y = cy + std::sin(a0) * r;
        const double gr = sat.size * 5 * s;
        QRadialGradient glow(x, y, gr);
        glow.setColorAt(0.0, pc(sat.hex, 0.85));
        glow.setColorAt(0.25, pc(sat.hex, 0.28));
        glow.setColorAt(1.0, pc(sat.hex, 0.0));
        p->setPen(Qt::NoPen);
        p->setBrush(glow);
        p->drawEllipse(QPointF(x, y), gr, gr);
        dot(p, x, y, sat.size * s, pc(sat.hex, 1.0));
    }

    const double sec_r = 358 * s;
    p->setPen(QPen(pc(pal.ink, 0.05), 1));
    p->setBrush(Qt::NoBrush);
    p->drawEllipse(QPointF(cx, cy), sec_r, sec_r);
    const double sec_frac = std::fmod(t, 60.0) / 60.0;
    const double sa = -M_PI / 2 + sec_frac * kTau;
    const double trail = kTau / 60 * 6;
    for (int k = 1; k <= 26; ++k) {
        const double a = sa - trail * k / 26.0;
        const double f = 1 - k / 26.0;
        dot(p, cx + std::cos(a) * sec_r, cy + std::sin(a) * sec_r, (1.9 * f + 0.4) * s, pc(pal.amber, f * f * 0.5));
    }
    const double hx = cx + std::cos(sa) * sec_r, hy = cy + std::sin(sa) * sec_r;
    QRadialGradient head(hx, hy, 26 * s);
    head.setColorAt(0.0, pc(0xffdc96, 0.95));
    head.setColorAt(0.3, pc(pal.amber, 0.3));
    head.setColorAt(1.0, pc(pal.amber, 0.0));
    p->setPen(Qt::NoPen);
    p->setBrush(head);
    p->drawEllipse(QPointF(hx, hy), 26 * s, 26 * s);
    dot(p, hx, hy, 3.2 * s, QColor(0xff, 0xe9, 0xc4));

    QRadialGradient center(cx, cy, 200 * s);
    center.setColorAt(0.0, pc(pal.amber, 0.05));
    center.setColorAt(1.0, pc(pal.amber, 0.0));
    p->setBrush(center);
    p->drawEllipse(QPointF(cx, cy), 200 * s, 200 * s);
    p->setCompositionMode(QPainter::CompositionMode_SourceOver);
}

}  // namespace

void draw_standby_motion(QPainter* p, int w, int h, StandbyMotion motion, double t, const DisplayPalette& pal) {
    if (motion == StandbyMotion::None) return;
    const bool light = QColor::fromRgb(pal.bg).lightness() > 140;
    p->setRenderHint(QPainter::Antialiasing, true);
    if (motion == StandbyMotion::Tide) draw_tide(p, w, h, t, pal, light);
    else if (motion == StandbyMotion::Drift) draw_drift(p, w, h, t, pal, light);
    else draw_orbit(p, w, h, t, pal, light);
    p->setRenderHint(QPainter::Antialiasing, false);
}

}  // namespace anyvia::display
