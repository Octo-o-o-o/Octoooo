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
#include "ui/DisplayFont.h"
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
// 会自动出现在设置「导航栏页面」里（默认展示、排在末尾），无需改其他表。
struct PageDef {
    Page page;
    const char* id;
    const char* title;
    bool can_hide;
    bool in_rail;
};

const PageDef kPageDefs[] = {
    {Page::Usage, "usage", "用量", true, true},
    {Page::Inbox, "inbox", "事项", true, true},
    {Page::Consumption, "consumption", "消耗", true, true},
    {Page::Settings, "settings", "设置", false, true},
    {Page::Standby, "standby", "待机", true, false},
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
constexpr int kRail = 156;
constexpr int kContentLeft = 188;
constexpr int kContentRight = 1244;
constexpr int kContentTop = 28;
constexpr int kContentBottom = 772;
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

// 字体大小档位：-1 紧凑 / 0 默认（70cm 光学大字基准） / +1~+3 放大。
int g_font_step = 0;
double g_font_scale = 1.0;

void apply_font_scale(int step) {
    static const double table[] = {0.90, 1.0, 1.08, 1.16, 1.24};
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
    if (weight < QFont::Normal) weight = QFont::Normal;
    return anyvia::display::ui_font(px, weight);
}

// 正文文本一律走 face() 按档位缩放；导轨与锁屏时钟等版面基准元素用 raw_face 保持布局尺寸。
QFont face(int px, QFont::Weight weight = QFont::Normal) {
    return raw_face(std::max(18, qRound(px * g_font_scale)), weight);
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
            const bool active_work_hold = recording_ ||
                                          session_->voice_ui() != anyvia::display::VoiceUi::Idle ||
                                          session_->pairing_in_progress() ||
                                          ambient_studio_.editing();
            if (active_work_hold) {
                idle_ticks_ = 0;
            } else if (!voice_open_ && !motion_picker_ && !pages_editor_ && page_ != Page::Standby &&
                       session_->paired() && idle_sec_ > 0) {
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
            const bool now_authed = session_->is_authenticated();
            const bool lost_auth = was_authenticated_ && !now_authed;
            was_authenticated_ = now_authed;
            if (now_authed) {
                disconnected_since_ms_ = 0;
            } else {
                standby_presence_rect_ = QRect();
                standby_presence_label_.clear();
                standby_presence_waiting_ = false;
                standby_presence_source_attention_ = false;
                if (session_->paired() && disconnected_since_ms_ == 0) {
                    disconnected_since_ms_ = QDateTime::currentMSecsSinceEpoch();
                } else if (!session_->paired()) {
                    disconnected_since_ms_ = 0;
                }
            }
            if (focus_experience_ && !public_standby_ && lost_auth) return_to_public();
            if (!now_authed) preview_active_ = false;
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
        if (event->key() == Qt::Key_Escape) { review_page_ = 0; update(); return; }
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
        anyvia::display::enable_crisp_render(&p);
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
        if (!can_swipe() || press_.x < kRail) return;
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
            const bool click = std::abs(tap_.x - press_.x) < 32 && std::abs(tap_.y - press_.y) < 32;
            if (!ambient_studio_.editing() && click &&
                handle_public_standby_tap(QPoint(tap_.x, tap_.y), w, h, public_nav_was_visible_)) {
                update();
                return;
            }
            ambient_studio_.release(QPoint(tap_.x, tap_.y));
            update();
            return;
        }
        const int dx = tap_.x - press_.x;
        const int dy = tap_.y - press_.y;
        if (press_in_dock_) {
            press_in_dock_ = false;
            drag_dx_ = 0;
            dragging_ = false;
            return;
        }
        if (!voice_open_ && !pages_editor_ && !motion_picker_ && !preview_active_ && press_.x >= kRail &&
            std::abs(dy) > 64 && std::abs(dy) > std::abs(dx)) {
            drag_dx_ = 0;
            dragging_ = false;
            if (page_ == Page::Usage) {
                if (dy < -64) ++usage_page_;
                else usage_page_ = std::max(0, usage_page_ - 1);
                update();
                return;
            }
            if (page_ == Page::Inbox && press_.x < 608) {
                if (dy < -64) ++inbox_page_;
                else inbox_page_ = std::max(0, inbox_page_ - 1);
                update();
                return;
            }
        }
        if (can_swipe() && press_.x >= kRail && (dragging_ || (std::abs(dx) > 80 && std::abs(dx) > std::abs(dy)))) {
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
        if (!focus_experience_ || public_standby_ || ambient_studio_.editing()) {
            privacy_idle_ms_ = 0;
            return;
        }
        // Active-Work Hold (§4.3): never kick back to standby during recording, voice processing/draft/confirm, or pairing.
        if (recording_ || session_->voice_ui() != anyvia::display::VoiceUi::Idle || session_->pairing_in_progress()) {
            privacy_idle_ms_ = 0;
            return;
        }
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
        selected_.clear(); active_inbox_id_.clear(); expanded_sources_.clear(); inbox_slots_.clear();
        usage_page_ = inbox_page_ = detail_page_ = 0;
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

    void draw_focus(QPainter* p, int w, int h) {
        anyvia::display::enable_crisp_render(p);
        apply_colors(prefs_.skin, prefs_.style == "console");
        p->fillRect(0, 0, w, h, kBg);
        voice_back_btn_ = QRect();
        focus_more_btn_ = focus_hitl_btn_ = focus_canvas_btn_ = QRect();
        focus_menu_ = false;
        if (prefs_.style == "console") {
            anyvia::display::console_frame(*p, w, h, anyvia::display::display_palette(prefs_.skin, true));
        }
        auto text = [&](QRect r, const QString& value, int size, const QColor& color,
                        QFont::Weight weight = QFont::Normal,
                        int align = Qt::AlignLeft | Qt::AlignVCenter | Qt::TextWordWrap) {
            p->setFont(face(size, weight));
            p->setPen(color);
            p->drawText(r, align, value);
        };
        draw_heading(p, w, QStringLiteral("语音"),
                     session_->is_authenticated() ? QStringLiteral("已连接") : QStringLiteral("等待重连"), kMeta);
        const auto ui = session_->voice_ui();
        const bool busy = ui == anyvia::display::VoiceUi::Uploading || ui == anyvia::display::VoiceUi::Recognizing ||
                          ui == anyvia::display::VoiceUi::Processing;
        const QString response =
            recording_ ? QString()
            : busy || ui == anyvia::display::VoiceUi::Failed
                ? session_->voice_headline()
                : session_->personal_selected()
                      ? (personal_details_ ? session_->personal_description() : session_->personal_notice())
                      : session_->project_queue_text().isEmpty() ? session_->reply_text()
                                                                 : session_->project_queue_text();
        const bool result = !recording_ && !busy && ui != anyvia::display::VoiceUi::Idle && !response.isEmpty();
        const bool ready = !recording_ && !busy && !result;
        const QRect card(kContentLeft, 100, kContentRight - kContentLeft, kContentBottom - 100);
        fill_round(p, card, kCard, kRadius);
        const QString target = session_->personal_selected() ? session_->personal_label() : focus_target_label_;
        const bool console_ready = prefs_.style == "console" && ready && session_->is_authenticated() &&
                                   !target.isEmpty() && !session_->personal_selected();
        focus_target_btn_ = console_ready ? QRect(card.left() + 28, card.top() + 28, 616, card.height() - 56)
                                          : QRect(card.left() + 28, card.top() + 28, card.width() - 56, 96);
        fill_round(p, focus_target_btn_, kButtonFill, 14);
        if (console_ready) {
            text(QRect(focus_target_btn_.left() + 28, focus_target_btn_.top() + 96, focus_target_btn_.width() - 56, 68),
                 target, 32, kInk, QFont::Bold);
            text(QRect(focus_target_btn_.left() + 28, focus_target_btn_.top() + 172, focus_target_btn_.width() - 56, 48),
                 QStringLiteral("当前接收方 · 点击切换"), 24, kMeta);
        } else {
            text(focus_target_btn_.adjusted(24, 8, -140, -42),
                 target.isEmpty() ? QStringLiteral("选择接收方") : target, 30, kInk, QFont::Bold);
            text(focus_target_btn_.adjusted(24, 52, -140, -6),
                 session_->personal_selected() ? QStringLiteral("个人事项 · 已明确共享许可")
                                               : QStringLiteral("通用助手、授权项目或已绑定会话"),
                 22, kMeta);
            if (ready) {
                text(QRect(focus_target_btn_.right() - 128, focus_target_btn_.top(), 104, focus_target_btn_.height()),
                     QStringLiteral("切换 ›"), 24, kAccent, QFont::DemiBold, Qt::AlignRight | Qt::AlignVCenter);
            }
        }
        focus_permission_btn_ =
            session_->personal_selected() ? QRect(card.left() + 28, focus_target_btn_.bottom() + 10, 360, 44) : QRect();
        if (!focus_permission_btn_.isEmpty()) {
            text(focus_permission_btn_,
                 personal_details_ ? QStringLiteral("收起许可详情") : QStringLiteral("查看接收方与费用许可"), 22,
                 kAccent, QFont::DemiBold);
        }
        focus_previous_btn_ = focus_next_btn_ = focus_listen_btn_ = QRect();
        if (response != focus_response_) {
            focus_response_ = response;
            focus_response_page_ = 0;
        }
        const int action_top = card.bottom() - 96;
        if (result) {
            const int body_top = focus_permission_btn_.isEmpty() ? focus_target_btn_.bottom() + 24
                                                                 : focus_permission_btn_.bottom() + 12;
            const int body_height = qMax(80, action_top - body_top - 16);
            text(QRect(card.left() + 28, body_top, 300, 36), QStringLiteral("识别原话"), 22, kMeta, QFont::DemiBold);
            const auto transcript = paginate_text(session_->transcript(), face(26), 300, body_height - 44);
            text(QRect(card.left() + 28, body_top + 44, 300, body_height - 44),
                 transcript.isEmpty() ? QString() : transcript.first(), 26, kSecondary, QFont::Normal,
                 Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap);
            const int resp_x = card.left() + 356;
            const int resp_w = card.right() - 28 - resp_x;
            focus_response_pages_ = paginate_text(response, face(30), resp_w, body_height);
            focus_response_page_ = qBound(0, focus_response_page_, focus_response_pages_.size() - 1);
            text(QRect(resp_x, body_top, resp_w, body_height), focus_response_pages_.at(focus_response_page_), 30, kInk,
                 QFont::Normal, Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap);
            if (focus_response_pages_.size() > 1) {
                focus_previous_btn_ = QRect(card.left() + 28, action_top, 176, 72);
                focus_next_btn_ = QRect(card.left() + 220, action_top, 216, 72);
                draw_pill(p, focus_previous_btn_, QStringLiteral("‹ 上一页"), false, false, 26);
                draw_pill(p, focus_next_btn_,
                          QStringLiteral("%1/%2 下一页 ›").arg(focus_response_page_ + 1).arg(focus_response_pages_.size()),
                          false, false, 26);
            }
            if (!session_->project_result_id().isEmpty()) {
                const int lx = focus_next_btn_.isEmpty() ? card.left() + 28 : focus_next_btn_.right() + 16;
                focus_listen_btn_ = QRect(lx, action_top, 240, 72);
                draw_pill(p, focus_listen_btn_,
                          speech_->listening() ? QStringLiteral("停止收听") : QStringLiteral("听当前结果"), false, false,
                          26);
            }
        } else if (!console_ready) {
            const int stage_y = focus_permission_btn_.isEmpty() ? 276 : 316;
            text(QRect(card.left() + 28, stage_y, card.width() - 56, 56),
                 recording_ ? QStringLiteral("正在聆听")
                 : busy     ? session_->voice_headline()
                 : target.isEmpty() ? QStringLiteral("先选择接收方")
                                    : QStringLiteral("说你想继续做的事"),
                 36, kInk, QFont::Bold);
            text(QRect(card.left() + 28, stage_y + 68, card.width() - 56, 84),
                 recording_ ? QStringLiteral("说完后核对文字，确认无误才发送。")
                 : busy     ? session_->voice_support()
                 : !session_->is_authenticated() ? QStringLiteral("连接恢复后选择接收方，再开始输入。")
                                                 : QStringLiteral("语音先转成文字，核对后才会发送。"),
                 26, kSecondary);
            if (recording_ || busy) {
                draw_voice_wave(p, QRect(card.center().x() - 220, stage_y + 164, 440, 80), recording_,
                                recording_ ? level_ : 0);
            }
            if (recording_) {
                text(QRect(card.left() + 28, stage_y + 252, card.width() - 56, 36),
                     QStringLiteral("%1 秒 / 180 秒").arg(capture_.elapsed_ms() / 1000), 24, kMeta, QFont::Normal,
                     Qt::AlignCenter);
            }
        }
        const QString primary =
            recording_                           ? QStringLiteral("结束说话，核对文字")
            : busy                               ? session_->voice_phase_label()
            : session_->personal_pending()       ? QStringLiteral("核对原请求")
            : session_->project_request_unresolved() ? QStringLiteral("核对原请求回执")
            : ready && target.isEmpty()          ? QStringLiteral("选择接收方")
            : result                             ? QStringLiteral("继续提问")
                                                 : QStringLiteral("开始说话");
        if (console_ready) {
            focus_talk_btn_ = QRect(card.right() - 376, card.center().y() - 38, 348, 76);
            focus_cancel_btn_ = QRect();
        } else if (recording_ || busy) {
            focus_talk_btn_ = QRect(card.center().x() - 320, action_top, 396, 72);
            focus_cancel_btn_ = QRect(focus_talk_btn_.right() + 20, action_top, 248, 72);
        } else if (result) {
            focus_talk_btn_ = QRect(card.right() - 356, action_top, 328, 72);
            focus_cancel_btn_ = QRect();
        } else {
            focus_talk_btn_ = QRect(card.center().x() - 200, action_top, 400, 72);
            focus_cancel_btn_ = QRect();
        }
        draw_pill(p, focus_talk_btn_, primary, true, recording_, 30);
        if (!focus_cancel_btn_.isEmpty()) {
            draw_pill(p, focus_cancel_btn_, QStringLiteral("取消本次输入"), false, false, 28);
        }
        draw_nav(p, w, h, Page::Voice);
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
        if (!focus_experience_) {
            session_->refresh_projects();
            if (!choose_target) start_talk();
            return;
        }
        ask_project_ = true;
        focus_select_target_ = choose_target || (focus_target_label_.isEmpty() && !session_->personal_selected());
        if (focus_select_target_) {
            session_->refresh_projects();
            session_->refresh_personal_inputs();
        }
        if (!focus_select_target_) start_talk();
    }

    void standby_presence_counts(int* waiting_out, int* unread_out, bool* source_attention_out) const {
        if (waiting_out != nullptr) *waiting_out = 0;
        if (unread_out != nullptr) *unread_out = 0;
        if (source_attention_out != nullptr) *source_attention_out = false;
        if (!session_->is_authenticated()) return;
        int activity_waiting = 0;
        int activity_unread = 0;
        for (const auto& row : session_->activities()) {
            if (activity_closed(row)) continue;
            if (row.status == QLatin1String("waiting") ||
                row.status == QLatin1String("needs_confirmation") ||
                row.status == QLatin1String("needs_attention") ||
                row.title.contains(QStringLiteral("等待你确认")) ||
                row.title.contains(QStringLiteral("等待你处理"))) {
                ++activity_waiting;
            } else {
                ++activity_unread;
            }
        }
        int source_waiting = 0;
        for (const auto& row : session_->sources()) {
            if (!row.parent_native_id.isEmpty()) continue;
            if (row.status == QLatin1String("needs_attention") ||
                row.status == QLatin1String("waiting") ||
                row.status == QLatin1String("needs_confirmation")) {
                ++source_waiting;
            }
        }
        if (waiting_out != nullptr) *waiting_out = activity_waiting + source_waiting;
        if (unread_out != nullptr) *unread_out = activity_unread;
        if (source_attention_out != nullptr) *source_attention_out = (source_waiting > 0 && activity_waiting == 0);
    }

    void draw_public(QPainter* p, int w, int h) {
        draw_public_at(p, w, h, now_sh());
    }

    void draw_public_at(QPainter* p, int w, int h, const QDateTime& now) {
        anyvia::display::enable_crisp_render(p);
        ambient_studio_.setConsole(prefs_.style == "console", prefs_.skin);
        ambient_studio_.draw(*p, w, h, now, weather_.text(), session_->is_authenticated());
        public_enter_ = ambient_studio_.enterRect();
        standby_presence_rect_ = QRect();
        standby_presence_label_.clear();
        standby_presence_waiting_ = false;
        standby_presence_source_attention_ = false;
        if (!ambient_studio_.editing()) {
            const double minute = now.isValid() ? (now.time().hour() * 60 + now.time().minute()) : 0.0;
            const QColor canvas_bg = (prefs_.style == "console")
                                         ? anyvia::display::console_color(
                                               anyvia::display::display_palette(prefs_.skin, true).bg)
                                         : anyvia::display::AmbientStudio::tone(minute).sky;
            const double bg_lum = anyvia::display::AmbientStudio::luminance(canvas_bg);
            int waiting_count = 0;
            int unread_count = 0;
            bool source_attention = false;
            standby_presence_counts(&waiting_count, &unread_count, &source_attention);
            if (!session_->is_authenticated()) {
                if (session_->paired() && !session_->pairing_in_progress() && disconnected_since_ms_ > 0 &&
                    QDateTime::currentMSecsSinceEpoch() - disconnected_since_ms_ > 30000) {
                    const QString hint = QStringLiteral("· 等待重连");
                    standby_presence_label_ = hint;
                    QFont hint_font = raw_face(24, QFont::Medium);
                    p->save();
                    p->setFont(hint_font);
                    QColor muted = bg_lum > 0.18 ? QColor("#303840") : QColor("#C8C4B8");
                    muted.setAlpha(185);
                    p->setPen(muted);
                    p->drawText(QRect(0, 532, w, 54), Qt::AlignCenter, hint);
                    p->restore();
                }
            } else if (waiting_count > 0 || unread_count > 0) {
                const bool is_waiting = waiting_count > 0;
                const QString label = is_waiting
                                          ? QStringLiteral("● 等待你确认 · %1").arg(waiting_count)
                                          : QStringLiteral("⟋ %1 项待查看").arg(unread_count);
                QColor pill_fill;
                QColor pill_ink;
                if (is_waiting) {
                    // Solid Brand01 copper capsule with >= 4.5:1 text contrast on both light and dark skies.
                    pill_fill = bg_lum > 0.18 ? QColor("#A65336") : QColor("#D99A7C");
                    pill_ink = bg_lum > 0.18 ? QColor("#FFFDF9") : QColor("#1B1917");
                } else {
                    pill_fill = bg_lum > 0.18
                                    ? anyvia::display::AmbientStudio::blend(canvas_bg, QColor("#F4E8E1"), 0.84)
                                    : anyvia::display::AmbientStudio::blend(canvas_bg, QColor("#2A2421"), 0.82);
                    pill_ink = bg_lum > 0.18 ? QColor("#26211E") : QColor("#F2E9E1");
                    const double fl = anyvia::display::AmbientStudio::luminance(pill_fill);
                    const double il = anyvia::display::AmbientStudio::luminance(pill_ink);
                    if ((std::max(fl, il) + 0.05) / (std::min(fl, il) + 0.05) < 4.5) {
                        pill_ink = fl > 0.179 ? QColor("#000000") : QColor("#FFFFFF");
                    }
                }
                QFont pill_font = raw_face(26, QFont::DemiBold);
                const int text_w = QFontMetrics(pill_font).horizontalAdvance(label);
                const int pill_w = qBound(188, text_w + 56, 460);
                const QRect pill_rect((w - pill_w) / 2, 532, pill_w, 54);
                standby_presence_rect_ = pill_rect;
                standby_presence_label_ = label;
                standby_presence_waiting_ = is_waiting;
                standby_presence_source_attention_ = is_waiting && source_attention;
                p->save();
                anyvia::display::enable_crisp_render(p);
                p->setPen(Qt::NoPen);
                p->setBrush(pill_fill);
                p->drawRoundedRect(pill_rect, 27, 27);
                p->setFont(pill_font);
                p->setPen(pill_ink);
                p->drawText(pill_rect, Qt::AlignCenter, label);
                p->restore();
            }
            if (ambient_studio_.navigationVisible()) draw_nav(p, w, h, Page::Standby);
        }
    }

    void open_standby_inbox(bool source_attention) {
        open_navigation(Page::Inbox);
        page_ = Page::Inbox;
        if (source_attention) {
            show_tasks_ = true;
            task_filter_ = QStringLiteral("attention");
            history_ = false;
        } else {
            show_tasks_ = false;
            task_filter_ = QStringLiteral("attention");
            history_ = false;
        }
        consider_hitl();
    }

    bool handle_public_standby_tap(const QPoint& pt, int w, int h, bool nav_was_visible) {
        if (speech_ != nullptr && speech_->speaking()) {
            session_->cancel_speech();
            speech_->cancel();
            return true;
        }
        if (nav_was_visible && pt.x() < kRail) {
            if (hit_navigation(pt, w, h)) return true;
        }
        if (session_->is_authenticated() && !standby_presence_rect_.isEmpty() && standby_presence_rect_.contains(pt)) {
            open_standby_inbox(standby_presence_source_attention_);
            return true;
        }
        return false;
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
        return !(focus_experience_ && focus_home_) && page_ != Page::Voice && !public_standby_ &&
               !ambient_studio_.editing() && session_->paired() && !voice_open_ && !pages_editor_ &&
               !motion_picker_ && !preview_active_ && hitl_focus_.isEmpty() && !screen_off_;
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

    // 左侧宽触控导轨的四个主页面（用量 / 事项 / 消耗 / 设置）。
    std::vector<Page> nav_pages() const {
        std::vector<Page> out;
        for (const PageDef* def : effective_order(prefs_)) {
            if (def->in_rail && !page_hidden(prefs_, def)) out.push_back(def->page);
        }
        return out;
    }

    QRect nav_rect(int index, int count, int w, int h) const {
        Q_UNUSED(count);
        Q_UNUSED(w);
        Q_UNUSED(h);
        return QRect(12, 92 + index * 84, kRail - 24, 72);
    }

    QRect rail_voice_rect(int h) const { return QRect(12, h - 188, kRail - 24, 68); }

    QRect rail_clock_rect(int h) const { return QRect(12, h - 68, kRail - 24, 52); }

    void open_navigation(Page page) {
        ambient_studio_.cancelEditing();
        public_standby_ = false;
        clear_armed_ = false;
        privacy_idle_ms_ = idle_ticks_ = 0;
        speech_->cancel();
        voice_open_ = false;
        focus_menu_ = false;
        focus_select_target_ = false;
        music_.set_blanked(screen_off_);
        if (page == Page::Voice) {
            enter_personal();
            return;
        }
        focus_home_ = false;
        page_ = coerce_page(page);
        if (page_ == Page::Inbox) {
            show_tasks_ = false;
            history_ = false;
            inbox_page_ = 0;
            detail_page_ = 0;
        }
        session_->show_summaries(page_ == Page::Personal);
    }

    bool hit_navigation(const QPoint& pt, int w, int h) {
        const auto pages = nav_pages();
        for (int i = 0; i < int(pages.size()); i++) {
            if (nav_rect(i, int(pages.size()), w, h).contains(pt)) {
                open_navigation(pages[i]);
                return true;
            }
        }
        if (rail_voice_rect(h).contains(pt)) {
            open_navigation(Page::Voice);
            return true;
        }
        if (rail_clock_rect(h).contains(pt)) {
            clear_armed_ = false;
            if (public_standby_) {
                ambient_studio_.hideNavigation();
                return true;
            }
            if (focus_experience_) {
                return_to_public();
                return true;
            }
            speech_->cancel();
            voice_open_ = false;
            focus_home_ = false;
            page_ = coerce_page(Page::Standby);
            return true;
        }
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
            if (!ambient_studio_.editing() &&
                handle_public_standby_tap(pt, w, h, ambient_studio_.navigationVisible())) {
                return;
            }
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
        if (!voice_open_ && !pages_editor_ && !motion_picker_ && !preview_active_ && page_ != Page::Standby && pt.x() < kRail) {
            if (hit_navigation(pt, w, h)) return;
        }
        if (artifacts_->active()) { hit_artifacts(pt); return; }
        if (voice_open_) {
            hit_voice(pt);
            return;
        }
        if ((focus_experience_ && focus_home_) || page_ == Page::Voice) {
            if (focus_hitl_btn_.contains(pt)) {
                focus_home_ = false;
                focus_menu_ = false;
                page_ = Page::Inbox;
                show_tasks_ = false;
                consider_hitl();
                return;
            }
            if (focus_public_btn_.contains(pt)) {
                if (focus_experience_) return_to_public();
                else page_ = coerce_page(Page::Standby);
                return;
            }
            if (focus_permission_btn_.contains(pt)) { personal_details_ = !personal_details_; return; }
            if (focus_talk_btn_.contains(pt) && session_->personal_pending()) { session_->check_personal_receipt(); return; }
            if (focus_talk_btn_.contains(pt) && session_->project_request_unresolved()) {
                if (session_->project_retry_allowed()) session_->retry_project_request();
                else session_->check_project_receipt();
                return;
            }
            if (focus_listen_btn_.contains(pt)) { if (speech_->listening()) speech_->cancel(); else speech_->listen_to_result(); return; }
            if (focus_previous_btn_.contains(pt)) { focus_response_page_ = qMax(0, focus_response_page_ - 1); return; }
            if (focus_next_btn_.contains(pt)) { focus_response_page_ = qMin(focus_response_pages_.size() - 1, focus_response_page_ + 1); return; }
            if (focus_target_btn_.contains(pt)) open_focus_voice(true);
            else if (focus_talk_btn_.contains(pt)) open_focus_voice(focus_experience_ && focus_target_label_.isEmpty() && !session_->personal_selected());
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
            open_navigation(Page::Voice);
            return;
        }
        if (clock_btn_.contains(pt)) {
            page_ = coerce_page(Page::Standby);
            return;
        }
        if (page_ == Page::Usage) {
            if (usage_prev_btn_.contains(pt)) usage_page_ = std::max(0, usage_page_ - 1);
            else if (usage_next_btn_.contains(pt)) ++usage_page_;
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
        anyvia::display::enable_crisp_render(p);
        apply_colors(prefs_.skin, prefs_.style == "console");
        p->fillRect(0, 0, w, h, kBg);
        if (page == Page::Voice) {
            draw_focus(p, w, h);
            return;
        }
        if (page == Page::Standby) {
            draw_lock(p, w, h);
            return;
        }
        if (prefs_.style == "console") {
            anyvia::display::console_frame(*p, w, h, anyvia::display::display_palette(prefs_.skin, true));
        }
        if (page == Page::Usage) draw_usage(p, w, h);
        else if (page == Page::Personal) draw_summaries(p, w, h);
        else if (page == Page::Inbox) draw_inbox(p, w, h);
        else if (page == Page::Consumption) {
            draw_heading(p, w, QStringLiteral("消耗"), QString(), kMeta);
            anyvia::display::draw_consumption_panel(
                p, QRect(kContentLeft, 100, kContentRight - kContentLeft, kContentBottom - 100),
                session_->consumption(), consumption_source_, consumption_focus_,
                anyvia::display::display_palette(prefs_.skin, prefs_.style == "console"), consumption_chips_, 12,
                &consumption_chip_count_, &consumption_plot_, &consumption_span_);
        } else {
            draw_settings(p, w, h);
        }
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
        anyvia::display::enable_crisp_render(p);
        p->setPen(Qt::NoPen);
        p->setBrush(color);
        if (prefs_.style == "console") {
            p->drawRect(rect.adjusted(0, 0, -1, -1));
        } else {
            p->drawRoundedRect(rect, radius, radius);
        }
    }

    void draw_mark(QPainter* p, const QRect& box, const QString& id) {
        if (anyvia::display::paint_agent_mark(p, box, id, kCard)) return;
        fill_round(p, box, brand_color(id), box.height() / 4);
        p->setPen(kBg);
        p->setFont(raw_face(std::max(12, box.height() / 2), QFont::DemiBold));
        const QChar ch = id.isEmpty() ? QChar('A') : id.left(1).toUpper().at(0);
        p->drawText(box, Qt::AlignCenter, QString(ch));
    }

    void draw_nav(QPainter* p, int w, int h, Page page) {
        anyvia::display::enable_crisp_render(p);
        const bool standby_overlay = public_standby_ && page == Page::Standby;
        const QRect rail(0, 0, kRail, h);
        if (standby_overlay) {
            QColor backdrop = kBg;
            backdrop.setAlpha(prefs_.style == "console" ? 255 : 242);
            p->fillRect(rail, backdrop);
        } else {
            p->fillRect(rail, kBg);
        }
        p->fillRect(kRail, 0, 1, h, kLine);

        anyvia::display::paint_anyvia_mark(p, QRect(12, 30, 30, 24), kBg.lightness() > 140);
        p->setFont(raw_face(26, QFont::Bold));
        p->setPen(kInk);
        p->drawText(QRect(48, 22, kRail - 56, 40), Qt::AlignLeft | Qt::AlignVCenter, QStringLiteral("Anyvia"));

        const auto pages = nav_pages();
        const int label_px = standby_overlay ? 30 : 28;
        for (int i = 0; i < int(pages.size()); i++) {
            const auto box = nav_rect(i, int(pages.size()), w, h);
            const bool selected = !standby_overlay && pages[i] == page;
            if (selected) fill_round(p, box, kButtonFill, 14);
            else if (standby_overlay) fill_round(p, box, kCard, 14);
            QString label;
            for (const auto& def : kPageDefs) {
                if (def.page == pages[i]) label = QString::fromUtf8(def.title);
            }
            p->setFont(raw_face(label_px, QFont::Bold));
            p->setPen(selected ? kAccent : kSecondary);
            p->drawText(box, Qt::AlignCenter, label);
        }

        // 导轨底部主动作：纯图标麦克风按钮（严格遵守全局规范：无「问」字，窄导轨下纯图标防挤压折行）。
        voice_btn_ = rail_voice_rect(h);
        fill_round(p, voice_btn_, kAccent, 14);
        if (!standby_overlay && page == Page::Voice) {
            p->setPen(QPen(kInk, 2));
            p->setBrush(Qt::NoBrush);
            if (prefs_.style == "console") p->drawRect(voice_btn_.adjusted(1, 1, -2, -2));
            else p->drawRoundedRect(voice_btn_.adjusted(1, 1, -1, -1), 14, 14);
        }
        draw_mic(p, voice_btn_, kOnAccent);

        p->setFont(raw_face(24, QFont::Bold));
        p->setPen(kInk);
        p->drawText(QRect(12, h - 108, kRail - 24, 34), Qt::AlignCenter, now_sh().toString(QStringLiteral("HH:mm")));

        clock_btn_ = rail_clock_rect(h);
        focus_public_btn_ = clock_btn_;
        fill_round(p, clock_btn_, standby_overlay ? kButtonFill : kCard, 12);
        p->setFont(raw_face(standby_overlay ? 26 : 24, QFont::DemiBold));
        p->setPen(standby_overlay ? kAccent : kSecondary);
        p->drawText(clock_btn_, Qt::AlignCenter, QStringLiteral("待机"));
    }

    void draw_heading(QPainter* p, int w, const QString& title, const QString& note, const QColor& note_color) {
        Q_UNUSED(w);
        const QRect head(kContentLeft, kContentTop, kContentRight - kContentLeft, 56);
        if (prefs_.style == "console") {
            anyvia::display::console_title(*p, QRect(head.left(), head.top(), 360, head.height()), title,
                                           anyvia::display::display_palette(prefs_.skin, true), 38);
        } else {
            p->setFont(raw_face(qBound(34, 36 + g_font_step * 2, 42), QFont::Bold));
            p->setPen(kInk);
            p->drawText(QRect(head.left(), head.top(), 480, head.height()), Qt::AlignLeft | Qt::AlignVCenter, title);
        }
        if (!note.isEmpty()) {
            p->setFont(face(22));
            p->setPen(note_color);
            p->drawText(QRect(head.right() - 420, head.top(), 420, head.height()), Qt::AlignRight | Qt::AlignVCenter,
                        note);
        }
    }

    void draw_mic(QPainter* p, const QRect& box, const QColor& color = kOnAccent) {
        anyvia::display::enable_crisp_render(p);
        QPen pen(color, 2.8);
        pen.setCapStyle(Qt::RoundCap);
        pen.setJoinStyle(Qt::RoundJoin);
        p->setPen(pen);
        p->setBrush(Qt::NoBrush);
        const QPointF c = QRectF(box).center();
        p->drawRoundedRect(QRectF(c.x() - 8.5, c.y() - 17.0, 17.0, 24.0), 8.5, 8.5);
        p->drawArc(QRectF(c.x() - 14.5, c.y() - 10.0, 29.0, 28.0), 200 * 16, 140 * 16);
        p->drawLine(QPointF(c.x(), c.y() + 18.0), QPointF(c.x(), c.y() + 23.0));
        p->drawLine(QPointF(c.x() - 7.0, c.y() + 23.0), QPointF(c.x() + 7.0, c.y() + 23.0));
    }

    void draw_quiet(QPainter* p, const QRect& rect, const QString& label, bool enabled) {
        p->setFont(face(22));
        p->setPen(enabled ? kSecondary : QColor(kQuiet.red(), kQuiet.green(), kQuiet.blue(), 165));
        p->drawText(rect, Qt::AlignVCenter | Qt::AlignLeft, label);
    }

    void draw_pairing(QPainter* p, int w, int h) {
        anyvia::display::enable_crisp_render(p);
        const auto code = session_->pairing_code();
        const bool completed = session_->pairing_completed();
        const bool waiting = session_->pairing_in_progress();
        p->setFont(face(26, QFont::DemiBold));
        p->setPen(kSecondary);
        p->drawText(QRect(0, 148, w, 44), Qt::AlignHCenter,
                    completed ? QStringLiteral("配对成功")
                    : code.isEmpty() ? (waiting ? QStringLiteral("正在连接网关") : QStringLiteral("未连接网关"))
                                     : QStringLiteral("配对码"));
        p->setFont(raw_face(116, QFont::Light));
        p->setPen(kInk);
        p->drawText(QRect(0, 204, w, 160), Qt::AlignHCenter | Qt::AlignVCenter,
                    completed ? QStringLiteral("✓") : code.isEmpty() ? QStringLiteral("— — —") : format_pair_code(code));
        p->fillRect(w / 2 - 36, 384, 72, 2, kMeta);
        p->setFont(face(30, QFont::DemiBold));
        p->setPen(kSecondary);
        p->drawText(QRect(80, 404, w - 160, 48), Qt::AlignHCenter,
                    completed ? QStringLiteral("设备已连接到网关") : QStringLiteral("到电脑核对，只批查看"));
        p->setFont(face(22));
        p->setPen(kQuiet);
        p->drawText(QRect(80, 458, w - 160, 36), Qt::AlignHCenter,
                    completed ? session_->status()
                    : waiting ? (code.isEmpty() ? session_->status() : QStringLiteral("等待电脑确认"))
                              : QStringLiteral("本机未配对"));
        pair_btn_ = QRect(w / 2 - 120, 512, 240, 68);
        draw_pill(p, pair_btn_,
                  completed ? QStringLiteral("完成") : waiting ? QStringLiteral("取消配对") : QStringLiteral("请求配对"),
                  completed, false, 28);
        settings_link_ = QRect(kGutter, h - 76, 180, 56);
        if (!completed) draw_quiet(p, settings_link_, waiting ? QStringLiteral("关闭") : QStringLiteral("连接设置"), true);
        p->setFont(face(22));
        p->setPen(kQuiet);
        p->drawText(QRect(0, h - 76, w, 56), Qt::AlignCenter, QStringLiteral("智慧屏"));
    }

    void draw_lock(QPainter* p, int w, int h) {
        anyvia::display::enable_crisp_render(p);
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
        QColor c = base;
        c.setAlpha(185);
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

    void draw_summaries(QPainter* p, int w, int h) {
        Q_UNUSED(h);
        session_->show_summaries(true);
        draw_heading(p, w, QStringLiteral("个人摘要"), QStringLiteral("明确共享 · 只读"), kMeta);
        const auto items = session_->summaries();
        const int pages = qMax(1, (items.size() + 2) / 3);
        summary_page_ = qBound(0, summary_page_, pages - 1);
        const int body_w = kContentRight - kContentLeft;
        if (items.isEmpty()) {
            fill_round(p, QRect(kContentLeft, 112, body_w, 240), kCard, kRadius);
            p->setFont(face(32, QFont::Bold));
            p->setPen(kInk);
            p->drawText(QRect(kContentLeft + 32, 136, body_w - 64, 64), Qt::AlignLeft | Qt::AlignVCenter,
                        session_->is_authenticated() ? QStringLiteral("暂无共享摘要")
                                                     : QStringLiteral("连接中断，摘要已清空"));
            p->setFont(face(26));
            p->setPen(kMeta);
            p->drawText(QRect(kContentLeft + 32, 212, body_w - 64, 88), Qt::AlignLeft | Qt::TextWordWrap,
                        QStringLiteral("这里只显示明确共享到本机的标签与状态。"));
        }
        const QHash<QString, QString> states{{"open", "待处理"},  {"active", "进行中"}, {"waiting", "等待回应"},
                                             {"paused", "已暂停"}, {"closed", "已关闭"}, {"abandoned", "已放弃"}};
        if (!items.isEmpty()) {
            p->setFont(face(22));
            p->setPen(kSecondary);
            p->drawText(QRect(kContentLeft, 100, body_w, 56), Qt::TextWordWrap, session_->summary_notice());
        }
        for (int i = summary_page_ * 3; i < qMin(items.size(), summary_page_ * 3 + 3); i++) {
            const auto item = items[i].toObject();
            const int y = 172 + (i % 3) * 156;
            fill_round(p, QRect(kContentLeft, y, body_w, 140), kCard, kRadius);
            p->setFont(face(28, QFont::DemiBold));
            p->setPen(kInk);
            p->drawText(QRect(kContentLeft + 24, y + 16, body_w - 48, 72), Qt::TextWordWrap, item["label"].toString());
            p->setFont(face(22));
            p->setPen(kMeta);
            p->drawText(QRect(kContentLeft + 24, y + 92, body_w - 48, 36),
                        QStringLiteral("%1 · 原版本 v%2")
                            .arg(states.value(item["state"].toString()))
                            .arg(item["revision"].toInt()));
        }
        summary_refresh_ = QRect(kContentLeft, kContentBottom - 68, 240, 68);
        summary_previous_ = QRect(kContentRight - 432, kContentBottom - 68, 200, 68);
        summary_next_ = QRect(kContentRight - 216, kContentBottom - 68, 216, 68);
        draw_pill(p, summary_refresh_, QStringLiteral("重新读取"), true, false, 26);
        draw_pill(p, summary_previous_, QStringLiteral("上一页"), false, false, 26);
        draw_pill(p, summary_next_, QStringLiteral("%1/%2 下一页").arg(summary_page_ + 1).arg(pages), false, false, 26);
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
        Q_UNUSED(h);
        draw_heading(p, w, QStringLiteral("事项"), QStringLiteral("等你处理"), kAmber);
        const QRect card(kContentLeft, 100, kContentRight - kContentLeft, kContentBottom - 100);
        fill_round(p, card, kCard, kRadius);
        p->setFont(face(24, QFont::Bold));
        p->setPen(kAmber);
        p->drawText(QRect(card.left() + 32, card.top() + 28, card.width() - 64, 36), Qt::AlignLeft | Qt::AlignVCenter,
                    QStringLiteral("待确认事项"));
        p->setFont(face(34, QFont::Bold));
        p->setPen(kInk);
        const auto parts = task.title.split(QStringLiteral(" · "));
        p->drawText(QRect(card.left() + 32, card.top() + 76, card.width() - 64, 112),
                    Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap, parts.value(0, QStringLiteral("来源任务")));
        QString body = hitl_copy(task);
        if (body == task.title || body == QLatin1String("有更新") || body.trimmed().isEmpty()) {
            body = QStringLiteral("这个任务正在等你选择或输入。点击下方按钮口述说明要填的内容。");
        }
        p->setFont(face(26));
        p->setPen(kSecondary);
        p->drawText(QRect(card.left() + 32, card.top() + 204, card.width() - 64, 320),
                    Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap, body);
        hitl_voice_ = QRect(card.left() + 32, card.bottom() - 96, 300, 68);
        hitl_close_ = QRect(hitl_voice_.right() + 20, card.bottom() - 96, 200, 68);
        draw_pill(p, hitl_voice_,
                  task.status == QLatin1String("unread") ? QStringLiteral("标为已读") : QStringLiteral("口述跟进"),
                  true, false, 28);
        draw_pill(p, hitl_close_, QStringLiteral("关闭"), false, false, 28);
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
        Q_UNUSED(h);
        draw_heading(p, w, QStringLiteral("用量"), QString(), kMeta);
        usage_prev_btn_ = usage_next_btn_ = QRect();
        std::vector<anyvia::display::UsageWindow> windows;
        for (const auto& row : session_->usages()) windows.push_back(to_window(row));
        const auto cards = anyvia::display::usage_cards(windows);
        const QRect body(kContentLeft, 108, kContentRight - kContentLeft, kContentBottom - 108);
        if (cards.empty()) {
            usage_page_ = 0;
            fill_round(p, body, kCard, kRadius);
            p->setFont(face(30, QFont::DemiBold));
            p->setPen(kSecondary);
            p->drawText(body, Qt::AlignCenter,
                        !session_->is_authenticated() ? QStringLiteral("连接中断，等待同步")
                        : session_->daily_ok()        ? QStringLiteral("暂无已授权用量")
                                                      : QStringLiteral("未授予用量查看权限"));
            return;
        }
        constexpr int kPerPage = 4;
        const int total_pages = std::max(1, (static_cast<int>(cards.size()) + kPerPage - 1) / kPerPage);
        usage_page_ = qBound(0, usage_page_, total_pages - 1);
        if (total_pages > 1) {
            p->setFont(face(22, QFont::DemiBold));
            p->setPen(kMeta);
            p->drawText(QRect(kContentRight - 460, kContentTop, 116, 56), Qt::AlignRight | Qt::AlignVCenter,
                        QStringLiteral("%1 / %2").arg(usage_page_ + 1).arg(total_pages));
            usage_prev_btn_ = QRect(kContentRight - 328, kContentTop + 2, 156, 52);
            usage_next_btn_ = QRect(kContentRight - 160, kContentTop + 2, 160, 52);
            draw_pill(p, usage_prev_btn_, QStringLiteral("‹ 上一页"), false, false, 22);
            draw_pill(p, usage_next_btn_, QStringLiteral("下一页 ›"), false, false, 22);
        }
        constexpr int kColGap = 24;
        constexpr int kRowGap = 24;
        constexpr int kCardH = 304;
        const int card_w = (body.width() - kColGap) / 2;
        const int from = usage_page_ * kPerPage;
        const int to = std::min(static_cast<int>(cards.size()), from + kPerPage);
        for (int idx = from; idx < to; ++idx) {
            const int slot = idx - from;
            const auto& card = cards[static_cast<size_t>(idx)];
            const int x = body.left() + (slot % 2) * (card_w + kColGap);
            const int y = body.top() + (slot / 2) * (kCardH + kRowGap);
            const QRect box(x, y, card_w, kCardH);
            fill_round(p, box, kCard, kRadius);
            if (prefs_.style == "console") {
                p->setPen(kLine);
                p->setBrush(Qt::NoBrush);
                p->drawRect(box.adjusted(0, 0, -1, -1));
            }
            draw_mark(p, QRect(box.left() + 24, box.top() + 24, 38, 38), QString::fromStdString(card.id));
            p->setFont(raw_face(32, QFont::DemiBold));
            p->setPen(kInk);
            const QString name = QString::fromStdString(card.name);
            const int name_x = box.left() + 76;
            const int max_name_w = box.right() - 24 - name_x;
            const QString shown_name = QFontMetrics(p->font()).elidedText(name, Qt::ElideRight, max_name_w);
            const int name_w = QFontMetrics(p->font()).horizontalAdvance(shown_name);
            p->drawText(QRect(name_x, box.top() + 20, max_name_w, 46), Qt::AlignVCenter | Qt::AlignLeft, shown_name);
            if (!card.account.empty()) {
                const int acct_x = name_x + name_w + 14;
                const int acct_w = box.right() - 24 - acct_x;
                if (acct_w >= 64) {
                    p->setFont(raw_face(22));
                    p->setPen(kMeta);
                    const QString acct = QFontMetrics(p->font()).elidedText(
                        QString::fromStdString(card.account), Qt::ElideRight, acct_w);
                    p->drawText(QRect(acct_x, box.top() + 22, acct_w, 42), Qt::AlignVCenter | Qt::AlignLeft, acct);
                }
            }
            const int row_count = static_cast<int>(card.rows.size());
            const int step_y = row_count <= 2 ? 96 : 70;
            int ry = box.top() + (row_count == 1 ? 116 : row_count == 2 ? 92 : 80);
            for (const auto& line : card.rows) {
                const auto& item = line.second;
                const bool token = item.metric == "token_count" || item.window.rfind("money:", 0) == 0;
                const bool has = item.has_value && !token;
                QColor tone = kAccent;
                if (item.stale) tone = kMeta;
                else if (has && item.value >= 100) tone = kDanger;
                else if (has && item.value > 90) tone = kAmber;

                QString win_label = QString::fromStdString(line.first);
                if (item.stale) win_label += QStringLiteral(" · 待同步");
                else if (has && item.value >= 100) win_label += QStringLiteral(" · 已满额");
                p->setFont(raw_face(22));
                p->setPen(kMeta);
                p->drawText(QRect(box.left() + 24, ry, 236, 44), Qt::AlignLeft | Qt::AlignBottom,
                            QFontMetrics(p->font()).elidedText(win_label, Qt::ElideRight, 236));

                const QString value =
                    token ? QString::fromStdString(anyvia::display::usage_label(item))
                    : has ? QStringLiteral("%1%").arg(static_cast<int>(std::round(item.value)))
                          : QStringLiteral("—");
                p->setFont(raw_face(token ? 26 : 42, token ? QFont::DemiBold : QFont::Bold));
                p->setPen(item.stale ? kMeta : has && item.value > 90 ? tone : kInk);
                p->drawText(QRect(box.right() - 244, ry - 4, 220, 48), Qt::AlignRight | Qt::AlignBottom,
                            QFontMetrics(p->font()).elidedText(value, Qt::ElideRight, 220));

                if (!token) {
                    const QRect bar(box.left() + 24, ry + 50, box.width() - 48, 10);
                    fill_round(p, bar, QColor(kLine.red(), kLine.green(), kLine.blue(), 150), 5);
                    if (has && item.value > 0) {
                        const int fill_w =
                            std::max(10, static_cast<int>(bar.width() * std::min(1.0, item.value / 100.0)));
                        fill_round(p, QRect(bar.left(), bar.top(), fill_w, bar.height()), tone, 5);
                    }
                }
                ry += step_y;
            }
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

    void draw_inbox_tab(QPainter* p, const QRect& rect, const QString& label, int value, bool selected,
                        const QColor& tone) {
        const QColor wash = selected ? kButtonFill : kCard;
        fill_round(p, rect, wash, 14);
        if (selected) {
            p->setPen(QPen(tone, 1.5));
            p->setBrush(Qt::NoBrush);
            if (prefs_.style == "console") p->drawRect(rect.adjusted(0, 0, -1, -1));
            else p->drawRoundedRect(rect.adjusted(1, 1, -1, -1), 14, 14);
        }
        p->setFont(raw_face(22, selected ? QFont::Bold : QFont::DemiBold));
        p->setPen(selected ? tone : kSecondary);
        const QString text = value > 0 ? QStringLiteral("%1 %2").arg(label).arg(value) : label;
        p->drawText(rect, Qt::AlignCenter, text);
    }

    void draw_inbox(QPainter* p, int w, int h) {
        anyvia::display::ActivityRow hitl;
        if (!hitl_focus_.isEmpty() && current_hitl(&hitl) && hitl.id == hitl_focus_) {
            draw_hitl(p, w, h, hitl);
            return;
        }
        draw_heading(p, w, QStringLiteral("事项"), QString(), kMeta);
        refresh_btn_ = QRect(kContentRight - 116, kContentTop + 4, 116, 48);
        draw_pill(p, refresh_btn_, QStringLiteral("刷新"), false, false, 22);
        tasks_btn_ = history_btn_ = unread_btn_ = back_btn_ = QRect();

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

        // 左列（width = 400px）：顶部 3 胶囊筛选（待确认 / 未读 / 运行中）+ 大字事项卡片列表。
        constexpr int kLeftW = 400;
        constexpr int kSplitGap = 20;
        const int left_x = kContentLeft;
        const int right_x = left_x + kLeftW + kSplitGap;
        const int right_w = kContentRight - right_x;  // 636px
        const int body_top = 96;

        source_btn_ = QRect(left_x, body_top, 128, 48);
        filter_btn_ = QRect(left_x + 136, body_top, 128, 48);
        all_btn_ = QRect(left_x + 272, body_top, 128, 48);
        draw_inbox_tab(p, source_btn_, QStringLiteral("待确认"), attention,
                       show_tasks_ && task_filter_ == QLatin1String("attention"), kAmber);
        draw_inbox_tab(p, filter_btn_, QStringLiteral("未读"), unread_n, !show_tasks_ && !history_, kDanger);
        draw_inbox_tab(p, all_btn_, QStringLiteral("运行中"), running,
                       show_tasks_ && task_filter_ == QLatin1String("running"), kAccent);

        const auto rows = visible_inbox();
        constexpr int kPer = 5;
        const int total_pages = std::max(1, (rows.size() + kPer - 1) / kPer);
        inbox_page_ = qBound(0, inbox_page_, total_pages - 1);
        const int pager_h = total_pages > 1 ? 56 : 0;
        const QRect list_box(left_x, body_top + 60, kLeftW, kContentBottom - (body_top + 60) - pager_h);
        inbox_slots_.clear();
        inbox_prev_btn_ = next_btn_ = QRect();

        int active_idx = -1;
        for (int i = 0; i < rows.size(); ++i) {
            if (rows[i].row.id == selected_) {
                active_idx = i;
                break;
            }
        }
        if (active_idx < 0 && !rows.isEmpty()) active_idx = inbox_page_ * kPer;

        if (rows.isEmpty()) {
            fill_round(p, list_box, kCard, kRadius);
            p->setFont(face(24));
            p->setPen(kSecondary);
            const QString empty =
                show_tasks_ && task_filter_ == QLatin1String("attention") ? QStringLiteral("暂无待确认事项")
                : show_tasks_ && task_filter_ == QLatin1String("running") ? QStringLiteral("暂无运行中事项")
                : show_tasks_                                             ? QStringLiteral("暂无来源任务")
                : !session_->is_authenticated()                           ? QStringLiteral("连接中断，等待同步")
                                                                          : QStringLiteral("暂无未读事项");
            p->drawText(list_box.adjusted(20, 0, -20, 0), Qt::AlignCenter | Qt::TextWordWrap, empty);
        } else {
            constexpr int kSlotGap = 10;
            const int slot_h = std::min(108, (list_box.height() - kSlotGap * (kPer - 1)) / kPer);
            int y = list_box.top();
            const int from = inbox_page_ * kPer;
            for (int i = from; i < rows.size() && i < from + kPer; ++i) {
                const auto& item = rows[i];
                const QRect slot(list_box.left(), y, list_box.width(), slot_h);
                inbox_slots_.push_back({slot, item.row.id, item.child_count > 0});
                const bool is_sel = (i == active_idx);
                fill_round(p, slot, is_sel ? kButtonFill : kCard, 14);
                if (is_sel) {
                    p->fillRect(QRect(slot.left(), slot.top() + 14, 4, slot.height() - 28), kAccent);
                }
                const int pad_l = 18 + item.indent * 18;
                const QString raw_title = show_tasks_ ? task_display_title(item.row) : item.row.title;
                const QString prefix =
                    item.child_count > 0
                        ? (expanded_sources_.contains(item.row.id) ? QStringLiteral("▾ ")
                                                                   : QStringLiteral("▸%1 ").arg(item.child_count))
                        : QString();
                p->setFont(face(26, QFont::Bold));
                p->setPen(!show_tasks_ && activity_closed(item.row) ? kMeta : kInk);
                p->drawText(
                    QRect(slot.left() + pad_l, slot.top() + 12, slot.width() - pad_l - 16, 38),
                    Qt::AlignLeft | Qt::AlignVCenter,
                    QFontMetrics(p->font()).elidedText(prefix + raw_title, Qt::ElideRight, slot.width() - pad_l - 16));

                const QString src_name = item.row.source.isEmpty()
                                             ? QStringLiteral("通知")
                                             : anyvia::display::glance_tool_name(item.row.source);
                const QString stamp = show_tasks_ ? relative_of(item.row.observed_at) : hhmm_of(item.row.created_at);
                p->setFont(face(20));
                p->setPen(kMeta);
                p->drawText(QRect(slot.left() + pad_l, slot.bottom() - 40, slot.width() - pad_l - 96, 30),
                            Qt::AlignLeft | Qt::AlignVCenter,
                            QFontMetrics(p->font()).elidedText(src_name + QStringLiteral(" · ") + stamp, Qt::ElideRight,
                                                               slot.width() - pad_l - 96));

                const QString badge =
                    show_tasks_ ? (item.row.status == QLatin1String("needs_attention") ? QStringLiteral("待确认")
                                   : item.row.status == QLatin1String("completed")     ? QStringLiteral("已完成")
                                                                                       : QStringLiteral("运行中"))
                                : inbox_status_label(item.row);
                const QColor badge_tone = show_tasks_
                                              ? (item.row.status == QLatin1String("needs_attention") ? kAmber
                                                 : item.row.status == QLatin1String("completed")     ? kMeta
                                                                                                     : kAccent)
                                              : inbox_status_tone(badge);
                p->setFont(face(20, QFont::DemiBold));
                p->setPen(badge_tone);
                p->drawText(QRect(slot.right() - 92, slot.bottom() - 40, 76, 30), Qt::AlignRight | Qt::AlignVCenter,
                            badge);
                y += slot_h + kSlotGap;
            }
            if (total_pages > 1) {
                const int py = kContentBottom - 48;
                inbox_prev_btn_ = QRect(left_x, py, 132, 48);
                next_btn_ = QRect(left_x + kLeftW - 132, py, 132, 48);
                draw_pill(p, inbox_prev_btn_, QStringLiteral("‹ 上一页"), false, false, 20);
                draw_pill(p, next_btn_, QStringLiteral("下一页 ›"), false, false, 20);
                p->setFont(face(20));
                p->setPen(kMeta);
                p->drawText(QRect(left_x + 136, py, kLeftW - 272, 48), Qt::AlignCenter,
                            QStringLiteral("%1 / %2").arg(inbox_page_ + 1).arg(total_pages));
            }
        }

        // 右列（~636px）：常驻事项详情卡 + 底部并列大按钮「标为已读」与「口述跟进」。
        const QRect detail_card(right_x, body_top, right_w, kContentBottom - body_top);
        fill_round(p, detail_card, kCard, kRadius);
        if (prefs_.style == "console") {
            p->setPen(kLine);
            p->setBrush(Qt::NoBrush);
            p->drawRect(detail_card.adjusted(0, 0, -1, -1));
        }
        read_btn_ = inbox_voice_btn_ = detail_prev_btn_ = detail_next_btn_ = QRect();
        if (active_idx < 0 || active_idx >= rows.size()) {
            p->setFont(face(26));
            p->setPen(kSecondary);
            p->drawText(detail_card.adjusted(36, 0, -36, 0), Qt::AlignCenter | Qt::TextWordWrap,
                        QStringLiteral("选择左侧事项，在此阅读完整内容并直接跟进"));
            return;
        }

        const auto& active = rows[active_idx].row;
        active_inbox_id_ = active.id;
        draw_mark(p, QRect(detail_card.left() + 28, detail_card.top() + 26, 30, 30), active.source);
        const QString src_label = active.source.isEmpty() ? QStringLiteral("通知")
                                                          : anyvia::display::glance_tool_name(active.source);
        p->setFont(face(22, QFont::DemiBold));
        p->setPen(kSecondary);
        p->drawText(QRect(detail_card.left() + 70, detail_card.top() + 24, 340, 34), Qt::AlignLeft | Qt::AlignVCenter,
                    src_label);
        p->setFont(face(20));
        p->setPen(kMeta);
        p->drawText(QRect(detail_card.right() - 188, detail_card.top() + 24, 160, 34), Qt::AlignRight | Qt::AlignVCenter,
                    show_tasks_ ? relative_of(active.observed_at) : hhmm_of(active.created_at));

        const QString detail_title = show_tasks_ ? task_display_title(active) : active.title;
        p->setFont(face(34, QFont::Bold));
        p->setPen(kInk);
        const QRect title_rect(detail_card.left() + 28, detail_card.top() + 74, detail_card.width() - 56, 96);
        p->drawText(title_rect, Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap, detail_title);

        QString body_text;
        if (show_tasks_) {
            if (active.status == QLatin1String("needs_attention")) {
                body_text = hitl_copy(active);
                if (body_text == active.title || body_text.trimmed().isEmpty()) {
                    body_text = QStringLiteral("该任务正在等待你的确认或补充说明。点击下方「口述跟进」即可直接语音回复。");
                }
            } else if (active.status == QLatin1String("running")) {
                body_text = QStringLiteral("任务正在运行中，最近状态更新于 %1。").arg(relative_of(active.observed_at));
            } else {
                body_text = QStringLiteral("该来源任务已完成，最近更新于 %1。").arg(relative_of(active.observed_at));
            }
        } else {
            body_text = active.body.trimmed().isEmpty() ? QStringLiteral("暂无补充正文。") : active.body;
        }

        const int btn_y = detail_card.bottom() - 92;
        const int body_y = detail_card.top() + 182;
        const int body_h = std::max(120, btn_y - body_y - 68);
        const QStringList detail_pages = paginate_text(body_text, face(26), detail_card.width() - 56, body_h);
        detail_page_ = qBound(0, detail_page_, std::max(0, detail_pages.size() - 1));
        p->setFont(face(26));
        p->setPen(kSecondary);
        p->drawText(QRect(detail_card.left() + 28, body_y, detail_card.width() - 56, body_h),
                    Qt::AlignLeft | Qt::AlignTop | Qt::TextWordWrap, detail_pages.value(detail_page_));

        if (detail_pages.size() > 1) {
            detail_prev_btn_ = QRect(detail_card.right() - 316, btn_y - 58, 136, 46);
            detail_next_btn_ = QRect(detail_card.right() - 168, btn_y - 58, 140, 46);
            draw_pill(p, detail_prev_btn_, QStringLiteral("‹ 上一页"), false, false, 20);
            draw_pill(p, detail_next_btn_,
                      QStringLiteral("%1/%2 ›").arg(detail_page_ + 1).arg(detail_pages.size()), false, false, 20);
        }

        const int action_w = (detail_card.width() - 56 - 20) / 2;
        read_btn_ = QRect(detail_card.left() + 28, btn_y, action_w, 68);
        inbox_voice_btn_ = QRect(read_btn_.right() + 20, btn_y, action_w, 68);
        const bool can_mark_read = !show_tasks_ && !activity_closed(active);
        fill_round(p, read_btn_, can_mark_read ? kButtonFill : kBg, 14);
        p->setFont(face(28, QFont::DemiBold));
        p->setPen(can_mark_read ? kButtonText : kMeta);
        p->drawText(read_btn_, Qt::AlignCenter,
                    can_mark_read ? QStringLiteral("标为已读") : QStringLiteral("已标为已读"));
        draw_pill(p, inbox_voice_btn_, QStringLiteral("口述跟进"), true, false, 28);
    }

    void hit_inbox(const QPoint& pt) {
        anyvia::display::ActivityRow hitl;
        if (!hitl_focus_.isEmpty() && current_hitl(&hitl) && hitl.id == hitl_focus_) {
            if (hitl_voice_.contains(pt)) {
                if (hitl.status == QLatin1String("unread")) {
                    session_->mark_read(hitl.id);
                    hitl_focus_.clear();
                    return;
                }
                open_navigation(Page::Voice);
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
        if (source_btn_.contains(pt)) {
            show_tasks_ = true;
            task_filter_ = QStringLiteral("attention");
            inbox_page_ = 0;
            detail_page_ = 0;
            selected_.clear();
            return;
        }
        if (filter_btn_.contains(pt)) {
            show_tasks_ = false;
            history_ = false;
            inbox_page_ = 0;
            detail_page_ = 0;
            selected_.clear();
            return;
        }
        if (all_btn_.contains(pt)) {
            show_tasks_ = true;
            task_filter_ = QStringLiteral("running");
            inbox_page_ = 0;
            detail_page_ = 0;
            selected_.clear();
            return;
        }
        if (refresh_btn_.contains(pt)) {
            inbox_page_ = 0;
            detail_page_ = 0;
            session_->refresh();
            return;
        }
        if (inbox_prev_btn_.contains(pt)) {
            inbox_page_ = std::max(0, inbox_page_ - 1);
            return;
        }
        if (next_btn_.contains(pt)) {
            inbox_page_ += 1;
            return;
        }
        if (detail_prev_btn_.contains(pt)) {
            detail_page_ = std::max(0, detail_page_ - 1);
            return;
        }
        if (detail_next_btn_.contains(pt)) {
            detail_page_ += 1;
            return;
        }
        if (read_btn_.contains(pt)) {
            if (!show_tasks_ && !active_inbox_id_.isEmpty()) session_->mark_read(active_inbox_id_);
            return;
        }
        if (inbox_voice_btn_.contains(pt)) {
            open_navigation(Page::Voice);
            return;
        }
        for (const auto& slot : inbox_slots_) {
            if (!slot.rect.contains(pt)) continue;
            if (selected_ != slot.id) detail_page_ = 0;
            selected_ = slot.id;
            if (show_tasks_ && slot.expandable) {
                if (expanded_sources_.contains(slot.id)) expanded_sources_.remove(slot.id);
                else expanded_sources_.insert(slot.id);
            }
            return;
        }
    }

    void draw_settings(QPainter* p, int w, int h) {
        Q_UNUSED(h);
        draw_heading(p, w, QStringLiteral("设置"), QString(), kMeta);
        photos_btn_ = wake_btn_ = hitl_chime_btn_ = pair_btn_ = refresh_btn_ = QRect();
        music_prev_ = music_next_ = music_shuffle_ = music_play_ = music_down_ = music_up_ = QRect();

        const int total_w = kContentRight - kContentLeft;
        const int col_gap = 24;
        const int cw = (total_w - col_gap) / 2;  // 516px
        const int l = kContentLeft;
        const int r = l + cw + col_gap;
        const int top = 100;

        auto section_card = [&](const QRect& box, const QString& title) {
            fill_round(p, box, kCard, kRadius);
            if (prefs_.style == "console") {
                p->setPen(kLine);
                p->setBrush(Qt::NoBrush);
                p->drawRect(box.adjusted(0, 0, -1, -1));
            }
            p->setFont(face(28, QFont::Bold));
            p->setPen(kInk);
            p->drawText(QRect(box.left() + 24, box.top() + 18, box.width() - 48, 42),
                        Qt::AlignLeft | Qt::AlignVCenter, title);
        };

        // 左栏：显示与阅读（28px 分组标题、>= 60px 大触控行）
        const QRect display_card(l, top, cw, 412);
        section_card(display_card, QStringLiteral("显示与阅读"));
        const int inner_w = cw - 48;
        const int style_w = (inner_w - 12) / 2;
        style_row_[0] = QRect(l + 24, top + 76, style_w, 62);
        style_row_[1] = QRect(l + 24 + style_w + 12, top + 76, style_w, 62);
        draw_pill(p, style_row_[0], QStringLiteral("简约"), prefs_.style != "console", false, 26);
        draw_pill(p, style_row_[1], QStringLiteral("控制台"), prefs_.style == "console", false, 26);

        const anyvia::display::DisplaySkin skins[] = {
            anyvia::display::DisplaySkin::Mist,
            anyvia::display::DisplaySkin::Night,
            anyvia::display::DisplaySkin::Matrix,
        };
        const int sw = (inner_w - 20) / 3;
        for (int i = 0; i < 3; ++i) {
            skin_row_[i] = QRect(l + 24 + i * (sw + 10), top + 154, sw, 62);
            draw_pill(p, skin_row_[i], QString::fromUtf8(anyvia::display::skin_title(skins[i])),
                      prefs_.skin == skins[i], false, 26);
        }

        font_btn_ = QRect(l + 24, top + 236, inner_w, 64);
        pages_btn_ = QRect(l + 24, top + 316, inner_w, 64);
        draw_setting_row(p, font_btn_, QStringLiteral("字号"), font_step_label(prefs_.font_step), true);
        draw_setting_row(p, pages_btn_, QStringLiteral("导航栏页面"), QStringLiteral("显隐 / 排序"), true);

        // 右栏上方：网关连接（状态圆点 + 已连接至 <host:port> + 重连 / 断开 二次确认）
        const QRect conn_card(r, top, cw, 304);
        section_card(conn_card, QStringLiteral("网关连接"));
        const QString raw_ep = session_->endpoint().isEmpty() ? endpoint_ : session_->endpoint();
        const auto parsed = anyvia::display::parse_endpoint(raw_ep.toStdString());
        const QString host_port =
            parsed ? QString::fromStdString(parsed->host + ":" + std::to_string(parsed->port)) : raw_ep;
        const bool authed = session_->is_authenticated();
        const bool waiting_reconnect = !authed && (session_->paired() || session_->pairing_in_progress());
        const QColor dot_color = authed ? QColor(0x4c, 0xaf, 0x6a) : kAmber;
        const QString conn_text = authed              ? QStringLiteral("已连接至 %1").arg(host_port)
                                  : waiting_reconnect ? QStringLiteral("等待重连 · %1").arg(host_port)
                                                      : QStringLiteral("未连接网关");
        p->setPen(Qt::NoPen);
        p->setBrush(dot_color);
        p->drawEllipse(QPointF(r + 32, top + 104), 7.0, 7.0);
        p->setFont(face(26, QFont::DemiBold));
        p->setPen(authed ? kInk : kSecondary);
        p->drawText(QRect(r + 50, top + 76, cw - 74, 56), Qt::AlignLeft | Qt::AlignVCenter,
                    QFontMetrics(p->font()).elidedText(conn_text, Qt::ElideRight, cw - 74));

        const int conn_bw = (inner_w - 16) / 2;
        restore_btn_ = QRect(r + 24, top + 148, conn_bw, 64);
        clear_btn_ = QRect(r + 24 + conn_bw + 16, top + 148, conn_bw, 64);
        draw_pill(p, restore_btn_, QStringLiteral("重连"), true, false, 26);
        draw_pill(p, clear_btn_, clear_armed_ ? QStringLiteral("确认断开") : QStringLiteral("断开"), false,
                  clear_armed_, 26);

        p->setFont(face(22));
        p->setPen(kMeta);
        const QString foot_note =
            !session_->pairing_code().isEmpty()
                ? QStringLiteral("配对码 %1 · 请在电脑确认").arg(format_pair_code(session_->pairing_code()))
                : QStringLiteral("Anyvia · GM800 · %1").arg(host_port);
        p->drawText(QRect(r + 24, top + 228, inner_w, 48), Qt::AlignLeft | Qt::AlignVCenter,
                    QFontMetrics(p->font()).elidedText(foot_note, Qt::ElideRight, inner_w));

        // 右栏下方：待机与保护（待机布局 · 编辑组件 + 闲置自动回待机 30s / 60s / 90s）
        const int standby_top = top + 328;
        const QRect standby_card(r, standby_top, cw, 260);
        section_card(standby_card, QStringLiteral("待机与保护"));
        motion_btn_ = QRect(r + 24, standby_top + 76, inner_w, 64);
        idle_btn_ = QRect(r + 24, standby_top + 156, inner_w, 64);
        const int shown_idle = (idle_sec_ == 30 || idle_sec_ == 90) ? idle_sec_ : 60;
        draw_setting_row(p, motion_btn_, QStringLiteral("待机布局"), QStringLiteral("编辑组件"), true);
        draw_setting_row(p, idle_btn_, QStringLiteral("闲置自动回待机"), QStringLiteral("%1s").arg(shown_idle), true);
    }

    void draw_setting_row(QPainter* p, const QRect& row, const QString& label, const QString& value, bool enabled) {
        fill_round(p, row, kBg, 12);
        auto font = face(26, QFont::DemiBold);
        font.setPixelSize(qMin(font.pixelSize(), row.height() - 14));
        p->setFont(font);
        p->setPen(enabled ? kSecondary : kQuiet);
        p->drawText(row.adjusted(20, 0, -20, 0), Qt::AlignVCenter | Qt::AlignLeft, label);
        p->setPen(enabled ? kAccent : kQuiet);
        p->drawText(row.adjusted(20, 0, -20, 0), Qt::AlignVCenter | Qt::AlignRight, value);
    }

    void hit_settings(const QPoint& pt) {
        for (int i = 0; i < 2; i++) {
            if (style_row_[i].contains(pt)) {
                clear_armed_ = false;
                set_console(i == 1);
                return;
            }
        }
        if (restore_btn_.contains(pt)) {
            clear_armed_ = false;
            const QString ep = session_->endpoint().isEmpty() ? endpoint_ : session_->endpoint();
            session_->start(ep);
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
        const anyvia::display::DisplaySkin skins[] = {
            anyvia::display::DisplaySkin::Mist,
            anyvia::display::DisplaySkin::Night,
            anyvia::display::DisplaySkin::Matrix,
        };
        for (int i = 0; i < 3; ++i) {
            if (skin_row_[i].contains(pt)) {
                clear_armed_ = false;
                set_skin(skins[i]);
                return;
            }
        }
        if (idle_btn_.contains(pt)) {
            clear_armed_ = false;
            idle_sec_ = (idle_sec_ == 30) ? 60 : (idle_sec_ == 60) ? 90 : 30;
            persist_prefs();
            return;
        }
        if (font_btn_.contains(pt)) {
            clear_armed_ = false;
            prefs_.font_step = prefs_.font_step >= 3 ? -1 : prefs_.font_step + 1;
            apply_font_scale(prefs_.font_step);
            persist_prefs();
            update();
            return;
        }
        if (pages_btn_.contains(pt)) {
            clear_armed_ = false;
            pages_editor_ = true;
            return;
        }
        if (motion_btn_.contains(pt)) {
            clear_armed_ = false;
            if (focus_experience_) ambient_studio_.beginEditing();
            else motion_picker_ = true;
            update();
            return;
        }
        clear_armed_ = false;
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
        anyvia::display::enable_crisp_render(p);
        draw_heading(p, w, QStringLiteral("待机背景"), QString(), kMeta);
        p->setFont(face(22));
        p->setPen(kMeta);
        p->drawText(QRect(kContentLeft + 220, kContentTop, 560, 56), Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("点选进入全屏预览，应用后生效"));
        motion_done_ = QRect(kContentRight - 156, kContentTop, 156, 56);
        draw_pill(p, motion_done_, QStringLiteral("完成"), true, false, 26);

        const auto current = anyvia::display::motion_from_id(prefs_.motion);
        const int gap = 20;
        const int avail_w = kContentRight - kContentLeft;
        const int grid_top = 104;
        const int grid_h = kContentBottom - grid_top - 8;
        int cols = std::max(2, (avail_w + gap) / (236 + gap));
        while (cols < kMotionPresetCount) {
            const int try_w = (avail_w - gap * (cols - 1)) / cols;
            const int try_h = qRound(try_w * 171.0 / 274.0) + 52;
            const int rows = (kMotionPresetCount + cols - 1) / cols;
            if (rows * try_h + (rows - 1) * gap <= grid_h) break;
            ++cols;
        }
        const int card_w = (avail_w - gap * (cols - 1)) / cols;
        const int thumb_h = qRound(card_w * 171.0 / 274.0);
        const int card_h = thumb_h + 52;
        const int x0 = kContentLeft + (avail_w - (card_w * cols + gap * (cols - 1))) / 2;
        for (int i = 0; i < kMotionPresetCount; ++i) {
            const auto preset = motion_presets()[i];
            const QRect card(x0 + (i % cols) * (card_w + gap), grid_top + (i / cols) * (card_h + gap), card_w, card_h);
            motion_cards_[i] = card;
            fill_round(p, card, kCard, 16);
            const QRect thumb(card.left() + 10, card.top() + 10, card_w - 20, thumb_h - 16);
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
                p->drawRoundedRect(card, 16, 16);
            }
            p->setFont(raw_face(22, selected ? QFont::Bold : QFont::Normal));
            p->setPen(selected ? kAccent : kSecondary);
            p->drawText(QRect(card.left(), thumb.bottom() + 2, card_w, card_h - thumb_h - 12),
                        Qt::AlignHCenter | Qt::AlignVCenter, QString::fromUtf8(anyvia::display::motion_title(preset)));
        }
        draw_nav(p, w, h, Page::Settings);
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
        anyvia::display::enable_crisp_render(p);
        const auto motion = effective_motion();
        const int btn_w = 168;
        const int btn_h = 60;
        const int pad = 14;
        const int btn_gap = 16;
        const int pill_w = pad * 2 + btn_w * 2 + btn_gap;
        const int pill_h = pad * 2 + btn_h;
        const int pill_x = (w - pill_w) / 2;
        const int pill_y = h - 36 - pill_h;
        p->setFont(face(22));
        p->setPen(kInk);
        p->drawText(QRect(pill_x - 80, pill_y - 36, pill_w + 160, 28), Qt::AlignHCenter | Qt::AlignVCenter,
                    QStringLiteral("正在预览待机背景 · ") + QString::fromUtf8(anyvia::display::motion_title(motion)));
        fill_round(p, QRect(pill_x, pill_y, pill_w, pill_h), QColor(7, 11, 18, 220), 26);
        p->setPen(QPen(QColor(255, 255, 255, 36), 1));
        p->setBrush(Qt::NoBrush);
        p->drawRoundedRect(QRect(pill_x, pill_y, pill_w, pill_h), 26, 26);
        preview_back_ = QRect(pill_x + pad, pill_y + pad, btn_w, btn_h);
        preview_apply_ = QRect(preview_back_.right() + 1 + btn_gap, pill_y + pad, btn_w, btn_h);
        fill_round(p, preview_back_, QColor(255, 255, 255, 30), btn_h / 2);
        p->setFont(face(24, QFont::DemiBold));
        p->setPen(kInk);
        p->drawText(preview_back_, Qt::AlignCenter, QStringLiteral("返回"));
        fill_round(p, preview_apply_, kAccent, btn_h / 2);
        p->setPen(kOnAccent);
        p->drawText(preview_apply_, Qt::AlignCenter, QStringLiteral("应用"));
    }

    // 页面编辑器：每行 [序号][名称][上移][下移][显示/隐藏]，遍历页面注册表生成。
    void draw_pages_editor(QPainter* p, int w, int h) {
        anyvia::display::enable_crisp_render(p);
        draw_heading(p, w, QStringLiteral("导航栏页面"), QString(), kMeta);
        pages_done_ = QRect(kContentRight - 156, kContentTop, 156, 56);
        draw_pill(p, pages_done_, QStringLiteral("完成"), true, false, 26);

        const auto order = effective_order(prefs_);
        const int row_h = 76;
        const int gap = 14;
        int y = 104;
        for (size_t i = 0; i < order.size() && i < kPageRowsCap; ++i) {
            const PageDef* def = order[i];
            const bool shown = !page_hidden(prefs_, def);
            const QRect row(kContentLeft, y, kContentRight - kContentLeft, row_h);
            fill_round(p, row, kCard, 16);
            p->setFont(raw_face(24, QFont::Bold));
            p->setPen(shown ? kAccent : kQuiet);
            p->drawText(QRect(row.left() + 24, row.top(), 68, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        QStringLiteral("#%1").arg(i + 1));
            p->setFont(raw_face(28, QFont::Bold));
            p->setPen(shown ? kInk : kMeta);
            p->drawText(QRect(row.left() + 96, row.top(), 360, row_h), Qt::AlignVCenter | Qt::AlignLeft,
                        QString::fromUtf8(def->title));
            page_up_[i] = QRect(row.right() - 376, row.top() + (row_h - 52) / 2, 104, 52);
            page_down_[i] = QRect(row.right() - 260, row.top() + (row_h - 52) / 2, 104, 52);
            page_toggle_[i] = QRect(row.right() - 144, row.top() + (row_h - 52) / 2, 124, 52);
            fill_round(p, page_up_[i], kBg, 12);
            fill_round(p, page_down_[i], kBg, 12);
            fill_round(p, page_toggle_[i], shown ? kAccent : kBg, 12);
            p->setFont(raw_face(22, QFont::DemiBold));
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
        p->setFont(face(20));
        p->setPen(kMeta);
        p->drawText(QRect(kContentLeft, y + 8, kContentRight - kContentLeft, 34), Qt::AlignVCenter | Qt::AlignLeft,
                    QStringLiteral("勾选控制左侧导航栏是否显示对应页面；设置页始终常驻。"));
        draw_nav(p, w, h, Page::Settings);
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

    void draw_voice_header(QPainter* p, int w, const QString& title) {
        voice_back_btn_ = QRect(416, 24, 128, 64);
        draw_pill(p, voice_back_btn_, QStringLiteral("返回"), false, false, 26);
        anyvia::display::paint_anyvia_mark(p, QRect(40, 37, 48, 38), kBg.lightness() > 140);
        p->setFont(raw_face(32, QFont::Bold));
        p->setPen(kInk);
        p->drawText(QRect(100, 24, 300, 64), Qt::AlignLeft | Qt::AlignVCenter, QStringLiteral("Anyvia"));
        p->fillRect(40, 104, w - 80, 1, kLine);
        p->setFont(raw_face(34, QFont::Bold));
        if (prefs_.style == "console") {
            anyvia::display::console_title(*p, QRect(40, 116, 480, 56), title,
                                           anyvia::display::display_palette(prefs_.skin, true), 36);
        } else {
            p->setPen(kInk);
            p->drawText(QRect(40, 116, w - 360, 56), Qt::AlignLeft | Qt::AlignVCenter, title);
        }
    }

    void draw_voice(QPainter* p, const QRect& full) {
        anyvia::display::enable_crisp_render(p);
        struct FinalOverlay { ShellWindow* self; QPainter* painter; QRect area; ~FinalOverlay(){self->draw_draft_discard(painter,area);} } overlay{this,p,full};
        apply_colors(prefs_.skin,prefs_.style=="console");
        p->fillRect(full, kBg);
        if(prefs_.style=="console")anyvia::display::console_frame(*p,full.width(),full.height(),anyvia::display::display_palette(prefs_.skin,true));
        const auto ui = session_->voice_ui();
        if (focus_experience_ && focus_select_target_ && personal_picker_ && ui != anyvia::display::VoiceUi::Draft) {
            draw_voice_header(p,full.width(),QStringLiteral("选择接收方"));
            personal_exit_=QRect(full.width()-168,24,128,64);
            draw_pill(p,personal_exit_,QStringLiteral("待机"),false,false,26);
            personal_hits_.clear(); personal_ids_.clear(); project_hit_count_=0;
            const auto inputs=session_->personal_inputs();
            const auto projects=session_->projects();
            const int total=inputs.size()+projects.size();
            const int pages=qMax(1,(total+2)/3); personal_picker_page_=qBound(0,personal_picker_page_,pages-1);
            for (int index=personal_picker_page_*3; index<qMin(total,personal_picker_page_*3+3); ++index) {
                if (index>=inputs.size()) {
                    const auto item=projects.at(index-inputs.size()).toObject();
                    const QRect row(48,200+(index%3)*148,full.width()-96,128);
                    fill_round(p,row,kCard,16);p->setPen(kInk);p->setFont(face(26,QFont::DemiBold));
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
                p->setFont(face(28)); p->drawText(QRect(64,216,full.width()-128,240),Qt::TextWordWrap,
                    QStringLiteral("没有可用接收方。\n请在本人端授予本机具体事项或项目。"));
            }
            personal_refresh_=QRect(48,full.height()-104,240,72);
            personal_legacy_=QRect(304,full.height()-104,260,72);
            personal_previous_=QRect(full.width()-464,full.height()-104,184,72);
            personal_next_=QRect(full.width()-264,full.height()-104,216,72);
            draw_pill(p,personal_refresh_,session_->personal_pending()?QStringLiteral("核对原请求"):QStringLiteral("重新读取"),true,false,26);
            draw_pill(p,personal_legacy_,QStringLiteral("项目与会话"),false,false,26);
            draw_pill(p,personal_previous_,QStringLiteral("上一页"),false,false,26);
            draw_pill(p,personal_next_,QStringLiteral("%1/%2 下一页").arg(personal_picker_page_+1).arg(pages),false,false,26);
            p->setPen(kMeta); p->setFont(face(20));
            p->drawText(QRect(48,full.height()-176,full.width()-96,64),Qt::TextWordWrap,session_->personal_notice());
            return;
        }
        if (focus_experience_ && !focus_select_target_ && ui != anyvia::display::VoiceUi::Draft && ui != anyvia::display::VoiceUi::Confirm) {
            draw_focus(p, full.width(), full.height());
            return;
        }
        if (ui==anyvia::display::VoiceUi::Confirm && focus_experience_ && !recording_) {
            draw_voice_header(p,full.width(),QStringLiteral("需要你确认"));
            fill_round(p,QRect(40,184,full.width()-80,64),kButtonFill,14);
            p->setFont(face(26,QFont::DemiBold));p->setPen(kInk);p->drawText(QRect(64,184,full.width()-128,64),Qt::AlignLeft|Qt::AlignVCenter,session_->confirm_target());
            p->setFont(face(22,QFont::DemiBold));p->setPen(kMeta);p->drawText(QRect(40,280,328,40),Qt::AlignLeft|Qt::AlignVCenter,QStringLiteral("识别原话"));
            const auto words=paginate_text(session_->transcript(),face(26),328,220);
            p->setFont(face(26));p->setPen(kSecondary);p->drawText(QRect(40,328,328,220),Qt::AlignTop|Qt::TextWordWrap,words.first());
            fill_round(p,QRect(416,272,full.width()-456,280),kCard,16);
            confirm_pages_=paginate_text(session_->confirm_question(),face(30),full.width()-520,216);
            confirm_page_=qBound(0,confirm_page_,confirm_pages_.size()-1);
            p->setFont(face(30));p->setPen(kInk);p->drawText(QRect(448,304,full.width()-520,216),Qt::AlignTop|Qt::TextWordWrap,confirm_pages_.at(confirm_page_));
            confirm_previous_=QRect(416,568,176,56);confirm_next_=QRect(608,568,216,56);
            if(confirm_pages_.size()>1){draw_pill(p,confirm_previous_,QStringLiteral("上一页"),false,false,24);draw_pill(p,confirm_next_,QStringLiteral("%1/%2 下一页").arg(confirm_page_+1).arg(confirm_pages_.size()),false,false,24);}
            p->setFont(face(24));p->setPen(kMeta);p->drawText(QRect(40,full.height()-180,full.width()-80,40),Qt::AlignLeft|Qt::AlignVCenter,QStringLiteral("只有点击确认按钮才会执行这项操作。"));
            no_btn_=QRect(full.width()-756,full.height()-112,336,76);
            ok_btn_=QRect(full.width()-396,full.height()-112,356,76);
            draw_pill(p,no_btn_,QStringLiteral("取消"),false,false,30);
            draw_pill(p,ok_btn_,QStringLiteral("确认"),true,false,30);
            return;
        }
        if (ui==anyvia::display::VoiceUi::Draft) {
            if(reviewed_draft_!=session_->transcript()){reviewed_draft_=session_->transcript();review_page_=0;}
            const int body_height=full.height()-456;
            review_pages_=paginate_text(reviewed_draft_,face(32),full.width()-136,body_height-40);
            const int pages=qMax(1,review_pages_.size());review_page_=qBound(0,review_page_,pages-1);
            draw_voice_header(p,full.width(),QStringLiteral("核对后发送"));
            fill_round(p,QRect(40,184,full.width()-80,64),kButtonFill,14);p->setFont(face(26,QFont::DemiBold));p->setPen(kInk);
            p->drawText(QRect(64,184,full.width()-128,64),Qt::AlignLeft|Qt::AlignVCenter,focus_target_label_.isEmpty()?QStringLiteral("录音时所选接收方"):focus_target_label_);
            fill_round(p,QRect(40,264,full.width()-80,body_height),kCard,16);p->setFont(face(32));p->setPen(kInk);
            p->drawText(QRect(68,284,full.width()-136,body_height-40),Qt::AlignTop|Qt::TextWordWrap,review_pages_.at(review_page_));
            draft_prev_btn_=QRect();
            cancel_btn_=QRect();
            if(pages>1){
                draft_prev_btn_=QRect(full.width()-216,full.height()-176,176,52);
                cancel_btn_=draft_prev_btn_;
                draw_pill(p,draft_prev_btn_,QStringLiteral("‹ 上一页"),false,false,24);
            }
            p->setFont(face(22));p->setPen(kMeta);
            p->drawText(QRect(40,full.height()-176,full.width()-272,52),Qt::AlignLeft|Qt::AlignVCenter,
                        QStringLiteral("尚未发送 · %1 / %2 页 · 可接外置键盘修订").arg(review_page_+1).arg(pages));
            close_btn_=QRect(40,full.height()-108,208,76);
            draft_rerecord_btn_=QRect(264,full.height()-108,272,76);
            draft_continue_btn_=QRect(552,full.height()-108,272,76);
            talk_btn_=QRect(840,full.height()-108,full.width()-40-840,76);
            draw_pill(p,close_btn_,QStringLiteral("取消草稿"),false,false,28);
            draw_tinted_pill(p,draft_rerecord_btn_,QStringLiteral("重新录音"),30);
            draw_tinted_pill(p,draft_continue_btn_,QStringLiteral("继续录音"),30);
            const QString send_label=review_page_+1<pages?QStringLiteral("下一页 ›"):reviewed_draft_.trimmed().isEmpty()?QStringLiteral("请输入文字"):QStringLiteral("确认发送");
            draw_pill(p,talk_btn_,send_label,!reviewed_draft_.trimmed().isEmpty(),false,30);
            return;
        }
        const QString phase = recording_ ? QStringLiteral("正在聆听") : session_->voice_phase_label();
        p->setFont(face(38, QFont::DemiBold));
        p->setPen(kInk);
        p->drawText(QRect(kGutter, 28, 280, 60), Qt::AlignVCenter | Qt::AlignLeft,
                    focus_experience_ ? QStringLiteral("接着说") : QStringLiteral("语音"));
        p->setFont(face(22, QFont::DemiBold));
        p->setPen(ui == anyvia::display::VoiceUi::Failed ? kDanger : kAccent);
        p->drawText(QRect(full.width() - kGutter - 380, 28, 260, 60), Qt::AlignVCenter | Qt::AlignRight, phase);
        close_btn_ = QRect(full.width() - kGutter - 96, 28, 96, 60);
        p->setFont(face(24, QFont::DemiBold));
        p->setPen(kInk);
        p->drawText(close_btn_, Qt::AlignCenter, QStringLiteral("取消"));
        project_hit_count_ = 0;
        session_hit_count_ = 0;
        int list_bottom = 148;
        {
            int x = kGutter;
            int y = 92;
            auto chip = [&](const QString& name, bool on, int min_w) -> QRect {
                int w = qBound(min_w, name.size() * 22 + 40, 320);
                if (x + w > full.width() - kGutter) { x = kGutter; y += 54; }
                const QRect placed(x, y, w, 46);
                fill_round(p, placed, on ? kAccent : kCard, 22);
                p->setPen(on ? kOnAccent : kSecondary);
                p->setFont(face(20, QFont::DemiBold));
                p->drawText(placed, Qt::AlignCenter, name);
                x = placed.right() + 12;
                list_bottom = placed.bottom() + 12;
                return placed;
            };
            mode_anyvia_ = focus_experience_ ? QRect() : chip(QStringLiteral("通用助手"), !ask_project_, 132);
            mode_personal_ = focus_experience_ ? chip(QStringLiteral("个人事项 v3"),false,176) : QRect();
            const auto projects = session_->projects();
            for (int i = 0; i < projects.size() && i < 6; ++i) {
                const auto item = projects.at(i).toObject();
                project_ids_[project_hit_count_] = item.value(QStringLiteral("id")).toString();
                project_revisions_[project_hit_count_] = item.value(QStringLiteral("workspace_revision")).toString();
                project_names_[project_hit_count_] = item.value(QStringLiteral("name")).toString();
                project_hits_[project_hit_count_++] = chip(item.value(QStringLiteral("name")).toString(),
                    ask_project_ && project_session_id_.isEmpty() && project_pick_ == i, 132);
            }
            const auto sessions = session_->project_sessions();
            for (int i = 0; i < sessions.size() && session_hit_count_ < 4; ++i) {
                const auto item = sessions.at(i).toObject();
                const QString id = item.value(QStringLiteral("id")).toString();
                session_hits_[session_hit_count_] = chip(
                    QStringLiteral("继续 · ") + item.value(QStringLiteral("title")).toString(),
                    ask_project_ && project_session_id_ == id, 176);
                session_ids_[session_hit_count_] = id;
                session_project_ids_[session_hit_count_] = item.value(QStringLiteral("project_id")).toString();
                ++session_hit_count_;
            }
            p->setFont(face(20));
            p->setPen(kMeta);
            const QString note = ask_project_
                ? (session_->project_queue_text().isEmpty() ? session_->project_notice() : session_->project_queue_text())
                : QStringLiteral("仅查询本设备已授权的信息");
            p->drawText(QRect(kGutter, list_bottom, full.width() - kGutter * 2, 30), Qt::AlignVCenter | Qt::AlignLeft, note);
            list_bottom += 38;
        }

        const bool busy = ui == anyvia::display::VoiceUi::Uploading || ui == anyvia::display::VoiceUi::Recognizing ||
                          ui == anyvia::display::VoiceUi::Processing;
        const bool show_transcript = !recording_ && !session_->transcript().isEmpty() &&
                                     (ui == anyvia::display::VoiceUi::Processing || ui == anyvia::display::VoiceUi::Reply ||
                                      ui == anyvia::display::VoiceUi::Confirm);
        int stage_top = qMax(160, list_bottom);
        if (show_transcript) {
            p->setFont(face(20));
            p->setPen(kMeta);
            p->drawText(QRect(136, 100, full.width() - 272, 28), Qt::AlignLeft, QStringLiteral("你说"));
            p->setFont(face(24));
            p->setPen(kSecondary);
            p->drawText(QRect(136, 130, full.width() - 272, 44), Qt::AlignLeft | Qt::TextWordWrap, session_->transcript());
            p->fillRect(136, 180, full.width() - 272, 1, kLine);
            stage_top = 200;
        }
        const QRect stage(80, stage_top, full.width() - 160, full.height() - stage_top - 112);
        if (ui == anyvia::display::VoiceUi::Reply && !recording_) {
            p->setFont(face(30));
            p->setPen(kInk);
            p->drawText(stage.adjusted(56, 0, -56, 0), Qt::AlignHCenter | Qt::AlignTop | Qt::TextWordWrap, session_->reply_text());
        } else if (ui == anyvia::display::VoiceUi::Confirm && !recording_) {
            p->setFont(face(30, QFont::DemiBold));
            p->setPen(kInk);
            p->drawText(QRect(160, stage.top(), full.width() - 320, 88), Qt::AlignHCenter | Qt::AlignTop | Qt::TextWordWrap,
                        session_->confirm_question());
            if (!session_->confirm_target().isEmpty()) {
                const QRect card(stage.center().x() - 240, stage.top() + 104, 480, 64);
                fill_round(p, card, kCard, 18);
                p->setFont(face(24));
                p->setPen(kSecondary);
                p->drawText(card.adjusted(24, 0, -24, 0), Qt::AlignCenter, session_->confirm_target());
            }
            p->setFont(face(22));
            p->setPen(kMeta);
            p->drawText(QRect(160, stage.top() + 184, full.width() - 320, 40), Qt::AlignHCenter,
                        QStringLiteral("只有点击确认按钮才会执行这项操作。"));
        } else if (ui == anyvia::display::VoiceUi::Processing && !recording_) {
            draw_voice_wave(p, QRect(stage.center().x() - 210, stage.center().y() - 44, 420, 88), false, 0);
            p->setFont(face(24));
            p->setPen(kMeta);
            p->drawText(QRect(stage.left(), stage.center().y() + 56, stage.width(), 40), Qt::AlignHCenter,
                        QStringLiteral("正在等待网关回复。"));
        } else {
            p->setFont(face(36, QFont::Bold));
            p->setPen(kInk);
            p->drawText(QRect(stage.left(), stage.top() + 24, stage.width(), 56), Qt::AlignHCenter,
                        recording_ ? QStringLiteral("正在聆听") : session_->voice_headline());
            p->setFont(face(24));
            p->setPen(ui == anyvia::display::VoiceUi::Failed ? kDanger : kMeta);
            p->drawText(QRect(stage.left(), stage.top() + 88, stage.width(), 40), Qt::AlignHCenter,
                        recording_ ? (focus_experience_ && ask_project_
                            ? QStringLiteral("结束后先核对文字，确认才发送。")
                            : QStringLiteral("说完后点「结束说话」，识别后自动处理。")) : session_->voice_support());
            if (recording_ || busy) {
                draw_voice_wave(p, QRect(stage.center().x() - 210, stage.top() + 144, 420, 88), recording_,
                                recording_ ? level_ : 0);
            }
            if (recording_) {
                const int elapsed = capture_.elapsed_ms();
                const qreal progress = qBound(0.0, elapsed / double(anyvia::display::kMaxVoiceMs), 1.0);
                const QRect track(stage.center().x() - 176, stage.top() + 252, 352, 4);
                fill_round(p, track, kLine, 2);
                fill_round(p, QRect(track.left(), track.top(), static_cast<int>(track.width() * progress), 4), kDanger, 2);
                p->setFont(face(20));
                p->setPen(kSecondary);
                p->drawText(QRect(track.left(), track.bottom() + 8, 160, 28), Qt::AlignLeft,
                            QString("%1.%2 秒").arg(elapsed / 1000).arg((elapsed % 1000) / 100));
                p->setPen(kMeta);
                p->drawText(QRect(track.right() - 160, track.bottom() + 8, 160, 28), Qt::AlignRight, QStringLiteral("最长 15 秒"));
            }
        }

        talk_btn_ = QRect(full.width() / 2 - 260, full.height() - 100, 344, 74);
        cancel_btn_ = QRect(full.width() / 2 + 104, full.height() - 100, 188, 74);
        no_btn_ = QRect(full.width() / 2 - 268, full.height() - 100, 248, 74);
        ok_btn_ = QRect(full.width() / 2 + 20, full.height() - 100, 248, 74);
        if (ui == anyvia::display::VoiceUi::Confirm && !recording_) {
            draw_pill(p, no_btn_, QStringLiteral("取消"), false, false, 30);
            draw_pill(p, ok_btn_, QStringLiteral("确认"), true, false, 30);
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
            draw_pill(p, talk_btn_, label, true, recording_, 30);
        }
        if (recording_ || busy) draw_pill(p, cancel_btn_, QStringLiteral("取消"), false, false, 28);
    }

    void draw_voice_wave(QPainter* p, const QRect& box, bool listening, int level) {
        anyvia::display::enable_crisp_render(p);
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
    }

    void draw_pill(QPainter* p, const QRect& rect, const QString& label, bool primary, bool recording, int font_px = 26) {
        const QColor fill = recording ? kDanger : primary ? kAccent : kCard;
        const QColor text = recording || primary ? kOnAccent : kSecondary;
        fill_round(p, rect, fill, 14);
        if (!primary && !recording) {
            p->setPen(QPen(kLine, 1));
            p->setBrush(Qt::NoBrush);
            if (prefs_.style == "console") p->drawRect(rect.adjusted(0, 0, -1, -1));
            else p->drawRoundedRect(rect.adjusted(0, 0, -1, -1), 14, 14);
        }
        p->setPen(text);
        auto font = face(font_px, primary || recording ? QFont::Bold : QFont::DemiBold);
        while (font.pixelSize() > 20 && QFontMetrics(font).horizontalAdvance(label) > rect.width() - 24) {
            font.setPixelSize(font.pixelSize() - 1);
        }
        p->setFont(font);
        p->drawText(rect, Qt::AlignCenter, label);
    }

    void draw_tinted_pill(QPainter* p, const QRect& rect, const QString& label, int font_px = 30) {
        fill_round(p, rect, kButtonFill, 14);
        if (prefs_.style == "console") {
            p->setPen(QPen(kAccent, 1));
            p->setBrush(Qt::NoBrush);
            p->drawRect(rect.adjusted(0, 0, -1, -1));
        }
        p->setPen(kButtonText);
        auto font = face(font_px, QFont::Bold);
        while (font.pixelSize() > 20 && QFontMetrics(font).horizontalAdvance(label) > rect.width() - 24) {
            font.setPixelSize(font.pixelSize() - 1);
        }
        p->setFont(font);
        p->drawText(rect, Qt::AlignCenter, label);
    }

    void draw_draft_discard(QPainter* p,const QRect& full){
        if(!draft_discard_armed_)return;
        p->fillRect(full,QColor(0,0,0,180));const QRect card(full.center().x()-380,full.center().y()-140,760,280);
        fill_round(p,card,kCard,16);p->setPen(kInk);p->setFont(face(30,QFont::DemiBold));
        p->drawText(card.adjusted(32,24,-32,-140),Qt::AlignLeft|Qt::AlignVCenter|Qt::TextWordWrap,QStringLiteral("保留这段尚未发送的文字？"));
        discard_keep_btn_=QRect(card.x()+32,card.bottom()-100,332,68);discard_confirm_btn_=QRect(card.x()+396,card.bottom()-100,332,68);
        draw_pill(p,discard_keep_btn_,QStringLiteral("继续编辑"),true,false,28);draw_pill(p,discard_confirm_btn_,QStringLiteral("放弃草稿"),false,false,28);
    }

    void finish_target_selection(){
        session_->cancel_voice();voice_open_=false;focus_select_target_=false;focus_home_=false;focus_menu_=false;
        public_standby_=false;page_=Page::Voice;privacy_idle_ms_=idle_ticks_=0;
    }

    void continue_draft_recording(){
        if(recording_||!session_->begin_voice_append())return;
        speech_->cancel();
        if(!capture_.start()){session_->show_voice_error(QStringLiteral("麦克风暂时不可用，原草稿已保留。"));return;}
        recording_=true;music_.set_recording(true);privacy_idle_ms_=0;
    }

    void rerecord_draft() {
        if (recording_ || !session_->is_authenticated() || session_->voice_ui() != anyvia::display::VoiceUi::Draft ||
            session_->project_request_unresolved() || session_->personal_pending()) {
            return;
        }
        if (session_->personal_selected() && !session_->personal_can_input()) {
            session_->show_voice_error(QStringLiteral("个人许可已过期或正在核对，请重新读取。"));
            return;
        }
        const QString saved = session_->transcript();
        if (!session_->edit_voice_draft(QString())) return;
        if (!session_->begin_voice_append()) {
            session_->edit_voice_draft(saved);
            return;
        }
        speech_->cancel();
        if (!capture_.start()) {
            session_->cancel_voice_append();
            session_->edit_voice_draft(saved);
            return;
        }
        reviewed_draft_.clear();
        review_page_ = 0;
        recording_ = true;
        music_.set_recording(true);
        privacy_idle_ms_ = 0;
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
            if (draft_continue_btn_.contains(pt)) { continue_draft_recording(); return; }
            if (draft_rerecord_btn_.contains(pt)) { rerecord_draft(); return; }
            if (draft_prev_btn_.contains(pt)) { review_page_ = qMax(0, review_page_ - 1); return; }
            if (talk_btn_.contains(pt)) {
                if (reviewed_draft_.trimmed().isEmpty()) return;
                if (review_page_ + 1 < qMax(1, review_pages_.size())) ++review_page_;
                else session_->send_voice_draft();
            } else if (close_btn_.contains(pt)) {
                if (!reviewed_draft_.trimmed().isEmpty()) draft_discard_armed_ = true;
                else { review_page_ = 0; session_->cancel_voice(); voice_open_ = false; }
            }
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
        const auto current_ui = session_->voice_ui();
        if (focus_experience_ && !focus_select_target_ && current_ui != anyvia::display::VoiceUi::Draft && current_ui != anyvia::display::VoiceUi::Confirm) {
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
            if (session_->begin_personal_draft()) { voice_open_ = true; focus_select_target_ = false; }
            return;
        }
        ask_project_ = true;
        if (!capture_target()) { open_focus_voice(true); return; }
        if (!session_->begin_text_draft(captured_project_id_, captured_project_revision_, captured_session_id_)) return;
        voice_open_ = true; focus_select_target_ = false;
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
    int usage_page_ = 0;
    QRect usage_prev_btn_, usage_next_btn_;
    QRect inbox_prev_btn_, inbox_voice_btn_, detail_prev_btn_, detail_next_btn_;
    QString active_inbox_id_;
    int detail_page_ = 0;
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
    QRect draft_continue_btn_;
    QRect draft_rerecord_btn_;
    QRect draft_prev_btn_;
    int review_page_ = 0;
    bool public_standby_ = false;
    bool was_authenticated_ = false;
    int privacy_idle_ms_ = 0;
    qint64 disconnected_since_ms_ = 0;
    QRect public_enter_;
    QRect standby_presence_rect_;
    QString standby_presence_label_;
    bool standby_presence_waiting_ = false;
    bool standby_presence_source_attention_ = false;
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
