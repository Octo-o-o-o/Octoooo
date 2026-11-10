#include "audio/AlsaCapture.h"
#include "audio/HitlChime.h"
#include "audio/MusicPlayer.h"
#include "audio/SpeechOutput.h"
#include "audio/PcmMix.h"
#include "identity/Identity.h"
#include "media/Library.h"
#include "media/WeatherClient.h"
#include "platform/DisplayOrient.h"
#include "platform/Endpoint.h"
#include "platform/KeyPad.h"
#include "session/AmbientPrefs.h"
#include "session/GatewaySession.h"
#include "session/PersonalArtifactReader.h"
#include "sync/DisplayAmbient.h"
#include "sync/UsageBoard.h"
#include "ui/AgentMark.h"
#include "ui/ConsumptionPanel.h"
#include "ui/DisplaySkin.h"
#include "ui/ConsolePanel.h"
#include "ui/StandbyMotion.h"
#include "ui/AmbientStudio.h"
#include "ui/AdjustmentHud.h"
#include "platform/AdjustmentKeyMode.h"

#include <QDateTime>
#include <QFile>
#include <QFont>
#include <QFontMetrics>
#include <QGuiApplication>
#include <QHash>
#include <QImage>
#include <QLinearGradient>
#include <QMouseEvent>
#include <QPainter>
#include <QPainterPath>
#include <QPolygonF>
#include <QPen>
#include <QRasterWindow>
#include <QSet>
#include <QTimeZone>
#include <QTimer>
#include <QTextLayout>
#include <QTextBoundaryFinder>
#include <QKeyEvent>
#include <QKeySequence>
#include <QClipboard>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string>
#include <vector>

namespace {

enum class Page { Standby, Usage, Inbox, Consumption, Settings, Personal, Voice };

// 页面注册表：声明顺序即默认导航顺序。新增页面在此加一行，
// 会自动出现在设置「页面」里（默认展示、排在末尾），无需改其他表。
struct PageDef {
    Page page;
    const char* id;
    const char* title;
    bool can_hide;
};

const PageDef kPageDefs[] = {
    {Page::Voice, "voice", "语音", true},
    {Page::Standby, "standby", "待机", true},
    {Page::Usage, "usage", "用量", true},
    {Page::Inbox, "inbox", "提醒", true},
    {Page::Consumption, "consumption", "消耗", true},
    {Page::Settings, "settings", "设置", false},
    {Page::Personal, "personal-summary", "个人摘要", true},
};

const PageDef* page_def_id(const std::string& id) {
    for (const auto& def : kPageDefs) {
        if (id == def.id) return &def;
    }
    return nullptr;
}

// 生效顺序 = 已存顺序中的合法项在前 + 注册表新增页按声明序补尾。
std::vector<const PageDef*> effective_order(const anyvia::display::AmbientPrefs& prefs) {
    std::vector<const PageDef*> out;
    for (const auto& id : prefs.page_order) {
        const PageDef* def = page_def_id(id);
        if (def != nullptr && std::find(out.begin(), out.end(), def) == out.end()) out.push_back(def);
    }
    for (const auto& def : kPageDefs) {
        const PageDef* ptr = &def;
        if (std::find(out.begin(), out.end(), ptr) == out.end()) out.push_back(ptr);
    }
    return out;
}

bool page_hidden(const anyvia::display::AmbientPrefs& prefs, const PageDef* def) {
    if (!def->can_hide) return false;
    return std::find(prefs.page_hidden.begin(), prefs.page_hidden.end(), def->id) !=
           prefs.page_hidden.end();
}

std::vector<Page> visible_pages(const anyvia::display::AmbientPrefs& prefs) {
    std::vector<Page> out;
    for (const PageDef* def : effective_order(prefs)) {
        if (!page_hidden(prefs, def)) out.push_back(def->page);
    }
    return out;
}

QColor kBg(0x07, 0x0b, 0x12);
QColor kCard(0x0d, 0x15, 0x20);
QColor kLine(0x1a, 0x24, 0x30);
QColor kInk(0xea, 0xf7, 0xff);
QColor kSecondary(0xc5, 0xd5, 0xe0);
QColor kMeta(0x6a, 0x7f, 0x8c);
QColor kQuiet(0x3d, 0x4a, 0x55);
QColor kAccent(0x52, 0xe5, 0xea);
QColor kOnAccent(0x04, 0x10, 0x14);
QColor kButtonFill(0x0a, 0x2a, 0x2e);
QColor kButtonText(0x52, 0xe5, 0xea);
QColor kDanger(0xff, 0x84, 0xb5);
QColor kAmber(0xff, 0xcb, 0x70);
QColor kWave(0xa4, 0xdb, 0xd4);
int kRadius = 18;
constexpr int kGutter = 40;
constexpr int kChrome = 104;
constexpr int kNav = 96;
constexpr int kDock = 72;
constexpr int kDockGap = 24;

QColor qc(std::uint32_t hex) {
    return QColor(static_cast<int>((hex >> 16) & 0xff), static_cast<int>((hex >> 8) & 0xff),
                  static_cast<int>(hex & 0xff));
}

void apply_colors(anyvia::display::DisplaySkin skin, bool console=false) {
    const auto pal = anyvia::display::display_palette(skin,console);
    kBg = qc(pal.bg);
    kCard = qc(pal.card);
    kLine = qc(pal.line);
    kInk = qc(pal.ink);
    kSecondary = qc(pal.secondary);
    kMeta = qc(pal.meta);
    kQuiet = qc(pal.quiet);
    kAccent = qc(pal.accent);
    kOnAccent = qc(pal.on_accent);
    kButtonFill = qc(pal.button_fill);
    kButtonText = qc(pal.button_text);
    kAmber = qc(pal.amber);
    kDanger = qc(pal.danger);
    kWave = qc(pal.wave);
    kRadius = pal.radius;
}

int page_index_in(const std::vector<Page>& order, Page page) {
    for (int i = 0; i < static_cast<int>(order.size()); ++i) {
        if (order[i] == page) return i;
    }
    return -1;
}

QImage decode_cover(const QString& path, int w, int h) {
    QImage img(path);
    if (img.isNull() || w <= 0 || h <= 0) return {};
    img = img.scaled(w, h, Qt::KeepAspectRatioByExpanding, Qt::SmoothTransformation);
    const int x = std::max(0, (img.width() - w) / 2);
    const int y = std::max(0, (img.height() - h) / 2);
    return img.copy(x, y, w, h);
}

// 字体大小档位：-1 紧凑 / 0 默认 / +1~+3 放大；正文与文本相关度量乘同一系数。
int g_font_step = 0;
double g_font_scale = 1.0;

void apply_font_scale(int step) {
    static const double table[] = {0.87, 1.0, 1.15, 1.30, 1.45};
    const int idx = step + 1;
    g_font_step = idx >= 0 && idx < 5 ? step : 0;
    g_font_scale = idx >= 0 && idx < 5 ? table[idx] : 1.0;
}

// 文本相关布局度量（行高、列宽、间距）随档位缩放。
int dim(int px) { return qRound(px * g_font_scale); }

// 列表/面板行数预算：大字少放几行避免溢出，小字多放一行。
int font_row_limit(int base) {
    if (g_font_step == -1) return base + 1;
    if (g_font_step <= 0) return base;
    return std::max(1, base - g_font_step);
}

QFont raw_face(int px, QFont::Weight weight = QFont::Normal) {
    QFont font(QStringLiteral("WenQuanYi Micro Hei"));
    font.setPixelSize(px);
    if (weight < QFont::Normal) weight = QFont::Normal;
    font.setWeight(weight);
    font.setHintingPreference(QFont::PreferFullHinting);
    font.setStyleStrategy(static_cast<QFont::StyleStrategy>(QFont::PreferFullHinting | QFont::NoSubpixelAntialias));
    return font;
}

// 正文文本一律走 face() 按档位缩放；锁屏时钟等按版面分配的大数字用 raw_face 保持布局尺寸。
QFont face(int px, QFont::Weight weight = QFont::Normal) {
    return raw_face(std::max(20, qRound((px < 24 ? px + 4 : px) * g_font_scale)), weight);
}

QStringList paginate_text(const QString& text, const QFont& font, int width, int height) {
    QString normalized = text;
    normalized.replace(QChar('\n'), QChar(0x2028));
    QTextLayout layout(normalized, font);
    QTextOption option; option.setWrapMode(QTextOption::WrapAtWordBoundaryOrAnywhere);
    layout.setTextOption(option);
    QStringList pages;
    QString page;
    qreal used = 0;
    layout.beginLayout();
    while (true) {
        auto line = layout.createLine();
        if (!line.isValid()) break;
        line.setLineWidth(qMax(1, width));
        if (!page.isEmpty() && used + line.height() > height) {
            pages.append(page); page.clear(); used = 0;
        }
        QString content = normalized.mid(line.textStart(), line.textLength());
        if (content.endsWith(QChar(0x2028))) content.chop(1);
        if (!page.isEmpty()) page += QChar('\n');
        page += content;
        used += line.height();
    }
    layout.endLayout();
    if (!page.isEmpty() || pages.isEmpty()) pages.append(page);
    return pages;
}

QString font_step_label(int step) {
    if (step < 0) return QStringLiteral("-1");
    if (step > 0) return QStringLiteral("+%1").arg(step);
    return QStringLiteral("0");
}

QTimeZone beijing_zone() {
    QTimeZone zone(QByteArray("Asia/Shanghai"));
    if (zone.isValid()) return zone;
    return QTimeZone(8 * 3600);
}

QDateTime now_sh() { return QDateTime::currentDateTimeUtc().toTimeZone(beijing_zone()); }

QString weekday_cn(const QDate& date) {
    static const char* days[] = {"一", "二", "三", "四", "五", "六", "日"};
    const int idx = date.dayOfWeek() - 1;
    return QString::fromUtf8("周") + QString::fromUtf8(days[idx < 0 || idx > 6 ? 6 : idx]);
}

QString chrome_date(const QDateTime& now) {
    return QString("%1-%2 %3")
        .arg(now.date().month(), 2, 10, QLatin1Char('0'))
        .arg(now.date().day(), 2, 10, QLatin1Char('0'))
        .arg(weekday_cn(now.date()));
}

QString lock_date(const QDateTime& now) { return QString("%1 月 %2 日").arg(now.date().month()).arg(now.date().day()); }

QString hhmm_of(const QString& iso) {
    const auto stamp = QDateTime::fromString(iso, Qt::ISODate);
    if (!stamp.isValid()) return iso.isEmpty() ? QStringLiteral("—") : iso;
    return stamp.toTimeZone(beijing_zone()).toString("HH:mm");
}

QString relative_of(const QString& iso) {
    const auto stamp = QDateTime::fromString(iso, Qt::ISODate);
    if (!stamp.isValid()) return iso.isEmpty() ? QStringLiteral("—") : iso;
    const qint64 minutes = stamp.secsTo(QDateTime::currentDateTimeUtc()) / 60;
    if (minutes < 1) return QStringLiteral("刚刚");
    if (minutes < 60) return QStringLiteral("%1分钟前").arg(minutes);
    if (minutes < 24 * 60) return QStringLiteral("%1小时前").arg(minutes / 60);
    if (minutes < 7 * 24 * 60) return QStringLiteral("%1天前").arg(minutes / (24 * 60));
    return hhmm_of(iso);
}

QString format_pair_code(const QString& code) {
    const auto digits = code;
    if (digits.size() == 6) return digits.left(3) + QStringLiteral("  ") + digits.right(3);
    return code;
}

bool activity_closed(const anyvia::display::ActivityRow& row) {
    return row.status == QLatin1String("read") || row.status == QLatin1String("dismissed") || !row.read_at.isEmpty();
}

QString inbox_status_label(const anyvia::display::ActivityRow& row) {
    if (row.status == QLatin1String("dismissed")) return QStringLiteral("已忽略");
    if (row.status == QLatin1String("failed")) return QStringLiteral("失败");
    if (row.status == QLatin1String("completed") || row.status == QLatin1String("done")) return QStringLiteral("完成");
    if (row.status == QLatin1String("needs_confirmation")) return QStringLiteral("确认");
    if (row.status == QLatin1String("needs_attention")) return QStringLiteral("关注");
    if (activity_closed(row)) return QStringLiteral("已读");
    return QStringLiteral("未读");
}

QColor inbox_status_tone(const QString& status) {
    if (status == QLatin1String("未读") || status == QLatin1String("失败")) return kDanger;
    if (status == QLatin1String("关注")) return kAmber;
    if (status == QLatin1String("确认")) return kButtonText;
    if (status == QLatin1String("已忽略")) return kMeta;
    return kAccent;
}

QColor brand_color(const QString& id) {
    const auto hay = id.toLower();
    if (hay.contains(QLatin1String("claude"))) return QColor(0xd9, 0x77, 0x57);
    if (hay.contains(QLatin1String("codex")) || hay.contains(QLatin1String("openai"))) return QColor(0x10, 0xa3, 0x7f);
    if (hay.contains(QLatin1String("kimi"))) return QColor(0x17, 0x83, 0xff);
    if (hay.contains(QLatin1String("glm")) || hay.contains(QLatin1String("zai"))) return QColor(0x38, 0x59, 0xff);
    if (hay.contains(QLatin1String("qwen"))) return QColor(0x61, 0x5c, 0xed);
    if (hay.contains(QLatin1String("deepseek")) || hay.contains(QLatin1String("dsh"))) return QColor(0x4d, 0x6b, 0xfe);
    return kInk;
}

anyvia::display::UsageWindow to_window(const anyvia::display::UsageRow& row) {
    anyvia::display::UsageWindow out;
    out.provider = row.provider.toStdString();
    out.account = row.account_raw.toStdString();
    out.account_label = row.account.toStdString();
    out.window = row.window.toStdString();
    out.title = row.title.toStdString();
    out.metric = row.metric.toStdString();
    out.value = row.value;
    out.has_value = row.has_value;
    out.stale = row.stale;
    out.window_minutes = row.window_minutes;
    return out;
}

anyvia::display::DisplayOrient gm800_orient(int fb_w, int fb_h) {
    anyvia::display::DisplayOrient orient;
    orient.fb_width = fb_w;
    orient.fb_height = fb_h;
    orient.turn = anyvia::display::ScreenTurn::cw270;
    return orient;
}

void apply_cw270(QPainter* p, int fb_h) {
    p->translate(0, fb_h);
    p->rotate(-90);
}

class ShellWindow : public QRasterWindow {
    friend class ShellWindowTest;
public:
    explicit ShellWindow(anyvia::display::Identity identity, QString endpoint, anyvia::display::KeyPad* keys, bool start_services=true)
        : identity_(std::move(identity)), endpoint_(std::move(endpoint)), keys_(keys),
          session_(new anyvia::display::GatewaySession(
              anyvia::display::SessionIdentity{
                  QString::fromStdString(identity_.device_id),
                  QString::fromStdString(identity_.label),
                  QString::fromStdString(identity_.form_factor),
                  QString::fromStdString(identity_.occasion),
                  QString::fromStdString(identity_.mobility),
                  QString::fromStdString(identity_.presentation_cap),
                  QString::fromStdString(identity_.auth_class),
              },
              QStringLiteral("/var/lib/anyvia-display/credentials.json"),
              this)),
          weather_(this),
          music_(QStringLiteral("/var/lib/anyvia-display/octoooo/music"), this) {
        services_started_=start_services;
        prefs_ = anyvia::display::load_ambient_prefs("/var/lib/anyvia-display/prefs.json");
        apply_font_scale(prefs_.font_step);
        apply_colors(prefs_.skin,prefs_.style=="console");
        idle_sec_ = prefs_.idle_sec;
        page_ = coerce_page(Page::Standby);
        focus_experience_ = qEnvironmentVariable("ANYVIA_FOCUS_EXPERIENCE") == QStringLiteral("1");
        public_standby_ = focus_experience_;
        session_->set_voice_review_required(focus_experience_);
        music_.set_blanked(public_standby_);
        if(start_services){rescan_photos();music_.load(QString::fromStdString(prefs_.folder), prefs_.volume, prefs_.shuffle, prefs_.want_play);}
        speech_ = new anyvia::display::SpeechOutput(session_, &music_, this);
        artifacts_=new anyvia::display::PersonalArtifactReader(session_,this);
        artifacts_->changed=[this]{
            artifact_layout_key_.clear();
            artifact_text_pages_[0].clear();artifact_text_pages_[1].clear();
            artifact_hits_.clear();artifact_hit_refs_.clear();
            update();
        };
        // Focus remains silent until an explicit, licensed listening control is available.
        speech_->set_ui_muted(focus_experience_);
        clock_.setInterval(33);
        QObject::connect(&clock_, &QTimer::timeout, this, [this] {
            advance_privacy_idle(clock_.interval());
            if (recording_ && capture_.elapsed_ms() >= anyvia::display::kMaxVoiceMs) finish_talk();
            if (voice_open_ && ask_project_) {
                const QString watch = project_session_id_.isEmpty() ? session_->active_project_session() : project_session_id_;
                const qint64 now = QDateTime::currentMSecsSinceEpoch();
                if (!watch.isEmpty() && now - project_poll_ >= 2000) { project_poll_ = now; session_->refresh_project_queue(watch); }
            }
            if (recording_) level_ = anyvia::display::smooth_level(level_, capture_.level());
            else if (!voice_open_) level_ = 0;
            if (!voice_open_ && !motion_picker_ && !pages_editor_ && !ambient_studio_.editing() && page_ != Page::Standby && session_->paired() && idle_sec_ > 0) {
                idle_ticks_ += clock_.interval();
                if (idle_ticks_ >= idle_sec_ * 1000 && page_index(Page::Standby) >= 0) {
                    page_ = Page::Standby;
                }
            }
            if (page_ == Page::Standby && prefs_.photos && photos_.size() > 1 &&
                effective_motion() == anyvia::display::StandbyMotion::Photos) {
                const qint64 now_ms = QDateTime::currentMSecsSinceEpoch();
                if (photo_anchor_ == 0) photo_anchor_ = now_ms;
                if (now_ms - photo_anchor_ >= anyvia::display::kPhotoIntervalMs) {
                    photo_anchor_ = now_ms;
                    photo_index_ = (photo_index_ + 1) % photos_.size();
                    reload_cover();
                }
            } else {
                photo_anchor_ = 0;
            }
            const bool toast = QDateTime::currentMSecsSinceEpoch() < volume_until_;
            const bool motion_anim = !public_standby_ && page_ == Page::Standby && !screen_off_ &&
                                     anyvia::display::motion_animated(effective_motion());
            const bool animate = voice_open_ || recording_ || dragging_ || ambient_studio_.interacting() || (!public_standby_ && music_.status().playing) || motion_anim;
            clock_.setInterval(animate || toast ? (music_.status().playing && !voice_open_ && !recording_ && !motion_anim ? 100 : 33)
                                                : 1000);
            update();
        });
        if(start_services)clock_.start();
        QObject::connect(session_, &anyvia::display::GatewaySession::changed, this, [this] {
            const auto phase=session_->voice_ui();
            if(phase==anyvia::display::VoiceUi::Draft&&last_voice_ui_!=phase)draft_editing_=false;
            last_voice_ui_=phase;
            const bool lost_auth = was_authenticated_ && !session_->is_authenticated();
            was_authenticated_ = session_->is_authenticated();
            if (focus_experience_ && !public_standby_ && lost_auth) return_to_public();
            if (!session_->is_authenticated()) preview_active_ = false;
            consider_hitl();
            update();
        });
        QObject::connect(&weather_, &anyvia::display::WeatherClient::changed, this, [this] { update(); });
        QObject::connect(&music_, &anyvia::display::MusicPlayer::changed, this, [this] {
            sync_music_prefs();
            update();
        });
        QObject::connect(keys_, &anyvia::display::KeyPad::changed, this, [this] { update(); });
        QObject::connect(keys_, &anyvia::display::KeyPad::adjustment_pressed, this, [this](int direction) {
            key_mode_.press(direction, !screen_off_ && QDateTime::currentMSecsSinceEpoch() < volume_until_,
                            !brightness_toast_.isEmpty());
        });
        QObject::connect(keys_, &anyvia::display::KeyPad::volume_up, this, [this] { adjust_key(1, false); });
        QObject::connect(keys_, &anyvia::display::KeyPad::volume_down, this, [this] { adjust_key(-1, false); });
        QObject::connect(keys_, &anyvia::display::KeyPad::brightness_step, this,
                         [this](int direction) { adjust_key(direction, true); });
        QObject::connect(keys_, &anyvia::display::KeyPad::power, this, [this] { toggle_panel(); });
        QObject::connect(keys_, &anyvia::display::KeyPad::voice, this, [this] { trigger_voice(); });
        if(start_services){
            if (qEnvironmentVariable("ANYVIA_WEATHER_ENABLED") == QStringLiteral("1")) weather_.start();
            keys_->set_panel(true);
            session_->start(endpoint_);
        }
    }

protected:
    void keyPressEvent(QKeyEvent* event) override {
        if(draft_discard_armed_){if(event->key()==Qt::Key_Escape||event->key()==Qt::Key_Return||event->key()==Qt::Key_Enter){draft_discard_armed_=false;update();}event->accept();return;}
        if (public_standby_ || !voice_open_ || session_->voice_ui() != anyvia::display::VoiceUi::Draft) {
            QRasterWindow::keyPressEvent(event); return;
        }
        privacy_idle_ms_ = 0;
        if (event->key() == Qt::Key_Escape) { draft_editing_ = false; review_page_ = 0; update(); return; }
        if (event->key() == Qt::Key_Backspace) edit_draft_key(QStringLiteral("删除"));
        else if(event->key()==Qt::Key_Return||event->key()==Qt::Key_Enter)edit_draft_key(QStringLiteral("\n"));
        else if (event->matches(QKeySequence::Paste)) edit_draft_key(QGuiApplication::clipboard()->text());
        else if (!event->text().isEmpty()) edit_draft_key(event->text());
        event->accept();
    }

    void paintEvent(QPaintEvent*) override {
        if(page_!=Page::Personal||focus_home_||public_standby_)session_->show_summaries(false);
        const auto orient = gm800_orient(width(), height());
        QPainter p(this);
        p.setRenderHint(QPainter::TextAntialiasing, false);
        apply_cw270(&p, height());
        const int w = orient.logical_width();
        const int h = orient.logical_height();
        struct Toast {
            ShellWindow* self;
            QPainter* painter;
            int width;
            int height;
            ~Toast() { self->draw_volume_toast(painter, width, height); }
        } toast{this, &p, w, h};
        if (screen_off_) {
            p.fillRect(0, 0, w, h, Qt::black);
            return;
        }
        p.fillRect(0, 0, w, h, kBg);
        if (session_->pairing_completed()) {
            draw_pairing(&p, w, h);
            return;
        }
        if (public_standby_ || ambient_studio_.editing()) {
            draw_public(&p, w, h);
            return;
        }
        if ((session_->pairing_in_progress() || !session_->paired()) && page_ != Page::Settings) {
            draw_pairing(&p, w, h);
            return;
        }
        if (artifacts_->active()) { draw_artifacts(&p,w,h); return; }
        if (voice_open_) {
            draw_voice(&p, QRect(0, 0, w, h));
            return;
        }
        if (focus_experience_ && focus_home_) {
            draw_focus(&p, w, h);
            return;
        }
        if (pages_editor_) {
            draw_pages_editor(&p, w, h);
            return;
        }
        if (motion_picker_) {
            draw_motion_picker(&p, w, h);
            return;
        }
        if (can_swipe() && drag_dx_ != 0) {
            const auto order = ordered_visible();
            const int idx = page_index_in(order, page_);
            p.save();
            p.translate(drag_dx_, 0);
            draw_page(&p, page_, w, h);
            p.restore();
            const int neighbor = drag_dx_ < 0 ? idx + 1 : idx - 1;
            if (neighbor >= 0 && neighbor < static_cast<int>(order.size())) {
                p.save();
                p.translate(drag_dx_ + (drag_dx_ < 0 ? w : -w), 0);
                draw_page(&p, order[neighbor], w, h);
                p.restore();
            }
            return;
        }
        draw_page(&p, page_, w, h);
        if (preview_active_) draw_preview_overlay(&p, w, h);
    }

    void mousePressEvent(QMouseEvent* event) override {
        if (screen_off_) return;
        idle_ticks_ = 0;
        privacy_idle_ms_ = 0;
        const auto orient = gm800_orient(width(), height());
        press_ = orient.logical_from_pointer(event->pos().x(), event->pos().y());
        tap_ = press_;
        drag_dx_ = 0;
        dragging_ = false;
        pressed_ = true;
        if (public_standby_ || ambient_studio_.editing()) { press_in_dock_ = false; public_nav_was_visible_=ambient_studio_.navigationVisible(); ambient_studio_.press(QPoint(press_.x,press_.y)); update(); return; }
        const bool overlay =
            voice_open_ || pages_editor_ || motion_picker_ || preview_active_ || !hitl_focus_.isEmpty();
        press_in_dock_ = !overlay && page_ == Page::Standby && press_.y >= orient.logical_height() - kDock - 12;
        if (press_in_dock_) {
            hit_lock(QPoint(press_.x, press_.y));
            update();
        }
    }

    void mouseMoveEvent(QMouseEvent* event) override {
        if (!pressed_ || screen_off_ || press_in_dock_) return;
        const auto orient = gm800_orient(width(), height());
        const auto now = orient.logical_from_pointer(event->pos().x(), event->pos().y());
        const int dx = now.x - press_.x;
        const int dy = now.y - press_.y;
        if (public_standby_ || ambient_studio_.editing()) { ambient_studio_.move(QPoint(now.x,now.y)); update(); return; }
        if (!can_swipe()) return;
        if (std::abs(dx) > 24 && std::abs(dx) > std::abs(dy)) {
            const int slide = edge_drag(dx);
            dragging_ = slide != 0;
            drag_dx_ = slide;
            update();
        } else if (drag_dx_ != 0) {
            drag_dx_ = 0;
            dragging_ = false;
            update();
        }
    }

    void mouseReleaseEvent(QMouseEvent* event) override {
        if (screen_off_) {
            pressed_ = false;
            return;
        }
        const auto orient = gm800_orient(width(), height());
        tap_ = orient.logical_from_pointer(event->pos().x(), event->pos().y());
        const int w = orient.logical_width();
        const int h = orient.logical_height();
        pressed_ = false;
        if (public_standby_ || ambient_studio_.editing()) {
            const bool click=std::abs(tap_.x-press_.x)<32 && std::abs(tap_.y-press_.y)<32;
            if(!ambient_studio_.editing() && click && public_nav_was_visible_ && tap_.y>=h-kNav){ hit_navigation(QPoint(tap_.x,tap_.y),w,h); }
            else ambient_studio_.release(QPoint(tap_.x,tap_.y));
            update(); return;
        }
        const int dx = tap_.x - press_.x;
        const int dy = tap_.y - press_.y;
        if (press_in_dock_) {
            press_in_dock_ = false;
            drag_dx_ = 0;
            dragging_ = false;
            return;
        }
        if (can_swipe() && (dragging_ || (std::abs(dx) > 80 && std::abs(dx) > std::abs(dy)))) {
            const int used = edge_drag(dragging_ ? drag_dx_ : dx);
            if (used < -80) page_ = page_at(page_index(page_) + 1);
            else if (used > 80) page_ = page_at(page_index(page_) - 1);
            if (page_ != Page::Inbox) selected_.clear();
            if(page_==Page::Voice)open_navigation(Page::Voice);
            drag_dx_ = 0;
            dragging_ = false;
            update();
            return;
        }
        drag_dx_ = 0;
        dragging_ = false;
        const QPoint hit = (std::abs(dx) < 36 && std::abs(dy) < 36) ? QPoint(press_.x, press_.y) : QPoint(tap_.x, tap_.y);
        handle_tap(hit, w, h);
        update();
    }

private:
    void advance_privacy_idle(int elapsed_ms) {
        if (!focus_experience_ || public_standby_ || ambient_studio_.editing()) return;
        // An explicitly started capture is active input, bounded by kMaxVoiceMs.
        if (recording_) { privacy_idle_ms_ = 0; return; }
        privacy_idle_ms_ += elapsed_ms;
        // Even a disabled legacy idle timer cannot leave personal content on a public display.
        if (privacy_idle_ms_ >= qBound(30, idle_sec_ > 0 ? idle_sec_ : 60, 300) * 1000) return_to_public();
    }

    void return_to_public() {
        ambient_studio_.cancelEditing();
        artifacts_->clear();
        if (!focus_experience_) return;
        public_standby_ = true;
        reviewed_draft_.clear(); review_page_ = 0;
        focus_response_.clear(); focus_response_pages_.clear(); focus_response_page_ = 0;
        draft_editing_ = false;
        privacy_idle_ms_ = 0;
        capture_.cancel(); recording_ = false; level_ = 0;
        music_.set_blanked(true);
        music_.set_recording(false);
        speech_->set_ui_muted(true);
        voice_open_ = false; ask_project_ = false;
        project_pick_ = -1; project_session_id_.clear();
        project_hit_count_ = session_hit_count_ = 0;
        for (auto& id : session_ids_) id.clear();
        for (auto& id : session_project_ids_) id.clear();
        selected_.clear(); expanded_sources_.clear(); inbox_slots_.clear();
        hitl_focus_.clear(); hitl_opened_.clear(); hitl_closed_.clear();
        pages_editor_ = motion_picker_ = preview_active_ = false;
        pressed_ = dragging_ = press_in_dock_ = false; drag_dx_ = 0;
        page_ = Page::Standby;
        focus_home_ = true;
        focus_menu_ = false;
        focus_target_label_.clear();
        personal_details_=false;
        focus_project_id_.clear(); focus_project_revision_.clear();
        captured_project_id_.clear(); captured_project_revision_.clear(); captured_session_id_.clear();
        session_->clear_personal_view();
        update();
    }

    void enter_personal() {
        ambient_studio_.cancelEditing();
        public_standby_ = false; privacy_idle_ms_ = 0;
        music_.set_blanked(screen_off_);
        // Enter the current-intent surface; saved pairing never creates a new grant.
        focus_home_ = true;
        focus_menu_ = false;
        ask_project_ = true;
        page_=Page::Voice;
        if(!session_->is_authenticated()){
            session_->clear_personal_view();focus_target_label_.clear();
            focus_response_.clear();focus_response_pages_.clear();
            update();return;
        }
        session_->refresh_projects();
        session_->refresh_personal_inputs();
        update();
    }

    void draw_focus(QPainter* p,int w,int h) {
        apply_colors(prefs_.skin,prefs_.style=="console");p->fillRect(0,0,w,h,kBg);voice_back_btn_=QRect();
        if(prefs_.style=="console")anyvia::display::console_frame(*p,w,h,anyvia::display::display_palette(prefs_.skin,true));
        auto text=[&](QRect r,const QString& value,int size,const QColor& color){
            p->setFont(face(size));p->setPen(color);p->drawText(r,Qt::AlignLeft|Qt::AlignVCenter|Qt::TextWordWrap,value);
        };
        anyvia::display::paint_anyvia_mark(p,QRect(40,37,48,38),kBg.lightness()>140);
        text(QRect(100,24,360,64),QStringLiteral("Anyvia"),32,kInk);
        text(QRect(w-600,24,380,64),session_->is_authenticated()?QStringLiteral("已连接"):QStringLiteral("等待重连"),22,kMeta);
        focus_public_btn_=QRect(w-168,24,128,64);draw_pill(p,focus_public_btn_,QStringLiteral("待机"),false,false);
        focus_more_btn_=focus_hitl_btn_=QRect();focus_menu_=false;
        p->fillRect(40,104,w-80,1,kLine);
        if(prefs_.style=="console")anyvia::display::console_title(*p,QRect(40,120,280,56),QStringLiteral("语音"),anyvia::display::display_palette(prefs_.skin,true));
        else text(QRect(40,120,w-80,56),QStringLiteral("语音"),32,kInk);
        const auto ui=session_->voice_ui();
        const bool busy=ui==anyvia::display::VoiceUi::Uploading||ui==anyvia::display::VoiceUi::Recognizing||ui==anyvia::display::VoiceUi::Processing;
        const QString response=recording_?QString():busy||ui==anyvia::display::VoiceUi::Failed?session_->voice_headline():
            session_->personal_selected()?(personal_details_?session_->personal_description():session_->personal_notice()):
            session_->project_queue_text().isEmpty()?session_->reply_text():session_->project_queue_text();
        const bool result=!recording_&&!busy&&ui!=anyvia::display::VoiceUi::Idle&&!response.isEmpty();
        const bool ready=!recording_&&!busy&&!result;
        const int bottom=ready?h-kNav-32:h-160;
        fill_round(p,QRect(40,200,w-80,bottom-200),kCard,16);
        const QString target=session_->personal_selected()?session_->personal_label():focus_target_label_;
        const bool console_ready=prefs_.style=="console"&&ready&&session_->is_authenticated()&&!target.isEmpty()&&!session_->personal_selected();
        focus_target_btn_=console_ready?QRect(72,232,736,bottom-264):QRect(64,224,w-128,96);
        fill_round(p,focus_target_btn_,kButtonFill,12);
        if(console_ready){
            text(QRect(96,312,688,64),target,29,kInk);
            text(QRect(96,392,688,48),QStringLiteral("当前接收方"),22,kMeta);
        }else{
            text(focus_target_btn_.adjusted(24,4,-24,-40),target.isEmpty()?QStringLiteral("选择接收方"):target,29,kInk);
            text(focus_target_btn_.adjusted(24,48,-24,-4),session_->personal_selected()?QStringLiteral("个人事项 · 已明确共享许可"):QStringLiteral("通用助手、授权项目或已绑定会话"),22,kMeta);
        }
        focus_permission_btn_=session_->personal_selected()?QRect(64,330,w-128,40):QRect();
        if(!focus_permission_btn_.isEmpty())text(focus_permission_btn_,personal_details_?QStringLiteral("收起许可详情"):QStringLiteral("查看接收方与费用许可"),22,kAccent);
        focus_previous_btn_=focus_next_btn_=focus_listen_btn_=focus_canvas_btn_=QRect();
        if(response!=focus_response_){focus_response_=response;focus_response_page_=0;}
        if(result){
            const int body_top=380,body_height=qMax(80,bottom-body_top-72);
            text(QRect(64,body_top,328,36),QStringLiteral("识别原话"),22,kMeta);
            const auto transcript=paginate_text(session_->transcript(),face(25),328,body_height-44);
            text(QRect(64,body_top+44,328,body_height-44),transcript.isEmpty()?QString():transcript.first(),25,kSecondary);
            focus_response_pages_=paginate_text(response,face(29),w-480,body_height);
            focus_response_page_=qBound(0,focus_response_page_,focus_response_pages_.size()-1);
            text(QRect(432,body_top,w-496,body_height),focus_response_pages_.at(focus_response_page_),29,kInk);
            if(focus_response_pages_.size()>1){
                focus_previous_btn_=QRect(w-432,bottom-68,168,56);focus_next_btn_=QRect(w-248,bottom-68,184,56);
                draw_pill(p,focus_previous_btn_,QStringLiteral("上一页"),false,false);
                draw_pill(p,focus_next_btn_,QStringLiteral("%1/%2 下一页").arg(focus_response_page_+1).arg(focus_response_pages_.size()),false,false);
            }
        }else if(!console_ready){
            text(QRect(64,384,704,56),recording_?QStringLiteral("正在聆听"):busy?session_->voice_headline():target.isEmpty()?QStringLiteral("先选择接收方"):QStringLiteral("说你想继续做的事"),32,kInk);
            text(QRect(64,452,704,88),recording_?QStringLiteral("说完后核对文字，再确认发送。"):busy?session_->voice_support():!session_->is_authenticated()?QStringLiteral("连接恢复后选择接收方，再开始输入。"):QStringLiteral("语音先转成文字，核对后才会发送。"),25,kMeta);
        }
        focus_talk_btn_=ready?QRect(w-416,console_ready?360:432,344,72):QRect((w-388)/2,h-116,388,72);
        const QString primary=recording_?QStringLiteral("结束说话，核对文字"):busy?session_->voice_phase_label():session_->personal_pending()?QStringLiteral("核对原请求"):session_->project_request_unresolved()?QStringLiteral("核对原请求回执"):ready&&target.isEmpty()?QStringLiteral("选择接收方"):result?QStringLiteral("继续提问"):QStringLiteral("开始说话");
        draw_pill(p,focus_talk_btn_,primary,true,recording_);
        focus_cancel_btn_=ready?QRect(w-416,console_ready?456:520,344,64):QRect(w-216,h-116,168,72);
        draw_pill(p,focus_cancel_btn_,recording_||busy?QStringLiteral("取消本次输入"):QStringLiteral("键盘输入"),false,false);
        if(recording_){
            draw_voice_wave(p,QRect(72,bottom-108,w-144,64),true,level_);
            text(QRect(72,bottom-44,w-144,36),QStringLiteral("%1 秒 / 180 秒").arg(capture_.elapsed_ms()/1000),25,kMeta);
        }
        if(result&&session_->personal_selected()){
            focus_canvas_btn_=QRect(40,h-116,300,72);draw_pill(p,focus_canvas_btn_,QStringLiteral("查看当前成果"),false,false);
        }else if(result&&!session_->project_result_id().isEmpty()){
            focus_listen_btn_=QRect(40,h-116,300,72);draw_pill(p,focus_listen_btn_,speech_->listening()?QStringLiteral("停止收听"):QStringLiteral("听当前结果"),false,false);
        }
        if(ready)draw_nav(p,w,h,Page::Voice);
    }

    void draw_artifacts(QPainter* p,int w,int h) {
        const QColor ink=kBg,paper=kInk,copper=kAccent;
        p->fillRect(0,0,w,h,ink);
        auto label=[&](QRect r,const QString& text,int size,QColor color){p->setPen(color);p->setFont(face(size));p->drawText(r,Qt::AlignLeft|Qt::AlignVCenter|Qt::TextWordWrap,text);};
        label(QRect(48,24,w-600,64),QStringLiteral("当前成果 · ")+session_->personal_label(),28,paper);
        artifact_close_=QRect(w-504,24,216,64);artifact_public_=QRect(w-272,24,224,64);
        label(artifact_close_,QStringLiteral("收起，继续这件事"),18,copper);
        label(artifact_public_,QStringLiteral("返回公共待机"),18,paper);
        artifact_hits_.clear();artifact_hit_refs_.clear();
        const auto refs=artifacts_->refs(); const int pages=qMax(1,(refs.size()+3)/4);
        artifact_list_page_=qBound(0,artifact_list_page_,pages-1);
        const auto previews=artifacts_->previews();
        for(int i=artifact_list_page_*4;i<qMin(refs.size(),artifact_list_page_*4+4);++i){
            const auto ref=refs[i].toObject();const QRect row(48,112+(i%4)*120,300,104);
            fill_round(p,row,QColor("#30342F"),12);
            const bool compare=previews.size()==1 && previews[0].ref["artifactId"]==ref["artifactId"] && previews[0].ref["versionId"]!=ref["versionId"];
            p->setFont(face(20));const auto title=QFontMetrics(p->font()).elidedText(ref["title"].toString(),Qt::ElideRight,268);
            const auto version=ref["versionId"].toString();
            label(row.adjusted(16,8,-16,-8),title+QStringLiteral("\n版本 ")+version.left(8)+QStringLiteral("…")+version.right(4)+(compare?QStringLiteral(" · 对比"):QStringLiteral(" · 查看")),18,copper);
            artifact_hits_.append(row);artifact_hit_refs_.append(ref);
        }
        artifact_list_prev_=QRect(48,h-192,140,64);artifact_list_next_=QRect(204,h-192,144,64);
        label(artifact_list_prev_,QStringLiteral("‹ 上一组"),18,copper);
        label(artifact_list_next_,QStringLiteral("%1/%2 下一组").arg(artifact_list_page_+1).arg(pages),18,copper);
        if(previews.isEmpty())label(QRect(400,160,w-464,h-400),artifacts_->busy()?QStringLiteral("正在核对读取许可…"):QStringLiteral("点一个明确版本，展开查看。\n没有读取许可时，不显示示例成果。"),32,paper);
        const int count=previews.size(),column=count?(w-432)/count:0;
        QString key=QString::number(column)+":"+QString::number(h)+":"+QString::number(artifact_metadata_);
        for(const auto& preview:previews)key+=preview.ref["versionId"].toString()+preview.ref["sha256"].toString();
        if(key!=artifact_layout_key_){
            artifact_text_page_=0; artifact_layout_key_=key;
            for(int i=0;i<count;++i){
                const auto ref=previews[i].ref;
                const auto metadata=QStringLiteral("%1\n文件 %2\n原版本 %3\nSHA256 %4\n许可 %5 / v%6\n到期 %7")
                    .arg(ref["title"].toString(),ref["fileName"].toString(),ref["versionId"].toString(),ref["sha256"].toString(),ref["grantId"].toString(),QString::number(ref["grantRevision"].toDouble(),'f',0),QDateTime::fromMSecsSinceEpoch(static_cast<qint64>(ref["expiresAt"].toDouble())).toString("yyyy-MM-dd HH:mm:ss"));
                artifact_text_pages_[i]=paginate_text(artifact_metadata_?metadata:previews[i].text,face(count==2?20:28),column-24,h-384);
            }
        }
        int text_pages=1;
        for(int i=0;i<count;++i){
            const auto& preview=previews[i];const int x=400+i*column;
            const auto version=preview.ref["versionId"].toString();
            label(QRect(x,112,column-24,56),QStringLiteral("固定版本 ")+version.left(8)+QStringLiteral("…")+version.right(4),22,copper);
            label(QRect(x,164,column-24,56),(preview.ref["sourceKind"].toString()=="agent_output"?QStringLiteral("Agent 产物"):QStringLiteral("本人导入"))+
                (preview.ref["sourceControl"].toString()=="verified"?QStringLiteral(" · 来源控制已核实"):QStringLiteral(" · 来源控制未核实")),16,paper);
            const QRect content(x,232,column-24,h-384);
            if(!artifact_metadata_ && !preview.image.isNull()) {
                const auto fitted=preview.image.size().scaled(content.size(),Qt::KeepAspectRatio);QRect target(QPoint(0,0),fitted);target.moveCenter(content.center());p->drawImage(target,preview.image);
            } else {
                text_pages=qMax(text_pages,artifact_text_pages_[i].size());
                const int page=qMin(artifact_text_page_,artifact_text_pages_[i].size()-1);
                p->setPen(paper);p->setFont(face(count==2?20:28));
                p->drawText(content,Qt::AlignLeft|Qt::AlignTop|Qt::TextWordWrap,artifact_text_pages_[i].value(page));
            }
        }
        artifact_text_prev_=QRect(w-440,h-132,168,64);artifact_text_next_=QRect(w-256,h-132,208,64);
        artifact_meta_btn_=QRect(48,h-116,300,48);
        label(artifact_meta_btn_,artifact_metadata_?QStringLiteral("返回内容"):QStringLiteral("查看完整版本与校验"),18,copper);
        artifact_text_page_=qBound(0,artifact_text_page_,text_pages-1);
        label(artifact_text_prev_,QStringLiteral("‹ 上一页"),18,copper);
        label(artifact_text_next_,QStringLiteral("%1/%2 下一页 ›").arg(artifact_text_page_+1).arg(text_pages),18,copper);
        label(QRect(48,h-68,w-96,48),artifacts_->notice(),16,paper);
    }
    void hit_artifacts(const QPoint& pt) {
        if(artifact_public_.contains(pt)){return_to_public();return;}
        if(artifact_close_.contains(pt)){artifacts_->clear();return;}
        if(artifacts_->busy())return;
        if(artifact_meta_btn_.contains(pt)){artifact_metadata_=!artifact_metadata_;artifact_layout_key_.clear();return;}
        if(artifact_list_prev_.contains(pt))artifact_list_page_=qMax(0,artifact_list_page_-1);
        else if(artifact_list_next_.contains(pt))++artifact_list_page_;
        else if(artifact_text_prev_.contains(pt))artifact_text_page_=qMax(0,artifact_text_page_-1);
        else if(artifact_text_next_.contains(pt))++artifact_text_page_;
        else for(int i=0;i<artifact_hits_.size();++i)if(artifact_hits_[i].contains(pt)) {
            const auto ref=artifact_hit_refs_[i];const auto previews=artifacts_->previews();
            const bool compare=previews.size()==1 && previews[0].ref["artifactId"]==ref["artifactId"] && previews[0].ref["versionId"]!=ref["versionId"];
            artifacts_->open(ref,compare);return;
        }
    }

    void open_focus_voice(bool choose_target = false) {
        artifacts_->clear();
        speech_->cancel();
        focus_menu_ = false;
        voice_open_ = true;
        ask_project_ = true;
        focus_select_target_ = choose_target || focus_target_label_.isEmpty();
        if (focus_select_target_) {
            session_->refresh_projects();
            session_->refresh_personal_inputs();
        }
        if (!focus_select_target_) start_talk();
    }

    void draw_public(QPainter* p, int w, int h) {
        ambient_studio_.setConsole(prefs_.style=="console",prefs_.skin);
        ambient_studio_.draw(*p,w,h,now_sh(),weather_.text(),session_->is_authenticated());
        public_enter_ = ambient_studio_.enterRect();
        if(!ambient_studio_.editing() && ambient_studio_.navigationVisible())draw_nav(p,w,h,Page::Standby);
    }

    void adjust_key(int direction, bool long_press) {
        if (!key_mode_.brightness(direction, long_press)) {
            bump_volume(direction);
            return;
        }
        if (screen_off_) {
            screen_off_ = false;
            keys_->set_panel(true);
            music_.set_blanked(public_standby_);
        }
        const bool sent = keys_->adjust_brightness(direction);
        idle_ticks_ = 0;
        brightness_toast_ = sent ? QStringLiteral("亮度") : QStringLiteral("亮度调节暂不可用");
        volume_until_ = QDateTime::currentMSecsSinceEpoch() + anyvia::display::AdjustmentKeyMode::display_ms;
        update();
        QTimer::singleShot(80, this, [this] { update(); });
    }

    void bump_volume(int dir) {
        if (screen_off_) return;
        const qint64 now = QDateTime::currentMSecsSinceEpoch();
        if (now - last_vol_ms_ < 140) return;
        last_vol_ms_ = now;
        idle_ticks_ = 0;
        if (dir > 0) music_.volume_up();
        else music_.volume_down();
        brightness_toast_.clear();
        volume_until_ = now + anyvia::display::AdjustmentKeyMode::display_ms;
        update();
    }

    void trigger_voice() {
        const qint64 now = QDateTime::currentMSecsSinceEpoch();
        if (now - last_call_ms_ < 500) return;
        last_call_ms_ = now;
        idle_ticks_ = 0;
        privacy_idle_ms_ = 0;
        if (screen_off_) {
            screen_off_ = false;
            keys_->set_panel(true);
            music_.set_blanked(public_standby_);
        }
        if (public_standby_) { ambient_studio_.tap(QPointF()); return; }
        if (!session_->paired()) return;
        const auto ui = session_->voice_ui();
        voice_open_ = true;
        session_->refresh_projects();
        if (recording_) finish_talk();
        else if (ui == anyvia::display::VoiceUi::Uploading || ui == anyvia::display::VoiceUi::Recognizing ||
                 ui == anyvia::display::VoiceUi::Processing || ui == anyvia::display::VoiceUi::Confirm ||
                 ui == anyvia::display::VoiceUi::Draft) {
            update();
            return;
        } else {
            start_talk();
        }
        update();
    }

    void toggle_panel() {
        const qint64 now = QDateTime::currentMSecsSinceEpoch();
        if (now - last_power_ms_ < 700) return;
        last_power_ms_ = now;
        screen_off_ = !screen_off_;
        if (screen_off_ && focus_experience_) return_to_public();
        keys_->set_panel(!screen_off_);
        music_.set_blanked(screen_off_ || public_standby_);
        update();
    }

    void draw_volume_toast(QPainter* p, int w, int h) {
        if (!screen_off_ && !public_standby_ && speech_ != nullptr) {
            const QImage frame = speech_->avatar_frame();
            if (!frame.isNull()) {
                const QRect avatar(16, 148, 64, 64);
                const QRect hud((w - 352) / 2, static_cast<int>(h * 0.06), 352, 140);
                if (!avatar.intersects(hud)) p->drawImage(avatar, frame);
            }
        }
        const qint64 remaining = volume_until_ - QDateTime::currentMSecsSinceEpoch();
        if (screen_off_ || remaining <= 0) return;
        const bool brightness = !brightness_toast_.isEmpty();
        const QString error = brightness && brightness_toast_.contains(QStringLiteral("不可用"))
                                  ? QStringLiteral("暂不可用，请稍后重试") : QString();
        anyvia::display::draw_adjustment_hud(*p, w, h, brightness,
            brightness ? keys_->brightness() : music_.volume(), error, face(17), remaining);
    }

    bool can_swipe() const {
        return !(focus_experience_ && focus_home_) && !public_standby_ && !ambient_studio_.editing() && session_->paired() && !voice_open_ && !pages_editor_ && !motion_picker_ && !preview_active_ &&
               selected_.isEmpty() && hitl_focus_.isEmpty() && !screen_off_;
    }

    std::vector<Page> ordered_visible() const { return visible_pages(prefs_); }

    int page_index(Page page) const { return page_index_in(ordered_visible(), page); }

    Page page_at(int index) const {
        const auto order = ordered_visible();
        if (order.empty()) return Page::Settings;
        if (index < 0) return order.front();
        if (index >= static_cast<int>(order.size())) return order.back();
        return order[static_cast<size_t>(index)];
    }

    // 目标页被反选时回落到第一个可见页；设置页恒可见兜底。
    Page coerce_page(Page wanted) const { return page_index(wanted) >= 0 ? wanted : page_at(0); }

    // 底栏页码：可见页中排除待机页（待机走时钟键回首页）。
    std::vector<Page> nav_pages() const {
        std::vector<Page> out;
        for (Page page : ordered_visible()) {
            if (page != Page::Standby) out.push_back(page);
        }
        return out;
    }

    QRect nav_rect(int index,int count,int w,int h) const {
        const int width=(w-80-qMax(0,count-1)*12)/qMax(1,count);
        return QRect(40+index*(width+12),h-80,width,64);
    }
    void open_navigation(Page page) {
        ambient_studio_.cancelEditing(); public_standby_=false;
        privacy_idle_ms_=idle_ticks_=0; speech_->cancel(); voice_open_=false;
        focus_menu_=false; focus_select_target_=false; selected_.clear();
        music_.set_blanked(screen_off_);
        if(page==Page::Voice){ enter_personal(); return; }
        focus_home_=false; page_=coerce_page(page);
        if(page_==Page::Inbox){show_tasks_=false;history_=false;inbox_page_=0;}
        session_->show_summaries(page_==Page::Personal);
    }
    bool hit_navigation(const QPoint& pt,int w,int h) {
        const auto pages=nav_pages();
        for(int i=0;i<int(pages.size());i++)if(nav_rect(i,int(pages.size()),w,h).contains(pt)){open_navigation(pages[i]);return true;}
        return false;
    }

    int edge_drag(int dx) const {
        const auto order = ordered_visible();
        const int idx = std::max(page_index_in(order, page_), 0);
        if (idx <= 0 && dx > 0) return 0;
        if (idx >= static_cast<int>(order.size()) - 1 && dx < 0) return 0;
        return dx;
    }

    void handle_tap(const QPoint& pt, int w, int h) {
        privacy_idle_ms_ = 0;
        if (session_->pairing_completed()) {
            if (pair_btn_.contains(pt)) { session_->acknowledge_pairing(); public_standby_ = false; page_ = coerce_page(Page::Usage); }
            return;
        }
        if (public_standby_ || ambient_studio_.editing()) {
            ambient_studio_.tap(pt);
            return;
        }
        /* Capture owns its visible stop/cancel controls even if an older network
         * phase is still busy. Do not send this tap through picker/page routing. */
        if (recording_) {
            const QRect stop = focus_experience_ ? focus_talk_btn_ : talk_btn_;
            const QRect cancel = focus_experience_ ? focus_cancel_btn_ : cancel_btn_;
            qInfo()<<"recording tap"<<pt<<"stop"<<stop<<"cancel"<<cancel;
            if (stop.contains(pt)) finish_talk();
            else if (cancel.contains(pt)) {
                capture_.cancel();recording_=false;music_.set_recording(false);
                if(session_->voice_append_pending())session_->cancel_voice_append();else session_->cancel_voice();
            }
            return;
        }
        if ((session_->pairing_in_progress() || !session_->paired()) && page_ != Page::Settings) {
            if (pair_btn_.contains(pt)) {
                if (session_->pairing_in_progress()) session_->cancel_pairing(); else session_->request_pair();
            } else if (settings_link_.contains(pt)) { session_->cancel_pairing(); page_ = Page::Settings; }
            return;
        }
        if (!voice_open_ && !pages_editor_ && !motion_picker_ && !preview_active_ && pt.y()>=h-kNav) {
            if(hit_navigation(pt,w,h))return;
        }
        if (artifacts_->active()) { hit_artifacts(pt); return; }
        if (voice_open_) {
            hit_voice(pt);
            return;
        }
        if (focus_experience_ && focus_home_) {
            if (focus_canvas_btn_.contains(pt)) { speech_->cancel();artifacts_->refresh();return; }
            if(focus_hitl_btn_.contains(pt)){focus_home_=false;focus_menu_=false;page_=Page::Inbox;show_tasks_=false;consider_hitl();return;}
            if (focus_public_btn_.contains(pt)) { return_to_public(); return; }
            if (focus_more_btn_.contains(pt)) { focus_menu_ = !focus_menu_; return; }
            if (focus_permission_btn_.contains(pt)) { personal_details_=!personal_details_; return; }
            if (focus_talk_btn_.contains(pt) && session_->personal_pending()) { session_->check_personal_receipt(); return; }
            if (focus_menu_) {
                const Page pages[] = {Page::Personal,Page::Inbox, Page::Usage, Page::Consumption, Page::Settings};
                for (int i = 0; i < 5; ++i) if (focus_menu_hits_[i].contains(pt)) {
                    speech_->cancel(); focus_home_ = false; focus_menu_ = false; page_ = pages[i];
                    if(page_==Page::Inbox){show_tasks_=false;history_=false;inbox_page_=0;}
                    session_->show_summaries(page_==Page::Personal);return;
                }
                focus_menu_ = false; return;
            }
            if (focus_talk_btn_.contains(pt) && session_->project_request_unresolved()) {
                if (session_->project_retry_allowed()) session_->retry_project_request();
                else session_->check_project_receipt();
                return;
            }
            if (focus_listen_btn_.contains(pt)) { if (speech_->listening()) speech_->cancel(); else speech_->listen_to_result(); return; }
            if (focus_previous_btn_.contains(pt)) { focus_response_page_ = qMax(0, focus_response_page_ - 1); return; }
            if (focus_next_btn_.contains(pt)) { focus_response_page_ = qMin(focus_response_pages_.size() - 1, focus_response_page_ + 1); return; }
            if (focus_target_btn_.contains(pt)) open_focus_voice(true);
            else if (focus_talk_btn_.contains(pt)) open_focus_voice(focus_target_label_.isEmpty()&&!session_->personal_selected());
            else if (focus_cancel_btn_.contains(pt)) open_text_draft();
            return;
        }
        if (focus_experience_ && clock_btn_.contains(pt) && !pages_editor_ && !motion_picker_) {
            return_to_public(); return;
        }
        if (pages_editor_) {
            hit_pages_editor(pt);
            return;
        }
        if (motion_picker_) {
            hit_motion_picker(pt);
            return;
        }
        if (preview_active_) {
            if (preview_apply_.contains(pt)) {
                prefs_.motion = preview_motion_;
                if (prefs_.motion == "photos") { prefs_.photos = true; reload_cover(); }
                preview_active_ = false;
                persist_prefs();
                return;
            }
            if (preview_back_.contains(pt)) {
                preview_active_ = false;
                motion_picker_ = true;
                page_ = Page::Settings;
                return;
            }
            return;  // 预览中吞掉其他触摸，只能 应用/返回
        }
        if (page_ == Page::Standby) {
            hit_lock(pt);
            return;
        }
        if (voice_btn_.contains(pt)) {
            voice_open_ = true;
            session_->refresh_projects();
            return;
        }
        if (clock_btn_.contains(pt)) {
            page_ = coerce_page(Page::Standby);
            return;
        }
        if (page_ == Page::Consumption) {
            for (int i = 0; i < consumption_chip_count_; ++i) {
                if (consumption_chips_[i].contains(pt)) {
                    consumption_source_ = i - 1;
                    consumption_focus_ = -1;
                    return;
                }
            }
            if (consumption_plot_.contains(pt) && consumption_span_ > 0) {
                const int index = qBound(0, (pt.x() - consumption_plot_.x()) * consumption_span_ / qMax(1, consumption_plot_.width()), consumption_span_ - 1);
                consumption_focus_ = consumption_focus_ == index ? -1 : index;
            }
            return;
        }
        else if(page_==Page::Personal){
            if(summary_refresh_.contains(pt))session_->refresh_summaries();
            if(summary_previous_.contains(pt))summary_page_=qMax(0,summary_page_-1);
            if(summary_next_.contains(pt))++summary_page_;
        }
        else if (page_ == Page::Inbox) hit_inbox(pt);
        else if (page_ == Page::Settings) hit_settings(pt);
    }

    void draw_page(QPainter* p, Page page, int w, int h) {
        if (page == Page::Voice) { draw_focus(p,w,h); return; }
        if (page == Page::Standby) {
            draw_lock(p, w, h);
            return;
        }
        draw_chrome(p, w);
        if (page == Page::Usage) draw_usage(p, w, h);
        else if(page==Page::Personal)draw_summaries(p,w,h);
        else if (page == Page::Inbox) draw_inbox(p, w, h);
        else if (page == Page::Consumption) {
            draw_heading(p,w,QStringLiteral("消耗"),QString(),kMeta);
            anyvia::display::draw_consumption_panel(p,QRect(kGutter,kChrome+116,w-kGutter*2,h-kChrome-kNav-150),
                session_->consumption(),consumption_source_,consumption_focus_,anyvia::display::display_palette(prefs_.skin,prefs_.style=="console"),
                consumption_chips_,12,&consumption_chip_count_,&consumption_plot_,&consumption_span_);
        }
        else draw_settings(p, w, h);
        draw_nav(p, w, h, page);
    }

    anyvia::display::StandbyMotion effective_motion() const {
        return anyvia::display::motion_from_id(preview_active_ ? preview_motion_ : prefs_.motion);
    }

    void persist_prefs() {
        if(!services_started_)return;
        prefs_.idle_sec = idle_sec_;
        prefs_.volume = music_.volume();
        prefs_.folder = music_.folder().toStdString();
        prefs_.shuffle = music_.shuffle();
        prefs_.want_play = music_.want_play();
        try {
            anyvia::display::save_ambient_prefs("/var/lib/anyvia-display/prefs.json", prefs_);
        } catch (...) {
        }
    }

    void sync_music_prefs() {
        prefs_.volume = music_.volume();
        prefs_.folder = music_.folder().toStdString();
        prefs_.shuffle = music_.shuffle();
        prefs_.want_play = music_.want_play();
        persist_prefs();
    }

    void rescan_photos() {
        const auto home = QString::fromLocal8Bit(qgetenv("HOME"));
        const auto lib = anyvia::display::scan_media(
            anyvia::display::default_photo_roots(home.toStdString()),
            anyvia::display::default_music_roots(home.toStdString()));
        photos_.clear();
        for (const auto& photo : lib.photos) photos_.push_back(QString::fromStdString(photo.path));
        if (photos_.isEmpty()) photo_index_ = 0;
        else photo_index_ %= photos_.size();
        reload_cover();
    }

    void reload_cover() {
        cover_ = QImage();
        if (!prefs_.photos || photos_.isEmpty()) return;
        cover_ = decode_cover(photos_[photo_index_], 1280, 800);
    }

    void set_skin(anyvia::display::DisplaySkin skin) {
        prefs_.skin = skin;
        apply_colors(skin,prefs_.style=="console");
        persist_prefs();
    }

    void set_console(bool enabled){prefs_.style=enabled?"console":"simple";ambient_studio_.setConsole(enabled);apply_colors(prefs_.skin,enabled);persist_prefs();update();}
    void fill_round(QPainter* p, const QRect& rect, const QColor& color, int radius) {
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setPen(Qt::NoPen);
        p->setBrush(color);
        if(prefs_.style=="console"){
            p->drawRect(rect.adjusted(0,0,-1,-1));
        }else p->drawRoundedRect(rect, radius, radius);
        p->setRenderHint(QPainter::Antialiasing, false);
    }

    void draw_mark(QPainter* p, const QRect& box, const QString& id) {
        if (anyvia::display::paint_agent_mark(p, box, id, kBg)) return;
        fill_round(p, box, brand_color(id), box.height() / 4);
        p->setPen(kBg);
        p->setFont(raw_face(std::max(10, box.height() / 2), QFont::DemiBold));
        const QChar ch = id.isEmpty() ? QChar('A') : id.left(1).toUpper().at(0);
        p->drawText(box, Qt::AlignCenter, QString(ch));
    }

    void draw_chrome(QPainter* p, int w) {
        if(prefs_.style=="console")anyvia::display::console_frame(*p,w,800,anyvia::display::display_palette(prefs_.skin,true));
        const auto now = now_sh();
        const bool light = kBg.lightness() > 140;
        anyvia::display::paint_anyvia_mark(p, QRect(kGutter, (kChrome - 38) / 2, 48, 38), light);
        QFont brand = raw_face(32);
        brand.setLetterSpacing(QFont::AbsoluteSpacing, 0);
        p->setFont(brand);
        p->setPen(kSecondary);
        p->drawText(QRect(kGutter + 60, 0, 360, kChrome), Qt::AlignVCenter | Qt::AlignLeft, QStringLiteral("Anyvia"));
        const QString status = session_->is_authenticated() ? QStringLiteral("已连接") : session_->paired() ? QStringLiteral("等待重连") : QStringLiteral("未连接");
        p->setFont(face(17));
        p->setPen(kMeta);
        p->drawText(QRect(w / 2 - 80, 0, 160, kChrome), Qt::AlignCenter, status);
        clock_btn_=QRect(w-168,24,128,64);draw_pill(p,clock_btn_,QStringLiteral("待机"),false,false);
        p->setFont(raw_face(28));p->setPen(kInk);p->drawText(QRect(w-384,20,192,36),Qt::AlignRight|Qt::AlignVCenter,now.toString("HH:mm"));
        p->setFont(raw_face(22));p->setPen(kMeta);p->drawText(QRect(w-384,56,192,32),Qt::AlignRight|Qt::AlignVCenter,chrome_date(now));
        p->fillRect(kGutter, kChrome, w - kGutter * 2, 1, kLine);
    }

    void draw_nav(QPainter* p,int w,int h,Page page) {
        const auto pages=nav_pages();
        for(int i=0;i<int(pages.size());i++){
            const auto box=nav_rect(i,int(pages.size()),w,h);const bool selected=pages[i]==page;
            if(selected||public_standby_)fill_round(p,box,selected?kButtonFill:kCard,12);
            QString label;for(const auto& def:kPageDefs)if(def.page==pages[i])label=QString::fromUtf8(def.title);
            p->setFont(face(25));p->setPen(selected?kAccent:kSecondary);p->drawText(box,Qt::AlignCenter,label);
        }
    }

    void draw_heading(QPainter* p,int w,const QString& title,const QString& note,const QColor& note_color){
        p->setFont(raw_face(qBound(32,32+g_font_step*2,38)));p->setPen(kInk);
        if(prefs_.style=="console")anyvia::display::console_title(*p,QRect(40,116,280,48),title,anyvia::display::display_palette(prefs_.skin,true));
        else p->drawText(QRect(40,116,w-400,48),Qt::AlignLeft|Qt::AlignVCenter,title);
        if(!note.isEmpty()){p->setFont(face(22));p->setPen(note_color);p->drawText(QRect(w-520,116,328,48),Qt::AlignRight|Qt::AlignVCenter,note);}
        voice_btn_=QRect(w-168,116,128,48);draw_pill(p,voice_btn_,QStringLiteral("语音"),false,false);
    }

    void draw_mic(QPainter* p, const QRect& box) {
        p->setRenderHint(QPainter::Antialiasing, true);
        QPen pen(kInk, 2.2);
        pen.setCapStyle(Qt::RoundCap);
        p->setPen(pen);
        p->setBrush(Qt::NoBrush);
        const QPoint c = box.center();
        p->drawRoundedRect(QRect(c.x() - 7, c.y() - 14, 14, 20), 7, 7);
        p->drawArc(QRect(c.x() - 12, c.y() - 8, 24, 24), 200 * 16, 140 * 16);
        p->drawLine(QPoint(c.x(), c.y() + 14), QPoint(c.x(), c.y() + 18));
        p->setRenderHint(QPainter::Antialiasing, false);
    }

    void draw_quiet(QPainter* p, const QRect& rect, const QString& label, bool enabled) {
        p->setFont(face(19));
        p->setPen(enabled ? kSecondary : QColor(kQuiet.red(), kQuiet.green(), kQuiet.blue(), 165));
        p->drawText(rect, Qt::AlignVCenter | Qt::AlignLeft, label);
    }

    void draw_pairing(QPainter* p, int w, int h) {
        const auto code = session_->pairing_code();
        const bool completed = session_->pairing_completed();
        const bool waiting = session_->pairing_in_progress();
        p->setFont(face(20));
        p->setPen(kSecondary);
        p->drawText(QRect(0, 160, w, dim(36)), Qt::AlignHCenter, completed ? QStringLiteral("配对成功") : code.isEmpty() ? (waiting ? QStringLiteral("正在连接网关") : QStringLiteral("未连接")) : QStringLiteral("配对码"));
        p->setFont(raw_face(116, QFont::Light));
        p->setPen(kInk);
        p->drawText(QRect(0, 210, w, 160), Qt::AlignHCenter | Qt::AlignVCenter,
                    completed ? QStringLiteral("✓") : code.isEmpty() ? QStringLiteral("— — —") : format_pair_code(code));
        p->fillRect(w / 2 - 32, 390, 64, 2, kMeta);
        p->setFont(face(26));
        p->setPen(kSecondary);
        p->drawText(QRect(80, 410, w - 160, dim(40)), Qt::AlignHCenter, completed ? QStringLiteral("设备已连接到网关") : QStringLiteral("到电脑核对，只批查看"));
        p->setFont(face(17));
        p->setPen(kQuiet);
        p->drawText(QRect(80, 456, w - 160, dim(28)), Qt::AlignHCenter,
                    completed ? session_->status() : waiting ? (code.isEmpty() ? session_->status() : QStringLiteral("等待电脑确认")) : QStringLiteral("本机未配对"));
        pair_btn_ = QRect(w / 2 - dim(90), 500, dim(180), dim(56));
        fill_round(p, pair_btn_, kButtonFill, 12);
        p->setFont(face(19));
        p->setPen(kButtonText);
        p->drawText(pair_btn_, Qt::AlignCenter, completed ? QStringLiteral("完成") : waiting ? QStringLiteral("取消配对") : QStringLiteral("请求配对"));
        settings_link_ = QRect(kGutter, h - 60, 160, 48);
        if (!completed) draw_quiet(p, settings_link_, waiting ? QStringLiteral("关闭") : QStringLiteral("连接设置"), true);
        p->setFont(face(18));
        p->setPen(kQuiet);
        p->drawText(QRect(0, h - 60, w, 48), Qt::AlignCenter, QStringLiteral("智慧屏"));
    }

    void draw_lock(QPainter* p, int w, int h) {
        const auto motion = effective_motion();
        // 待机背景预设互斥：照片只在「照片轮播」预设下出现。
        const bool with_photo = prefs_.photos && !cover_.isNull() && motion == anyvia::display::StandbyMotion::Photos;
        if (anyvia::display::motion_animated(motion)) {
            anyvia::display::draw_standby_motion(p, w, h, motion, QDateTime::currentMSecsSinceEpoch() / 1000.0,
                                                 anyvia::display::display_palette(prefs_.skin,prefs_.style=="console"));
            // 动效预设使用各自的 demo 版式（见 draw_lock_themed）。
            draw_lock_themed(p, w, h, motion);
            return;
        }
        const bool minimal_on = prefs_.minimal && with_photo;
        QColor ink = kInk;
        QColor secondary = kSecondary;
        QColor meta = kMeta;
        QColor panel = kCard;
        QColor stroke = kLine;
        QColor track = QColor(kLine.red(), kLine.green(), kLine.blue(), 178);
        if (with_photo) {
            p->drawImage(QRect(0, 0, w, h), cover_);
            QLinearGradient veil(0, 0, 0, h);
            veil.setColorAt(0.0, QColor(0, 0, 0, 82));
            veil.setColorAt(0.38, QColor(0, 0, 0, 51));
            veil.setColorAt(0.70, QColor(0, 0, 0, 122));
            veil.setColorAt(1.0, QColor(0, 0, 0, 178));
            p->fillRect(0, 0, w, h, veil);
            QLinearGradient side(0, 0, w, 0);
            side.setColorAt(0.0, QColor(0, 0, 0, 82));
            side.setColorAt(0.42, Qt::transparent);
            side.setColorAt(1.0, QColor(0, 0, 0, 66));
            p->fillRect(0, 0, w, h, side);
        }
        if (with_photo) {
            ink = QColor(255, 255, 255);
            secondary = QColor(255, 255, 255, 214);
            meta = QColor(255, 255, 255, 158);
            panel = QColor(0, 0, 0, 76);
            stroke = QColor(255, 255, 255, 51);
            track = QColor(255, 255, 255, 56);
        }
        const auto now = now_sh();
        const QString clock = now.toString("HH:mm");
        const int block_x = 72;
        p->setFont(face(20));
        p->setPen(ink);
        p->drawText(QRect(block_x, 48, 560, 28), Qt::AlignLeft | Qt::AlignVCenter,
                    lock_date(now) + QStringLiteral("  ") + weekday_cn(now.date()));
        QFont clock_font = raw_face(128);
        clock_font.setLetterSpacing(QFont::AbsoluteSpacing, -3);
        p->setFont(clock_font);
        const QString hour = clock.left(2);
        const QString minute = clock.mid(3);
        const int hour_w = p->fontMetrics().horizontalAdvance(hour);
        const int minute_w = p->fontMetrics().horizontalAdvance(minute);
        const QRect clock_box(block_x, 80, hour_w + 4, 140);
        p->setPen(ink);
        p->drawText(clock_box, Qt::AlignLeft | Qt::AlignVCenter, hour);
        QFont colon_font = raw_face(96);
        p->setFont(colon_font);
        const int colon_w = p->fontMetrics().horizontalAdvance(QStringLiteral(":"));
        const int colon_x = clock_box.right() + 4;
        p->setPen(secondary);
        p->drawText(QRect(colon_x, 88, colon_w + 2, 124), Qt::AlignHCenter | Qt::AlignVCenter, QStringLiteral(":"));
        p->setFont(clock_font);
        p->setPen(ink);
        p->drawText(QRect(colon_x + colon_w + 8, 80, minute_w + 4, 140), Qt::AlignLeft | Qt::AlignVCenter, minute);
        if (!weather_.text().isEmpty()) {
            p->setFont(face(22));
            p->setPen(secondary);
            p->drawText(QRect(block_x, 228, 480, 32), Qt::AlignLeft | Qt::AlignVCenter, weather_.text());
        }

        std::vector<anyvia::display::UsageWindow> windows;
        for (const auto& row : session_->usages()) windows.push_back(to_window(row));
        const auto cards = anyvia::display::usage_cards(windows);
        const auto saver = anyvia::display::saver_usage_rows(cards, font_row_limit(6));
        const int content_bottom = h - kDock - kDockGap;
        usage_hit_ = QRect();
        if (!saver.empty() && !minimal_on) {
        const int usage_h = dim(36) + static_cast<int>(saver.size()) * dim(46);
        const int usage_top = std::max(300, content_bottom - usage_h);
        usage_hit_ = QRect(72, usage_top, 480, content_bottom - usage_top);
        QFont usage_label = face(15);
        usage_label.setLetterSpacing(QFont::AbsoluteSpacing, 2.0);
        p->setFont(usage_label);
        p->setPen(meta);
        p->drawText(QRect(72, usage_top, 480, dim(22)), Qt::AlignLeft | Qt::AlignVCenter, QStringLiteral("用量 · 7 天"));
        int y = usage_top + dim(34);
        for (const auto& row : saver) {
            const bool token = row.item.metric == "token_count" || row.item.window.rfind("money:", 0) == 0;
            const bool has = row.item.has_value && !token;
            QColor tone = kAccent;
            if (row.item.stale) tone = kMeta;
            else if (has && row.item.value >= 100) tone = kDanger;
            else if (has && row.item.value > 90) tone = kAmber;
            draw_mark(p, QRect(72, y, dim(20), dim(20)), QString::fromStdString(row.id));
            p->setFont(face(17));
            p->setPen(row.item.stale ? meta : ink);
            const auto title = QString::fromStdString(row.name) +
                               (row.account.empty() ? QString() : QStringLiteral(" · ") + QString::fromStdString(row.account));
            p->drawText(QRect(100, y - 2, 320, dim(24)), Qt::AlignVCenter | Qt::AlignLeft, title);
            p->setFont(face(has ? 22 : 16, QFont::Light));
            const QString value = token ? QString::fromStdString(anyvia::display::usage_label(row.item))
                                        : has ? QString::number(static_cast<int>(row.item.value)) : QStringLiteral("—");
            p->drawText(QRect(420, y - 4, 80, dim(26)), Qt::AlignVCenter | Qt::AlignRight, value);
            if (has) {
                p->setFont(face(12));
                p->setPen(meta);
                p->drawText(QRect(502, y + dim(4), 18, dim(16)), Qt::AlignLeft, QStringLiteral("%"));
                fill_round(p, QRect(72, y + dim(26), 448, 3), track, 2);
                const int fill = std::max(8, static_cast<int>(448 * std::min(1.0, row.item.value / 100.0)));
                fill_round(p, QRect(72, y + dim(26), fill, 3), tone, 2);
            }
            y += dim(42);
        }
        }

        QVector<anyvia::display::ActivityRow> tasks = standby_tasks();
        task_hit_ = QRect();
        if (!tasks.isEmpty() && !minimal_on) {
            const int task_top = 48;
            const int task_h = std::max(120, content_bottom - task_top);
            const int row_h = dim(56);
            const int task_slots = std::max(1, (task_h - dim(72)) / row_h);
            if (tasks.size() > task_slots) tasks.resize(task_slots);
            task_hit_ = QRect(w - 72 - 500, task_top, 500, task_h);
            fill_round(p, task_hit_, panel, kRadius);
            p->setPen(stroke);
            p->setBrush(Qt::NoBrush);
            p->drawRoundedRect(task_hit_, kRadius, kRadius);
            QFont task_label = face(15);
            task_label.setLetterSpacing(QFont::AbsoluteSpacing, 2.2);
            p->setFont(task_label);
            p->setPen(meta);
            p->drawText(task_hit_.adjusted(28, 22, -28, -24), Qt::AlignLeft | Qt::AlignTop, QStringLiteral("任务"));
            int ty = task_hit_.top() + dim(52);
            for (int i = 0; i < tasks.size(); ++i) {
                if (i > 0) p->fillRect(task_hit_.left() + 28, ty - dim(8), task_hit_.width() - 56, 1, QColor(stroke.red(), stroke.green(), stroke.blue(), 165));
                const auto title = tasks[i].title.split(QStringLiteral(" · "));
                const auto display = task_display_title(tasks[i]);
                draw_mark(p, QRect(task_hit_.left() + 28, ty + dim(8), dim(20), dim(20)), tasks[i].source);
                p->setFont(face(17));
                p->setPen(ink);
                p->drawText(QRect(task_hit_.left() + 56, ty, 300, dim(22)), Qt::AlignVCenter | Qt::AlignLeft, display);
                p->setFont(face(14));
                p->setPen(meta);
                // 主标题已含后续段落时（来源前缀被剥离）不再重复副标题。
                QString sub = display == title.value(0) ? title.value(1) : QString();
                if (!tasks[i].observed_at.isEmpty()) {
                    sub += (sub.isEmpty() ? QString() : QStringLiteral(" · ")) + relative_of(tasks[i].observed_at);
                }
                p->drawText(QRect(task_hit_.left() + 56, ty + dim(22), 300, dim(18)), Qt::AlignVCenter | Qt::AlignLeft,
                            sub);
                const QString label = tasks[i].status == QLatin1String("completed")      ? QStringLiteral("已完成")
                                      : tasks[i].status == QLatin1String("needs_attention") ? QStringLiteral("待确认")
                                                                                           : QStringLiteral("进行中");
                p->setPen(tasks[i].status == QLatin1String("needs_attention") ? kAmber
                          : tasks[i].status == QLatin1String("completed")     ? meta
                                                                             : kAccent);
                p->drawText(QRect(task_hit_.right() - 108, ty + dim(8), 80, dim(22)), Qt::AlignVCenter | Qt::AlignRight, label);
                ty += row_h;
            }
        }

        draw_lock_dock(p, w, h, with_photo, ink, secondary, meta, stroke);
    }

    // 待机任务聚合：父子任务折叠、按 待确认/进行中/已完成 排序。
    QVector<anyvia::display::ActivityRow> standby_tasks() {
        QVector<anyvia::display::ActivityRow> tasks;
        QSet<QString> child_ids;
        QHash<QString, QVector<anyvia::display::ActivityRow>> kids;
        const auto key = [](const QString& source, const QString& native) { return source + QLatin1Char(':') + native; };
        for (const auto& item : session_->sources()) {
            if (item.parent_native_id.isEmpty()) continue;
            const anyvia::display::ActivityRow* parent = nullptr;
            for (const auto& candidate : session_->sources()) {
                if (candidate.source == item.source && candidate.native_id == item.parent_native_id) {
                    parent = &candidate;
                    break;
                }
            }
            if (parent == nullptr) continue;
            kids[key(parent->source, parent->native_id)].push_back(item);
            child_ids.insert(item.id);
        }
        auto rank = [](const QString& s) {
            if (s == QLatin1String("needs_attention")) return 0;
            if (s == QLatin1String("running")) return 1;
            if (s == QLatin1String("completed")) return 2;
            return 3;
        };
        for (const auto& item : session_->sources()) {
            if (child_ids.contains(item.id)) continue;
            const auto children = kids.value(key(item.source, item.native_id));
            int best = rank(item.status);
            QString status = item.status;
            QString observed = item.observed_at;
            bool wanted = best < 3;
            for (const auto& child : children) {
                const int cr = rank(child.status);
                if (cr < 3) wanted = true;
                if (cr < best) {
                    best = cr;
                    status = child.status;
                }
                if (child.observed_at > observed) observed = child.observed_at;
            }
            if (!wanted) continue;
            auto row = item;
            row.status = status;
            row.observed_at = observed;
            tasks.push_back(row);
        }
        std::sort(tasks.begin(), tasks.end(), [&](const auto& a, const auto& b) {
            const int ra = rank(a.status);
            const int rb = rank(b.status);
            if (ra != rb) return ra < rb;
            return a.observed_at > b.observed_at;
        });
        return tasks;
    }

    // 底部音乐坞：经典布局与主题布局共用。
    void draw_lock_dock(QPainter* p, int w, int h, bool with_photo, const QColor& ink, const QColor& secondary,
                        const QColor& meta, const QColor& stroke) {
        const bool minimal_on = prefs_.minimal && with_photo;
        const auto music = music_.status();
        music_hit_ = QRect();
        music_play_hit_ = QRect();
        music_next_hit_ = QRect();
        minimal_hit_ = QRect();
        const bool show_dock = (music.available && !music.track.isEmpty()) || with_photo;
        dock_hit_ = QRect();
        if (!show_dock) return;
        const int dock_y = h - kDock;
        dock_hit_ = QRect(0, dock_y - 12, w, kDock + 12);
        p->fillRect(0, dock_y, w, 1, QColor(stroke.red(), stroke.green(), stroke.blue(), 115));
        int controls_left = w - 40;
        if (with_photo) {
            minimal_hit_ = QRect(controls_left - 56, dock_y, 56, kDock);
            controls_left = minimal_hit_.left() - 8;
            draw_layers(p, minimal_hit_, !minimal_on, QColor(ink.red(), ink.green(), ink.blue(), 199));
        }
        if (music.available && !music.track.isEmpty()) {
            music_next_hit_ = QRect(controls_left - 48, dock_y, 48, kDock);
            music_play_hit_ = QRect(music_next_hit_.left() - 8 - 48, dock_y, 48, kDock);
            controls_left = music_play_hit_.left() - 16;
            draw_transport(p, music_play_hit_, music.playing ? 1 : 0, ink);
            draw_transport(p, music_next_hit_, 2, secondary);
            const int text_x = 124;
            const int text_w = std::max(40, controls_left - text_x);
            music_hit_ = QRect(48, dock_y, std::max(0, controls_left - 48), kDock);
            float levels[5];
            for (int band = 0; band < 5; ++band) levels[band] = music_.meter_level(band);
            draw_eq(p, QRect(48, dock_y + (kDock - 32) / 2, 64, 32), music.playing, levels, kAccent);
            p->setFont(face(18));
            p->setPen(ink);
            const QString title = QString::fromStdString(anyvia::display::track_title(music.track.toStdString()));
            p->drawText(QRect(text_x, dock_y + 14, text_w, 24), Qt::AlignVCenter | Qt::AlignLeft,
                        p->fontMetrics().elidedText(title, Qt::ElideRight, text_w));
            QFont sub = face(13);
            sub.setLetterSpacing(QFont::AbsoluteSpacing, 0.8);
            p->setFont(sub);
            p->setPen(meta);
            p->drawText(QRect(text_x, dock_y + 38, text_w, 18), Qt::AlignVCenter | Qt::AlignLeft,
                        QString::fromStdString(anyvia::display::join_meta({
                            music.filter_all ? "全部" : music.folder.toStdString(),
                            music.playing ? "正在播放" : "已暂停",
                        })));
        }
    }

    // ---------- 主题版式（对齐 artifacts/standby-motion-20261002 的 demo） ----------

    struct LockTone {
        QColor ink, secondary, meta, quiet;
    };

    // 插画场景主题（暮色风铃/夜灯列）用照片式反白；皮肤自适应主题跟随皮肤。
    LockTone lock_tone(bool scene) const {
        if (scene) {
            return {QColor(255, 255, 255), QColor(255, 255, 255, 214), QColor(255, 255, 255, 158),
                    QColor(255, 255, 255, 110)};
        }
        return {kInk, kSecondary, kMeta, kQuiet};
    }

    void draw_brandmark(QPainter* p, const QRect& rect, bool centered, const QColor& color) {
        QFont f = face(13);
        f.setLetterSpacing(QFont::AbsoluteSpacing, 5.0);
        p->setFont(f);
        p->setPen(color);
        p->drawText(rect, (centered ? Qt::AlignHCenter : Qt::AlignLeft) | Qt::AlignVCenter,
                    QStringLiteral("A N Y V I A"));
    }

    QColor colon_pulse(const QColor& base) {
        const double t = QDateTime::currentMSecsSinceEpoch() / 1000.0;
        QColor c = base;
        c.setAlpha(90 + static_cast<int>(120 * (0.5 + 0.5 * std::sin(6.283185307179586 * t / 2.4))));
        return c;
    }

    // 大时钟：小时/分钟细体 + 冒号呼吸。center_x >= 0 时水平居中于该点。
    void draw_big_clock(QPainter* p, int x, int y, int px, const QColor& ink, const QColor& colon_base, int center_x) {
        const auto now = now_sh();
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
        p->setPen(colon_pulse(colon_base));
        p->drawText(QRect(x + hour_w + 4, y + px / 16, colon_w + 2, px), Qt::AlignHCenter | Qt::AlignVCenter,
                    QStringLiteral(":"));
        p->setFont(clock_font);
        p->setPen(ink);
        p->drawText(QRect(x + hour_w + 4 + colon_w + 8, y, minute_w + 4, px + 12), Qt::AlignLeft | Qt::AlignVCenter,
                    minute);
    }

    // 面板标题：小号加宽字距 + 右侧发丝线。
    void draw_panel_title(QPainter* p, const QRect& rect, const QString& text, const QColor& meta,
                          const QColor& rule) {
        QFont f = face(14);
        f.setLetterSpacing(QFont::AbsoluteSpacing, 3.2);
        p->setFont(f);
        p->setPen(meta);
        p->drawText(rect, Qt::AlignLeft | Qt::AlignVCenter, text);
        const int text_w = p->fontMetrics().horizontalAdvance(text);
        const int line_y = rect.center().y();
        p->fillRect(rect.left() + text_w + 14, line_y, std::max(0, rect.right() - text_w - 14 - rect.left()), 1,
                    QColor(rule.red(), rule.green(), rule.blue(), 70));
    }

    QColor task_status_tone(const QString& status, const LockTone& tone) {
        if (status == QLatin1String("needs_attention")) return kAmber;
        if (status == QLatin1String("completed")) return tone.meta;
        return kAccent;
    }

    // 发丝用量列表：品牌色点 + 名称 + 细进度条 + 百分比（demo 版式）。
    void draw_motion_usage(QPainter* p, const QRect& area, const LockTone& tone) {
        std::vector<anyvia::display::UsageWindow> windows;
        for (const auto& row : session_->usages()) windows.push_back(to_window(row));
        const auto cards = anyvia::display::usage_cards(windows);
        const auto saver = anyvia::display::saver_usage_rows(cards, 4);
        if (saver.empty()) return;
        usage_hit_ = area;
        draw_panel_title(p, QRect(area.left(), area.top(), area.width(), dim(20)),
                         QStringLiteral("用量"), tone.meta, tone.quiet);
        int y = area.top() + dim(30);
        const int row_h = dim(33);
        for (const auto& row : saver) {
            if (y + row_h > area.bottom()) break;
            const bool token = row.item.metric == "token_count" || row.item.window.rfind("money:", 0) == 0;
            const bool has = row.item.has_value && !token;
            const QColor brand = brand_color(QString::fromStdString(row.id));
            p->setRenderHint(QPainter::Antialiasing, true);
            p->setPen(Qt::NoPen);
            p->setBrush(brand);
            p->drawEllipse(QPointF(area.left() + 3, y + row_h / 2 - dim(4)), 3, 3);
            p->setRenderHint(QPainter::Antialiasing, false);
            p->setFont(face(15));
            p->setPen(row.item.stale ? tone.meta : tone.secondary);
            const auto name = QString::fromStdString(row.name) +
                              (row.account.empty() ? QString() : QStringLiteral(" · ") + QString::fromStdString(row.account)) +
                              QStringLiteral(" · ") + QString::fromStdString(row.window);
            const QString value = token ? QString::fromStdString(anyvia::display::usage_label(row.item))
                                        : has ? QStringLiteral("%1%").arg(static_cast<int>(row.item.value))
                                              : QStringLiteral("—");
            const QFont value_font = face(13);
            const int value_w = std::min(area.width() / 2, std::max(dim(46), QFontMetrics(value_font).horizontalAdvance(value) + 8));
            const int name_w = token ? area.width() - value_w - 22 : dim(96);
            p->drawText(QRect(area.left() + 14, y, name_w, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        p->fontMetrics().elidedText(name, Qt::ElideRight, name_w));
            const int bar_l = area.left() + dim(116);
            const int bar_r = area.right() - value_w - 8;
            if (!token && bar_r > bar_l) {
                fill_round(p, QRect(bar_l, y + row_h / 2 - dim(4), bar_r - bar_l, 2),
                           QColor(tone.quiet.red(), tone.quiet.green(), tone.quiet.blue(), 60), 1);
                if (has) {
                    const int fill = std::max(4, static_cast<int>((bar_r - bar_l) * std::min(1.0, row.item.value / 100.0)));
                    fill_round(p, QRect(bar_l, y + row_h / 2 - dim(4), fill, 2), brand, 1);
                }
            }
            p->setFont(value_font);
            p->setPen(tone.meta);
            p->drawText(QRect(area.right() - value_w, y, value_w, row_h), Qt::AlignVCenter | Qt::AlignRight, value);
            y += row_h;
        }
    }

    // 极简任务列表：每状态取第一条，状态色点 + 标题 + 右侧时间/标签（demo 版式）。
    void draw_motion_tasks_list(QPainter* p, const QRect& area, const LockTone& tone) {
        const auto tasks = standby_tasks();
        QVector<anyvia::display::ActivityRow> picked;
        for (const auto& want : {QStringLiteral("running"), QStringLiteral("needs_attention"),
                                 QStringLiteral("completed")}) {
            for (const auto& task : tasks) {
                if (task.status != want) continue;
                picked.push_back(task);
                break;
            }
        }
        if (picked.isEmpty()) return;
        task_hit_ = area;
        draw_panel_title(p, QRect(area.left(), area.top(), area.width(), dim(20)), QStringLiteral("事项"),
                         tone.meta, tone.quiet);
        int y = area.top() + dim(30);
        const int row_h = dim(33);
        for (const auto& task : picked) {
            if (y + row_h > area.bottom()) break;
            const bool done = task.status == QLatin1String("completed");
            p->setRenderHint(QPainter::Antialiasing, true);
            p->setPen(Qt::NoPen);
            p->setBrush(task_status_tone(task.status, tone));
            p->drawEllipse(QPointF(area.left() + 3, y + row_h / 2 - dim(4)), 2.5, 2.5);
            p->setRenderHint(QPainter::Antialiasing, false);
            p->setFont(face(15));
            p->setPen(done ? tone.quiet : tone.secondary);
            const int tw = area.width() - dim(96) - 14;
            p->drawText(QRect(area.left() + 14, y, tw, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        p->fontMetrics().elidedText(task_display_title(task), Qt::ElideRight, tw));
            p->setFont(face(12));
            p->setPen(done ? tone.quiet : tone.meta);
            const QString right =
                done ? relative_of(task.observed_at)
                     : (task.status == QLatin1String("needs_attention") ? QStringLiteral("待确认") : relative_of(task.observed_at));
            p->drawText(QRect(area.right() - dim(96), y, dim(96), row_h), Qt::AlignVCenter | Qt::AlignRight, right);
            y += row_h;
        }
    }

    // 玻璃任务卡（左版式用）：分组 进行中/待确认/已完成。
    void draw_motion_tasks_card(QPainter* p, const QRect& rect, const LockTone& tone, bool scene) {
        auto tasks = standby_tasks();
        if (tasks.isEmpty()) return;
        task_hit_ = rect;
        const QColor panel = scene ? QColor(10, 10, 20, 96) : QColor(kCard.red(), kCard.green(), kCard.blue(), 178);
        const QColor stroke = scene ? QColor(255, 255, 255, 40) : kLine;
        fill_round(p, rect, panel, 22);
        p->setPen(stroke);
        p->setBrush(Qt::NoBrush);
        p->drawRoundedRect(rect, 22, 22);
        // 标题 + 活体点
        const double t = QDateTime::currentMSecsSinceEpoch() / 1000.0;
        QColor live = kAccent;
        live.setAlpha(120 + static_cast<int>(135 * (0.5 + 0.5 * std::sin(6.283185307179586 * t / 2.8))));
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setPen(Qt::NoPen);
        p->setBrush(live);
        p->drawEllipse(QPointF(rect.left() + 26, rect.top() + 27), 3, 3);
        p->setRenderHint(QPainter::Antialiasing, false);
        QFont title_f = face(14);
        title_f.setLetterSpacing(QFont::AbsoluteSpacing, 3.2);
        p->setFont(title_f);
        p->setPen(tone.meta);
        p->drawText(QRect(rect.left() + 38, rect.top() + 14, 200, dim(24)), Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("事项"));
        const int row_h = dim(34);
        int y = rect.top() + dim(50);
        int shown = 0;
        const int cap = std::max(1, (rect.bottom() - dim(14) - y) / row_h);
        for (const auto& task : tasks) {
            if (shown >= cap) break;
            const bool done = task.status == QLatin1String("completed");
            p->setRenderHint(QPainter::Antialiasing, true);
            p->setPen(Qt::NoPen);
            p->setBrush(task_status_tone(task.status, tone));
            p->drawEllipse(QPointF(rect.left() + 27, y + row_h / 2 - dim(3)), 2.5, 2.5);
            p->setRenderHint(QPainter::Antialiasing, false);
            p->setFont(face(15));
            p->setPen(done ? tone.quiet : tone.ink);
            const int tw = rect.width() - dim(116) - 56;
            p->drawText(QRect(rect.left() + 38, y, tw, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        p->fontMetrics().elidedText(task_display_title(task), Qt::ElideRight, tw));
            p->setFont(face(12));
            p->setPen(done ? tone.quiet : task_status_tone(task.status, tone));
            const QString label = task.status == QLatin1String("completed") ? relative_of(task.observed_at)
                                  : task.status == QLatin1String("needs_attention") ? QStringLiteral("待确认")
                                                                                    : relative_of(task.observed_at);
            p->drawText(QRect(rect.right() - dim(116), y, dim(92), row_h), Qt::AlignVCenter | Qt::AlignRight, label);
            y += row_h;
            shown += 1;
        }
    }

    // 动效预设的 demo 版式：潮汐/晨雾=左版式，轨道仪/环线球=居中，风铃/夜灯=底部版式。
    void draw_lock_themed(QPainter* p, int w, int h, anyvia::display::StandbyMotion motion) {
        const bool scene = anyvia::display::motion_scene(motion);
        const LockTone tone = lock_tone(scene);
        const QColor stroke = scene ? QColor(255, 255, 255, 51) : kLine;
        const int content_bottom = h - kDock - kDockGap;
        const auto now = now_sh();
        const QString weather = weather_.text();
        const QString date_line = lock_date(now) + QStringLiteral("  ") + weekday_cn(now.date());
        usage_hit_ = QRect();
        task_hit_ = QRect();

        if (motion == anyvia::display::StandbyMotion::Tide || motion == anyvia::display::StandbyMotion::Drift) {
            draw_brandmark(p, QRect(72, 40, 300, 26), false, tone.quiet);
            p->setFont(face(20));
            p->setPen(tone.meta);
            p->drawText(QRect(72, 112, 560, 30), Qt::AlignLeft | Qt::AlignVCenter, date_line);
            if (!weather.isEmpty()) {
                const int date_w = p->fontMetrics().horizontalAdvance(date_line);
                p->setPen(tone.secondary);
                p->drawText(QRect(72 + date_w + 26, 112, 360, 30), Qt::AlignLeft | Qt::AlignVCenter, weather);
            }
            draw_big_clock(p, 72, 148, 150, tone.ink, kAccent, -1);
            // 秒针流光
            const double frac =
                (now.time().second() + QDateTime::currentMSecsSinceEpoch() % 1000 / 1000.0) / 60.0;
            const int sec_y = 148 + 150 + 34;
            fill_round(p, QRect(72, sec_y, 360, 2), QColor(kAccent.red(), kAccent.green(), kAccent.blue(), 26), 1);
            const int tip_x = 72 + static_cast<int>(frac * 360);
            QLinearGradient runner(72, sec_y, tip_x, sec_y);
            runner.setColorAt(0.0, Qt::transparent);
            runner.setColorAt(1.0, kAccent);
            if (frac > 0.005) {
                QPen pen(QBrush(runner), 2);
                pen.setCapStyle(Qt::RoundCap);
                p->setPen(pen);
                p->drawLine(QPoint(72, sec_y + 1), QPoint(tip_x, sec_y + 1));
            }
            p->setRenderHint(QPainter::Antialiasing, true);
            p->setPen(Qt::NoPen);
            p->setBrush(kAccent);
            p->drawEllipse(QPointF(tip_x, sec_y + 1), 2.5, 2.5);
            p->setRenderHint(QPainter::Antialiasing, false);
            draw_motion_usage(p, QRect(72, content_bottom - dim(168), 400, dim(168)), tone);
            draw_motion_tasks_card(p, QRect(w - 72 - 404, 112, 404, content_bottom - 112), tone, scene);
        } else if (motion == anyvia::display::StandbyMotion::Orbit || motion == anyvia::display::StandbyMotion::Loop) {
            draw_brandmark(p, QRect(0, 40, w, 26), true, tone.quiet);
            if (!weather.isEmpty()) {
                p->setFont(face(15));
                p->setPen(tone.meta);
                p->drawText(QRect(w - 72 - 320, 38, 320, 26), Qt::AlignRight | Qt::AlignVCenter, weather);
            }
            draw_big_clock(p, 0, static_cast<int>(h * 0.44) - 80, 132, tone.ink, kAmber, w / 2);
            QFont date_f = face(17);
            date_f.setLetterSpacing(QFont::AbsoluteSpacing, 3.0);
            p->setFont(date_f);
            p->setPen(tone.meta);
            p->drawText(QRect(0, static_cast<int>(h * 0.44) + 78, w, 28), Qt::AlignHCenter, date_line);
            draw_motion_tasks_list(p, QRect(88, content_bottom - dim(150), 330, dim(150)), tone);
            draw_motion_usage(p, QRect(w - 88 - 330, content_bottom - dim(150), 330, dim(150)), tone);
        } else {
            draw_brandmark(p, QRect(72, 40, 300, 26), false, tone.quiet);
            if (!weather.isEmpty()) {
                p->setFont(face(15));
                p->setPen(tone.meta);
                p->drawText(QRect(w - 72 - 320, 38, 320, 26), Qt::AlignRight | Qt::AlignVCenter, weather);
            }
            p->setFont(face(19));
            p->setPen(tone.meta);
            p->drawText(QRect(72, content_bottom - dim(216), 480, 28), Qt::AlignLeft | Qt::AlignVCenter, date_line);
            draw_big_clock(p, 72, content_bottom - dim(196), 128, tone.ink, scene ? kAmber : kAccent, -1);
            draw_motion_usage(p, QRect(540, content_bottom - dim(150), 310, dim(150)), tone);
            draw_motion_tasks_list(p, QRect(w - 72 - 330, content_bottom - dim(150), 330, dim(150)), tone);
        }
        draw_lock_dock(p, w, h, false, tone.ink, tone.secondary, tone.meta, stroke);
    }


    // 任务标题去来源前缀：网关在拿不到真会话标题时写入「工具名 · 目录叶名」（如 Devin · 00-devin-attempt-1），
    // 首段等于来源名时去掉首段，展示更有信息量的部分。
    QString task_display_title(const anyvia::display::ActivityRow& row) {
        const auto parts = row.title.split(QStringLiteral(" · "));
        if (parts.size() > 1 && !row.source.isEmpty() &&
            parts.first().compare(row.source, Qt::CaseInsensitive) == 0) {
            return parts.mid(1).join(QStringLiteral(" · "));
        }
        return parts.value(0, QStringLiteral("来源任务"));
    }

    void draw_layers(QPainter* p, const QRect& box, bool crossed, const QColor& color) {
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setBrush(Qt::NoBrush);
        QPen pen(color, 1.6);
        pen.setCapStyle(Qt::RoundCap);
        pen.setJoinStyle(Qt::RoundJoin);
        p->setPen(pen);
        const QRectF icon(box.center().x() - 10, box.center().y() - 10, 20, 20);
        const qreal slab_w = 16;
        const qreal slab_h = 4.2;
        const qreal left = icon.center().x() - slab_w / 2;
        qreal y = icon.bottom() - slab_h;
        for (int i = 0; i < 3; ++i) {
            p->drawRoundedRect(QRectF(left, y, slab_w, slab_h), 1.4, 1.4);
            y -= slab_h + 1.6;
        }
        if (crossed) {
            p->drawLine(QPointF(icon.left() + 1, icon.bottom() - 1), QPointF(icon.right() - 1, icon.top() + 1));
        }
        p->setRenderHint(QPainter::Antialiasing, false);
    }

    void draw_transport(QPainter* p, const QRect& box, int kind, const QColor& color) {
        p->setRenderHint(QPainter::Antialiasing, true);
        p->setPen(Qt::NoPen);
        p->setBrush(color);
        const QRectF icon(box.center().x() - 11, box.center().y() - 11, 22, 22);
        if (kind == 1) {
            const qreal bar = 4;
            const qreal gap = 3.5;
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
        } else {
            QPolygonF tri;
            tri << QPointF(icon.left() + 6, icon.top() + 3) << QPointF(icon.right() - 3, icon.center().y())
                << QPointF(icon.left() + 6, icon.bottom() - 3);
            p->drawPolygon(tri);
        }
        p->setRenderHint(QPainter::Antialiasing, false);
    }

    void draw_eq(QPainter* p, const QRect& box, bool playing, const float* levels, const QColor& color) {
        const int count = 5;
        const int gap = 4;
        const int bw = 6;
        const int total = count * bw + (count - 1) * gap;
        const int left = box.left() + std::max(0, (box.width() - total) / 2);
        for (int i = 0; i < count; ++i) {
            const float level = playing && levels != nullptr ? std::max(0.f, std::min(1.f, levels[i])) : 0;
            const int height = 4 + static_cast<int>(level * (box.height() - 5));
            fill_round(p, QRect(left + i * (bw + gap), box.bottom() - height, bw, height), color, 2);
        }
    }

    void draw_summaries(QPainter* p,int w,int h){
        session_->show_summaries(true);
        draw_heading(p,w,QStringLiteral("个人摘要"),QStringLiteral("明确共享 · 只读"),kMeta);
        const auto items=session_->summaries();const int pages=qMax(1,(items.size()+2)/3);summary_page_=qBound(0,summary_page_,pages-1);
        if(items.isEmpty()){
            fill_round(p,QRect(40,200,w-80,240),kCard,16);
            p->setFont(face(32));p->setPen(kInk);
            p->drawText(QRect(72,224,w-144,64),Qt::AlignLeft|Qt::AlignVCenter,session_->is_authenticated()?QStringLiteral("暂无共享摘要"):QStringLiteral("连接中断，摘要已清空"));
            p->setFont(face(25));p->setPen(kMeta);
            p->drawText(QRect(72,304,w-144,80),Qt::AlignLeft|Qt::TextWordWrap,QStringLiteral("这里只显示明确共享到本机的标签与状态。"));
        }
        const QHash<QString,QString> states{{"open","待处理"},{"active","进行中"},{"waiting","等待回应"},{"paused","已暂停"},{"closed","已关闭"},{"abandoned","已放弃"}};
        if(!items.isEmpty()){p->setFont(face(20));p->setPen(kSecondary);p->drawText(QRect(48,kChrome+90,w-96,60),Qt::TextWordWrap,session_->summary_notice());}
        for(int i=summary_page_*3;i<qMin(items.size(),summary_page_*3+3);i++){
            const auto item=items[i].toObject();const int y=kChrome+165+(i%3)*128;
            p->setFont(face(26));p->setPen(kInk);p->drawText(QRect(48,y,w-96,76),Qt::TextWordWrap,item["label"].toString());
            p->setFont(face(18));p->setPen(kMeta);p->drawText(QRect(48,y+80,w-96,36),QStringLiteral("%1 · 原版本 v%2").arg(states.value(item["state"].toString())).arg(item["revision"].toInt()));
        }
        summary_refresh_=QRect(48,h-kNav-88,240,64);summary_previous_=QRect(w-480,h-kNav-88,200,64);summary_next_=QRect(w-264,h-kNav-88,216,64);
        draw_pill(p,summary_refresh_,QStringLiteral("重新读取"),true,false);draw_pill(p,summary_previous_,QStringLiteral("上一页"),false,false);draw_pill(p,summary_next_,QStringLiteral("%1/%2 下一页").arg(summary_page_+1).arg(pages),false,false);
    }
    bool current_hitl(anyvia::display::ActivityRow* out) const {
        for(const auto &row:session_->activities())if(row.status==QLatin1String("unread")&&row.id!=hitl_closed_&&row.title.contains(QStringLiteral("等待你处理"))){*out=row;return true;}
        bool found = false;
        anyvia::display::ActivityRow best;
        for (const auto& row : session_->sources()) {
            if (row.status != QLatin1String("needs_attention") || !row.parent_native_id.isEmpty()) continue;
            if (row.id == hitl_closed_) continue;
            if (!found || row.observed_at > best.observed_at) {
                best = row;
                found = true;
            }
        }
        if (!found) return false;
        *out = best;
        return true;
    }

    QString hitl_copy(const anyvia::display::ActivityRow& task) const {
        if(task.status==QLatin1String("unread")&&!task.body.isEmpty())return task.body;
        for (const auto& act : session_->activities()) {
            if (!act.title.contains(QStringLiteral("等待你处理"))) continue;
            if (act.body.contains(task.title) || act.body.contains(task.source)) return act.body;
        }
        return task.title;
    }

    void draw_hitl(QPainter* p, int w, int h, const anyvia::display::ActivityRow& task) {
        p->setFont(face(16));
        p->setPen(kAmber);
        p->drawText(QRect(kGutter, kChrome + 116, w - kGutter * 2, dim(28)), Qt::AlignLeft, QStringLiteral("等你处理"));
        p->setFont(face(38, QFont::Medium));
        p->setPen(kInk);
        const auto parts = task.title.split(QStringLiteral(" · "));
        p->drawText(QRect(kGutter, kChrome + 156, w - kGutter * 2, dim(120)), Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap,
                    parts.value(0, QStringLiteral("来源任务")));
        QString body = hitl_copy(task);
        if (body == task.title || body == QLatin1String("有更新") || body.trimmed().isEmpty()) {
            body = QStringLiteral("这个任务正在等你选择或输入。说出选项，或直接说明要填的内容。");
        }
        p->setFont(face(24));
        p->setPen(kSecondary);
        p->drawText(QRect(kGutter, kChrome + 290, w - kGutter * 2, dim(240)), Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap, body);
        hitl_voice_ = QRect(kGutter, h - kNav - dim(96), dim(280), dim(64));
        hitl_close_ = QRect(hitl_voice_.right() + 24, h - kNav - dim(96), dim(140), dim(64));
        fill_round(p, hitl_voice_, kAccent, 32);
        p->setPen(kOnAccent);
        p->setFont(face(22));
        p->drawText(hitl_voice_, Qt::AlignCenter, task.status==QLatin1String("unread")?QStringLiteral("标记已读"):QStringLiteral("语音输入"));
        p->setPen(kSecondary);
        p->drawText(hitl_close_, Qt::AlignCenter, QStringLiteral("关闭"));
    }

    void consider_hitl() {
        if (public_standby_ || recording_ || voice_open_ || (focus_experience_ && (focus_home_||page_!=Page::Inbox))) return;
        anyvia::display::ActivityRow hitl;
        if (!current_hitl(&hitl)) {
            hitl_focus_.clear();
            return;
        }
        if (hitl.id == hitl_opened_) return;
        // A new attention request interrupts the background preview without saving it.
        preview_active_ = false;
        motion_picker_ = false;
        hitl_opened_ = hitl.id;
        hitl_focus_ = hitl.id;
        if(!focus_experience_)music_.play_alert(QString::fromStdString(prefs_.hitl_chime));
        page_ = coerce_page(Page::Inbox);
        selected_.clear();
        show_tasks_ = true;
        task_filter_ = QStringLiteral("attention");
    }

    void hit_lock(const QPoint& pt) {
        if (dock_hit_.contains(pt)) {
            if (minimal_hit_.contains(pt)) {
                prefs_.minimal = !prefs_.minimal;
                persist_prefs();
            } else if (music_next_hit_.contains(pt)) {
                music_.next_track();
            } else if (music_play_hit_.contains(pt) || music_hit_.contains(pt)) {
                music_.toggle();
            }
            return;
        }
        if (minimal_hit_.contains(pt)) {
            prefs_.minimal = !prefs_.minimal;
            persist_prefs();
            return;
        }
        if (music_play_hit_.contains(pt) || music_hit_.contains(pt)) {
            music_.toggle();
            return;
        }
        if (music_next_hit_.contains(pt)) {
            music_.next_track();
            return;
        }
        if (task_hit_.contains(pt)) {
            page_ = coerce_page(Page::Inbox);
            show_tasks_ = true;
            task_filter_ = QStringLiteral("all");
            return;
        }
        if (usage_hit_.contains(pt)) {
            page_ = coerce_page(Page::Usage);
            return;
        }
        page_ = coerce_page(Page::Usage);
    }

    void draw_usage(QPainter* p, int w, int h) {
        draw_heading(p, w, QStringLiteral("用量"), QString(), kMeta);
        std::vector<anyvia::display::UsageWindow> windows;
        for (const auto& row : session_->usages()) windows.push_back(to_window(row));
        const auto cards = anyvia::display::usage_cards(windows);
        const auto packed = anyvia::display::usage_pack(cards);
        const QRect body(kGutter, kChrome + 116, w - kGutter * 2, h - kChrome - 116 - kNav - 20);
        if (cards.empty()) {
            p->setFont(face(30, QFont::Light));
            p->setPen(kInk);
            p->drawText(body, Qt::AlignCenter,
                        !session_->is_authenticated()?QStringLiteral("连接中断，等待同步"):session_->daily_ok() ? QStringLiteral("暂无已授权用量") : QStringLiteral("未授予用量查看权限"));
            return;
        }
        if (packed.empty()) return;
        const int row_h = body.height() / static_cast<int>(packed.size());
        int y = body.top();
        for (const auto& row : packed) {
            const int cols = static_cast<int>(row.size());
            const int gap = dim(18);
            const int card_w = (body.width() - gap * (cols - 1)) / cols;
            const bool featured = cols <= 2;
            int x = body.left();
            for (const auto& card : row) {
                const QRect box(x, y, card_w, row_h - dim(18));
                fill_round(p, box, kCard, 18);
                draw_mark(p, QRect(box.left() + dim(featured ? 28 : 22), box.top() + dim(featured ? 24 : 18),
                                   dim(featured ? 34 : 22), dim(featured ? 34 : 22)),
                          QString::fromStdString(card.id));
                p->setFont(face(featured ? 25 : 19, QFont::Medium));
                p->setPen(kInk);
                const QString name = QString::fromStdString(card.name);
                const int name_x = box.left() + dim(featured ? 74 : 52);
                const QFontMetrics name_metrics(p->font());
                const int name_w = name_metrics.horizontalAdvance(name);
                p->drawText(QRect(name_x, box.top() + dim(featured ? 24 : 16), name_w + 4, dim(featured ? 34 : 24)),
                            Qt::AlignVCenter | Qt::AlignLeft, name);
                if (!card.account.empty()) {
                    p->setFont(face(featured ? 18 : 14));
                    p->setPen(kMeta);
                    p->drawText(QRect(name_x + name_w + dim(12), box.top() + dim(featured ? 24 : 16),
                                      box.right() - 16 - (name_x + name_w + dim(12)), dim(featured ? 34 : 24)),
                                Qt::AlignVCenter | Qt::AlignLeft, QString::fromStdString(card.account));
                }
                int ry = box.top() + dim(featured ? 86 : 64);
                for (const auto& line : card.rows) {
                    const auto& item = line.second;
                    const bool token = item.metric == "token_count" || item.window.rfind("money:", 0) == 0;
                    const bool has = item.has_value && !token;
                    QColor tone = kAccent;
                    if (item.stale) tone = kMeta;
                    else if (has && item.value >= 100) tone = kDanger;
                    else if (has && item.value > 90) tone = kAmber;
                    p->setFont(face(featured ? 17 : 16));
                    p->setPen(item.stale ? kMeta : kSecondary);
                    p->drawText(QRect(box.left() + dim(22), ry, dim(70), dim(24)), Qt::AlignVCenter | Qt::AlignLeft,
                                QString::fromStdString(line.first));
                    if (!token) {
                        const QRect bar(box.left() + dim(96), ry + dim(7), box.width() - dim(210), dim(10));
                        fill_round(p, bar, QColor(kLine.red(), kLine.green(), kLine.blue(), 140), 5);
                        if (has && item.value > 0) {
                            fill_round(p, QRect(bar.left(), bar.top(),
                                                std::max(4, static_cast<int>(bar.width() * std::min(1.0, item.value / 100.0))),
                                                bar.height()),
                                       tone, 5);
                        }
                    }
                    p->setFont(face(featured ? 20 : 17, QFont::Medium));
                    p->setPen(item.stale ? kMeta : has && item.value > 90 ? tone : token ? kSecondary : kInk);
                    const QString value = token ? QString::fromStdString(anyvia::display::usage_label(item))
                                                : has ? QString("%1%").arg(static_cast<int>(item.value)) : QStringLiteral("—");
                    p->drawText(QRect(box.right() - dim(108), ry, dim(88), dim(24)), Qt::AlignVCenter | Qt::AlignRight, value);
                    ry += dim(featured ? 32 : 26);
                }
                x += card_w + gap;
            }
            y += row_h;
        }
    }

    struct InboxRow {
        anyvia::display::ActivityRow row;
        int indent = 0;
        int child_count = 0;
    };

    static int status_rank(const QString& status) {
        if (status == QLatin1String("needs_attention")) return 0;
        if (status == QLatin1String("running")) return 1;
        if (status == QLatin1String("completed")) return 2;
        return 3;
    }

    static int source_rank(const anyvia::display::ActivityRow& item) {
        if (item.availability != QLatin1String("healthy")) return 3;
        return status_rank(item.status);
    }

    QVector<InboxRow> nested_sources() const {
        const auto& src = session_->sources();
        QSet<QString> child_ids;
        QHash<QString, QVector<anyvia::display::ActivityRow>> kids;
        const auto key = [](const QString& source, const QString& native) { return source + QLatin1Char(':') + native; };
        for (const auto& item : src) {
            if (item.parent_native_id.isEmpty()) continue;
            const anyvia::display::ActivityRow* parent = nullptr;
            for (const auto& candidate : src) {
                if (candidate.source == item.source && candidate.native_id == item.parent_native_id) {
                    parent = &candidate;
                    break;
                }
            }
            if (parent == nullptr) continue;
            kids[key(parent->source, parent->native_id)].push_back(item);
            child_ids.insert(item.id);
        }
        QVector<anyvia::display::ActivityRow> parents;
        QHash<QString, int> family_rank;
        QHash<QString, QString> family_observed;
        for (const auto& item : src) {
            if (child_ids.contains(item.id)) continue;
            const auto children = kids.value(key(item.source, item.native_id));
            auto has = [&](const QString& status) {
                if (item.status == status) return true;
                for (const auto& child : children) {
                    if (child.status == status) return true;
                }
                return false;
            };
            if (task_filter_ == QLatin1String("attention") && !has(QStringLiteral("needs_attention"))) continue;
            if (task_filter_ == QLatin1String("running") && !has(QStringLiteral("running"))) continue;
            int rank = source_rank(item);
            QString observed = item.observed_at;
            for (const auto& child : children) {
                rank = std::min(rank, source_rank(child));
                if (child.observed_at > observed) observed = child.observed_at;
            }
            family_rank.insert(item.id, rank);
            family_observed.insert(item.id, observed);
            parents.push_back(item);
        }
        std::sort(parents.begin(), parents.end(), [&](const auto& a, const auto& b) {
            const int ra = family_rank.value(a.id, source_rank(a));
            const int rb = family_rank.value(b.id, source_rank(b));
            if (ra != rb) return ra < rb;
            return family_observed.value(a.id) > family_observed.value(b.id);
        });
        QVector<InboxRow> out;
        for (const auto& parent : parents) {
            const auto children = kids.value(key(parent.source, parent.native_id));
            auto shown = parent;
            for (const auto& child : children) {
                if (child.observed_at > shown.observed_at) shown.observed_at = child.observed_at;
            }
            out.push_back({shown, 0, children.size()});
            if (expanded_sources_.contains(parent.id)) {
                for (const auto& child : children) out.push_back({child, 1, 0});
            }
        }
        return out;
    }

    QVector<InboxRow> visible_inbox() const {
        if (show_tasks_) return nested_sources();
        QVector<InboxRow> out;
        for (const auto& row : session_->activities()) {
            if (history_ || !activity_closed(row)) out.push_back({row});
        }
        return out;
    }

    void draw_inbox_tab(QPainter* p, const QRect& rect, const QString& label, int value, bool selected, const QColor& tone) {
        QColor wash = selected ? QColor(tone.red(), tone.green(), tone.blue(), 41) : kCard;
        fill_round(p, rect, wash, 18);
        p->setFont(face(15));
        p->setPen(selected ? tone : kMeta);
        p->drawText(rect.adjusted(14, 0, -36, 0), Qt::AlignVCenter | Qt::AlignLeft, label);
        p->setFont(face(16, QFont::Medium));
        p->setPen(selected ? tone : kInk);
        p->drawText(rect.adjusted(0, 0, -14, 0), Qt::AlignVCenter | Qt::AlignRight, QString::number(value));
    }

    void draw_inbox(QPainter* p, int w, int h) {
        anyvia::display::ActivityRow hitl;
        if (!hitl_focus_.isEmpty() && current_hitl(&hitl) && hitl.id == hitl_focus_) {
            draw_hitl(p, w, h, hitl);
            return;
        }
        if (!selected_.isEmpty() && !show_tasks_) {
            draw_detail(p, w, h);
            return;
        }
        draw_heading(p, w, QStringLiteral("提醒"), QStringLiteral("阅读状态不代表工具审批"), kMeta);
        int unread_n = 0;
        int attention = 0;
        int running = 0;
        for (const auto& row : session_->activities()) {
            if (!activity_closed(row)) unread_n += 1;
        }
        for (const auto& row : session_->sources()) {
            if (row.status == QLatin1String("needs_attention")) attention += 1;
            if (row.status == QLatin1String("running")) running += 1;
        }
        filter_btn_ = QRect(kGutter, kChrome + 116, 118, 36);
        source_btn_ = QRect(kGutter + 128, kChrome + 116, 132, 36);
        all_btn_ = QRect(kGutter + 270, kChrome + 116, 118, 36);
        draw_inbox_tab(p, filter_btn_, QStringLiteral("未读"), unread_n, !show_tasks_ && !history_, kDanger);
        draw_inbox_tab(p, source_btn_, QStringLiteral("待确认"), attention, show_tasks_ && task_filter_ == QLatin1String("attention"),
                       kAmber);
        draw_inbox_tab(p, all_btn_, QStringLiteral("运行中"), running, show_tasks_ && task_filter_ == QLatin1String("running"),
                       kAccent);
        const auto rows = visible_inbox();
        constexpr int per = 16;
        if (inbox_page_ * per >= rows.size() && inbox_page_ > 0) inbox_page_ = 0;
        const QRect list(kGutter, kChrome + 164, w - kGutter * 2, h - kChrome - 164 - kNav - 60);
        inbox_slots_.clear();
        if (rows.isEmpty()) {
            p->setFont(face(26, QFont::Light));
            p->setPen(kSecondary);
            const QString empty = show_tasks_ && task_filter_ == QLatin1String("attention") ? QStringLiteral("当前没有待确认任务")
                                  : show_tasks_ && task_filter_ == QLatin1String("running") ? QStringLiteral("当前没有运行中的任务")
                                  : show_tasks_                                             ? QStringLiteral("近三天没有来源任务")
                                  : history_                                                ? QStringLiteral("当前没有历史事项")
                                                                                            : (!session_->is_authenticated()?QStringLiteral("连接中断，等待同步"):QStringLiteral("当前没有未读事项"));
            p->drawText(list, Qt::AlignCenter, empty);
        } else {
            const int row_h = dim(show_tasks_ ? 72 : 78);
            int y = list.top();
            const int from = inbox_page_ * per;
            for (int i = from; i < rows.size() && i < from + per && y + row_h <= list.bottom(); ++i) {
                const auto& item = rows[i];
                const QRect slot(list.left(), y, list.width(), row_h);
                inbox_slots_.push_back({slot, item.row.id, item.child_count > 0});
                if (show_tasks_) {
                    const auto parts = item.row.title.split(QStringLiteral(" · "));
                    draw_mark(p, QRect(slot.left() + item.indent * dim(28), slot.center().y() - dim(14),
                                       dim(item.indent ? 22 : 28), dim(item.indent ? 22 : 28)),
                              item.row.source);
                    int tx = slot.left() + item.indent * dim(28) + dim(40);
                    if (item.child_count > 0) {
                        p->setFont(face(18));
                        p->setPen(kMeta);
                        const QString mark = expanded_sources_.contains(item.row.id) ? QStringLiteral("▾")
                                                                                    : QStringLiteral("▸ %1").arg(item.child_count);
                        p->drawText(QRect(tx, slot.top(), dim(48), row_h), Qt::AlignVCenter | Qt::AlignLeft, mark);
                        tx += dim(48);
                    }
                    p->setFont(face(item.indent ? 20 : 22));
                    p->setPen(kInk);
                    p->drawText(QRect(tx, slot.top(), slot.width() - tx - dim(160), row_h), Qt::AlignVCenter | Qt::AlignLeft,
                                parts.value(0, QStringLiteral("来源任务")));
                    p->setFont(face(16));
                    p->setPen(kSecondary);
                    p->drawText(QRect(slot.right() - dim(150), slot.top() + dim(12), dim(150), dim(22)),
                                Qt::AlignRight | Qt::AlignVCenter, relative_of(item.row.observed_at));
                    if (parts.size() > 1) {
                        p->setFont(face(14));
                        p->setPen(kMeta);
                        p->drawText(QRect(slot.right() - dim(150), slot.top() + dim(36), dim(150), dim(20)),
                                    Qt::AlignRight | Qt::AlignVCenter, parts.at(1));
                    }
                } else {
                    const auto status = inbox_status_label(item.row);
                    const auto tone = inbox_status_tone(status);
                    fill_round(p, QRect(slot.left(), slot.center().y() - 5, 10, 10), tone, 5);
                    int tx = slot.left() + dim(24);
                    if (!item.row.source.isEmpty()) {
                        p->setFont(face(16));
                        p->setPen(kMeta);
                        p->drawText(QRect(tx, slot.top(), dim(148), row_h), Qt::AlignVCenter | Qt::AlignLeft,
                                    QStringLiteral("来源 %1").arg(item.row.source));
                        tx += dim(156);
                    }
                    p->setFont(face(22));
                    p->setPen(activity_closed(item.row) ? kMeta : kInk);
                    p->drawText(QRect(tx, slot.top(), slot.width() - tx - dim(180), row_h), Qt::AlignVCenter | Qt::AlignLeft,
                                item.row.title);
                    p->setFont(face(17));
                    p->setPen(kMeta);
                    p->drawText(QRect(slot.right() - dim(176), slot.top(), dim(56), row_h), Qt::AlignVCenter | Qt::AlignRight,
                                hhmm_of(item.row.created_at));
                    const QRect chip(slot.right() - dim(108), slot.center().y() - dim(14), dim(100), dim(28));
                    fill_round(p, chip, QColor(tone.red(), tone.green(), tone.blue(), 31), dim(14));
                    p->setFont(face(15));
                    p->setPen(tone);
                    p->drawText(chip, Qt::AlignCenter, status);
                    p->fillRect(slot.left(), slot.bottom(), slot.width(), 1, QColor(kLine.red(), kLine.green(), kLine.blue(), 128));
                }
                y += row_h;
            }
        }
        const int foot = h - kNav - 60;
        p->setFont(face(16));
        p->setPen(kMeta);
        if (!session_->sources().isEmpty()) {
            p->drawText(QRect(kGutter, foot, 200, 60), Qt::AlignVCenter | Qt::AlignLeft,
                        show_tasks_ ? QStringLiteral("来源任务") : QStringLiteral("来源观察"));
            p->setPen(kSecondary);
            p->drawText(QRect(kGutter + 90, foot, 280, 60), Qt::AlignVCenter | Qt::AlignLeft,
                        QStringLiteral("%1 路").arg(session_->sources().size()));
        }
        refresh_btn_ = QRect(w - kGutter - 420, foot, 56, 60);
        next_btn_ = QRect(w - kGutter - 348, foot, 72, 60);
        tasks_btn_ = QRect(w - kGutter - 256, foot, 48, 60);
        history_btn_ = QRect(w - kGutter - 188, foot, 48, 60);
        unread_btn_ = QRect(w - kGutter - 120, foot, 48, 60);
        draw_quiet(p, refresh_btn_, QStringLiteral("刷新"), true);
        draw_quiet(p, next_btn_, QStringLiteral("下一页"), (inbox_page_ + 1) * per < rows.size());
        draw_quiet(p, tasks_btn_, QStringLiteral("任务"), true);
        p->setPen(kQuiet);
        p->drawText(QRect(tasks_btn_.right(), foot, 16, 60), Qt::AlignCenter, QStringLiteral("·"));
        draw_quiet(p, history_btn_, QStringLiteral("历史"), true);
        p->setPen(kQuiet);
        p->drawText(QRect(history_btn_.right(), foot, 16, 60), Qt::AlignCenter, QStringLiteral("·"));
        draw_quiet(p, unread_btn_, QStringLiteral("未读"), true);
    }

    void draw_detail(QPainter* p, int w, int h) {
        draw_heading(p, w, QStringLiteral("事项详情"), QString(), kMeta);
        anyvia::display::ActivityRow found;
        for (const auto& row : session_->activities()) {
            if (row.id == selected_) found = row;
        }
        p->setFont(face(17));
        p->setPen(kMeta);
        p->drawText(QRect(kGutter, kChrome + 116, 400, dim(28)), Qt::AlignLeft, QStringLiteral("打开不会自动已读"));
        p->drawText(QRect(w - kGutter - 120, kChrome + 116, 120, dim(28)), Qt::AlignRight, hhmm_of(found.created_at));
        p->setFont(face(38, QFont::Medium));
        p->setPen(kInk);
        p->drawText(QRect(kGutter, kChrome + 160, w - kGutter * 2, dim(120)), Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap,
                    found.title);
        p->setFont(face(24));
        p->setPen(kSecondary);
        p->drawText(QRect(kGutter, kChrome + 300, w - kGutter * 2, dim(180)), Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap,
                    found.body);
        read_btn_ = QRect(kGutter, h - kNav - dim(88), dim(220), dim(64));
        back_btn_ = QRect(kGutter + dim(246), h - kNav - dim(88), dim(120), dim(64));
        const bool unread = !activity_closed(found);
        fill_round(p, read_btn_, unread ? kButtonFill : kCard, 12);
        p->setFont(face(24));
        p->setPen(unread ? kButtonText : kQuiet);
        p->drawText(read_btn_, Qt::AlignCenter, unread ? QStringLiteral("标为已读") : QStringLiteral("已标为已读"));
        p->setPen(kSecondary);
        p->drawText(back_btn_, Qt::AlignVCenter | Qt::AlignLeft, QStringLiteral("关闭"));
    }

    void hit_inbox(const QPoint& pt) {
        anyvia::display::ActivityRow hitl;
        if (!hitl_focus_.isEmpty() && current_hitl(&hitl) && hitl.id == hitl_focus_) {
            if (hitl_voice_.contains(pt)) {
                if(hitl.status==QLatin1String("unread")){session_->mark_read(hitl.id);hitl_focus_.clear();return;}
                voice_open_ = true;
                session_->refresh_projects();
                start_talk();
                return;
            }
            if (hitl_close_.contains(pt)) {
                hitl_closed_ = hitl.id;
                hitl_focus_.clear();
                page_ = coerce_page(Page::Standby);
                return;
            }
            return;
        }
        if (!selected_.isEmpty() && !show_tasks_) {
            if (back_btn_.contains(pt)) selected_.clear();
            else if (read_btn_.contains(pt)) session_->mark_read(selected_);
            return;
        }
        if (filter_btn_.contains(pt)) {
            show_tasks_ = false;
            history_ = false;
            inbox_page_ = 0;
            selected_.clear();
            return;
        }
        if (source_btn_.contains(pt)) {
            show_tasks_ = true;
            task_filter_ = QStringLiteral("attention");
            inbox_page_ = 0;
            selected_.clear();
            return;
        }
        if (all_btn_.contains(pt)) {
            show_tasks_ = true;
            task_filter_ = QStringLiteral("running");
            inbox_page_ = 0;
            selected_.clear();
            return;
        }
        if (refresh_btn_.contains(pt)) {
            inbox_page_ = 0;
            session_->refresh();
            return;
        }
        if (next_btn_.contains(pt)) inbox_page_ += 1;
        if (tasks_btn_.contains(pt)) {
            show_tasks_ = true;
            task_filter_ = QStringLiteral("all");
            inbox_page_ = 0;
            return;
        }
        if (history_btn_.contains(pt)) {
            show_tasks_ = false;
            history_ = true;
            inbox_page_ = 0;
            return;
        }
        if (unread_btn_.contains(pt)) {
            show_tasks_ = false;
            history_ = false;
            inbox_page_ = 0;
            return;
        }
        for (const auto& slot : inbox_slots_) {
            if (!slot.rect.contains(pt)) continue;
            if (show_tasks_) {
                if (slot.expandable) {
                    if (expanded_sources_.contains(slot.id)) expanded_sources_.remove(slot.id);
                    else expanded_sources_.insert(slot.id);
                }
                return;
            }
            selected_ = slot.id;
            return;
        }
    }

    void draw_settings(QPainter* p,int w,int h) {
        draw_heading(p,w,QStringLiteral("设置"),QString(),kMeta);
        const int cw=(w-96)/2,l=40,r=l+cw+16,top=176,bottom=416;
        auto label=[&](QRect box,const QString& text,int size,const QColor& color){p->setFont(face(size));p->setPen(color);p->drawText(box,Qt::AlignLeft|Qt::AlignVCenter,QFontMetrics(p->font()).elidedText(text,Qt::ElideRight,box.width()));};
        auto group=[&](int x,int y,int height,const QString& title){fill_round(p,QRect(x,y,cw,height),kCard,16);label(QRect(x+16,y+8,cw-32,40),title,25,kAccent);};
        group(l,top,224,QStringLiteral("显示与阅读"));
        style_row_[0]=QRect(l+cw-264,top+4,120,44);style_row_[1]=QRect(l+cw-136,top+4,120,44);
        draw_pill(p,style_row_[0],QStringLiteral("简约"),prefs_.style!="console",false);draw_pill(p,style_row_[1],QStringLiteral("控制台"),prefs_.style=="console",false);
        const anyvia::display::DisplaySkin skins[]={anyvia::display::DisplaySkin::Night,anyvia::display::DisplaySkin::Mist,anyvia::display::DisplaySkin::Matrix};
        const int sw=(cw-48)/3;
        for(int i=0;i<3;i++){skin_row_[i]=QRect(l+16+i*(sw+8),top+56,sw,48);draw_pill(p,skin_row_[i],QString::fromUtf8(anyvia::display::skin_title(skins[i])),prefs_.skin==skins[i],false);}
        font_btn_=QRect(l+16,top+116,cw-32,48);pages_btn_=QRect(l+16,top+172,cw-32,48);
        draw_setting_row(p,font_btn_,QStringLiteral("字号"),font_step_label(prefs_.font_step),true);
        draw_setting_row(p,pages_btn_,QStringLiteral("页面"),QStringLiteral("显隐 / 排序"),true);
        group(r,top,224,QStringLiteral("待机与闲置"));
        motion_btn_=QRect(r+16,top+56,cw-32,48);idle_btn_=QRect(r+16,top+116,cw-32,48);wake_btn_=QRect(r+16,top+172,cw-32,48);
        draw_setting_row(p,motion_btn_,QStringLiteral("待机布局"),QStringLiteral("编辑组件"),true);
        draw_setting_row(p,idle_btn_,QStringLiteral("闲置时间"),QString::fromStdString(anyvia::display::idle_label(idle_sec_)),true);
        draw_setting_row(p,wake_btn_,QStringLiteral("唤醒提示音"),prefs_.wake_chime?QStringLiteral("开"):QStringLiteral("关"),true);
        group(l,bottom,h-kNav-8-bottom,QStringLiteral("连接与设备"));
        label(QRect(l+cw-208,bottom+8,192,40),session_->is_authenticated()?QStringLiteral("已连接"):session_->paired()?QStringLiteral("等待重连"):QStringLiteral("尚未配对"),22,kMeta);
        const auto endpoint=anyvia::display::parse_endpoint(endpoint_.toStdString());
        label(QRect(l+16,bottom+56,cw-32,40),endpoint?QString::fromStdString(endpoint->host+":"+std::to_string(endpoint->port)):endpoint_,25,kInk);
        const int bw=(cw-48)/3;
        pair_btn_=QRect(l+16,bottom+108,bw,56);restore_btn_=QRect(l+24+bw,bottom+108,bw,56);clear_btn_=QRect(l+32+2*bw,bottom+108,bw,56);
        draw_pill(p,pair_btn_,QStringLiteral("请求配对"),false,false);draw_pill(p,restore_btn_,QStringLiteral("恢复配对"),false,false);
        draw_pill(p,clear_btn_,clear_armed_?QStringLiteral("确认清除"):QStringLiteral("清除配对"),false,false);
        label(QRect(l+16,bottom+180,cw-32,36),QStringLiteral("Anyvia · GM800 · 1280 × 800"),22,kMeta);
        refresh_btn_=QRect(l+cw-184,bottom+220,168,48);draw_pill(p,refresh_btn_,QStringLiteral("刷新连接"),false,false);
        label(QRect(l+16,bottom+220,cw-216,48),session_->pairing_code().isEmpty()?QStringLiteral("配对需在电脑确认"):QStringLiteral("配对码 ")+session_->pairing_code(),22,kSecondary);
        group(r,bottom,h-kNav-8-bottom,QStringLiteral("声音与媒体"));
        const auto music=music_.status();
        const QString media=music.available?(music.track.isEmpty()?music.status:QString::fromStdString(anyvia::display::track_title(music.track.toStdString()))):QStringLiteral("暂无本地音乐");
        label(QRect(r+16,bottom+56,cw-32,40),media,25,kInk);
        music_prev_=music_next_=music_shuffle_=music_play_=music_down_=music_up_=QRect();
        if(music.available){
            music_prev_=QRect(r+16,bottom+108,96,56);music_next_=QRect(r+120,bottom+108,96,56);
            music_shuffle_=QRect(r+224,bottom+108,96,56);music_play_=QRect(r+328,bottom+108,104,56);
            music_down_=QRect(r+440,bottom+108,56,56);music_up_=QRect(r+504,bottom+108,56,56);
            draw_pill(p,music_prev_,QStringLiteral("上一组"),false,false);draw_pill(p,music_next_,QStringLiteral("下一组"),false,false);
            draw_pill(p,music_shuffle_,music.shuffle?QStringLiteral("随机"):QStringLiteral("顺序"),false,false);draw_pill(p,music_play_,music.playing?QStringLiteral("暂停"):QStringLiteral("播放"),true,false);
            draw_pill(p,music_down_,QStringLiteral("−"),false,false);draw_pill(p,music_up_,QStringLiteral("+"),false,false);
        }
        photos_btn_=QRect(r+16,bottom+180,cw-32,40);hitl_chime_btn_=QRect(r+16,bottom+228,cw-32,40);
        draw_setting_row(p,photos_btn_,QStringLiteral("闲置照片"),photos_.isEmpty()?QStringLiteral("无照片"):prefs_.photos?QStringLiteral("开"):QStringLiteral("关"),!photos_.isEmpty());
        draw_setting_row(p,hitl_chime_btn_,QStringLiteral("待处理音效"),QString::fromUtf8(anyvia::display::hitl_chime_label(prefs_.hitl_chime)),true);
    }

    void draw_setting_row(QPainter* p, const QRect& row, const QString& label, const QString& value, bool enabled) {
        fill_round(p, row, kBg, 10);
        auto font=face(24);font.setPixelSize(qMin(font.pixelSize(),row.height()-10));p->setFont(font);
        p->setPen(enabled ? kSecondary : kQuiet);
        p->drawText(row.adjusted(16, 0, -16, 0), Qt::AlignVCenter | Qt::AlignLeft, label);
        p->setPen(enabled ? kAccent : kQuiet);
        p->drawText(row.adjusted(16, 0, -16, 0), Qt::AlignVCenter | Qt::AlignRight, value);
    }

    void hit_settings(const QPoint& pt) {
        for(int i=0;i<2;i++)if(style_row_[i].contains(pt)){set_console(i==1);return;}
        if (pair_btn_.contains(pt)) {
            clear_armed_ = false;
            session_->request_pair();
            if (!session_->paired()) { public_standby_ = false; page_ = coerce_page(Page::Usage); }
            return;
        }
        if (restore_btn_.contains(pt)) {
            clear_armed_ = false;
            session_->start(session_->endpoint());
            return;
        }
        if (clear_btn_.contains(pt)) {
            if (!clear_armed_) clear_armed_ = true;
            else {
                clear_armed_ = false;
                session_->clear_pair();
            }
            return;
        }
        if (refresh_btn_.contains(pt)) {
            session_->refresh();
            return;
        }
        const anyvia::display::DisplaySkin skins[] = {
            anyvia::display::DisplaySkin::Night,
            anyvia::display::DisplaySkin::Mist,
            anyvia::display::DisplaySkin::Matrix,
        };
        for (int i = 0; i < 3; ++i) {
            if (skin_row_[i].contains(pt)) {
                set_skin(skins[i]);
                return;
            }
        }
        if (idle_btn_.contains(pt)) {
            idle_sec_ = anyvia::display::cycle_idle(idle_sec_);
            persist_prefs();
            return;
        }
        if (photos_btn_.contains(pt) && !photos_.isEmpty()) {
            prefs_.photos = !prefs_.photos;
            if (!prefs_.photos && prefs_.motion == "photos") prefs_.motion = "none";
            else if (prefs_.photos && prefs_.motion == "none") prefs_.motion = "photos";
            reload_cover();
            persist_prefs();
            return;
        }
        if (wake_btn_.contains(pt)) {
            prefs_.wake_chime = !prefs_.wake_chime;
            persist_prefs();
            return;
        }
        if (hitl_chime_btn_.contains(pt)) {
            prefs_.hitl_chime = anyvia::display::cycle_hitl_chime(prefs_.hitl_chime);
            persist_prefs();
            music_.play_alert(QString::fromStdString(prefs_.hitl_chime));
            return;
        }
        if (font_btn_.contains(pt)) {
            // -1 → 0 → +1 → +2 → +3 循环
            prefs_.font_step = prefs_.font_step >= 3 ? -1 : prefs_.font_step + 1;
            apply_font_scale(prefs_.font_step);
            persist_prefs();
            update();
            return;
        }
        if (pages_btn_.contains(pt)) {
            pages_editor_ = true;
            return;
        }
        if (motion_btn_.contains(pt)) {
            if (focus_experience_) ambient_studio_.beginEditing();
            else motion_picker_ = true;
            update();
            return;
        }
        if (music_prev_.contains(pt)) music_.prev_folder();
        else if (music_next_.contains(pt)) music_.next_folder();
        else if (music_shuffle_.contains(pt)) music_.toggle_shuffle();
        else if (music_play_.contains(pt)) music_.toggle();
        else if (music_down_.contains(pt)) music_.volume_down();
        else if (music_up_.contains(pt)) music_.volume_up();
    }

    // 待机背景选择器：八宫格预览图多选一，点选进入全屏预览，「应用」生效、「返回」还原。
    static constexpr int kMotionPresetCount = 8;

    static const anyvia::display::StandbyMotion* motion_presets() {
        static const anyvia::display::StandbyMotion presets[kMotionPresetCount] = {
            anyvia::display::StandbyMotion::Photos, anyvia::display::StandbyMotion::Tide,
            anyvia::display::StandbyMotion::Drift,  anyvia::display::StandbyMotion::Orbit,
            anyvia::display::StandbyMotion::Chimes, anyvia::display::StandbyMotion::Lanterns,
            anyvia::display::StandbyMotion::Loop,   anyvia::display::StandbyMotion::None,
        };
        return presets;
    }

    void draw_motion_picker(QPainter* p, int w, int h) {
        draw_chrome(p, w);
        p->setFont(face(38, QFont::DemiBold));
        p->setPen(kInk);
        p->drawText(QRect(kGutter, kChrome + 28, 300, dim(60)), Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("待机背景"));
        p->setFont(face(16));
        p->setPen(kMeta);
        p->drawText(QRect(kGutter + 260, kChrome + 28, w - kGutter * 2 - 420, dim(60)),
                    Qt::AlignVCenter | Qt::AlignLeft, QStringLiteral("点选进入全屏预览，应用后生效"));
        motion_done_ = QRect(w - kGutter - 140, kChrome + 30, 140, dim(56));
        fill_round(p, motion_done_, kButtonFill, 18);
        p->setFont(face(19));
        p->setPen(kButtonText);
        p->drawText(motion_done_, Qt::AlignCenter, QStringLiteral("完成"));

        const auto current = anyvia::display::motion_from_id(prefs_.motion);
        // 自适应行列：列数随宽度增长（目标卡宽 ≥274，宽屏多列、窄屏少列），
        // 行高放不下时加列压行，8 张预览始终全部可见（对齐 artifacts 索引页的 auto-fit 网格）。
        const int gap = 24;
        const int avail_w = w - kGutter * 2;
        const int grid_top = kChrome + 116;
        const int grid_h = h - grid_top - kNav - 16;
        int cols = std::max(2, (avail_w + gap) / (274 + gap));
        while (cols < kMotionPresetCount) {
            const int try_w = (avail_w - gap * (cols - 1)) / cols;
            const int try_h = qRound(try_w * 171.0 / 274.0) + dim(46);
            const int rows = (kMotionPresetCount + cols - 1) / cols;
            if (rows * try_h + (rows - 1) * gap <= grid_h) break;
            ++cols;
        }
        const int card_w = (avail_w - gap * (cols - 1)) / cols;
        const int thumb_h = qRound(card_w * 171.0 / 274.0);
        const int card_h = thumb_h + dim(46);
        const int x0 = kGutter + (avail_w - (card_w * cols + gap * (cols - 1))) / 2;
        for (int i = 0; i < kMotionPresetCount; ++i) {
            const auto preset = motion_presets()[i];
            const QRect card(x0 + (i % cols) * (card_w + gap), grid_top + (i / cols) * (card_h + gap), card_w, card_h);
            motion_cards_[i] = card;
            fill_round(p, card, kCard, 18);
            const QRect thumb(card.left() + 10, card.top() + 10, card_w - 20, thumb_h - 20);
            QImage img = anyvia::display::motion_preview_image(preset);
            if (img.isNull() && preset == anyvia::display::StandbyMotion::Photos && !cover_.isNull()) img = cover_;
            if (!img.isNull()) {
                const QImage scaled = img.scaled(thumb.size(), Qt::KeepAspectRatioByExpanding, Qt::SmoothTransformation);
                p->save();
                QPainterPath clip;
                clip.addRoundedRect(thumb, 12, 12);
                p->setClipPath(clip);
                p->drawImage(thumb, scaled);
                p->restore();
            } else {
                fill_round(p, thumb, kBg, 12);
            }
            const bool selected = preset == current;
            if (selected) {
                p->setPen(QPen(kAccent, 2));
                p->setBrush(Qt::NoBrush);
                p->drawRoundedRect(card, 18, 18);
            }
            p->setFont(face(16));
            p->setPen(selected ? kAccent : kSecondary);
            p->drawText(QRect(card.left(), thumb.bottom() + 2, card_w, card_h - thumb_h - 20),
                        Qt::AlignHCenter | Qt::AlignVCenter,
                        QString::fromUtf8(anyvia::display::motion_title(preset)));
        }
    }

    void hit_motion_picker(const QPoint& pt) {
        if (motion_done_.contains(pt)) {
            motion_picker_ = false;
            return;
        }
        for (int i = 0; i < kMotionPresetCount; ++i) {
            if (!motion_cards_[i].contains(pt)) continue;
            if (!session_->is_authenticated() || page_index(Page::Standby) < 0) {
                // 未连接认证或待机页被隐藏时没有已同步的待机页可预览，保持即时生效。
                prefs_.motion = anyvia::display::motion_id(motion_presets()[i]);
                if (prefs_.motion == "photos") { prefs_.photos = true; reload_cover(); }
                persist_prefs();
                motion_picker_ = false;
                return;
            }
            // 点选只进入全屏预览并切到待机页；「应用」才保存，「返回」还原并回到选择器。
            preview_motion_ = anyvia::display::motion_id(motion_presets()[i]);
            motion_picker_ = false;
            preview_active_ = true;
            page_ = coerce_page(Page::Standby);
            return;
        }
    }

    // 全屏预览浮层：底部居中「应用/返回」胶囊；预览期间其他触摸被吞掉。
    void draw_preview_overlay(QPainter* p, int w, int h) {
        const auto motion = effective_motion();
        const int btn_w = 150;
        const int btn_h = dim(56);
        const int pad = 14;
        const int btn_gap = 16;
        const int pill_w = pad * 2 + btn_w * 2 + btn_gap;
        const int pill_h = pad * 2 + btn_h;
        const int pill_x = (w - pill_w) / 2;
        const int pill_y = h - kNav - 14 - pill_h - 30;
        p->setFont(face(15));
        p->setPen(kInk);
        p->drawText(QRect(pill_x, pill_y - 28, pill_w, 22), Qt::AlignHCenter | Qt::AlignVCenter,
                    QStringLiteral("正在预览待机背景 · ") + QString::fromUtf8(anyvia::display::motion_title(motion)));
        fill_round(p, QRect(pill_x, pill_y, pill_w, pill_h), QColor(7, 11, 18, 208), 26);
        p->setPen(QPen(QColor(255, 255, 255, 36), 1));
        p->setBrush(Qt::NoBrush);
        p->drawRoundedRect(QRect(pill_x, pill_y, pill_w, pill_h), 26, 26);
        preview_back_ = QRect(pill_x + pad, pill_y + pad, btn_w, btn_h);
        preview_apply_ = QRect(preview_back_.right() + 1 + btn_gap, pill_y + pad, btn_w, btn_h);
        fill_round(p, preview_back_, QColor(255, 255, 255, 26), btn_h / 2);
        p->setFont(face(19));
        p->setPen(kInk);
        p->drawText(preview_back_, Qt::AlignCenter, QStringLiteral("返回"));
        fill_round(p, preview_apply_, kAccent, btn_h / 2);
        p->setPen(kOnAccent);
        p->drawText(preview_apply_, Qt::AlignCenter, QStringLiteral("应用"));
    }

    // 页面编辑器：每行 [序号][名称][上移][下移][显示/隐藏]，遍历页面注册表生成。
    void draw_pages_editor(QPainter* p, int w, int h) {
        draw_chrome(p, w);
        p->setFont(face(38, QFont::DemiBold));
        p->setPen(kInk);
        p->drawText(QRect(kGutter, kChrome + 28, 140, dim(60)), Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("页面"));
        p->setFont(face(16));
        p->setPen(kMeta);
        p->drawText(QRect(kGutter + 160, kChrome + 28, w - kGutter * 2 - 320, dim(60)),
                    Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("勾选展示，用上移/下移调整顺序；侧滑与页码按此顺序切换，新页面自动列入。"));
        pages_done_ = QRect(w - kGutter - 140, kChrome + 30, 140, dim(56));
        fill_round(p, pages_done_, kButtonFill, 18);
        p->setFont(face(19));
        p->setPen(kButtonText);
        p->drawText(pages_done_, Qt::AlignCenter, QStringLiteral("完成"));

        const auto order = effective_order(prefs_);
        const int row_h = dim(62);
        const int gap = dim(12);
        int y = kChrome + 116;
        for (size_t i = 0; i < order.size() && i < kPageRowsCap; ++i) {
            const PageDef* def = order[i];
            const bool shown = !page_hidden(prefs_, def);
            const QRect row(kGutter, y, w - kGutter * 2, row_h);
            fill_round(p, row, kCard, 18);
            p->setFont(face(20, QFont::DemiBold));
            p->setPen(shown ? kAccent : kQuiet);
            p->drawText(QRect(row.left() + 24, row.top(), 64, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        QStringLiteral("#%1").arg(i + 1));
            p->setPen(shown ? kInk : kMeta);
            p->drawText(QRect(row.left() + 96, row.top(), 320, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        QString::fromUtf8(def->title));
            page_up_[i] = QRect(row.right() - 320, row.top() + (row_h - 44) / 2, 80, 44);
            page_down_[i] = QRect(row.right() - 232, row.top() + (row_h - 44) / 2, 80, 44);
            page_toggle_[i] = QRect(row.right() - 136, row.top() + (row_h - 44) / 2, 112, 44);
            fill_round(p, page_up_[i], kBg, 12);
            fill_round(p, page_down_[i], kBg, 12);
            fill_round(p, page_toggle_[i], shown ? kAccent : kBg, 12);
            p->setFont(face(17));
            p->setPen(i == 0 ? kQuiet : kSecondary);
            p->drawText(page_up_[i], Qt::AlignCenter, QStringLiteral("上移"));
            p->setPen(i + 1 == order.size() ? kQuiet : kSecondary);
            p->drawText(page_down_[i], Qt::AlignCenter, QStringLiteral("下移"));
            p->setPen(shown ? kOnAccent : kMeta);
            p->drawText(page_toggle_[i], Qt::AlignCenter,
                        def->can_hide ? (shown ? QStringLiteral("显示") : QStringLiteral("隐藏"))
                                      : QStringLiteral("常驻"));
            y += row_h + gap;
        }
        p->setFont(face(15));
        p->setPen(kMeta);
        p->drawText(QRect(kGutter, y + 10, w - kGutter * 2, 26), Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("待机页隐藏后：闲置超时不再切走，时钟键回到第一个可见页。"));
    }

    void persist_page_order(const std::vector<const PageDef*>& order) {
        prefs_.page_order.clear();
        for (const PageDef* def : order) prefs_.page_order.push_back(def->id);
        persist_prefs();
    }

    void hit_pages_editor(const QPoint& pt) {
        if (pages_done_.contains(pt)) {
            pages_editor_ = false;
            return;
        }
        auto order = effective_order(prefs_);
        for (size_t i = 0; i < order.size() && i < kPageRowsCap; ++i) {
            const PageDef* def = order[i];
            if (page_up_[i].contains(pt) && i > 0) {
                std::swap(order[i - 1], order[i]);
                persist_page_order(order);
                return;
            }
            if (page_down_[i].contains(pt) && i + 1 < order.size()) {
                std::swap(order[i], order[i + 1]);
                persist_page_order(order);
                return;
            }
            if (page_toggle_[i].contains(pt) && def->can_hide) {
                const auto it = std::find(prefs_.page_hidden.begin(), prefs_.page_hidden.end(), def->id);
                if (it == prefs_.page_hidden.end()) prefs_.page_hidden.push_back(def->id);
                else prefs_.page_hidden.erase(it);
                persist_prefs();
                page_ = coerce_page(page_);
                return;
            }
        }
    }

    void draw_voice_header(QPainter* p,int w,const QString& title){
        voice_back_btn_=QRect(416,24,112,64);draw_pill(p,voice_back_btn_,QStringLiteral("返回"),false,false);
        anyvia::display::paint_anyvia_mark(p,QRect(40,37,48,38),kBg.lightness()>140);
        p->setFont(raw_face(32));p->setPen(kInk);p->drawText(QRect(100,24,300,64),Qt::AlignLeft|Qt::AlignVCenter,QStringLiteral("Anyvia"));
        p->fillRect(40,104,w-80,1,kLine);p->setFont(raw_face(32));if(prefs_.style=="console")anyvia::display::console_title(*p,QRect(40,116,440,56),title,anyvia::display::display_palette(prefs_.skin,true));else p->drawText(QRect(40,116,w-360,56),Qt::AlignLeft|Qt::AlignVCenter,title);
    }

    void draw_voice(QPainter* p, const QRect& full) {
        struct FinalOverlay { ShellWindow* self; QPainter* painter; QRect area; ~FinalOverlay(){self->draw_draft_discard(painter,area);} } overlay{this,p,full};
        apply_colors(prefs_.skin,prefs_.style=="console");
        p->fillRect(full, kBg);
        if(prefs_.style=="console")anyvia::display::console_frame(*p,full.width(),full.height(),anyvia::display::display_palette(prefs_.skin,true));
        const auto ui = session_->voice_ui();
        if (focus_experience_ && focus_select_target_ && personal_picker_ && ui != anyvia::display::VoiceUi::Draft) {
            draw_voice_header(p,full.width(),QStringLiteral("选择接收方"));
            personal_exit_=QRect(full.width()-168,24,128,64);
            draw_pill(p,personal_exit_,QStringLiteral("待机"),false,false);
            personal_hits_.clear(); personal_ids_.clear(); project_hit_count_=0;
            const auto inputs=session_->personal_inputs();
            const auto projects=session_->projects();
            const int total=inputs.size()+projects.size();
            const int pages=qMax(1,(total+2)/3); personal_picker_page_=qBound(0,personal_picker_page_,pages-1);
            for (int index=personal_picker_page_*3; index<qMin(total,personal_picker_page_*3+3); ++index) {
                if (index>=inputs.size()) {
                    const auto item=projects.at(index-inputs.size()).toObject();
                    const QRect row(48,200+(index%3)*148,full.width()-96,128);
                    fill_round(p,row,kCard,16);p->setPen(kInk);p->setFont(face(24));
                    p->drawText(row.adjusted(20,12,-20,-12),Qt::AlignLeft|Qt::AlignVCenter|Qt::TextWordWrap,
                        QStringLiteral("%1\n本机 Agent · 已授权项目 · 转写后确认发送").arg(item["name"].toString()));
                    project_ids_[project_hit_count_]=item["id"].toString();
                    project_revisions_[project_hit_count_]=item["workspace_revision"].toString();
                    project_names_[project_hit_count_]=item["name"].toString();
                    project_hits_[project_hit_count_++]=row;
                    continue;
                }
                const auto item=inputs[index].toObject(), target=item["target"].toObject(), scope=item["caseScope"].toObject(), cost=item["perSubmission"].toObject();
                const QRect row(48,200+(index%3)*148,full.width()-96,128);
                fill_round(p,row,kCard,16); p->setPen(kInk); p->setFont(raw_face(qBound(25,25+g_font_step,28)));
                const QString budget=cost["costUnit"].toString()=="prompt-request" ? QStringLiteral("最多 1 次请求")
                    : QStringLiteral("最多 US$ %1").arg(cost["maxCostMicros"].toDouble()/1000000.0,0,'f',3);
                const QString label=QStringLiteral("%1 · 事项版本 %2\n%3 · %4\n%5 · 点击后可展开完整许可")
                    .arg(item["label"].toString(),QString::number(scope["caseRevision"].toDouble(),'f',0),target["provider"].toString(),target["hostId"].toString(),budget);
                p->drawText(row.adjusted(20,12,-20,-12),Qt::AlignLeft|Qt::AlignVCenter|Qt::TextWordWrap,label);
                personal_hits_.append(row); personal_ids_.append(item["id"].toString());
            }
            if (total==0) {
                p->setFont(face(26)); p->drawText(QRect(64,216,full.width()-128,240),Qt::TextWordWrap,
                    QStringLiteral("没有可用接收方。\n请在本人端授予本机具体事项或项目。"));
            }
            personal_refresh_=QRect(48,full.height()-104,240,72);
            personal_legacy_=QRect(304,full.height()-104,260,72);
            personal_previous_=QRect(full.width()-464,full.height()-104,184,72);
            personal_next_=QRect(full.width()-264,full.height()-104,216,72);
            draw_pill(p,personal_refresh_,session_->personal_pending()?QStringLiteral("核对原请求"):QStringLiteral("重新读取"),true,false);
            draw_pill(p,personal_legacy_,QStringLiteral("项目与会话"),false,false);
            draw_pill(p,personal_previous_,QStringLiteral("上一页"),false,false);
            draw_pill(p,personal_next_,QStringLiteral("%1/%2 下一页").arg(personal_picker_page_+1).arg(pages),false,false);
            p->setPen(kMeta); p->setFont(face(16));
            p->drawText(QRect(48,full.height()-176,full.width()-96,64),Qt::TextWordWrap,session_->personal_notice());
            return;
        }
        if (focus_experience_ && !focus_select_target_ && ui != anyvia::display::VoiceUi::Draft && ui != anyvia::display::VoiceUi::Confirm) {
            draw_focus(p, full.width(), full.height());
            return;
        }
        if (ui==anyvia::display::VoiceUi::Confirm && focus_experience_ && !recording_) {
            draw_voice_header(p,full.width(),QStringLiteral("需要你确认"));
            fill_round(p,QRect(40,184,full.width()-80,64),kButtonFill,12);
            p->setFont(face(25));p->setPen(kInk);p->drawText(QRect(64,184,full.width()-128,64),Qt::AlignLeft|Qt::AlignVCenter,session_->confirm_target());
            p->setPen(kMeta);p->drawText(QRect(40,280,328,40),Qt::AlignLeft|Qt::AlignVCenter,QStringLiteral("识别原话"));
            const auto words=paginate_text(session_->transcript(),face(25),328,220);
            p->setPen(kSecondary);p->drawText(QRect(40,328,328,220),Qt::AlignTop|Qt::TextWordWrap,words.first());
            fill_round(p,QRect(416,272,full.width()-456,280),kCard,16);
            confirm_pages_=paginate_text(session_->confirm_question(),face(29),full.width()-520,216);
            confirm_page_=qBound(0,confirm_page_,confirm_pages_.size()-1);
            p->setFont(face(29));p->setPen(kInk);p->drawText(QRect(448,304,full.width()-520,216),Qt::AlignTop|Qt::TextWordWrap,confirm_pages_.at(confirm_page_));
            confirm_previous_=QRect(416,568,176,56);confirm_next_=QRect(608,568,216,56);
            if(confirm_pages_.size()>1){draw_pill(p,confirm_previous_,QStringLiteral("上一页"),false,false);draw_pill(p,confirm_next_,QStringLiteral("%1/%2 下一页").arg(confirm_page_+1).arg(confirm_pages_.size()),false,false);}
            p->setFont(face(22));p->setPen(kMeta);p->drawText(QRect(40,full.height()-180,full.width()-80,40),Qt::AlignLeft|Qt::AlignVCenter,QStringLiteral("只有点击确认才会执行这项操作。"));
            no_btn_=QRect(full.width()-800,full.height()-116,344,72);ok_btn_=QRect(full.width()-384,full.height()-116,344,72);
            draw_pill(p,no_btn_,QStringLiteral("取消"),true,false);draw_pill(p,ok_btn_,QStringLiteral("确认"),false,false);return;
        }
        if (ui==anyvia::display::VoiceUi::Draft) {
            if(reviewed_draft_!=session_->transcript()){reviewed_draft_=session_->transcript();review_page_=0;}
            const int body_height=draft_editing_?152:full.height()-456;
            review_pages_=paginate_text(reviewed_draft_,face(29),full.width()-128,body_height-32);
            const int pages=qMax(1,review_pages_.size());review_page_=qBound(0,review_page_,pages-1);
            draw_voice_header(p,full.width(),QStringLiteral("核对后发送"));
            draft_edit_btn_=QRect(full.width()-200,116,160,56);p->setFont(face(22));p->setPen(kMeta);p->drawText(draft_edit_btn_,Qt::AlignCenter,draft_editing_?QStringLiteral("收起键盘"):QStringLiteral("显示键盘"));
            fill_round(p,QRect(40,184,full.width()-80,64),kButtonFill,12);p->setFont(face(25));p->setPen(kInk);
            p->drawText(QRect(64,184,full.width()-128,64),Qt::AlignLeft|Qt::AlignVCenter,focus_target_label_.isEmpty()?QStringLiteral("录音时所选接收方"):focus_target_label_);
            fill_round(p,QRect(40,264,full.width()-80,body_height),kCard,16);p->setFont(face(29));p->setPen(kInk);
            p->drawText(QRect(64,280,full.width()-128,body_height-32),Qt::AlignTop|Qt::TextWordWrap,review_pages_.at(review_page_));
            draft_keys_.clear();draft_key_values_.clear();draft_continue_btn_=QRect();
            if(draft_editing_){
                const QStringList rows{QStringLiteral("1234567890"),QStringLiteral("qwertyuiop"),QStringLiteral("asdfghjkl"),QStringLiteral("zxcvbnm,.?")};
                const int key_w=(full.width()-80)/10;
                for(int row=0;row<rows.size();row++)for(int col=0;col<rows[row].size();col++){
                    const QRect key(40+col*key_w,full.height()-352+row*52,key_w-8,48);
                    const QString value(rows[row][col]);draft_keys_.append(key);draft_key_values_.append(value);draw_pill(p,key,value,false,false);
                }
                close_btn_=QRect(40,full.height()-116,184,72);cancel_btn_=QRect(240,full.height()-116,184,72);talk_btn_=QRect(full.width()-384,full.height()-116,344,72);
                draw_pill(p,close_btn_,QStringLiteral("空格"),false,false);draw_pill(p,cancel_btn_,QStringLiteral("删除"),false,false);draw_pill(p,talk_btn_,QStringLiteral("完成编辑"),true,false);return;
            }
            p->setFont(face(22));p->setPen(kMeta);p->drawText(QRect(40,full.height()-180,full.width()-80,40),Qt::AlignLeft|Qt::AlignVCenter,QStringLiteral("尚未发送 · %1 / %2 页 · 接收方保持不变").arg(review_page_+1).arg(pages));
            close_btn_=QRect(40,full.height()-116,184,72);cancel_btn_=QRect(240,full.height()-116,184,72);talk_btn_=QRect(full.width()-384,full.height()-116,344,72);
            draft_continue_btn_=QRect(456,full.height()-116,216,72);draw_pill(p,draft_continue_btn_,QStringLiteral("继续录音"),false,false);
            draw_pill(p,close_btn_,QStringLiteral("取消草稿"),false,false);draw_pill(p,cancel_btn_,QStringLiteral("上一页"),false,false);draw_pill(p,talk_btn_,review_page_+1<pages?QStringLiteral("下一页"):reviewed_draft_.trimmed().isEmpty()?QStringLiteral("请输入文字"):QStringLiteral("确认发送"),!reviewed_draft_.trimmed().isEmpty(),false);return;
        }
        const QString phase = recording_ ? QStringLiteral("正在聆听") : session_->voice_phase_label();
        p->setFont(face(38, QFont::DemiBold));
        p->setPen(kInk);
        p->drawText(QRect(kGutter, 28, 280, 60), Qt::AlignVCenter | Qt::AlignLeft,
                    focus_experience_ ? QStringLiteral("接着说") : QStringLiteral("语音"));
        p->setFont(face(17));
        p->setPen(ui == anyvia::display::VoiceUi::Failed ? kDanger : kAccent);
        p->drawText(QRect(full.width() - kGutter - 360, 28, 260, 60), Qt::AlignVCenter | Qt::AlignRight, phase);
        close_btn_ = QRect(full.width() - kGutter - 72, 28, 72, 60);
        p->setFont(face(20));
        p->setPen(kInk);
        p->drawText(close_btn_, Qt::AlignCenter, QStringLiteral("取消"));
        project_hit_count_ = 0;
        session_hit_count_ = 0;
        int list_bottom = 148;
        {
            int x = kGutter;
            int y = 92;
            auto chip = [&](const QString& name, bool on, int min_w) -> QRect {
                int w = qBound(min_w, name.size() * 18 + 36, 300);
                if (x + w > full.width() - kGutter) { x = kGutter; y += 48; }
                const QRect placed(x, y, w, 40);
                fill_round(p, placed, on ? kAccent : kCard, 20);
                p->setPen(on ? kOnAccent : kSecondary);
                p->setFont(face(16));
                p->drawText(placed, Qt::AlignCenter, name);
                x = placed.right() + 12;
                list_bottom = placed.bottom() + 12;
                return placed;
            };
            mode_anyvia_ = focus_experience_ ? QRect() : chip(QStringLiteral("通用助手"), !ask_project_, 120);
            mode_personal_ = focus_experience_ ? chip(QStringLiteral("个人事项 v3"),false,160) : QRect();
            const auto projects = session_->projects();
            for (int i = 0; i < projects.size() && i < 6; ++i) {
                const auto item = projects.at(i).toObject();
                project_ids_[project_hit_count_] = item.value(QStringLiteral("id")).toString();
                project_revisions_[project_hit_count_] = item.value(QStringLiteral("workspace_revision")).toString();
                project_names_[project_hit_count_] = item.value(QStringLiteral("name")).toString();
                project_hits_[project_hit_count_++] = chip(item.value(QStringLiteral("name")).toString(),
                    ask_project_ && project_session_id_.isEmpty() && project_pick_ == i, 120);
            }
            const auto sessions = session_->project_sessions();
            for (int i = 0; i < sessions.size() && session_hit_count_ < 4; ++i) {
                const auto item = sessions.at(i).toObject();
                const QString id = item.value(QStringLiteral("id")).toString();
                session_hits_[session_hit_count_] = chip(
                    QStringLiteral("继续 · ") + item.value(QStringLiteral("title")).toString(),
                    ask_project_ && project_session_id_ == id, 160);
                session_ids_[session_hit_count_] = id;
                session_project_ids_[session_hit_count_] = item.value(QStringLiteral("project_id")).toString();
                ++session_hit_count_;
            }
            p->setFont(face(16));
            p->setPen(kMeta);
            const QString note = ask_project_
                ? (session_->project_queue_text().isEmpty() ? session_->project_notice() : session_->project_queue_text())
                : QStringLiteral("仅查询本设备已授权的信息");
            p->drawText(QRect(kGutter, list_bottom, full.width() - kGutter * 2, 28), Qt::AlignVCenter | Qt::AlignLeft, note);
            list_bottom += 36;
        }

        const bool busy = ui == anyvia::display::VoiceUi::Uploading || ui == anyvia::display::VoiceUi::Recognizing ||
                          ui == anyvia::display::VoiceUi::Processing;
        const bool show_transcript = !recording_ && !session_->transcript().isEmpty() &&
                                     (ui == anyvia::display::VoiceUi::Processing || ui == anyvia::display::VoiceUi::Reply ||
                                      ui == anyvia::display::VoiceUi::Confirm);
        int stage_top = qMax(160, list_bottom);
        if (show_transcript) {
            p->setFont(face(16));
            p->setPen(kMeta);
            p->drawText(QRect(136, 100, full.width() - 272, 24), Qt::AlignLeft, QStringLiteral("你说"));
            p->setFont(face(20));
            p->setPen(kSecondary);
            p->drawText(QRect(136, 128, full.width() - 272, 40), Qt::AlignLeft | Qt::TextWordWrap, session_->transcript());
            p->fillRect(136, 176, full.width() - 272, 1, kLine);
            stage_top = 196;
        }
        const QRect stage(80, stage_top, full.width() - 160, full.height() - stage_top - 108);
        if (ui == anyvia::display::VoiceUi::Reply && !recording_) {
            p->setFont(face(28));
            p->setPen(kInk);
            p->drawText(stage.adjusted(56, 0, -56, 0), Qt::AlignHCenter | Qt::AlignTop | Qt::TextWordWrap, session_->reply_text());
        } else if (ui == anyvia::display::VoiceUi::Confirm && !recording_) {
            p->setFont(face(28));
            p->setPen(kInk);
            p->drawText(QRect(160, stage.top(), full.width() - 320, 80), Qt::AlignHCenter | Qt::AlignTop | Qt::TextWordWrap,
                        session_->confirm_question());
            if (!session_->confirm_target().isEmpty()) {
                const QRect card(stage.center().x() - 220, stage.top() + 100, 440, 64);
                fill_round(p, card, kCard, 18);
                p->setFont(face(22));
                p->setPen(kSecondary);
                p->drawText(card.adjusted(24, 0, -24, 0), Qt::AlignCenter, session_->confirm_target());
            }
            p->setFont(face(16));
            p->setPen(kMeta);
            p->drawText(QRect(160, stage.top() + 180, full.width() - 320, 40), Qt::AlignHCenter,
                        QStringLiteral("默认停在取消；口头确认不会执行。"));
        } else if (ui == anyvia::display::VoiceUi::Processing && !recording_) {
            draw_voice_wave(p, QRect(stage.center().x() - 210, stage.center().y() - 44, 420, 88), false, 0);
            p->setFont(face(22));
            p->setPen(kMeta);
            p->drawText(QRect(stage.left(), stage.center().y() + 56, stage.width(), 36), Qt::AlignHCenter,
                        QStringLiteral("正在等待网关回复。"));
        } else {
            p->setFont(face(36, QFont::Medium));
            p->setPen(kInk);
            p->drawText(QRect(stage.left(), stage.top() + 24, stage.width(), 56), Qt::AlignHCenter,
                        recording_ ? QStringLiteral("正在聆听") : session_->voice_headline());
            p->setFont(face(20));
            p->setPen(ui == anyvia::display::VoiceUi::Failed ? kDanger : kMeta);
            p->drawText(QRect(stage.left(), stage.top() + 88, stage.width(), 36), Qt::AlignHCenter,
                        recording_ ? (focus_experience_ && ask_project_
                            ? QStringLiteral("结束后先核对文字，确认才发送。")
                            : QStringLiteral("说完后点「结束说话」，识别后自动处理。")) : session_->voice_support());
            if (recording_ || busy) {
                draw_voice_wave(p, QRect(stage.center().x() - 210, stage.top() + 140, 420, 88), recording_,
                                recording_ ? level_ : 0);
            }
            if (recording_) {
                const int elapsed = capture_.elapsed_ms();
                const qreal progress = qBound(0.0, elapsed / double(anyvia::display::kMaxVoiceMs), 1.0);
                const QRect track(stage.center().x() - 176, stage.top() + 248, 352, 3);
                fill_round(p, track, kLine, 2);
                fill_round(p, QRect(track.left(), track.top(), static_cast<int>(track.width() * progress), 3), kDanger, 2);
                p->setFont(face(16));
                p->setPen(kSecondary);
                p->drawText(QRect(track.left(), track.bottom() + 8, 160, 24), Qt::AlignLeft,
                            QString("%1.%2 秒").arg(elapsed / 1000).arg((elapsed % 1000) / 100));
                p->setPen(kMeta);
                p->drawText(QRect(track.right() - 160, track.bottom() + 8, 160, 24), Qt::AlignRight, QStringLiteral("最长 15 秒"));
            }
        }

        talk_btn_ = QRect(full.width() / 2 - 260, full.height() - 96, 328, 72);
        cancel_btn_ = QRect(full.width() / 2 + 92, full.height() - 96, 176, 72);
        ok_btn_ = QRect(full.width() / 2 - 220, full.height() - 96, 200, 72);
        no_btn_ = QRect(full.width() / 2 + 20, full.height() - 96, 200, 72);
        if (ui == anyvia::display::VoiceUi::Confirm && !recording_) {
            draw_pill(p, QRect(full.width() / 2 - 264, full.height() - 96, 176, 72), QStringLiteral("确认"), false, false);
            ok_btn_ = QRect(full.width() / 2 - 264, full.height() - 96, 176, 72);
            draw_pill(p, QRect(full.width() / 2 + 88, full.height() - 96, 176, 72), QStringLiteral("取消"), true, false);
            no_btn_ = QRect(full.width() / 2 + 88, full.height() - 96, 176, 72);
            return;
        }
        if (!busy) {
            QString label = QStringLiteral("开始说话");
            if (recording_) label = QStringLiteral("结束说话");
            else if (ask_project_ && project_pick_ < 0 && project_session_id_.isEmpty()) label = QStringLiteral("先选项目");
            else if (ui == anyvia::display::VoiceUi::Failed) label = QStringLiteral("再说一次");
            else if (session_->project_request_unresolved()) label = session_->project_retry_allowed()
                ? QStringLiteral("重试同一请求") : QStringLiteral("核对原请求回执");
            else if (ui == anyvia::display::VoiceUi::Reply) label = QStringLiteral("继续提问");
            draw_pill(p, talk_btn_, label, true, recording_);
        }
        if (recording_ || busy) draw_pill(p, cancel_btn_, QStringLiteral("取消"), false, false);
    }

    void draw_voice_wave(QPainter* p, const QRect& box, bool listening, int level) {
        if (listening) {
            const qreal drive=qBound(0.0,std::sqrt(qMax(0,level)/100.0)*1.8,1.0);
            const int spacing=20,bar_width=8,left=box.center().x()-6*spacing-bar_width/2;
            for(int i=0;i<13;++i){
                const qreal envelope=(7-std::abs(i-6))/7.0;
                const int height=4+static_cast<int>(drive*envelope*(box.height()-12));
                fill_round(p,QRect(left+i*spacing,box.center().y()-height/2,bar_width,height),kAccent,4);
            }
            return;
        }
        const qreal phase = std::fmod(QDateTime::currentMSecsSinceEpoch() / 2400.0 * 360.0, 360.0);
        const qreal drive = listening ? qBound(0.0, level / 100.0, 1.0) : 0.18;
        p->setRenderHint(QPainter::Antialiasing, true);
        const QPointF c = box.center();
        for (int index = 0; index < 3; ++index) {
            const qreal radius = (18 + index * 12) + drive * 42;
            QColor color = kWave;
            color.setAlpha(220 - index * 55);
            QPen pen(color, 2.2 + drive * 2.0);
            pen.setCapStyle(Qt::RoundCap);
            p->setPen(pen);
            p->setBrush(Qt::NoBrush);
            const QRectF arc(c.x() - radius, c.y() - radius, radius * 2, radius * 2);
            if (listening) p->drawArc(arc, -90 * 16, 360 * 16);
            else p->drawArc(arc, static_cast<int>(-phase * 16), -95 * 16);
        }
        p->setRenderHint(QPainter::Antialiasing, false);
    }

    void draw_pill(QPainter* p, const QRect& rect, const QString& label, bool primary, bool recording) {
        const QColor fill = recording ? kDanger : primary ? kAccent : kCard;
        const QColor text = recording || primary ? kOnAccent : kAccent;
        fill_round(p, rect, fill, 12);
        p->setPen(text);
        auto font=face(25);
        while(font.pixelSize()>20 && QFontMetrics(font).horizontalAdvance(label)>rect.width()-20)font.setPixelSize(font.pixelSize()-1);
        p->setFont(font);
        p->drawText(rect, Qt::AlignCenter, label);
    }

    void draw_draft_discard(QPainter* p,const QRect& full){
        if(!draft_discard_armed_)return;
        p->fillRect(full,QColor(0,0,0,180));const QRect card(full.center().x()-380,full.center().y()-140,760,280);
        fill_round(p,card,kCard,16);p->setPen(kInk);p->setFont(face(29));
        p->drawText(card.adjusted(32,24,-32,-140),Qt::AlignLeft|Qt::AlignVCenter|Qt::TextWordWrap,QStringLiteral("保留这段尚未发送的文字？"));
        discard_keep_btn_=QRect(card.x()+32,card.bottom()-100,332,64);discard_confirm_btn_=QRect(card.x()+396,card.bottom()-100,332,64);
        draw_pill(p,discard_keep_btn_,QStringLiteral("继续编辑"),true,false);draw_pill(p,discard_confirm_btn_,QStringLiteral("放弃草稿"),false,false);
    }

    void finish_target_selection(){
        session_->cancel_voice();voice_open_=false;focus_select_target_=false;focus_home_=false;focus_menu_=false;
        public_standby_=false;page_=Page::Voice;privacy_idle_ms_=idle_ticks_=0;
    }

    void continue_draft_recording(){
        if(recording_||!session_->begin_voice_append())return;
        speech_->cancel();draft_editing_=false;
        if(!capture_.start()){session_->show_voice_error(QStringLiteral("麦克风暂时不可用，原草稿已保留。"));return;}
        recording_=true;music_.set_recording(true);privacy_idle_ms_=0;
    }

    void hit_voice(const QPoint& pt) {
        if(draft_discard_armed_){
            if(discard_keep_btn_.contains(pt))draft_discard_armed_=false;
            else if(discard_confirm_btn_.contains(pt)){draft_discard_armed_=false;reviewed_draft_.clear();review_page_=0;session_->cancel_voice();voice_open_=false;}
            return;
        }
        if(voice_back_btn_.contains(pt)){
            if(session_->voice_ui()==anyvia::display::VoiceUi::Draft&&!reviewed_draft_.trimmed().isEmpty())draft_discard_armed_=true;
            else{session_->cancel_voice();voice_open_=false;}return;
        }
        /* Draft buttons own their hit regions. Never dispatch to a previous page's controls. */
        if (session_->voice_ui()==anyvia::display::VoiceUi::Draft) {
            qInfo()<<"voice draft tap"<<pt<<"send"<<talk_btn_<<"cancel"<<close_btn_;
            if (draft_edit_btn_.contains(pt)) { draft_editing_=!draft_editing_;review_page_=0;return; }
            if(draft_continue_btn_.contains(pt)){continue_draft_recording();return;}
            if (draft_editing_) {
                if (talk_btn_.contains(pt)) { draft_editing_=false;review_page_=0; }
                else if (close_btn_.contains(pt)) edit_draft_key(QStringLiteral(" "));
                else if (cancel_btn_.contains(pt)) edit_draft_key(QStringLiteral("删除"));
                else for(int i=0;i<draft_keys_.size();++i)if(draft_keys_[i].contains(pt))edit_draft_key(draft_key_values_[i]);
            } else if (talk_btn_.contains(pt)) {
                if(reviewed_draft_.trimmed().isEmpty())return;
                if (review_page_+1<qMax(1,review_pages_.size())) ++review_page_;
                else session_->send_voice_draft();
            } else if (cancel_btn_.contains(pt)) review_page_=qMax(0,review_page_-1);
            else if (close_btn_.contains(pt)) { if(!reviewed_draft_.trimmed().isEmpty())draft_discard_armed_=true;else{review_page_=0;session_->cancel_voice();voice_open_=false;} }
            return;
        }
        if (focus_experience_ && focus_select_target_ && personal_picker_ && session_->voice_ui()!=anyvia::display::VoiceUi::Draft) {
            if (personal_exit_.contains(pt)) { return_to_public(); return; }
            const auto phase=session_->voice_ui();
            if (recording_ || phase==anyvia::display::VoiceUi::Uploading || phase==anyvia::display::VoiceUi::Recognizing || phase==anyvia::display::VoiceUi::Processing) return;
            if (personal_refresh_.contains(pt)) {
                if (session_->personal_pending()) session_->check_personal_receipt(); else session_->refresh_personal_inputs();
            } else if (personal_legacy_.contains(pt)) {
                if (!session_->personal_pending()) { session_->leave_personal_input(); personal_picker_=false; session_->refresh_projects(); }
            } else if (personal_previous_.contains(pt)) personal_picker_page_=qMax(0,personal_picker_page_-1);
            else if (personal_next_.contains(pt)) ++personal_picker_page_;
            else for(int i=0;i<project_hit_count_;++i) if(project_hits_[i].contains(pt)) {
                if(session_->personal_pending())return;
                session_->leave_personal_input();session_->clear_project_result();
                ask_project_=true;project_pick_=0;project_session_id_.clear();
                focus_project_id_=project_ids_[i];focus_project_revision_=project_revisions_[i];
                focus_target_label_=project_names_[i];finish_target_selection();
                return;
            }
            if (personal_refresh_.contains(pt)||personal_legacy_.contains(pt)||personal_previous_.contains(pt)||personal_next_.contains(pt))return;
            for(int i=0;i<personal_hits_.size();++i) if(personal_hits_[i].contains(pt)) {
                if(session_->select_personal_input(personal_ids_[i])) {
                    personal_details_=false;
                    focus_target_label_=session_->personal_label(); focus_select_target_=false;
                    project_pick_=-1; project_session_id_.clear(); focus_project_id_.clear(); focus_project_revision_.clear();
                    captured_project_id_.clear(); captured_project_revision_.clear(); captured_session_id_.clear();
                    finish_target_selection();
                }
                return;
            }
            return;
        }
        if (session_->voice_ui() == anyvia::display::VoiceUi::Draft) {
            if (draft_edit_btn_.contains(pt)) { draft_editing_ = !draft_editing_; review_page_ = 0; return; }
            if (draft_editing_) {
                if (talk_btn_.contains(pt)) { draft_editing_ = false; review_page_ = 0; return; }
                if (close_btn_.contains(pt)) edit_draft_key(QStringLiteral(" "));
                else if (cancel_btn_.contains(pt)) edit_draft_key(QStringLiteral("删除"));
                else for (int i = 0; i < draft_keys_.size(); ++i) if (draft_keys_[i].contains(pt)) edit_draft_key(draft_key_values_[i]);
                return;
            }
        }
        const auto current_ui = session_->voice_ui();
        if (focus_experience_ && !focus_select_target_ && current_ui != anyvia::display::VoiceUi::Draft && current_ui != anyvia::display::VoiceUi::Confirm) {
            if (focus_canvas_btn_.contains(pt)) { speech_->cancel();artifacts_->refresh();return; }
            if (focus_permission_btn_.contains(pt)) { personal_details_=!personal_details_; return; }
            if (focus_listen_btn_.contains(pt)) { if (speech_->listening()) speech_->cancel(); else speech_->listen_to_result(); return; }
            if (focus_previous_btn_.contains(pt)) { focus_response_page_ = qMax(0, focus_response_page_ - 1); return; }
            if (focus_next_btn_.contains(pt)) { focus_response_page_ = qMin(focus_response_pages_.size() - 1, focus_response_page_ + 1); return; }
            if (focus_public_btn_.contains(pt)) { return_to_public(); return; }
            const bool busy = current_ui == anyvia::display::VoiceUi::Uploading || current_ui == anyvia::display::VoiceUi::Recognizing || current_ui == anyvia::display::VoiceUi::Processing;
            if (focus_cancel_btn_.contains(pt) && (recording_ || busy)) {
                capture_.cancel(); recording_ = false; music_.set_recording(false);
                if(session_->voice_append_pending())session_->cancel_voice_append();else session_->cancel_voice();return;
            }
            if (!recording_ && !busy && focus_more_btn_.contains(pt)) { speech_->cancel(); voice_open_ = false; focus_menu_ = true; return; }
            if (!recording_ && !busy && focus_target_btn_.contains(pt)) { speech_->cancel(); focus_select_target_ = true; return; }
            if (!recording_ && !busy && focus_cancel_btn_.contains(pt)) { open_text_draft(); return; }
            if (focus_talk_btn_.contains(pt) && !busy) {
                if (recording_) finish_talk();
                else if (session_->project_retry_allowed()) session_->retry_project_request();
                else start_talk();
            }
            return;
        }
        if (close_btn_.contains(pt)) {
            reviewed_draft_.clear(); review_page_ = 0;
            if (recording_) capture_.cancel();
            recording_ = false;
            music_.set_recording(false);
            session_->cancel_voice();
            voice_open_ = false;
            return;
        }
        const auto ui = session_->voice_ui();
        if (ui == anyvia::display::VoiceUi::Draft) {
            if (cancel_btn_.contains(pt)) review_page_ = qMax(0, review_page_ - 1);
            else if (talk_btn_.contains(pt)) {
                const int pages = qMax(1, review_pages_.size());
                if (review_page_ + 1 < pages) ++review_page_;
                else session_->send_voice_draft();
            }
            return;
        }
        const bool target_locked = session_->project_request_unresolved() || recording_ || ui == anyvia::display::VoiceUi::Confirm || ui == anyvia::display::VoiceUi::Uploading ||
                                   ui == anyvia::display::VoiceUi::Recognizing ||
                                   ui == anyvia::display::VoiceUi::Processing;
        if (!target_locked) {
            if (mode_personal_.contains(pt)) { personal_picker_=true; session_->refresh_personal_inputs(); return; }
            if (mode_anyvia_.contains(pt)) {
                ask_project_ = false; project_pick_ = -1; project_session_id_.clear();
                session_->leave_personal_input();focus_project_id_.clear();focus_project_revision_.clear();focus_target_label_=QStringLiteral("通用助手");finish_target_selection();
                return;
            }
            for (int i = 0; i < project_hit_count_; ++i) if (project_hits_[i].contains(pt)) {
                session_->leave_personal_input();
                ask_project_ = true; project_pick_ = i; project_session_id_.clear();
                session_->clear_project_result();
                focus_target_label_ = project_names_[i];
                focus_project_id_ = project_ids_[i]; focus_project_revision_ = project_revisions_[i];
                finish_target_selection();
                return;
            }
            for (int i = 0; i < session_hit_count_; ++i) if (session_hits_[i].contains(pt)) {
                session_->leave_personal_input();
                ask_project_ = true;
                session_->clear_project_result();
                project_session_id_ = session_ids_[i];
                const auto sessions = session_->project_sessions();
                for (const auto& value : sessions) {
                    const auto item = value.toObject();
                    if (item.value(QStringLiteral("id")).toString() == project_session_id_)
                        focus_target_label_ = item.value(QStringLiteral("title")).toString();
                }
                focus_select_target_ = false;
                project_pick_ = -1;
                const auto projects = session_->projects();
                for (int n = 0; n < projects.size(); ++n) {
                    if (projects.at(n).toObject().value(QStringLiteral("id")).toString() == session_project_ids_[i]) project_pick_ = n;
                }
                finish_target_selection();
                return;
            }
        }
        if (ui == anyvia::display::VoiceUi::Confirm) {
            if(confirm_previous_.contains(pt)){confirm_page_=qMax(0,confirm_page_-1);return;}
            if(confirm_next_.contains(pt)){confirm_page_=qMin(confirm_pages_.size()-1,confirm_page_+1);return;}
            if (ok_btn_.contains(pt)) session_->confirm_voice(QStringLiteral("confirm"));
            else if (no_btn_.contains(pt)) session_->confirm_voice(QStringLiteral("cancel"));
            return;
        }
        if (cancel_btn_.contains(pt) && (recording_ || ui == anyvia::display::VoiceUi::Uploading ||
                                         ui == anyvia::display::VoiceUi::Recognizing ||
                                         ui == anyvia::display::VoiceUi::Processing)) {
            if (recording_) capture_.cancel();
            recording_ = false;
            music_.set_recording(false);
            if(session_->voice_append_pending())session_->cancel_voice_append();else session_->cancel_voice();
            return;
        }
        if (talk_btn_.contains(pt)) {
            if (session_->project_request_unresolved()) {
                if (session_->project_retry_allowed()) session_->retry_project_request();
                else session_->check_project_receipt();
            } else if (recording_) finish_talk();
            else start_talk();
        }
    }

    bool capture_target() {
        if (session_->personal_selected()) return true;
        if (ask_project_ && project_pick_ < 0 && project_session_id_.isEmpty()) return false;
        captured_project_id_.clear(); captured_project_revision_.clear();
        captured_session_id_ = project_session_id_;
        if (ask_project_ && captured_session_id_.isEmpty()) {
            if (focus_experience_) {
                captured_project_id_ = focus_project_id_;
                captured_project_revision_ = focus_project_revision_;
            } else {
            const auto projects = session_->projects();
            if (project_pick_ < 0 || project_pick_ >= projects.size()) return false;
            const auto item = projects.at(project_pick_).toObject();
            captured_project_id_ = item.value(QStringLiteral("id")).toString();
            captured_project_revision_ = item.value(QStringLiteral("workspace_revision")).toString();
            }
            if (captured_project_id_.isEmpty() || captured_project_revision_.isEmpty()) return false;
        }
        return true;
    }

    void open_text_draft() {
        artifacts_->clear();
        speech_->cancel();
        if (!session_->is_authenticated() || session_->project_request_unresolved()) return;
        if (session_->personal_selected()) {
            if (session_->begin_personal_draft()) { voice_open_=true; focus_select_target_=false; draft_editing_=false; }
            return;
        }
        ask_project_ = true;
        if (!capture_target()) { open_focus_voice(true); return; }
        if (!session_->begin_text_draft(captured_project_id_, captured_project_revision_, captured_session_id_)) return;
        voice_open_ = true; focus_select_target_ = false; draft_editing_ = false;
    }

    void start_talk() {
        artifacts_->clear();
        speech_->cancel();
        // A physical key must not record against the previous target while its picker is open.
        if (focus_experience_ && focus_select_target_) return;
        if (!session_->is_authenticated()) return;
        if (session_->personal_pending()) { session_->check_personal_receipt(); return; }
        if (session_->personal_selected() && !session_->personal_can_input()) { session_->show_voice_error(QStringLiteral("个人许可已过期或正在核对，请重新读取。")); return; }
        if (session_->project_request_unresolved()) { session_->check_project_receipt(); return; }
        if (!capture_target()) return;
        if (!capture_.start()) {
            session_->show_voice_error(QStringLiteral("麦克风暂时不可用，请稍后重试。"));
            return;
        }
        recording_ = true;
        music_.set_recording(true);
    }

    void edit_draft_key(const QString& value) {
        QString text = session_->transcript();
        if (value == QStringLiteral("删除")) {
            QTextBoundaryFinder boundary(QTextBoundaryFinder::Grapheme, text);
            boundary.toEnd(); const int position = boundary.toPreviousBoundary();
            if (position >= 0) text.truncate(position);
        } else text += value;
        session_->edit_voice_draft(text);
        update();
    }

    void finish_talk() {
        if (!recording_) return;
        qInfo()<<"recording finish requested"<<capture_.elapsed_ms()<<"ms";
        privacy_idle_ms_ = 0;
        recording_ = false;
        const auto mono = capture_.stop();
        music_.set_recording(false);
        qInfo()<<"recording stopped samples"<<mono.size()<<"duration"<<anyvia::display::duration_ms(mono.size())
               <<"peak"<<anyvia::display::pcm_peak(mono.data(),mono.size())
               <<"rms"<<anyvia::display::pcm_rms(mono.data(),mono.size());
        QByteArray pcm(reinterpret_cast<const char*>(mono.data()),
                       static_cast<int>(mono.size() * sizeof(std::int16_t)));
        session_->upload_voice(pcm, ask_project_, captured_project_id_, captured_project_revision_, captured_session_id_);
    }

    struct InboxSlot {
        QRect rect;
        QString id;
        bool expandable = false;
    };

    anyvia::display::Identity identity_;
    QString endpoint_;
    anyvia::display::GatewaySession* session_;
    anyvia::display::PersonalArtifactReader* artifacts_=nullptr;
    QRect focus_canvas_btn_,artifact_close_,artifact_public_,artifact_list_prev_,artifact_list_next_,artifact_text_prev_,artifact_text_next_;
    QVector<QRect> artifact_hits_;
    QVector<QJsonObject> artifact_hit_refs_;
    int artifact_list_page_=0,artifact_text_page_=0;
    QString artifact_layout_key_;
    bool artifact_metadata_=false;
    QRect artifact_meta_btn_;
    QStringList artifact_text_pages_[2];
    anyvia::display::KeyPad* keys_;
    anyvia::display::WeatherClient weather_;
    anyvia::display::MusicPlayer music_;
    anyvia::display::AmbientPrefs prefs_;
    anyvia::display::AlsaCapture capture_;
    Page page_ = Page::Standby;
    anyvia::display::Point tap_{-1, -1};
    anyvia::display::Point press_{-1, -1};
    QRect pair_btn_;
    QRect restore_btn_;
    QRect clear_btn_;
    QRect refresh_btn_;
    QRect voice_btn_;
    QRect close_btn_;
    QRect talk_btn_;
    QRect cancel_btn_;
    QRect ok_btn_;
    QRect no_btn_;
    QRect filter_btn_;
    QRect source_btn_;
    QRect all_btn_;
    QRect back_btn_;
    QRect read_btn_;
    QRect next_btn_;
    QRect tasks_btn_;
    QRect history_btn_;
    QRect unread_btn_;
    QRect clock_btn_;
    QRect settings_link_;
    QRect usage_hit_;
    QRect task_hit_;
    int summary_page_=0;
    QRect summary_refresh_,summary_previous_,summary_next_;
    QRect hitl_voice_;
    QRect hitl_close_;
    QRect idle_btn_;
    QRect photos_btn_;
    QRect wake_btn_;
    QRect hitl_chime_btn_;
    QRect font_btn_;
    QRect motion_btn_;
    int consumption_source_ = -1;
    int consumption_focus_ = -1;
    int consumption_span_ = 0;
    int consumption_chip_count_ = 0;
    QRect consumption_chips_[12];
    QRect consumption_plot_;
    QRect skin_row_[3];
    QRect style_row_[2];
    QRect dock_hit_;
    QRect music_hit_;
    QRect music_play_hit_;
    QRect music_next_hit_;
    QRect minimal_hit_;
    QRect music_prev_;
    QRect music_next_;
    QRect music_shuffle_;
    QRect music_play_;
    QRect music_down_;
    QRect music_up_;
    QVector<InboxSlot> inbox_slots_;
    QStringList photos_;
    QImage cover_;
    QString selected_;
    QString task_filter_ = QStringLiteral("all");
    int inbox_page_ = 0;
    int idle_sec_ = anyvia::display::kIdleDefault;
    int idle_ticks_ = 0;
    int photo_index_ = 0;
    qint64 photo_anchor_ = 0;
    int drag_dx_ = 0;
    bool history_ = false;
    bool show_tasks_ = true;
    QSet<QString> expanded_sources_;
    static constexpr size_t kPageRowsCap = 16;
    bool pages_editor_ = false;
    bool motion_picker_ = false;
    QRect motion_cards_[8];
    QRect motion_done_;
    // 待机背景全屏预览：预览中的动效只写内存，「应用」落盘、「返回」还原。
    bool preview_active_ = false;
    std::string preview_motion_;
    QRect preview_apply_;
    QRect preview_back_;
    QRect pages_done_;
    QRect pages_btn_;
    QRect page_up_[kPageRowsCap];
    QRect page_down_[kPageRowsCap];
    QRect page_toggle_[kPageRowsCap];
    bool voice_open_ = false;
    bool ask_project_ = false;
    int project_pick_ = -1;
    int project_hit_count_ = 0;
    int session_hit_count_ = 0;
    qint64 project_poll_ = 0;
    QString project_session_id_;
    QRect mode_anyvia_;
    QRect project_hits_[6];
    QString project_ids_[6], project_revisions_[6], project_names_[6];
    QRect session_hits_[4];
    QString session_ids_[4];
    QString session_project_ids_[4];
    bool recording_ = false;
    bool services_started_=true,draft_discard_armed_=false;
    QRect voice_back_btn_,confirm_previous_,confirm_next_;
    QStringList confirm_pages_;int confirm_page_=0;
    QRect discard_keep_btn_,discard_confirm_btn_;
    bool clear_armed_ = false;
    bool pressed_ = false;
    bool dragging_ = false;
    bool screen_off_ = false;
    bool focus_experience_ = false;
    bool focus_home_ = true;
    bool focus_menu_ = false;
    bool focus_select_target_ = false;
    QString focus_target_label_;
    QString focus_project_id_, focus_project_revision_;
    QString captured_project_id_, captured_project_revision_, captured_session_id_;
    QRect focus_public_btn_, focus_more_btn_, focus_target_btn_, focus_talk_btn_, focus_cancel_btn_;
    QRect focus_hitl_btn_;
    bool personal_picker_=true;
    bool personal_details_=false;
    int personal_picker_page_=0;
    QVector<QRect> personal_hits_;
    QStringList personal_ids_;
    QRect mode_personal_,personal_refresh_,personal_legacy_,personal_previous_,personal_next_,personal_exit_,focus_permission_btn_;
    QRect focus_menu_hits_[5];
    QString focus_response_;
    QStringList focus_response_pages_;
    int focus_response_page_ = 0;
    QRect focus_previous_btn_, focus_next_btn_, focus_listen_btn_;
    QString reviewed_draft_;
    QStringList review_pages_;
    bool draft_editing_ = false;
    anyvia::display::VoiceUi last_voice_ui_=anyvia::display::VoiceUi::Idle;
    QRect draft_edit_btn_;
    QRect draft_continue_btn_;
    QVector<QRect> draft_keys_;
    QStringList draft_key_values_;
    int review_page_ = 0;
    bool public_standby_ = false;
    bool was_authenticated_ = false;
    int privacy_idle_ms_ = 0;
    QRect public_enter_;
    anyvia::display::AmbientStudio ambient_studio_;
    bool public_nav_was_visible_ = false;
    bool press_in_dock_ = false;
    QString hitl_focus_;
    QString hitl_opened_;
    QString hitl_closed_;
    anyvia::display::AdjustmentKeyMode key_mode_;
    QString brightness_toast_;
    qint64 volume_until_ = 0;
    anyvia::display::SpeechOutput* speech_ = nullptr;
    qint64 last_vol_ms_ = 0;
    qint64 last_power_ms_ = 0;
    qint64 last_call_ms_ = 0;
    int level_ = 0;
    QTimer clock_;
};

}  // namespace

int main(int argc, char** argv) {
    qputenv("QT_QPA_PLATFORM", "linuxfb:nographicsmodeswitch");
    qputenv("QT_QUICK_BACKEND", "software");
    qputenv("QT_QPA_FB_HIDECURSOR", "1");
    qputenv("QT_QPA_PRESERVE_CONSOLE_STATE", "1");
    qputenv("QT_QPA_EGLFS_NO_LIBINPUT", "1");
    qputenv("QT_QPA_EVDEV_KEYBOARD_PARAMETERS", "grab=0");
    anyvia::display::KeyPad keys;
    keys.start();
    QGuiApplication app(argc, argv);
    const auto identity = anyvia::display::load_or_create_identity("/var/lib/anyvia-display/identity.json");
    const QString endpoint = qEnvironmentVariable("ANYVIA_ENDPOINT", QStringLiteral("http://127.0.0.1:8787"));
    ShellWindow window(identity, endpoint, &keys);
    window.showFullScreen();
    return app.exec();
}
