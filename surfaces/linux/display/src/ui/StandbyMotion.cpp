#include "ui/StandbyMotion.h"

#include <QImage>
#include <QLinearGradient>
#include <QPainter>
#include <QPolygonF>
#include <QRadialGradient>
#include <QString>

#include <cmath>
#include <cstdint>
#include <vector>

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
    static QImage tinted[4];
    static std::uint64_t tinted_key[4] = {};
    int blob_index = 0;
    if (!light) p->setCompositionMode(QPainter::CompositionMode_Plus);
    const double sx = w / 1280.0, sy = h / 800.0;
    for (const auto& b : blobs) {
        const std::uint32_t hex = light ? b.hex_light : b.hex_dark;
        const double alpha = light ? b.alpha_light : b.alpha_dark;
        const std::uint64_t key =
            (static_cast<std::uint64_t>(hex) << 8) ^ static_cast<std::uint64_t>(alpha * 100) ^ (light ? 0xa5 : 0);
        // One bounded slot per blob: replacing its color cannot exhaust the cache
        // when users switch palettes, and drawing is independent of visit order.
        const int slot_i = blob_index++;
        if (tinted[slot_i].isNull() || tinted_key[slot_i] != key) {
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

// 插画素材：从 motion_assets_dir() 一次性加载并常驻缓存；缺失时主题退化为程序渐变背景。
struct MotionArt {
    bool loaded = false;
    QImage dusk_sky;
    QImage summer_night;
    QImage furin[3];
    QImage lantern;
    QImage moon;
};

const MotionArt& motion_art() {
    static MotionArt art;
    if (art.loaded) return art;
    art.loaded = true;
    const QString dir = QString::fromStdString(motion_assets_dir());
    art.dusk_sky = QImage(dir + QStringLiteral("/dusk-sky.png"));
    art.summer_night = QImage(dir + QStringLiteral("/summer-night.png"));
    art.furin[0] = QImage(dir + QStringLiteral("/furin-amber.png"));
    art.furin[1] = QImage(dir + QStringLiteral("/furin-teal.png"));
    art.furin[2] = QImage(dir + QStringLiteral("/furin-pink.png"));
    art.lantern = QImage(dir + QStringLiteral("/lantern.png"));
    art.moon = QImage(dir + QStringLiteral("/moon.png"));
    return art;
}

void fallback_sky(QPainter* p, int w, int h, bool dusk) {
    QLinearGradient g(0, 0, 0, h);
    if (dusk) {
        g.setColorAt(0.0, QColor(0x1c, 0x24, 0x47));
        g.setColorAt(0.52, QColor(0x59, 0x40, 0x6b));
        g.setColorAt(0.66, QColor(0x9a, 0x60, 0x70));
        g.setColorAt(1.0, QColor(0x14, 0x1a, 0x30));
    } else {
        g.setColorAt(0.0, QColor(0x0d, 0x13, 0x30));
        g.setColorAt(0.44, QColor(0x0a, 0x0f, 0x24));
        g.setColorAt(1.0, QColor(0x06, 0x07, 0x0f));
    }
    p->fillRect(0, 0, w, h, g);
}

// 暮色风铃：暮色画 + 五只风铃插画慢摆 + 萤火 + 极值涟漪（解析求极值，无状态）。
void draw_chimes(QPainter* p, int w, int h, double t) {
    const auto& art = motion_art();
    const double s = std::min(w / 1280.0, h / 800.0);
    if (!art.dusk_sky.isNull()) p->drawImage(QRect(0, 0, w, h), art.dusk_sky);
    else fallback_sky(p, w, h, true);

    // 下半部压暗，保文字可读
    QLinearGradient shade(0, h * 0.34, 0, h);
    shade.setColorAt(0.0, Qt::transparent);
    shade.setColorAt(0.58, QColor(18, 14, 36, 77));
    shade.setColorAt(0.88, QColor(10, 8, 24, 168));
    shade.setColorAt(1.0, QColor(8, 7, 20, 204));
    p->fillRect(0, 0, w, h, shade);

    // 萤火：积分形式的无状态漂移
    for (int i = 0; i < 22; ++i) {
        const double x0 = hash01(i * 5 + 1) * w;
        const double y0 = hash01(i * 5 + 2) * 480;
        const double r = (1 + hash01(i * 5 + 3) * 1.4) * s;
        const double ph = hash01(i * 5 + 4) * kTau;
        const double sp = 0.3 + hash01(i * 5 + 5) * 0.5;
        const double drift = 0.5 + hash01(i * 5 + 6) * 1.2;
        const double x = x0 - (18 / sp) * std::cos(t * sp + ph) * s;
        const double y = 760 * s - std::fmod(y0 + t * 7.2 * drift, 480) * s;
        const double a = .18 + .5 * (.5 + .5 * std::sin(t * sp * 2.4 + ph));
        QRadialGradient g(x, y, r * 5);
        g.setColorAt(0.0, QColor(255, 220, 150, static_cast<int>(a * 255)));
        g.setColorAt(1.0, QColor(255, 220, 150, 0));
        p->setPen(Qt::NoPen);
        p->setBrush(g);
        p->drawEllipse(QPointF(x, y), r * 5, r * 5);
        dot(p, x, y, r, QColor(255, 226, 170, std::min(255, static_cast<int>((a + .3) * 255))));
    }

    struct Furin {
        double x, hh, T, ph;
        int img;
    };
    const Furin furins[5] = {
        {215, 352, 8.4, 0.0, 0},
        {445, 306, 9.6, 1.4, 1},
        {668, 376, 7.6, 2.6, 2},
        {862, 318, 10.4, 0.8, 0},
        {1068, 344, 8.9, 2.0, 1},
    };
    const double wind = .62 + .38 * std::sin(t * .070) + .24 * std::sin(t * .031 + 2.0);
    p->setRenderHint(QPainter::SmoothPixmapTransform, true);
    for (const auto& f : furins) {
        const QImage& img = art.furin[f.img];
        const double th = .075 * wind * std::sin(kTau * t / f.T + f.ph);
        const double x = f.x * s;
        // 吊绳
        p->setPen(QPen(QColor(253, 246, 236, 77), 1.2 * s));
        p->drawLine(QPointF(x, 0), QPointF(x, 2));
        if (!img.isNull()) {
            const double fh = f.hh * s;
            const double fw = fh * img.width() / img.height();
            p->save();
            p->translate(x, 0);
            p->rotate(th * 180 / M_PI);
            p->drawImage(QRectF(-fw * 0.51, 0, fw, fh), img);
            p->restore();
        }
        // 涟漪：摆角极值时刻可解析，直接回放最近 3.2 秒内的鸣响
        const int k_lo = static_cast<int>(std::floor((t - 3.2) / f.T * 2 - f.ph / M_PI - 1));
        const int k_hi = static_cast<int>(std::ceil(t / f.T * 2 - f.ph / M_PI + 1));
        for (int k = k_lo; k <= k_hi; ++k) {
            const double tk = f.T * (0.25 + k / 2.0 - f.ph / kTau);
            const double age = t - tk;
            if (age <= 0 || age > 3.2) continue;
            const double wind_k = .62 + .38 * std::sin(tk * .070) + .24 * std::sin(tk * .031 + 2.0);
            if (std::abs(.075 * wind_k) <= .045) continue;
            const double th_k = .075 * wind_k * std::sin(kTau * tk / f.T + f.ph);
            const double lx = x + std::sin(th_k) * f.hh * .46 * s;
            const double ly = std::cos(th_k) * f.hh * .46 * s;
            const double kk = age / 3.2;
            p->setPen(QPen(QColor(255, 228, 180, static_cast<int>((1 - kk) * .18 * 255)), 1.2 * s));
            p->setBrush(Qt::NoBrush);
            p->drawEllipse(QPointF(lx, ly), (14 + kk * 120) * s, (14 + kk * 120) * s);
        }
    }
    p->setRenderHint(QPainter::SmoothPixmapTransform, false);
}

// 夜灯列：夏夜画 + 月亮 + 九盏提灯绕微垂绳梁的慢摆波，四分钟一个轮回。
void draw_lanterns(QPainter* p, int w, int h, double t) {
    const auto& art = motion_art();
    const double s = std::min(w / 1280.0, h / 800.0);
    if (!art.summer_night.isNull()) p->drawImage(QRect(0, 0, w, h), art.summer_night);
    else fallback_sky(p, w, h, false);

    // 星
    for (int i = 0; i < 70; ++i) {
        const double x = hash01(i * 3 + 1) * w;
        const double y = hash01(i * 3 + 2) * h * .6;
        const double r = (0.3 + hash01(i * 3 + 3)) * s;
        const double a = .16 + .4 * (.5 + .5 * std::sin(t * (0.15 + hash01(i * 3 + 4) * .4) + hash01(i * 3 + 5) * kTau));
        dot(p, x, y, r, QColor(240, 236, 220, static_cast<int>(a * 255)));
    }

    // 月
    if (!art.moon.isNull()) {
        const double mw = 300 * s;
        p->setOpacity(.92 + .08 * (.5 + .5 * std::sin(kTau * t / 12)));
        p->drawImage(QRectF(w - 56 * s - mw, -6 * s, mw, mw * art.moon.height() / art.moon.width()), art.moon);
        p->setOpacity(1.0);
    }

    constexpr int kN = 9;
    constexpr double kCycle = 240, kAmp = 0.10, kLen = 148;
    const double X0 = 210 * s, X1 = 1000 * s, BEAM = 126 * s;
    auto beam_y = [&](double x) {
        const double u = (x - X0) / (X1 - X0);
        return BEAM + 64 * s * u * (1 - u);  // 垂弧 16px
    };

    // 轮回同步脉冲
    const double age = std::fmod(t, kCycle);
    if (age < 4 && t > 1) {
        const double k = age / 4;
        QRadialGradient g(w / 2.0, BEAM, (60 + k * 620) * s);
        g.setColorAt(0.0, QColor(255, 203, 112, 0));
        g.setColorAt(0.8, QColor(255, 203, 112, static_cast<int>((1 - k) * .14 * 255)));
        g.setColorAt(1.0, QColor(255, 203, 112, 0));
        p->setPen(Qt::NoPen);
        p->setBrush(g);
        p->setCompositionMode(QPainter::CompositionMode_Plus);
        p->fillRect(0, 0, w, h, g);
        p->setCompositionMode(QPainter::CompositionMode_SourceOver);
    }

    // 绳梁
    QPolygonF beam;
    for (double x = X0 - 34 * s; x <= X1 + 34 * s; x += 12 * s) beam << QPointF(x, beam_y(x));
    p->setPen(QPen(QColor(246, 239, 226, 56), 1.6 * s));
    p->setBrush(Qt::NoBrush);
    p->drawPolyline(beam);

    const double lh = 152 * s, lw = lh * 0.596;
    p->setRenderHint(QPainter::SmoothPixmapTransform, true);
    for (int i = 0; i < kN; ++i) {
        const double f = (6 + i) / kCycle;
        const double th = kAmp * std::cos(kTau * f * t);
        const double ax = X0 + (X1 - X0) * i / (kN - 1), ay = beam_y(ax);
        p->save();
        p->translate(ax, ay);
        p->rotate(th * 180 / M_PI);
        // 挂绳
        p->setPen(QPen(QColor(246, 239, 226, 77), 1.0 * s));
        p->drawLine(QPointF(0, 0), QPointF(0, kLen * s));
        // 光晕呼吸
        const double breath = .7 + .3 * (.5 + .5 * std::sin(kTau * t / (6 + i * .7)));
        QRadialGradient glow(0, (kLen + 152 * .58) * s, 152 * .85 * s);
        glow.setColorAt(0.0, QColor(255, 196, 110, static_cast<int>(.26 * breath * 255)));
        glow.setColorAt(0.55, QColor(255, 170, 80, static_cast<int>(.07 * breath * 255)));
        glow.setColorAt(1.0, QColor(255, 170, 80, 0));
        p->setPen(Qt::NoPen);
        p->setBrush(glow);
        p->drawEllipse(QPointF(0, (kLen + 152 * .58) * s), 152 * .85 * s, 152 * .85 * s);
        if (!art.lantern.isNull()) p->drawImage(QRectF(-lw / 2, kLen * s, lw, lh), art.lantern);
        p->restore();
    }
    p->setRenderHint(QPainter::SmoothPixmapTransform, false);
}

// 环线球：圆角矩形轨道，九球匀速等距循环。设计空间 1280×800，绘制时整体缩放。
struct LoopTrack {
    std::vector<QPointF> pts;
    std::vector<double> cum;
    double total = 0;
};

const LoopTrack& loop_track() {
    static LoopTrack track;
    if (!track.pts.empty()) return track;
    // 轨道整体放大（原 M=96/R=170）：环绕整屏内容一圈，底部直线从面板下缘之外通过。
    const double W = 1280, H = 800, M = 56, R = 205;
    const double x0 = M + R, x1 = W - M - R, y0 = M, y1 = H - M;
    auto seg = [&](double fx, double fy, double tx, double ty, int n) {
        for (int i = 0; i < n; ++i) {
            const double k = static_cast<double>(i) / n;
            track.pts.emplace_back(fx + (tx - fx) * k, fy + (ty - fy) * k);
        }
    };
    auto arc = [&](double cx, double cy, double a0, double a1, int n) {
        for (int i = 0; i < n; ++i) {
            const double a = a0 + (a1 - a0) * i / n;
            track.pts.emplace_back(cx + std::cos(a) * R, cy + std::sin(a) * R);
        }
    };
    seg(x0, y0, x1, y0, 90);
    arc(x1, y0 + R, -M_PI / 2, 0, 48);
    seg(x1 + R, y0 + R, x1 + R, y1 - R, 56);
    arc(x1, y1 - R, 0, M_PI / 2, 48);
    seg(x1, y1, x0, y1, 90);
    arc(x0, y1 - R, M_PI / 2, M_PI, 48);
    seg(x0 - R, y1 - R, x0 - R, y0 + R, 56);
    arc(x0, y0 + R, M_PI, M_PI * 1.5, 48);
    track.cum.push_back(0);
    for (size_t i = 1; i <= track.pts.size(); ++i) {
        const auto& a = track.pts[i - 1];
        const auto& b = track.pts[i % track.pts.size()];
        track.cum.push_back(track.cum[i - 1] + std::hypot(b.x() - a.x(), b.y() - a.y()));
    }
    track.total = track.cum.back();
    return track;
}

QPointF loop_point_at(const LoopTrack& track, double dist) {
    dist = std::fmod(dist, track.total);
    if (dist < 0) dist += track.total;
    size_t lo = 0, hi = track.cum.size() - 1;
    while (lo < hi) {
        const size_t mid = (lo + hi) / 2;
        if (track.cum[mid] < dist) lo = mid + 1;
        else hi = mid;
    }
    const size_t i = std::max<size_t>(1, lo);
    const auto& a = track.pts[(i - 1) % track.pts.size()];
    const auto& b = track.pts[i % track.pts.size()];
    const double span = track.cum[i] - track.cum[i - 1];
    const double k = span > 0 ? (dist - track.cum[i - 1]) / span : 0;
    return a + (b - a) * k;
}

void draw_loop(QPainter* p, int w, int h, double t, const DisplayPalette& pal, bool light) {
    const auto& track = loop_track();
    p->save();
    p->scale(w / 1280.0, h / 800.0);
    if (!light) p->setCompositionMode(QPainter::CompositionMode_Plus);

    QPolygonF line;
    for (const auto& pt : track.pts) line << pt;
    p->setPen(QPen(pc(pal.ink, 0.07), 1));
    p->setBrush(Qt::NoBrush);
    p->drawPolygon(line);

    const std::uint32_t colors[3] = {pal.accent, pal.amber, pal.wave};
    const double base = t * 62;
    const double gap = track.total / 9;
    for (int i = 0; i < 9; ++i) {
        const double d = base + i * gap;
        const std::uint32_t hex = colors[i % 3];
        const bool leader = i == 0;
        for (int k = 16; k >= 1; --k) {
            const auto tp = loop_point_at(track, d - k * 9);
            const double f = 1 - k / 16.0;
            dot(p, tp.x(), tp.y(), (leader ? 4.2 : 3.4) * f + .5, pc(hex, f * f * 0.30));
        }
        const auto bp = loop_point_at(track, d);
        const double gr = leader ? 40 : 30;
        QRadialGradient g(bp, gr);
        g.setColorAt(0.0, pc(hex, leader ? .85 : .6));
        g.setColorAt(0.3, pc(hex, leader ? .28 : .18));
        g.setColorAt(1.0, pc(hex, 0.0));
        p->setPen(Qt::NoPen);
        p->setBrush(g);
        p->drawEllipse(bp, gr, gr);
        dot(p, bp.x(), bp.y(), leader ? 5.6 : 4.2, leader ? QColor(0xea, 0xf7, 0xff) : pc(hex, .95));
    }
    p->setCompositionMode(QPainter::CompositionMode_SourceOver);
    p->restore();
}

}  // namespace

std::string motion_assets_dir() {
    const QByteArray env = qgetenv("ANYVIA_MOTION_DIR");
    if (!env.isEmpty()) return env.toStdString();
    return "/var/lib/anyvia-display/motion";
}

QImage motion_preview_image(StandbyMotion motion) {
    static QImage cache[8];
    static bool loaded[8] = {};
    const int idx = static_cast<int>(motion);
    if (idx < 0 || idx >= 8) return {};
    if (!loaded[idx]) {
        loaded[idx] = true;
        cache[idx] = QImage(QString::fromStdString(motion_assets_dir()) + QStringLiteral("/previews/") +
                            QString::fromUtf8(motion_id(motion)) + QStringLiteral(".png"));
    }
    return cache[idx];
}

void draw_standby_motion(QPainter* p, int w, int h, StandbyMotion motion, double t, const DisplayPalette& pal) {
    if (motion == StandbyMotion::None || motion == StandbyMotion::Photos) return;
    const bool light = QColor::fromRgb(pal.bg).lightness() > 140;
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setRenderHint(QPainter::SmoothPixmapTransform, true);
    if (motion == StandbyMotion::Tide) draw_tide(p, w, h, t, pal, light);
    else if (motion == StandbyMotion::Drift) draw_drift(p, w, h, t, pal, light);
    else if (motion == StandbyMotion::Orbit) draw_orbit(p, w, h, t, pal, light);
    else if (motion == StandbyMotion::Chimes) draw_chimes(p, w, h, t);
    else if (motion == StandbyMotion::Lanterns) draw_lanterns(p, w, h, t);
    else if (motion == StandbyMotion::Loop) draw_loop(p, w, h, t, pal, light);
}

}  // namespace anyvia::display
