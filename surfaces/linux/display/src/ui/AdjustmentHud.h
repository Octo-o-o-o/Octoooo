#pragma once

#include <QPainter>
#include <QPainterPath>
#include <cmath>

namespace anyvia::display {

inline void draw_adjustment_hud(QPainter& p, int width, int height, bool brightness,
                                int value, const QString& error, QFont font, qint64 remaining) {
    const QRectF card((width - 352) / 2.0, height * 0.06, 352, 112);
    const QColor accent = brightness ? QColor(241, 199, 123) : QColor(119, 215, 200);
    value = qBound(0, value, 100);
    p.save();
    p.setRenderHint(QPainter::Antialiasing);
    p.setOpacity(qMin(1.0, remaining / 180.0));
    p.setPen(Qt::NoPen);
    p.setBrush(QColor(0, 0, 0, 24));
    p.drawRoundedRect(card.adjusted(-5, 5, 5, 11), 30, 30);
    p.setBrush(QColor(0, 0, 0, 45));
    p.drawRoundedRect(card.translated(0, 4), 27, 27);
    p.setBrush(QColor(19, 26, 33, 246));
    p.setPen(QPen(QColor(255, 255, 255, 24), 1));
    p.drawRoundedRect(card, 26, 26);
    p.translate(card.topLeft());

    p.setPen(Qt::NoPen);
    p.setBrush(QColor(accent.red(), accent.green(), accent.blue(), 24));
    p.drawEllipse(QPointF(48, 56), 26, 26);
    p.setPen(QPen(accent, 2.2, Qt::SolidLine, Qt::RoundCap, Qt::RoundJoin));
    p.setBrush(Qt::NoBrush);
    if (brightness) {
        p.drawEllipse(QPointF(48, 56), 7, 7);
        for (int i = 0; i < 8; ++i) {
            const double angle = i * 3.141592653589793 / 4;
            p.drawLine(QPointF(48 + 12 * std::cos(angle), 56 + 12 * std::sin(angle)),
                       QPointF(48 + 16 * std::cos(angle), 56 + 16 * std::sin(angle)));
        }
    } else {
        QPainterPath speaker;
        speaker.moveTo(33, 51); speaker.lineTo(39, 51); speaker.lineTo(46, 45);
        speaker.lineTo(46, 67); speaker.lineTo(39, 61); speaker.lineTo(33, 61); speaker.closeSubpath();
        p.drawPath(speaker);
        if (value == 0) {
            p.drawLine(QPointF(53, 52), QPointF(61, 60));
            p.drawLine(QPointF(53, 60), QPointF(61, 52));
        } else {
            p.drawArc(QRectF(42, 47, 18, 18), -55 * 16, 110 * 16);
            if (value > 45) p.drawArc(QRectF(39, 41, 30, 30), -50 * 16, 100 * 16);
        }
    }

    font.setPixelSize(17); font.setWeight(QFont::Medium);
    p.setFont(font); p.setPen(QColor(227, 235, 239));
    p.drawText(QRectF(94, 22, 130, 28), Qt::AlignLeft | Qt::AlignVCenter,
               brightness ? QStringLiteral("屏幕亮度") : QStringLiteral("媒体音量"));
    font.setPixelSize(22); font.setWeight(QFont::Normal); p.setFont(font); p.setPen(accent);
    if (error.isEmpty()) p.drawText(QRectF(231, 20, 93, 32), Qt::AlignRight | Qt::AlignVCenter,
                                    QString::number(value) + (brightness ? QStringLiteral("%") : QString()));
    if (!error.isEmpty()) {
        font.setPixelSize(15); p.setFont(font); p.setPen(QColor(245, 191, 154));
        p.drawText(QRectF(94, 61, 232, 28), Qt::AlignLeft | Qt::AlignVCenter, error);
    } else if (brightness) {
        const QRectF track(94, 70, 230, 8);
        p.setPen(Qt::NoPen); p.setBrush(QColor(255, 255, 255, 25));
        p.drawRoundedRect(track, 4, 4);
        p.setBrush(accent);
        p.drawRoundedRect(QRectF(track.x(), track.y(), track.width() * value / 100.0, 8), 4, 4);
        p.drawEllipse(QPointF(track.x() + track.width() * value / 100.0, 74), 6, 6);
    } else {
        p.setPen(Qt::NoPen);
        for (int i = 0; i < 20; ++i) {
            p.setBrush(i * 5 < value ? accent : QColor(255, 255, 255, 25));
            p.drawRoundedRect(QRectF(94 + i * 11.65, 67, 8.5, 14), 3, 3);
        }
    }
    p.restore();
}

}  // namespace anyvia::display
