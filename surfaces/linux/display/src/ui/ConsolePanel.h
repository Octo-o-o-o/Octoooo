#pragma once
#include "ui/DisplayFont.h"
#include "ui/DisplaySkin.h"
#include <QDateTime>
#include <QFont>
#include <QFontMetrics>
#include <QPainter>

namespace anyvia::display {
inline QColor console_color(std::uint32_t n) { return QColor::fromRgb(n); }
inline void console_text(QPainter& p, const QRectF& r, const QString& s, int px, const QColor& color,
                         int alignment = Qt::AlignLeft | Qt::AlignVCenter, QFont::Weight weight = QFont::Normal) {
    enable_crisp_render(p);
    QFont font = ui_font(px, weight);
    p.setFont(font);
    p.setPen(color);
    p.drawText(r, alignment, s);
}
inline void console_frame(QPainter& p, int w, int h, const DisplayPalette& t) {
    Q_UNUSED(p);
    Q_UNUSED(w);
    Q_UNUSED(h);
    Q_UNUSED(t);
}
inline void console_title(QPainter& p, const QRect& r, const QString& title, const DisplayPalette& t, int max_px = 36) {
    p.save();
    enable_crisp_render(p);
    p.fillRect(QRect(r.x(), r.y() + 8, 4, r.height() - 16), console_color(t.accent));
    int size = max_px;
    QFont font = ui_font(size, QFont::Bold);
    while (size > 24 && QFontMetrics(font).horizontalAdvance(title) > r.width() - 32) {
        font = ui_font(--size, QFont::Bold);
    }
    console_text(p, r.adjusted(18, 0, -14, 0), QFontMetrics(font).elidedText(title, Qt::ElideRight, r.width() - 32),
                 size, console_color(t.ink), Qt::AlignLeft | Qt::AlignVCenter, QFont::Bold);
    p.restore();
}
inline void console_digits(QPainter& p, QRectF area, const QString& value, const QColor& ink) {
    const double height = qMin(qMin(area.height(), 240.), area.width() / 2.7);
    const double width = height * .46;
    const double stroke = qMax(5., height / 18);
    const double gap = height / 7;
    double x = area.center().x() - (width * 4 + gap * 5 + stroke * 2) / 2;
    const double y = area.center().y() - height / 2;
    const unsigned masks[] = {0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f};
    p.save();
    enable_crisp_render(p);
    p.setPen(Qt::NoPen);
    p.setBrush(ink);
    for (const QChar ch : value) {
        if (ch == QLatin1Char(':')) {
            p.drawRect(QRectF(x + stroke, y + height / 4, stroke, stroke));
            p.drawRect(QRectF(x + stroke, y + 3 * height / 4, stroke, stroke));
            x += stroke * 2 + gap;
            continue;
        }
        const unsigned mask = ch.isDigit() ? masks[ch.digitValue()] : 0x40;
        const double mid = height / 2;
        const QRectF segments[] = {
            {stroke, 0, width - 2 * stroke, stroke},
            {width - stroke, stroke, stroke, mid - 1.5 * stroke},
            {width - stroke, mid + stroke / 2, stroke, mid - 1.5 * stroke},
            {stroke, height - stroke, width - 2 * stroke, stroke},
            {0, mid + stroke / 2, stroke, mid - 1.5 * stroke},
            {0, stroke, stroke, mid - 1.5 * stroke},
            {stroke, mid - stroke / 2, width - 2 * stroke, stroke},
        };
        for (int i = 0; i < 7; i++) {
            if (mask & (1 << i)) p.drawRect(segments[i].translated(x, y));
        }
        x += width + gap;
    }
    p.restore();
}
}  // namespace anyvia::display
