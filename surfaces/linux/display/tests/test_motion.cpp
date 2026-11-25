// Exercise the actual ShellWindow handlers in an isolated Qt offscreen environment.
#define main anyvia_display_application_main
#include "../src/app/main.cpp"
#undef main

#include "session/Credentials.h"
#include <iostream>
#include <stdexcept>

namespace anyvia::display {
// Test fixture injection only; the real window handlers and session methods run below.
class SpeechOutputTest {
public:
    static void artifactFixture(PersonalArtifactReader* reader) {
        reader->active_=true;reader->space_=reader->session_->personal_space();reader->case_=reader->session_->personal_case();
        for(int i=0;i<2;++i){
            QJsonObject ref{{"grantId",QString("30000000-0000-4000-8000-%1").arg(i+1,12,10,QChar('0'))},{"grantRevision",1},
              {"spaceId",reader->space_},{"caseId",reader->case_},{"artifactId","30000000-0000-4000-8000-000000000030"},
              {"versionId",QString("40000000-0000-4000-8000-%1").arg(i+1,12,10,QChar('0'))},{"title",QStringLiteral("合成验收文档 · %1").arg(i+1)},
              {"fileName","synthetic.txt"},{"sha256",QString(64,QChar('a'))},{"expiresAt",static_cast<double>(QDateTime::currentMSecsSinceEpoch()+60000)},
              {"sourceKind","agent_output"},{"sourceControl","unverified"},{"mimeType","text/plain"},{"byteLength",100}};
            reader->refs_.append(ref);
            const auto text=QStringLiteral("这是合成界面验收文档，不是真实 Agent 结果。\n版本 %1：保留书柜，调整书桌位置；不发布。\n").arg(i+1).repeated(i?12:8);
            reader->previews_.append({ref,text,{}});
        }
    }
    static void personalFixture(GatewaySession* s) {
        s->token_="synthetic-focus-token"; s->authenticated_=true;
        s->personal_inputs_={};
        for(int i=0;i<4;++i) s->personal_inputs_.append(QJsonObject{
          {"id",QString("10000000-0000-4000-8000-%1").arg(i+1,12,10,QChar('0'))},{"revision",1},{"label",QStringLiteral("书房布置 · %1").arg(i+1)},{"spaceId","synthetic-space"},
          {"expected",QJsonObject{{"nodeId","synthetic-node"},{"authorityEpoch",1},{"vaultGeneration",1},{"restrictionSequence",0}}},
          {"target",QJsonObject{{"hostId","synthetic-work-computer"},{"connectionId","10000000-0000-4000-8000-000000000020"},{"connectionRevision",1},{"connectionEpoch",1},{"provider","claude"}}},
          {"caseScope",QJsonObject{{"caseId","10000000-0000-4000-8000-000000000030"},{"caseRevision",2},{"controlGeneration",1},{"hardConstraintsRevision",1}}},
          {"expiresAt",static_cast<double>(QDateTime::currentMSecsSinceEpoch()+60000)},{"maxSubmissions",2},
          {"perSubmission",QJsonObject{{"maxRequests",1},{"maxCostMicros",1000000},{"costUnit","prompt-request"}}}});
    }
};
}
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
            check(window.motion_btn_.left() >= kRail && window.motion_btn_.bottom() <= kContentBottom,
                  "background setting must remain inside content area beside left rail");
            window.draw_motion_picker(&painter, 1280, 800);
            for (const auto& card : window.motion_cards_) {
                check(card.width() > 0 && card.height() > 0 && card.left() >= kRail && card.bottom() <= kContentBottom,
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
              "whole standby surface must accept entry");
        window.handle_tap(QPoint(1, 1), 1280, 800);
        check(window.public_standby_ && window.ambient_studio_.navigationVisible(),
              "first tap reveals navigation without opening private content");
        window.open_navigation(Page::Settings);
        window.draw_settings(&painter, 1280, 800);
        window.hit_settings(window.motion_btn_.center());
        check(window.ambient_studio_.editing(), "settings opens ambient layout editor");
        window.advance_privacy_idle(60000);
        check(window.ambient_studio_.editing(), "layout editing must not time out");
        window.ambient_studio_.cancelEditing();
        check(window.page_ == Page::Settings, "editor cancel returns to settings");
        window.return_to_public();
        window.session_->clear_pair();
        window.handle_tap(window.public_enter_.center(), 1280, 800);
        check(window.public_standby_,"first tap keeps the public canvas");
        window.open_navigation(Page::Voice);
        check(!window.public_standby_ && !window.voice_open_ && !window.recording_,
              "personal entry must not record or submit");
        window.idle_sec_ = 0;
        window.advance_privacy_idle(60000);
        check(window.public_standby_, "legacy never-idle setting must not defeat privacy timeout");
        window.last_call_ms_ = 0;
        window.trigger_voice();
        check(window.public_standby_ && window.ambient_studio_.navigationVisible() && !window.recording_, "first physical voice press reveals navigation without recording");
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
        check(focus.pixelColor(1, 1) == QColor(anyvia::display::display_palette(window.prefs_.skin, window.prefs_.style == "console").bg),
              "focus follows the current selected skin and interface style");
        focus_painter.end();
        focus.save(QStringLiteral("/tmp/anyvia-focus-home.png"));
        anyvia::display::SpeechOutputTest::personalFixture(window.session_);
        window.screen_off_=false; window.public_standby_=false; window.voice_open_=true;
        window.focus_select_target_=true; window.personal_picker_=true;
        QImage personal(1280,800,QImage::Format_ARGB32_Premultiplied); QPainter pp(&personal);
        window.draw_voice(&pp,QRect(0,0,1280,800));
        check(window.personal_hits_.size()==3,"personal catalog has three visible choices, no default");
        check(!window.session_->personal_selected(),"painting must not choose a permission");
        window.hit_voice(window.personal_next_.center()); window.draw_voice(&pp,QRect(0,0,1280,800));
        check(window.personal_hits_.size()==1,"fourth permission remains reachable by explicit paging");
        window.hit_voice(window.personal_hits_.first().center());
        check(window.session_->personal_selected() && !window.focus_select_target_,"explicit choice opens exact personal context");
        check(!window.recording_ && !window.session_->personal_pending(),"selection does not record or dispatch");
        const auto selected_label=window.session_->personal_label();
        window.focus_select_target_=true; window.personal_picker_page_=0;
        window.draw_voice(&pp,QRect(0,0,1280,800));
        window.last_call_ms_=0; window.trigger_voice();
        check(!window.recording_,"physical voice key cannot use old selection while picker is open");
        // Reproduce an already-active local capture independently of ALSA availability.
        window.recording_=true;
        window.hit_voice(window.personal_hits_.first().center());
        check(window.session_->personal_label()==selected_label,"active capture must freeze exact personal recipient");
        window.hit_voice(window.personal_legacy_.center());
        check(window.personal_picker_ && window.session_->personal_selected(),"active capture cannot fall back to v2 target");
        window.recording_=false; window.focus_select_target_=false;
        window.draw_focus(&pp,1280,800); pp.end(); personal.save("/tmp/anyvia-personal-focus.png");
        anyvia::display::SpeechOutputTest::artifactFixture(window.artifacts_);
        QImage canvas(1280,800,QImage::Format_ARGB32_Premultiplied);QPainter cp(&canvas);
        window.draw_artifacts(&cp,1280,800);
        check(window.artifact_hits_.size()==2,"two explicit artifact versions are reachable");
        check(!window.artifact_list_next_.intersects(window.artifact_meta_btn_),"artifact controls do not overlap");
        check(window.artifact_text_pages_[0].size()>1 && window.artifact_text_pages_[1].size()>1,"long fixed versions are paginated");
        window.hit_artifacts(window.artifact_text_next_.center());window.draw_artifacts(&cp,1280,800);
        check(window.artifact_text_page_==1,"actual canvas next page advances");
        cp.end();canvas.save("/tmp/anyvia-personal-canvas.png");
        window.open_text_draft();check(!window.artifacts_->active(),"new input clears artifact view and bytes");
        check(window.artifact_text_pages_[0].isEmpty() && window.artifact_text_pages_[1].isEmpty() && window.artifact_hit_refs_.isEmpty(),
              "reader clear must also erase copied window text and reference caches");
        check(window.session_->voice_ui()==anyvia::display::VoiceUi::Draft,"personal keyboard opens editable review");
        window.edit_draft_key(QStringLiteral("不发布，仅修改第二版。"));
        check(window.session_->transcript()==QStringLiteral("不发布，仅修改第二版。"),"personal draft keeps original negation");
        check(!window.session_->personal_pending(),"typing is not dispatch");
        window.return_to_public(); check(window.session_->transcript().isEmpty() && !window.session_->personal_selected(),"public return clears v3 draft and selection");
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
