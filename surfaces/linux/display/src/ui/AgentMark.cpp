#include "ui/AgentMark.h"

#include <QFile>
#include <QImage>
#include <QSvgRenderer>

namespace anyvia::display {
namespace {

QString marks_root() { return QStringLiteral("/var/lib/anyvia-display/marks"); }

QString brand_key(const QString& id) {
    const auto hay = id.toLower();
    if (hay.contains(QLatin1String("claude")) || hay.contains(QLatin1String("anthropic"))) return QStringLiteral("claude");
    if (hay.contains(QLatin1String("chatgpt")) || hay.contains(QLatin1String("openai")) || hay.contains(QLatin1String("codex"))) {
        return QStringLiteral("codex");
    }
    if (hay.contains(QLatin1String("kimi")) || hay.contains(QLatin1String("moonshot"))) return QStringLiteral("kimi");
    if (hay.contains(QLatin1String("grok-bot")) || (hay.contains(QLatin1String("grok")) && hay.contains(QLatin1String("bot")))) {
        return QStringLiteral("grok_bot");
    }
    if (hay.contains(QLatin1String("grok")) || hay.contains(QLatin1String("xai"))) return QStringLiteral("grok");
    if (hay.contains(QLatin1String("glm")) || hay.contains(QLatin1String("zai")) || hay.contains(QLatin1String("zhipu"))) {
        return QStringLiteral("glm");
    }
    if (hay.contains(QLatin1String("devin")) || hay.contains(QLatin1String("cognition"))) return QStringLiteral("devin");
    if (hay.contains(QLatin1String("gemini"))) return QStringLiteral("gemini");
    if (hay.contains(QLatin1String("perplexity"))) return QStringLiteral("perplexity");
    if (hay.contains(QLatin1String("qwen")) || hay.contains(QLatin1String("tongyi"))) return QStringLiteral("qwen");
    if (hay.contains(QLatin1String("deepseek")) || hay.contains(QLatin1String("dsh")) || hay.contains(QLatin1String("harness"))) {
        return QStringLiteral("deepseek");
    }
    if (hay.contains(QLatin1String("cursor"))) return QStringLiteral("cursor");
    return {};
}

QColor brand_tint(const QString& key, bool light) {
    if (key == QLatin1String("claude")) return QColor(0xd9, 0x77, 0x57);
    if (key == QLatin1String("codex")) return QColor(0x10, 0xa3, 0x7f);
    if (key == QLatin1String("cursor") || key == QLatin1String("grok") || key == QLatin1String("grok_bot") ||
        key == QLatin1String("devin")) {
        return light ? QColor(0x11, 0x11, 0x11) : QColor(0xf4, 0xf4, 0xf4);
    }
    if (key == QLatin1String("glm")) return QColor(0x38, 0x59, 0xff);
    if (key == QLatin1String("gemini")) return QColor(0x6c, 0x8c, 0xff);
    if (key == QLatin1String("perplexity")) return QColor(0x20, 0x80, 0x8d);
    if (key == QLatin1String("qwen")) return QColor(0x61, 0x5c, 0xed);
    if (key == QLatin1String("deepseek")) return QColor(0x4d, 0x6b, 0xfe);
    return light ? QColor(0x1b, 0x1e, 0x24) : QColor(0xea, 0xf7, 0xff);
}

void paint_svg(QPainter* painter, const QRect& box, const QString& file, const QColor& tint, bool keep_colors) {
    if (!QFile::exists(file)) return;
    QSvgRenderer renderer(file);
    if (!renderer.isValid()) return;
    QImage image(box.size(), QImage::Format_ARGB32_Premultiplied);
    image.fill(Qt::transparent);
    QPainter stamp(&image);
    renderer.render(&stamp, QRectF(image.rect()));
    if (!keep_colors) {
        stamp.setCompositionMode(QPainter::CompositionMode_SourceIn);
        stamp.fillRect(image.rect(), tint);
    }
    stamp.end();
    painter->drawImage(box, image);
}

}  // namespace

bool paint_agent_mark(QPainter* painter, const QRect& box, const QString& id, const QColor& background) {
    const bool light = background.lightness() > 140;
    const QString key = brand_key(id);
    if (key.isEmpty()) return false;
    const QString file = marks_root() + QLatin1Char('/') +
                         (key == QLatin1String("kimi") && !light ? QStringLiteral("kimi_on_dark") : key) +
                         QStringLiteral(".svg");
    if (!QFile::exists(file)) return false;
    paint_svg(painter, box, file, brand_tint(key, light), key == QLatin1String("kimi"));
    return true;
}

void paint_anyvia_mark(QPainter* painter, const QRect& box, bool light_background) {
    // Same approved geometry as docs/brand/anyvia-mark.svg, without a backing tile.
    QByteArray svg=R"(<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 162.9 124"><path fill="INK" d="M3.27 94.71 A3.46 3.46 0 0 0 6.22 100.00 L40.27 100.00 A5.41 5.41 0 0 0 44.88 97.43 L88.15 27.15 A3.03 3.03 0 0 0 88.21 24.07 L77.55 5.16 A10.82 10.82 0 0 0 58.92 4.79 Z"/><path fill="COPPER" d="M77.46 52.01 A2.60 2.60 0 0 1 79.74 48.16 L106.75 48.16 A3.46 3.46 0 0 1 109.75 49.88 L136.59 96.10 A2.60 2.60 0 0 1 134.34 100.00 L106.65 100.00 A4.76 4.76 0 0 1 102.47 97.53 Z"/></svg>)";
    svg.replace("INK",light_background?"#252B22":"#F2EEE5");
    svg.replace("COPPER",light_background?"#B76546":"#D99270");
    QSvgRenderer renderer(svg);renderer.render(painter,QRectF(box));
}

}  // namespace anyvia::display
