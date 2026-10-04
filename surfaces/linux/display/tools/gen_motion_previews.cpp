// 待机背景选择器预览图生成器：按 src/app/main.cpp 的真实待机版式（draw_lock / draw_lock_themed）
// 在 1280×800 上离屏渲染 8 张带组件的示意图（品牌字、日期、大时钟、用量、事项、照片遮罩与音乐坞），
// 输出 <out_dir>/<id>.png，安装到设备的 /var/lib/anyvia-display/motion/previews/。
// 用法：QT_QPA_PLATFORM=offscreen ./gen_motion_previews <motion_assets_dir> <out_dir>
// 组件几何与 main.cpp 保持同步；main.cpp 版式改动时须同步更新本文件并重出图。
// 品牌图标从 /var/lib/anyvia-display/marks 加载（生成环境先安装 assets/marks）。
#include "ui/AgentMark.h"
#include "ui/DisplaySkin.h"
#include "ui/StandbyMotion.h"

#include <QDate>
#include <QDir>
#include <QFont>
#include <QGuiApplication>
#include <QImage>
#include <QLinearGradient>
#include <QPainter>
#include <QPainterPath>
#include <QPolygonF>
#include <QRadialGradient>
#include <QString>
#include <QTime>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>

namespace {

constexpr int kW = 1280, kH = 800;
constexpr int kDock = 72, kDockGap = 24;
constexpr int kContentBottom = kH - kDock - kDockGap;  // 704

const anyvia::display::DisplayPalette kPal = anyvia::display::display_palette(anyvia::display::DisplaySkin::Night);

QColor qc(std::uint32_t hex) {
    return QColor(static_cast<int>((hex >> 16) & 0xff), static_cast<int>((hex >> 8) & 0xff),
                  static_cast<int>(hex & 0xff));
}

const QColor kInk = qc(kPal.ink);
const QColor kSecondary = qc(kPal.secondary);
const QColor kMeta = qc(kPal.meta);
const QColor kQuiet = qc(kPal.quiet);
const QColor kAccent = qc(kPal.accent);
const QColor kAmber = qc(kPal.amber);
const QColor kCard = qc(kPal.card);
const QColor kLine = qc(kPal.line);

struct Tone {
    QColor ink, secondary, meta, quiet;
};

QFont raw_face(int px, QFont::Weight weight = QFont::Normal) {
    QFont font(QStringLiteral("WenQuanYi Micro Hei"));
    font.setPixelSize(px);
    if (weight < QFont::Normal) weight = QFont::Normal;
    font.setWeight(weight);
    font.setHintingPreference(QFont::PreferFullHinting);
    font.setStyleStrategy(static_cast<QFont::StyleStrategy>(QFont::PreferFullHinting | QFont::NoSubpixelAntialias));
    return font;
}

void fill_round(QPainter* p, const QRect& rect, const QColor& color, int radius) {
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setPen(Qt::NoPen);
    p->setBrush(color);
    p->drawRoundedRect(rect, radius, radius);
    p->setRenderHint(QPainter::Antialiasing, false);
}

// 确定性伪随机（与 StandbyMotion.cpp 相同）：静态示意图里星点/光斑不抖。
double hash01(std::uint64_t n) {
    n = (n ^ 61) ^ (n >> 16);
    n = n + (n << 3);
    n = n ^ (n >> 4);
    n = n * 0x27d4eb2d;
    n = n ^ (n >> 15);
    return static_cast<double>(n & 0xffffff) / 16777216.0;
}

QColor brand_color(const QString& id) {
    const auto hay = id.toLower();
    if (hay.contains(QLatin1String("claude"))) return QColor(0xd9, 0x77, 0x57);
    if (hay.contains(QLatin1String("codex")) || hay.contains(QLatin1String("openai"))) return QColor(0x10, 0xa3, 0x7f);
    if (hay.contains(QLatin1String("kimi"))) return QColor(0x17, 0x83, 0xff);
    if (hay.contains(QLatin1String("glm")) || hay.contains(QLatin1String("zai"))) return QColor(0x38, 0x59, 0xff);
    if (hay.contains(QLatin1String("gemini"))) return QColor(0x6c, 0x8c, 0xff);
    return kInk;
}

void draw_mark(QPainter* p, const QRect& box, const QString& id, const QColor& bg) {
    if (anyvia::display::paint_agent_mark(p, box, id, bg)) return;
    fill_round(p, box, brand_color(id), box.height() / 4);
    p->setPen(bg);
    p->setFont(raw_face(std::max(10, box.height() / 2), QFont::DemiBold));
    const QChar ch = id.isEmpty() ? QChar('A') : id.left(1).toUpper().at(0);
    p->drawText(box, Qt::AlignCenter, QString(ch));
}

void draw_brandmark(QPainter* p, const QRect& rect, bool centered, const QColor& color) {
    QFont f = raw_face(13);
    f.setLetterSpacing(QFont::AbsoluteSpacing, 5.0);
    p->setFont(f);
    p->setPen(color);
    p->drawText(rect, (centered ? Qt::AlignHCenter : Qt::AlignLeft) | Qt::AlignVCenter,
                QStringLiteral("A N Y V I A"));
}

// 大时钟（固定时刻）：小时/分钟细体 + 冒号（静态取呼吸中值）。
void draw_big_clock(QPainter* p, const QTime& now, int x, int y, int px, const QColor& ink, const QColor& colon,
                    int center_x) {
    QFont clock_font = raw_face(px);
    clock_font.setLetterSpacing(QFont::AbsoluteSpacing, -3);
    QFont colon_font = raw_face(std::max(10, static_cast<int>(px * 0.72)));
    const QString hour = now.toString(QStringLiteral("HH"));
    const QString minute = now.toString(QStringLiteral("mm"));
    const int hour_w = QFontMetrics(clock_font).horizontalAdvance(hour);
    const int colon_w = QFontMetrics(colon_font).horizontalAdvance(QStringLiteral(":"));
    const int minute_w = QFontMetrics(clock_font).horizontalAdvance(minute);
    const int total = hour_w + 4 + colon_w + 8 + minute_w;
    if (center_x >= 0) x = center_x - total / 2;
    p->setFont(clock_font);
    p->setPen(ink);
    p->drawText(QRect(x, y, hour_w + 4, px + 12), Qt::AlignLeft | Qt::AlignVCenter, hour);
    p->setFont(colon_font);
    QColor colon_mid = colon;
    colon_mid.setAlpha(150);
    p->setPen(colon_mid);
    p->drawText(QRect(x + hour_w + 4, y + px / 16, colon_w + 2, px), Qt::AlignHCenter | Qt::AlignVCenter,
                QStringLiteral(":"));
    p->setFont(clock_font);
    p->setPen(ink);
    p->drawText(QRect(x + hour_w + 4 + colon_w + 8, y, minute_w + 4, px + 12), Qt::AlignLeft | Qt::AlignVCenter,
                minute);
}

void draw_panel_title(QPainter* p, const QRect& rect, const QString& text, const QColor& meta, const QColor& rule) {
    QFont f = raw_face(14);
    f.setLetterSpacing(QFont::AbsoluteSpacing, 3.2);
    p->setFont(f);
    p->setPen(meta);
    p->drawText(rect, Qt::AlignLeft | Qt::AlignVCenter, text);
    const int text_w = p->fontMetrics().horizontalAdvance(text);
    const int line_y = rect.center().y();
    p->fillRect(rect.left() + text_w + 14, line_y, std::max(0, rect.right() - text_w - 14 - rect.left()), 1,
                QColor(rule.red(), rule.green(), rule.blue(), 70));
}

struct UsageRow {
    const char* id;
    const char* name;
    int value;
};

const UsageRow kUsage[4] = {
    {"claude", "Claude · Pro", 68}, {"openai", "GPT · Plus", 42}, {"kimi", "Kimi", 23}, {"glm", "GLM", 12}};

QColor status_tone(const QString& status, const Tone& tone) {
    if (status == QLatin1String("needs_attention")) return kAmber;
    if (status == QLatin1String("completed")) return tone.meta;
    return kAccent;
}

// 发丝用量列表（动效 demo 版式）。
void draw_motion_usage(QPainter* p, const QRect& area, const Tone& tone) {
    draw_panel_title(p, QRect(area.left(), area.top(), area.width(), 20), QStringLiteral("用量"), tone.meta,
                     tone.quiet);
    int y = area.top() + 30;
    const int row_h = 33;
    for (const auto& row : kUsage) {
        if (y + row_h > area.bottom()) break;
        const QColor brand = brand_color(QString::fromLatin1(row.id));
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setPen(Qt::NoPen);
        p->setBrush(brand);
        p->drawEllipse(QPointF(area.left() + 3, y + row_h / 2 - 4), 3, 3);
        p->setRenderHint(QPainter::Antialiasing, false);
        p->setFont(raw_face(15));
        p->setPen(tone.secondary);
        p->drawText(QRect(area.left() + 14, y, 96, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                    QString::fromUtf8(row.name));
        const int bar_l = area.left() + 116;
        const int bar_r = area.right() - 46;
        fill_round(p, QRect(bar_l, y + row_h / 2 - 4, bar_r - bar_l, 2),
                   QColor(tone.quiet.red(), tone.quiet.green(), tone.quiet.blue(), 60), 1);
        const int fill = std::max(4, static_cast<int>((bar_r - bar_l) * row.value / 100.0));
        fill_round(p, QRect(bar_l, y + row_h / 2 - 4, fill, 2), brand, 1);
        p->setFont(raw_face(13));
        p->setPen(tone.meta);
        p->drawText(QRect(area.right() - 46, y, 46, row_h), Qt::AlignVCenter | Qt::AlignRight,
                    QStringLiteral("%1%").arg(row.value));
        y += row_h;
    }
}

struct TaskRow {
    const char* id;
    const char* title;
    const char* status;
    const char* right;
};

const TaskRow kTasks[3] = {
    {"codex", "重构网关重连退避", "running", "2 分钟前"},
    {"claude", "备份策略待确认", "needs_attention", "待确认"},
    {"gemini", "周报整理", "completed", "1 小时前"},
};

// 极简任务列表（动效 demo 版式）。
void draw_motion_tasks_list(QPainter* p, const QRect& area, const Tone& tone) {
    draw_panel_title(p, QRect(area.left(), area.top(), area.width(), 20), QStringLiteral("事项"), tone.meta,
                     tone.quiet);
    int y = area.top() + 30;
    const int row_h = 33;
    for (const auto& task : kTasks) {
        if (y + row_h > area.bottom()) break;
        const bool done = qstrcmp(task.status, "completed") == 0;
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setPen(Qt::NoPen);
        p->setBrush(status_tone(QString::fromLatin1(task.status), tone));
        p->drawEllipse(QPointF(area.left() + 3, y + row_h / 2 - 4), 2.5, 2.5);
        p->setRenderHint(QPainter::Antialiasing, false);
        p->setFont(raw_face(15));
        p->setPen(done ? tone.quiet : tone.secondary);
        p->drawText(QRect(area.left() + 14, y, area.width() - 96 - 14, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                    QString::fromUtf8(task.title));
        p->setFont(raw_face(12));
        p->setPen(done ? tone.quiet : tone.meta);
        p->drawText(QRect(area.right() - 96, y, 96, row_h), Qt::AlignVCenter | Qt::AlignRight,
                    QString::fromUtf8(task.right));
        y += row_h;
    }
}

// 玻璃任务卡（左版式用）：分组 进行中/待确认/已完成 + 活体点（静态中值）。
void draw_motion_tasks_card(QPainter* p, const QRect& rect, const Tone& tone, bool scene) {
    const QColor panel = scene ? QColor(10, 10, 20, 96) : QColor(kCard.red(), kCard.green(), kCard.blue(), 178);
    const QColor stroke = scene ? QColor(255, 255, 255, 40) : kLine;
    fill_round(p, rect, panel, 22);
    p->setPen(stroke);
    p->setBrush(Qt::NoBrush);
    p->drawRoundedRect(rect, 22, 22);
    QColor live = kAccent;
    live.setAlpha(187);
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setPen(Qt::NoPen);
    p->setBrush(live);
    p->drawEllipse(QPointF(rect.left() + 26, rect.top() + 27), 3, 3);
    p->setRenderHint(QPainter::Antialiasing, false);
    QFont title_f = raw_face(14);
    title_f.setLetterSpacing(QFont::AbsoluteSpacing, 3.2);
    p->setFont(title_f);
    p->setPen(tone.meta);
    p->drawText(QRect(rect.left() + 38, rect.top() + 14, 200, 24), Qt::AlignVCenter | Qt::AlignLeft,
                QStringLiteral("事项"));
    const int row_h = 34;
    int y = rect.top() + 50;
    for (const auto& task : kTasks) {
        const bool done = qstrcmp(task.status, "completed") == 0;
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setPen(Qt::NoPen);
        p->setBrush(status_tone(QString::fromLatin1(task.status), tone));
        p->drawEllipse(QPointF(rect.left() + 27, y + row_h / 2 - 3), 2.5, 2.5);
        p->setRenderHint(QPainter::Antialiasing, false);
        p->setFont(raw_face(15));
        p->setPen(done ? tone.quiet : tone.ink);
        p->drawText(QRect(rect.left() + 38, y, rect.width() - 116 - 56, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                    QString::fromUtf8(task.title));
        p->setFont(raw_face(12));
        p->setPen(done ? tone.quiet : status_tone(QString::fromLatin1(task.status), tone));
        p->drawText(QRect(rect.right() - 116, y, 92, row_h), Qt::AlignVCenter | Qt::AlignRight,
                    QString::fromUtf8(task.right));
        y += row_h;
    }
}

// 经典用量列表（照片/关闭版式）：品牌图标 + 名称 + 粗进度条 + 百分比。
void draw_classic_usage(QPainter* p, const Tone& tone, const QColor& track, const QColor& bg) {
    const int usage_h = 36 + 4 * 46;
    const int usage_top = std::max(300, kContentBottom - usage_h);
    QFont label = raw_face(15);
    label.setLetterSpacing(QFont::AbsoluteSpacing, 2.0);
    p->setFont(label);
    p->setPen(tone.meta);
    p->drawText(QRect(72, usage_top, 480, 22), Qt::AlignLeft | Qt::AlignVCenter, QStringLiteral("用量 · 7 天"));
    int y = usage_top + 34;
    for (const auto& row : kUsage) {
        QColor tone_color = kAccent;
        if (row.value >= 100) tone_color = qc(kPal.danger);
        else if (row.value > 90) tone_color = kAmber;
        draw_mark(p, QRect(72, y, 20, 20), QString::fromLatin1(row.id), bg);
        p->setFont(raw_face(17));
        p->setPen(tone.ink);
        p->drawText(QRect(100, y - 2, 320, 24), Qt::AlignVCenter | Qt::AlignLeft, QString::fromUtf8(row.name));
        p->setFont(raw_face(22, QFont::Light));
        p->drawText(QRect(420, y - 4, 80, 26), Qt::AlignVCenter | Qt::AlignRight, QString::number(row.value));
        p->setFont(raw_face(12));
        p->setPen(tone.meta);
        p->drawText(QRect(502, y + 4, 18, 16), Qt::AlignLeft, QStringLiteral("%"));
        fill_round(p, QRect(72, y + 26, 448, 3), track, 2);
        const int fill = std::max(8, static_cast<int>(448 * row.value / 100.0));
        fill_round(p, QRect(72, y + 26, fill, 3), tone_color, 2);
        y += 42;
    }
}

// 经典任务卡（照片/关闭版式）。
void draw_classic_tasks(QPainter* p, const Tone& tone, const QColor& panel, const QColor& stroke, const QColor& bg) {
    const QRect card(kW - 72 - 500, 48, 500, kContentBottom - 48);
    fill_round(p, card, panel, 18);
    p->setPen(stroke);
    p->setBrush(Qt::NoBrush);
    p->drawRoundedRect(card, 18, 18);
    QFont task_label = raw_face(15);
    task_label.setLetterSpacing(QFont::AbsoluteSpacing, 2.2);
    p->setFont(task_label);
    p->setPen(tone.meta);
    p->drawText(card.adjusted(28, 22, -28, -24), Qt::AlignLeft | Qt::AlignTop, QStringLiteral("任务"));
    int ty = card.top() + 52;
    const int row_h = 56;
    for (int i = 0; i < 3; ++i) {
        const auto& task = kTasks[i];
        if (i > 0) p->fillRect(card.left() + 28, ty - 8, card.width() - 56, 1,
                               QColor(stroke.red(), stroke.green(), stroke.blue(), 165));
        draw_mark(p, QRect(card.left() + 28, ty + 8, 20, 20), QString::fromLatin1(task.id), bg);
        p->setFont(raw_face(17));
        p->setPen(tone.ink);
        p->drawText(QRect(card.left() + 56, ty, 300, 22), Qt::AlignVCenter | Qt::AlignLeft,
                    QString::fromUtf8(task.title));
        p->setFont(raw_face(14));
        p->setPen(tone.meta);
        p->drawText(QRect(card.left() + 56, ty + 22, 300, 18), Qt::AlignVCenter | Qt::AlignLeft,
                    QString::fromUtf8(task.right));
        const QString label = qstrcmp(task.status, "needs_attention") == 0
                                  ? QStringLiteral("待确认")
                                  : (qstrcmp(task.status, "completed") == 0 ? QStringLiteral("已完成")
                                                                            : QStringLiteral("进行中"));
        p->setPen(qstrcmp(task.status, "needs_attention") == 0
                      ? kAmber
                      : (qstrcmp(task.status, "completed") == 0 ? tone.meta : kAccent));
        p->drawText(QRect(card.right() - 108, ty + 8, 80, 22), Qt::AlignVCenter | Qt::AlignRight, label);
        ty += row_h;
    }
}

void draw_layers(QPainter* p, const QRect& box, bool crossed, const QColor& color) {
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setBrush(Qt::NoBrush);
    QPen pen(color, 1.6);
    pen.setCapStyle(Qt::RoundCap);
    pen.setJoinStyle(Qt::RoundJoin);
    p->setPen(pen);
    const QRectF icon(box.center().x() - 10, box.center().y() - 10, 20, 20);
    const qreal slab_w = 16, slab_h = 4.2;
    const qreal left = icon.center().x() - slab_w / 2;
    qreal y = icon.bottom() - slab_h;
    for (int i = 0; i < 3; ++i) {
        p->drawRoundedRect(QRectF(left, y, slab_w, slab_h), 1.4, 1.4);
        y -= slab_h + 1.6;
    }
    if (crossed) p->drawLine(QPointF(icon.left() + 1, icon.bottom() - 1), QPointF(icon.right() - 1, icon.top() + 1));
    p->setRenderHint(QPainter::Antialiasing, false);
}

void draw_transport(QPainter* p, const QRect& box, int kind, const QColor& color) {
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setPen(Qt::NoPen);
    p->setBrush(color);
    const QRectF icon(box.center().x() - 11, box.center().y() - 11, 22, 22);
    if (kind == 1) {
        const qreal bar = 4, gap = 3.5;
        const qreal top = icon.top() + 3;
        const qreal height = icon.height() - 6;
        const qreal left = icon.left() + (icon.width() - bar * 2 - gap) / 2;
        p->drawRoundedRect(QRectF(left, top, bar, height), 1.2, 1.2);
        p->drawRoundedRect(QRectF(left + bar + gap, top, bar, height), 1.2, 1.2);
    } else if (kind == 2) {
        QPolygonF tri;
        tri << QPointF(icon.left() + 2, icon.top() + 4) << QPointF(icon.left() + 13, icon.center().y())
            << QPointF(icon.left() + 2, icon.bottom() - 4);
        p->drawPolygon(tri);
        p->drawRoundedRect(QRectF(icon.right() - 5, icon.top() + 4, 3, icon.height() - 8), 1, 1);
    }
    p->setRenderHint(QPainter::Antialiasing, false);
}

void draw_eq(QPainter* p, const QRect& box, const QColor& color) {
    const float levels[5] = {0.7f, 0.35f, 0.85f, 0.5f, 0.62f};
    const int count = 5, gap = 4, bw = 6;
    const int total = count * bw + (count - 1) * gap;
    const int left = box.left() + std::max(0, (box.width() - total) / 2);
    for (int i = 0; i < count; ++i) {
        const int height = 4 + static_cast<int>(levels[i] * (box.height() - 5));
        fill_round(p, QRect(left + i * (bw + gap), box.bottom() - height, bw, height), color, 2);
    }
}

// 照片坞（照片版式）：正在播放示例曲目 + 图层切换按钮。
void draw_photo_dock(QPainter* p, const Tone& tone, const QColor& stroke) {
    const int dock_y = kH - kDock;
    p->fillRect(0, dock_y, kW, 1, QColor(stroke.red(), stroke.green(), stroke.blue(), 115));
    const QRect minimal(kW - 40 - 56, dock_y, 56, kDock);
    draw_layers(p, minimal, true, QColor(tone.ink.red(), tone.ink.green(), tone.ink.blue(), 199));
    const QRect next(minimal.left() - 8 - 48, dock_y, 48, kDock);
    const QRect play(next.left() - 8 - 48, dock_y, 48, kDock);
    draw_transport(p, play, 1, tone.ink);
    draw_transport(p, next, 2, tone.secondary);
    const int text_x = 124;
    const int text_w = play.left() - 16 - text_x;
    draw_eq(p, QRect(48, dock_y + (kDock - 32) / 2, 64, 32), kAccent);
    p->setFont(raw_face(18));
    p->setPen(tone.ink);
    p->drawText(QRect(text_x, dock_y + 14, text_w, 24), Qt::AlignVCenter | Qt::AlignLeft,
                QStringLiteral("城市夏夜 · 白噪音"));
    QFont sub = raw_face(13);
    sub.setLetterSpacing(QFont::AbsoluteSpacing, 0.8);
    p->setFont(sub);
    p->setPen(tone.meta);
    p->drawText(QRect(text_x, dock_y + 38, text_w, 18), Qt::AlignVCenter | Qt::AlignLeft,
                QStringLiteral("白噪音 · 正在播放"));
}

// 照片轮播的示例照片：暮色湖山 + 月亮 + 星点，程序绘制、不依赖素材。
void draw_sample_photo(QPainter* p) {
    QLinearGradient sky(0, 0, 0, kH);
    sky.setColorAt(0.0, QColor(0x0d, 0x16, 0x30));
    sky.setColorAt(0.42, QColor(0x33, 0x2f, 0x5c));
    sky.setColorAt(0.62, QColor(0x8e, 0x55, 0x66));
    sky.setColorAt(0.74, QColor(0xc8, 0x7a, 0x6a));
    p->fillRect(0, 0, kW, kH, sky);
    for (int i = 0; i < 90; ++i) {
        const double x = hash01(i * 11 + 1) * kW;
        const double y = hash01(i * 11 + 2) * kH * 0.55;
        const double r = 0.4 + hash01(i * 11 + 3) * 1.0;
        p->setPen(Qt::NoPen);
        p->setBrush(QColor(255, 244, 224, 120 + static_cast<int>(hash01(i * 11 + 4) * 100)));
        p->drawEllipse(QPointF(x, y), r, r);
    }
    QRadialGradient moon_glow(952, 208, 150);
    moon_glow.setColorAt(0.0, QColor(255, 236, 200, 150));
    moon_glow.setColorAt(1.0, QColor(255, 236, 200, 0));
    p->setBrush(moon_glow);
    p->drawEllipse(QPointF(952, 208), 150, 150);
    p->setBrush(QColor(0xf6, 0xe7, 0xc8));
    p->drawEllipse(QPointF(952, 208), 46, 46);
    // 远山 / 近山
    QPolygonF far, near;
    far << QPointF(-20, 560) << QPointF(150, 470) << QPointF(360, 540) << QPointF(560, 450) << QPointF(780, 545)
        << QPointF(1010, 465) << QPointF(1300, 555) << QPointF(1300, 800) << QPointF(-20, 800);
    near << QPointF(-20, 640) << QPointF(220, 570) << QPointF(470, 645) << QPointF(700, 580) << QPointF(950, 650)
         << QPointF(1180, 590) << QPointF(1300, 640) << QPointF(1300, 800) << QPointF(-20, 800);
    p->setBrush(QColor(0x1d, 0x1b, 0x33));
    p->drawPolygon(far);
    p->setBrush(QColor(0x11, 0x0f, 0x20));
    p->drawPolygon(near);
    // 湖面反光
    QLinearGradient lake(0, 700, 0, kH);
    lake.setColorAt(0.0, QColor(0x2a, 0x22, 0x3e));
    lake.setColorAt(1.0, QColor(0x0c, 0x0a, 0x18));
    p->fillRect(0, 700, kW, kH - 700, lake);
    for (int i = 0; i < 14; ++i) {
        const double x = 700 + hash01(i * 13 + 5) * 560;
        const double y = 706 + hash01(i * 13 + 6) * 80;
        const int w = 30 + static_cast<int>(hash01(i * 13 + 7) * 90);
        p->fillRect(QRect(static_cast<int>(x), static_cast<int>(y), w, 2),
                    QColor(255, 214, 170, 40 + static_cast<int>(hash01(i * 13 + 8) * 60)));
    }
}

// ---------- 三种待机版式（几何与 main.cpp draw_lock_themed 一致） ----------

QString date_line() {
    const QDate date(2026, 10, 2);
    static const char* days[] = {"一", "二", "三", "四", "五", "六", "日"};
    return QStringLiteral("10月2日  星期") + QString::fromUtf8(days[date.dayOfWeek() - 1]);
}

// 左版式：夜海潮汐 / 晨雾流动。
void render_left(QPainter* p, const QTime& now) {
    const Tone tone{kInk, kSecondary, kMeta, kQuiet};
    draw_brandmark(p, QRect(72, 40, 300, 26), false, tone.quiet);
    p->setFont(raw_face(20));
    p->setPen(tone.meta);
    p->drawText(QRect(72, 112, 560, 30), Qt::AlignLeft | Qt::AlignVCenter, date_line());
    draw_big_clock(p, now, 72, 148, 150, tone.ink, kAccent, -1);
    // 秒针流光（取 38 秒位置）
    const double frac = 38.0 / 60.0;
    const int sec_y = 148 + 150 + 34;
    fill_round(p, QRect(72, sec_y, 360, 2), QColor(kAccent.red(), kAccent.green(), kAccent.blue(), 26), 1);
    const int tip_x = 72 + static_cast<int>(frac * 360);
    QLinearGradient runner(72, sec_y, tip_x, sec_y);
    runner.setColorAt(0.0, Qt::transparent);
    runner.setColorAt(1.0, kAccent);
    QPen pen(QBrush(runner), 2);
    pen.setCapStyle(Qt::RoundCap);
    p->setPen(pen);
    p->drawLine(QPoint(72, sec_y + 1), QPoint(tip_x, sec_y + 1));
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setPen(Qt::NoPen);
    p->setBrush(kAccent);
    p->drawEllipse(QPointF(tip_x, sec_y + 1), 2.5, 2.5);
    p->setRenderHint(QPainter::Antialiasing, false);
    draw_motion_usage(p, QRect(72, kContentBottom - 168, 400, 168), tone);
    draw_motion_tasks_card(p, QRect(kW - 72 - 404, 112, 404, kContentBottom - 112), tone, false);
}

// 居中版式：轨道仪 / 环线球。
void render_center(QPainter* p, const QTime& now) {
    const Tone tone{kInk, kSecondary, kMeta, kQuiet};
    draw_brandmark(p, QRect(0, 40, kW, 26), true, tone.quiet);
    draw_big_clock(p, now, 0, static_cast<int>(kH * 0.44) - 80, 132, tone.ink, kAmber, kW / 2);
    QFont date_f = raw_face(17);
    date_f.setLetterSpacing(QFont::AbsoluteSpacing, 3.0);
    p->setFont(date_f);
    p->setPen(tone.meta);
    p->drawText(QRect(0, static_cast<int>(kH * 0.44) + 78, kW, 28), Qt::AlignHCenter, date_line());
    draw_motion_tasks_list(p, QRect(88, kContentBottom - 150, 330, 150), tone);
    draw_motion_usage(p, QRect(kW - 88 - 330, kContentBottom - 150, 330, 150), tone);
}

// 底部版式：暮色风铃 / 夜灯列（插画场景，文字反白）。
void render_bottom(QPainter* p, const QTime& now) {
    const Tone tone{QColor(255, 255, 255), QColor(255, 255, 255, 214), QColor(255, 255, 255, 158),
                    QColor(255, 255, 255, 110)};
    draw_brandmark(p, QRect(72, 40, 300, 26), false, tone.quiet);
    p->setFont(raw_face(19));
    p->setPen(tone.meta);
    p->drawText(QRect(72, kContentBottom - 216, 480, 28), Qt::AlignLeft | Qt::AlignVCenter, date_line());
    draw_big_clock(p, now, 72, kContentBottom - 196, 128, tone.ink, kAmber, -1);
    draw_motion_usage(p, QRect(540, kContentBottom - 150, 310, 150), tone);
    draw_motion_tasks_list(p, QRect(kW - 72 - 330, kContentBottom - 150, 330, 150), tone);
}

// 经典版式：照片轮播 / 关闭。
void render_classic(QPainter* p, const QTime& now, bool with_photo) {
    Tone tone{kInk, kSecondary, kMeta, kQuiet};
    QColor panel = kCard, stroke = kLine;
    QColor track(kLine.red(), kLine.green(), kLine.blue(), 178);
    QColor bg = qc(kPal.bg);
    if (with_photo) {
        draw_sample_photo(p);
        QLinearGradient veil(0, 0, 0, kH);
        veil.setColorAt(0.0, QColor(0, 0, 0, 82));
        veil.setColorAt(0.38, QColor(0, 0, 0, 51));
        veil.setColorAt(0.70, QColor(0, 0, 0, 122));
        veil.setColorAt(1.0, QColor(0, 0, 0, 178));
        p->fillRect(0, 0, kW, kH, veil);
        QLinearGradient side(0, 0, kW, 0);
        side.setColorAt(0.0, QColor(0, 0, 0, 82));
        side.setColorAt(0.42, Qt::transparent);
        side.setColorAt(1.0, QColor(0, 0, 0, 66));
        p->fillRect(0, 0, kW, kH, side);
        tone = {QColor(255, 255, 255), QColor(255, 255, 255, 214), QColor(255, 255, 255, 158), kQuiet};
        panel = QColor(0, 0, 0, 76);
        stroke = QColor(255, 255, 255, 51);
        track = QColor(255, 255, 255, 56);
        bg = Qt::black;
    }
    p->setFont(raw_face(20));
    p->setPen(tone.ink);
    p->drawText(QRect(72, 48, 560, 28), Qt::AlignLeft | Qt::AlignVCenter, date_line());
    QFont clock_font = raw_face(128);
    clock_font.setLetterSpacing(QFont::AbsoluteSpacing, -3);
    p->setFont(clock_font);
    const QString hour = now.toString(QStringLiteral("HH"));
    const QString minute = now.toString(QStringLiteral("mm"));
    const int hour_w = p->fontMetrics().horizontalAdvance(hour);
    const int minute_w = p->fontMetrics().horizontalAdvance(minute);
    p->setPen(tone.ink);
    p->drawText(QRect(72, 80, hour_w + 4, 140), Qt::AlignLeft | Qt::AlignVCenter, hour);
    QFont colon_font = raw_face(96);
    p->setFont(colon_font);
    const int colon_w = p->fontMetrics().horizontalAdvance(QStringLiteral(":"));
    const int colon_x = 72 + hour_w + 4;
    QColor colon_mid = tone.secondary;
    colon_mid.setAlpha(150);
    p->setPen(colon_mid);
    p->drawText(QRect(colon_x, 88, colon_w + 2, 124), Qt::AlignHCenter | Qt::AlignVCenter, QStringLiteral(":"));
    p->setFont(clock_font);
    p->setPen(tone.ink);
    p->drawText(QRect(colon_x + colon_w + 8, 80, minute_w + 4, 140), Qt::AlignLeft | Qt::AlignVCenter, minute);
    draw_classic_usage(p, tone, track, bg);
    draw_classic_tasks(p, tone, panel, stroke, bg);
    if (with_photo) {
        const QColor dock_stroke(255, 255, 255, 51);
        draw_photo_dock(p, tone, dock_stroke);
    }
}

}  // namespace

int main(int argc, char** argv) {
    QGuiApplication app(argc, argv);
    if (argc < 3) {
        fprintf(stderr, "usage: gen_motion_previews <motion_assets_dir> <out_dir>\n");
        return 2;
    }
    const QString assets = QString::fromLocal8Bit(argv[1]);
    const QString out = QString::fromLocal8Bit(argv[2]);
    if (!QDir().mkpath(out)) {
        fprintf(stderr, "cannot create output directory\n");
        return 1;
    }
    qputenv("ANYVIA_MOTION_DIR", assets.toLocal8Bit());

    struct Preset {
        const char* id;
        anyvia::display::StandbyMotion motion;
        const char* time;  // 示意图固定时刻，贴合各主题时段
        double t;          // 动效时间参数，取构图较好的帧
    };
    const Preset presets[] = {
        {"photos", anyvia::display::StandbyMotion::Photos, "21:36", 0},
        {"tide", anyvia::display::StandbyMotion::Tide, "22:14", 0.7},    // 0.7s：流星在屏内
        {"drift", anyvia::display::StandbyMotion::Drift, "06:58", 31.0},
        {"orbit", anyvia::display::StandbyMotion::Orbit, "21:05", 55.6}, // 秒针彗星在右上
        {"chimes", anyvia::display::StandbyMotion::Chimes, "19:12", 20.0},
        {"lanterns", anyvia::display::StandbyMotion::Lanterns, "21:48", 63.0},
        {"loop", anyvia::display::StandbyMotion::Loop, "20:40", 14.3},
        {"none", anyvia::display::StandbyMotion::None, "21:36", 0},
    };
    for (const auto& preset : presets) {
        QImage img(kW, kH, QImage::Format_RGB32);
        img.fill(qc(kPal.bg));
        QPainter p(&img);
        p.setRenderHint(QPainter::TextAntialiasing, false);
        const QTime now = QTime::fromString(QString::fromLatin1(preset.time), QStringLiteral("HH:mm"));
        anyvia::display::draw_standby_motion(&p, kW, kH, preset.motion, preset.t, kPal);
        switch (preset.motion) {
            case anyvia::display::StandbyMotion::Photos:
                render_classic(&p, now, true);
                break;
            case anyvia::display::StandbyMotion::Tide:
            case anyvia::display::StandbyMotion::Drift:
                render_left(&p, now);
                break;
            case anyvia::display::StandbyMotion::Orbit:
            case anyvia::display::StandbyMotion::Loop:
                render_center(&p, now);
                break;
            case anyvia::display::StandbyMotion::Chimes:
            case anyvia::display::StandbyMotion::Lanterns:
                render_bottom(&p, now);
                break;
            default:
                render_classic(&p, now, false);
                break;
        }
        p.end();
        if (!img.save(out + QStringLiteral("/") + preset.id + QStringLiteral(".png"))) {
            fprintf(stderr, "failed to save %s/%s.png\n", out.toLocal8Bit().constData(), preset.id);
            return 1;
        }
    }
    return 0;
}
