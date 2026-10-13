#pragma once

#include <QColor>
#include <QPainter>
#include <QRect>
#include <QString>

namespace anyvia::display {

bool paint_agent_mark(QPainter* painter, const QRect& box, const QString& id, const QColor& background);
void paint_anyvia_mark(QPainter* painter, const QRect& box, bool light_background);

}  // namespace anyvia::display
