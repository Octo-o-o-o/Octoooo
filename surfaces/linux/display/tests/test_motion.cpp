// Exercise the actual ShellWindow handlers in an isolated Qt offscreen environment.
#define main anyvia_display_application_main
#include "../src/app/main.cpp"
#undef main

#include "session/Credentials.h"
#include <iostream>
#include <stdexcept>

namespace {
class ShellWindowTest {
    static void check(bool ok, const char* message) {
        if (!ok) throw std::runtime_error(message);
    }
public:
    static void run() {
        anyvia::display::KeyPad keys;
        const auto identity = anyvia::display::load_or_create_identity("/var/lib/anyvia-display/identity.json");
        ShellWindow window(identity, QStringLiteral("http://192.168.1.2:8787"), &keys);
        window.clock_.stop();
        window.page_ = Page::Settings;
        window.prefs_.motion = "photos";
        window.preview_motion_ = "tide";
        window.preview_active_ = true;
        window.sync_music_prefs();
        check(anyvia::display::load_ambient_prefs("/var/lib/anyvia-display/prefs.json").motion == "photos",
              "music event must not persist a preview");
        check(window.effective_motion() == anyvia::display::StandbyMotion::Tide, "preview must render selected motion");
        QImage image(1280, 800, QImage::Format_ARGB32_Premultiplied);
        QPainter painter(&image);
        window.draw_preview_overlay(&painter, 1280, 800);
        window.handle_tap(window.preview_back_.center(), 1280, 800);
        check(!window.preview_active_ && window.prefs_.motion == "photos" && window.motion_picker_,
              "back must discard preview and restore picker");
        window.motion_picker_ = false;
        window.preview_active_ = true;
        window.handle_tap(window.preview_apply_.center(), 1280, 800);
        check(!window.preview_active_ && window.prefs_.motion == "tide", "apply must commit preview");
        check(anyvia::display::load_ambient_prefs("/var/lib/anyvia-display/prefs.json").motion == "tide",
              "apply must persist motion");
        for (int step = -1; step <= 3; ++step) {
            window.prefs_.font_step = step;
            apply_font_scale(step);
            window.draw_settings(&painter, 1280, 800);
            check(window.motion_btn_.bottom() < 800 - kNav, "background setting must remain above navigation");
            window.draw_motion_picker(&painter, 1280, 800);
            for (const auto& card : window.motion_cards_) {
                check(card.width() > 0 && card.height() > 0 && card.bottom() < 800 - kNav,
                      "all motion presets must remain inside picker");
            }
        }
        for (int i = 0; i < 8; ++i) {
            const auto motion = window.motion_presets()[i];
            window.prefs_.motion = anyvia::display::motion_id(motion);
            image.fill(Qt::black);
            window.draw_lock(&painter, 1280, 800);
            check(!anyvia::display::motion_preview_image(motion).isNull(), "packaged preview image must decode");
        }
        int regression_failures = 0;
        // Rendering must not depend on which other skin filled a cache first.
        for (const auto skin : {anyvia::display::DisplaySkin::Night, anyvia::display::DisplaySkin::Mist,
                                anyvia::display::DisplaySkin::Matrix, anyvia::display::DisplaySkin::Night}) {
            QImage frame(1280, 800, QImage::Format_ARGB32_Premultiplied);
            frame.fill(Qt::transparent);
            QPainter fp(&frame);
            anyvia::display::draw_standby_motion(&fp, 1280, 800, anyvia::display::StandbyMotion::Drift, 31.0,
                                                 anyvia::display::display_palette(skin));
            fp.end();
            int visible = 0;
            for (int y = 0; y < frame.height(); ++y)
                for (int x = 0; x < frame.width(); ++x) if (qAlpha(frame.pixel(x, y)) > 0) ++visible;
            if (visible < 1000) { ++regression_failures; std::cerr << "FAIL drift skin cache exhaustion\n"; }
        }
        // Invoke the actual disconnect slot, retaining the stored pairing token.
        anyvia::display::save_credentials("/var/lib/anyvia-display/credentials.json",
            {"http://192.168.1.2:8787", identity.device_id, "synthetic-motion-test-token"});
        window.session_->start(QStringLiteral("http://192.168.1.2:8787"));
        check(window.session_->paired(), "disconnect regression requires retained pairing");
        window.prefs_.motion = "photos";
        window.persist_prefs();
        window.preview_active_ = true;
        window.preview_motion_ = "tide";
        check(QMetaObject::invokeMethod(window.session_, "on_closed", Qt::DirectConnection), "actual disconnect slot");
        check(window.session_->paired(), "ordinary disconnect must retain pairing token");
        if (window.preview_active_) { ++regression_failures; std::cerr << "FAIL disconnect must discard preview\n"; }
        check(anyvia::display::load_ambient_prefs("/var/lib/anyvia-display/prefs.json").motion == "photos",
              "disconnect must not save preview");
        check(regression_failures == 0, "motion regression failures");
        window.focus_experience_ = true;
        window.voice_open_ = true;
        window.selected_ = QStringLiteral("private-selection");
        window.project_session_id_ = QStringLiteral("private-session");
        window.preview_active_ = true;
        window.return_to_public();
        check(window.public_standby_ && !window.voice_open_ && !window.recording_ && !window.can_swipe(),
              "privacy curtain must cancel voice and prevent navigation");
        check(!window.music_.speech_allowed() && !window.music_.status().playing,
              "public curtain must silence background music as well as speech");
        check(window.selected_.isEmpty() && window.project_session_id_.isEmpty() && !window.preview_active_,
              "public return must discard personal view selections and overlays");
        window.draw_public(&painter, 1280, 800);
        check(window.public_enter_.height() >= 64 && window.public_enter_.bottom() < 800,
              "public entry must be a large visible explicit action");
        window.handle_tap(QPoint(1, 1), 1280, 800);
        check(window.public_standby_, "background touch must not expose personal content");
        window.handle_tap(window.public_enter_.center(), 1280, 800);
        check(window.public_standby_, "saved token must not reveal content before live authorization");
        window.session_->clear_pair();
        window.handle_tap(window.public_enter_.center(), 1280, 800);
        check(!window.public_standby_ && !window.voice_open_ && !window.recording_,
              "personal entry must not record or submit");
        window.idle_sec_ = 0;
        window.advance_privacy_idle(60000);
        check(window.public_standby_, "legacy never-idle setting must not defeat privacy timeout");
        window.last_call_ms_ = 0;
        window.trigger_voice();
        check(!window.public_standby_ && !window.recording_, "first physical voice press only opens privacy curtain");
        window.last_power_ms_ = 0;
        window.toggle_panel();
        check(window.screen_off_ && window.public_standby_, "panel off must return to public");
        painter.end();
        image.save(QStringLiteral("/tmp/anyvia-public-standby.png"));
        apply_font_scale(0);
        QImage focus(1280, 800, QImage::Format_ARGB32_Premultiplied);
        QPainter focus_painter(&focus);
        window.focus_menu_ = false;
        window.draw_focus(&focus_painter, 1280, 800);
        check(window.focus_talk_btn_.height() >= 64 && window.focus_talk_btn_.bottom() < 800,
              "focus main action stays within screen");
        check(!window.focus_target_btn_.intersects(window.focus_talk_btn_), "target and talk actions must not overlap");
        check(focus.pixelColor(1, 1) == QColor("#202320"), "focus follows reviewed ink palette");
        focus_painter.end();
        focus.save(QStringLiteral("/tmp/anyvia-focus-home.png"));
        const QString sample = QStringLiteral("第一行🙂\n第二行。") .repeated(80);
        const auto pages = paginate_text(sample, face(24), 500, 200);
        check(pages.size() > 1, "long transcript must be paginated using text layout");
        for (const auto& page : pages) {
            check(page.isEmpty() || !page.front().isLowSurrogate(), "page cannot start inside a Unicode character");
            check(page.isEmpty() || !page.back().isHighSurrogate(), "page cannot end inside a Unicode character");
        }
        std::cout << "motion handlers, persistence, layouts, assets, skin switching and disconnect passed\n";
    }
};
}
int main(int argc, char** argv) {
    QGuiApplication app(argc, argv);
    try { ShellWindowTest::run(); }
    catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
    return 0;
}
