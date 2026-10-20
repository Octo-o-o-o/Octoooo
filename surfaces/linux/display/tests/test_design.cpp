// Production window and pointer handlers; device/network startup is disabled.
#define main anyvia_display_application_main
#include "../src/app/main.cpp"
#undef main
#include <QTemporaryDir>
#include <iostream>
#include <stdexcept>

namespace anyvia::display {
class SpeechOutputTest {
public:
    static void append_checks(GatewaySession* s){
        auto check=[](bool value,const char* message){if(!value)throw std::runtime_error(message);};
        s->authenticated_=true;s->token_.clear();s->pending_request_.clear();s->project_voice_=true;
        s->personal_permission_={};s->voice_ui_=VoiceUi::Draft;s->transcript_=QStringLiteral("original draft");
        s->pending_project_id_="captured-project";s->pending_project_revision_="captured-revision";s->pending_project_session_.clear();
        s->voice_review_required_=false;
        check(s->begin_voice_append(),"begin append");s->audio_id_="append-audio";
        s->handle_audio_result({{"audio_id","append-audio"},{"status","recognized"},{"text","additional sentence"}});
        check(s->voice_ui_==VoiceUi::Draft&&s->transcript_=="original draft\nadditional sentence","append returns to review without auto send");
        check(s->pending_project_id_=="captured-project"&&s->pending_project_revision_=="captured-revision","append retains captured recipient");
        const QString retained=s->transcript_;
        s->handle_audio_result({{"audio_id","append-audio"},{"status","recognized"},{"text","duplicate"}});
        check(s->transcript_==retained,"duplicate transcription ignored");
        check(s->begin_voice_append(),"begin cancellable append");s->cancel_voice_append();
        check(s->voice_ui_==VoiceUi::Draft&&s->transcript_==retained&&s->pending_project_id_=="captured-project","cancel preserves draft and recipient");
        check(s->begin_voice_append(),"begin failed append");s->show_voice_error("transcription failed");
        check(s->voice_ui_==VoiceUi::Draft&&s->transcript_==retained,"failure preserves draft");
        check(s->begin_voice_append(),"begin oversized append");s->audio_id_="overflow";
        s->handle_audio_result({{"audio_id","overflow"},{"status","recognized"},{"text",QString(4000,'x')}});
        check(s->voice_ui_==VoiceUi::Draft&&s->transcript_==retained,"overflow preserves draft");
        check(s->begin_voice_append(),"begin empty append");s->audio_id_="empty";
        s->handle_audio_result({{"audio_id","empty"},{"status","recognized"},{"text"," "}});
        check(s->voice_ui_==VoiceUi::Draft&&s->transcript_==retained,"empty result preserves draft");
        std::cout<<"PASS: append retains recipient, review required, duplicate/cancel/failure/overflow/empty preserve original\n";
    }
    static void selection_fixture(GatewaySession* s){
        s->authenticated_=true;s->token_="synthetic-test-token";s->voice_ui_=VoiceUi::Idle;s->personal_permission_={};
        s->projects_=QJsonArray{QJsonObject{{"id","test-project"},{"name","合成接收方"},{"workspace_revision","captured-revision"}}};
    }
    static void voice(GatewaySession* s,VoiceUi phase){
        s->token_.clear();s->authenticated_=false;s->voice_ui_=phase;
        s->transcript_=QStringLiteral("请核对今天的界面改进方案，并列出需要确认的地方。");
        s->reply_text_=phase==VoiceUi::Reply?QStringLiteral("合成布局验证内容，不是真实 Agent 结果。\n\n界面方案已经准备好。时间、日期与天气保持清晰；点击待机页后才会出现导航。\n\n").repeated(5):QString();
        s->confirm_question_=QStringLiteral("是否将这条测试提醒标为已读？");
        s->confirm_target_=QStringLiteral("合成验收提醒");
    }
};
}
namespace {
class ShellWindowTest {
    static void check(bool value,const char* message){if(!value)throw std::runtime_error(message);}
public:
    static void run(const QString& out){
        anyvia::display::KeyPad keys;anyvia::display::Identity identity;
        identity.device_id="design-render-only";identity.label="Synthetic layout capture";
        ShellWindow window(identity,QStringLiteral("http://192.168.1.2:8787"),&keys,false);
        window.resize(800,1280);window.focus_experience_=true;window.prefs_.font_step=0;window.prefs_.style="simple";window.ambient_studio_=anyvia::display::AmbientStudio(out+"/test-layout.json");
        apply_font_scale(0);window.set_skin(anyvia::display::DisplaySkin::Night);
        anyvia::display::SpeechOutputTest::voice(window.session_,anyvia::display::VoiceUi::Idle);
        auto capture=[&](const QString& name,auto render){
            QImage frame(1280,800,QImage::Format_RGB32);frame.fill(kBg);
            {QPainter painter(&frame);render(&painter);}
            check(frame.save(out+"/"+name+".png"),"save production page");
        };
        window.return_to_public();
        check(!window.ambient_studio_.navigationVisible(),"standby starts without controls");
        capture("01-standby",[&](QPainter* p){window.draw_public(p,1280,800);});
        window.handle_tap(QPoint(640,400),1280,800);
        check(window.public_standby_&&window.ambient_studio_.navigationVisible()&&!window.recording_,"first tap reveals navigation without entering or recording");
        capture("02-standby-navigation",[&](QPainter* p){window.draw_public(p,1280,800);});
        check(window.hit_navigation(window.nav_rect(5,6,1280,800).center(),1280,800),"navigation selection");
        check(!window.public_standby_&&!window.recording_,"explicit navigation enters only");
        window.open_navigation(Page::Settings);
        capture("03-settings",[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        check(window.motion_btn_.height()>=48&&window.motion_btn_.bottom()<704,"layout control is reachable");
        window.hit_settings(window.motion_btn_.center());check(window.ambient_studio_.editing(),"settings opens layout editor");
        capture("04-standby-editor",[&](QPainter* p){window.draw_public(p,1280,800);});
        window.ambient_studio_.cancelEditing();
        const Page pages[]={Page::Voice,Page::Inbox,Page::Personal,Page::Usage,Page::Consumption};
        const char* names[]={"05-voice","06-reminders","07-personal","08-usage","09-consumption"};
        for(int i=0;i<5;i++)capture(names[i],[&](QPainter* p){window.draw_page(p,pages[i],1280,800);});
        for(const auto phase:{anyvia::display::VoiceUi::Draft,anyvia::display::VoiceUi::Confirm,anyvia::display::VoiceUi::Reply}){
            anyvia::display::SpeechOutputTest::voice(window.session_,phase);window.voice_open_=true;
            const QString name=phase==anyvia::display::VoiceUi::Draft?"10-draft":phase==anyvia::display::VoiceUi::Confirm?"12-confirm":"13-reply";
            capture(name,[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
            if(phase==anyvia::display::VoiceUi::Draft){
                window.hit_voice(window.close_btn_.center());check(window.draft_discard_armed_&&!window.reviewed_draft_.isEmpty(),"cancel protects unsent text");
                capture("11-discard-protection",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
                window.hit_voice(window.discard_keep_btn_.center());check(!window.draft_discard_armed_&&!window.reviewed_draft_.isEmpty(),"keep draft preserves text");
                window.draft_editing_=true;capture("11-keyboard",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});window.draft_editing_=false;
            }
        }
        for(int skin=0;skin<3;skin++){
            window.set_skin(static_cast<anyvia::display::DisplaySkin>(skin));
            capture(QString("14-settings-skin-%1").arg(skin),[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        }
        window.set_skin(anyvia::display::DisplaySkin::Night);window.set_console(true);
        capture("console-settings",[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        check(window.prefs_.style=="console"&&window.style_row_[0].height()>=44,"console setting is selectable");
        anyvia::display::SpeechOutputTest::voice(window.session_,anyvia::display::VoiceUi::Idle);
        for(int i=0;i<5;i++)capture(QString("console-")+names[i],[&](QPainter* p){window.draw_page(p,pages[i],1280,800);});
        for(const auto phase:{anyvia::display::VoiceUi::Draft,anyvia::display::VoiceUi::Confirm,anyvia::display::VoiceUi::Reply}){
            anyvia::display::SpeechOutputTest::voice(window.session_,phase);window.voice_open_=true;
            capture(QString("console-voice-state-%1").arg(int(phase)),[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
        }
        anyvia::display::SpeechOutputTest::voice(window.session_,anyvia::display::VoiceUi::Draft);window.draft_editing_=true;
        capture("console-keyboard",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});window.draft_editing_=false;window.draft_discard_armed_=true;
        capture("console-discard",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});window.draft_discard_armed_=false;
        window.return_to_public();capture("console-standby",[&](QPainter* p){window.draw_public(p,1280,800);});
        window.handle_tap(QPoint(640,400),1280,800);capture("console-navigation",[&](QPainter* p){window.draw_public(p,1280,800);});
        window.ambient_studio_.beginEditing();capture("console-editor",[&](QPainter* p){window.draw_public(p,1280,800);});window.ambient_studio_.cancelEditing();
        for(int skin=0;skin<3;skin++){window.set_skin(static_cast<anyvia::display::DisplaySkin>(skin));capture(QString("console-palette-%1").arg(skin),[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});}
        window.set_console(false);check(window.prefs_.style=="simple","simple style can be restored");
        capture("simple-restored",[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        window.set_skin(anyvia::display::DisplaySkin::Night);apply_font_scale(3);
        capture("15-settings-large",[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        apply_font_scale(0);window.prefs_.font_step=0;window.public_standby_=false;window.voice_open_=true;
        anyvia::display::SpeechOutputTest::append_checks(window.session_);window.draft_editing_=false;
        capture("16-draft-default-collapsed",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
        check(!window.draft_continue_btn_.isEmpty()&&window.voice_back_btn_.x()==416,"continue control and fixed header");
        const QString original=window.session_->transcript();
        QKeyEvent typed(QEvent::KeyPress,Qt::Key_X,Qt::NoModifier,QStringLiteral("x"));window.keyPressEvent(&typed);
        check(!window.draft_editing_&&window.session_->transcript()==original+"x","physical keyboard works while screen keyboard collapsed");
        QKeyEvent enter(QEvent::KeyPress,Qt::Key_Return,Qt::NoModifier,QStringLiteral("\r"));window.keyPressEvent(&enter);
        check(window.session_->voice_ui()==anyvia::display::VoiceUi::Draft&&window.session_->transcript().endsWith("\n"),"Enter edits without submitting");
        window.hit_voice(window.draft_edit_btn_.center());check(window.draft_editing_,"weak keyboard control expands");
        capture("17-keyboard-expanded",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
        window.hit_voice(window.draft_edit_btn_.center());check(!window.draft_editing_,"keyboard collapses");
        window.set_console(true);capture("18-console-draft-collapsed",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});window.set_console(false);
        anyvia::display::SpeechOutputTest::selection_fixture(window.session_);window.focus_select_target_=true;window.personal_picker_=true;window.voice_open_=true;
        capture("19-recipient-picker",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
        check(window.project_hit_count_==1,"project fixture is visible");window.hit_voice(window.project_hits_[0].center());
        check(!window.voice_open_&&!window.recording_&&window.page_==Page::Voice,"recipient selection returns to voice root without recording");
        capture("20-selected-with-navigation",[&](QPainter* p){window.draw_page(p,Page::Voice,1280,800);});
        window.set_console(true);
        capture("21-console-ready-with-navigation",[&](QPainter* p){window.draw_page(p,Page::Voice,1280,800);});
        check(window.focus_target_btn_.right()<window.focus_talk_btn_.left(),"console recipient and primary action do not overlap");
        check(window.focus_talk_btn_.height()>=64,"console talk target remains accessible");
        window.set_console(false);
        const auto nav=window.nav_pages();const auto settings=std::find(nav.begin(),nav.end(),Page::Settings);
        check(settings!=nav.end(),"settings remains in navigation");
        window.handle_tap(window.nav_rect(int(settings-nav.begin()),int(nav.size()),1280,800).center(),1280,800);
        check(window.page_==Page::Settings&&!window.recording_,"navigation works immediately after selection");
        std::cout<<"PASS: production pages, three skins, large text, hidden/revealed navigation, settings editor, draft preservation; no device/network startup or preference writes\n";
    }
};
}
int main(int argc,char** argv){QGuiApplication app(argc,argv);try{if(argc!=2)return 2;QDir().mkpath(argv[1]);ShellWindowTest::run(argv[1]);return 0;}catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}}
