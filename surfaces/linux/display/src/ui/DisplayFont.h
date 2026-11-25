#pragma once

#include <QFont>
#include <QPainter>
#include <QStringList>
#include <algorithm>

namespace anyvia::display {

inline void enable_crisp_render(QPainter* p) {
    if (p == nullptr) return;
    p->setRenderHint(QPainter::Antialiasing, true);
    p->setRenderHint(QPainter::TextAntialiasing, true);
    p->setRenderHint(QPainter::SmoothPixmapTransform, true);
}

inline void enable_crisp_render(QPainter& p) { enable_crisp_render(&p); }

inline QFont ui_font(int px, QFont::Weight weight = QFont::Normal, bool tabular_clock = false) {
    QFont font;
    if (tabular_clock) {
        font.setFamilies(QStringList{
            QStringLiteral("Noto Sans"),
            QStringLiteral("Noto Sans CJK SC"),
            QStringLiteral("Noto Sans SC"),
            QStringLiteral("WenQuanYi Micro Hei"),
            QStringLiteral("Sans Serif"),
        });
    } else {
        font.setFamilies(QStringList{
            QStringLiteral("Noto Sans CJK SC"),
            QStringLiteral("Noto Sans SC"),
            QStringLiteral("WenQuanYi Micro Hei"),
            QStringLiteral("Sans Serif"),
        });
    }
    font.setPixelSize(std::max(12, px));
    font.setWeight(weight);
    font.setStyleStrategy(QFont::PreferAntialias);
    return font;
}

}  // namespace anyvia::display
