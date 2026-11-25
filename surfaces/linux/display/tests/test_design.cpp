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
    static void desk_fixtures(GatewaySession* s){
        s->authenticated_=true;s->token_="synthetic-test-token";s->daily_ok_=true;s->has_reply_=false;
        s->usages_.clear();
        const char* providers[]={"codex","claude","gemini","kimi","minimax"};
        for(int i=0;i<5;++i){
            UsageRow row;row.provider=QString::fromLatin1(providers[i]);row.account=QStringLiteral("team");
            row.window=QStringLiteral("5h");row.title=row.provider;row.metric=QStringLiteral("%1%").arg(22+i*14);
            row.line=QStringLiteral("2小时后重置");row.value=22+i*14;row.has_value=true;row.window_minutes=300;
            s->usages_.push_back(row);
        }
        s->activities_.clear();
        for(int i=0;i<2;++i){
            ActivityRow item;item.id=QStringLiteral("act-%1").arg(i+1);
            item.title=QStringLiteral("合成待办事项 #%1").arg(i+1);
            item.body=QStringLiteral("这是 70cm 光学距离桌面双栏阅读区的合成验收正文。");
            item.status=QStringLiteral("unread");item.source=QStringLiteral("codex");
            item.created_at=QStringLiteral("2026-10-22T10:30:00Z");
            s->activities_.push_back(item);
        }
    }
    static void waiting_fixture(GatewaySession* s){
        desk_fixtures(s);
        ActivityRow hitl;hitl.id=QStringLiteral("act-hitl");
        hitl.title=QStringLiteral("私密生产部署审批标题绝不外泄");
        hitl.body=QStringLiteral("私密参数正文");
        hitl.status=QStringLiteral("waiting");hitl.source=QStringLiteral("claude");
        hitl.created_at=QStringLiteral("2026-11-16T09:00:00Z");
        s->activities_.push_front(hitl);
    }
    static void revoke_with_stale_rows(GatewaySession* s){
        s->authenticated_=false;s->token_.clear();
    }
    static void disconnect_paired(GatewaySession* s){
        s->authenticated_=false;s->token_=QStringLiteral("paired-device-token");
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
        window.handle_tap(QPoint(640,400),1280,800);
        check(window.public_standby_&&!window.ambient_studio_.navigationVisible(),"blank tap hides navigation rail");
        window.handle_tap(QPoint(640,400),1280,800);
        check(window.ambient_studio_.navigationVisible(),"tap reveals left navigation rail again");
        const auto rail_pages=window.nav_pages();
        check(rail_pages.size()==4,"left rail defaults to four primary pages (Usage, Inbox, Consumption, Settings)");
        check(std::find(rail_pages.begin(),rail_pages.end(),Page::Personal)==rail_pages.end(),"personal summary removed from default visible root rail");
        const QRect settings_nav=window.nav_rect(3,int(rail_pages.size()),1280,800);
        check(settings_nav.right()<kRail&&settings_nav.height()==72,"left rail buttons sit inside 156px rail at 72px touch height");
        check(window.voice_btn_.right()<kRail&&window.voice_btn_.height()==68,"left rail icon-only mic button is 68px tall");
        check(window.clock_btn_.right()<kRail&&window.clock_btn_.height()==52,"left rail standby button is 52px tall");
        check(window.hit_navigation(settings_nav.center(),1280,800),"navigation selection");
        check(!window.public_standby_&&!window.recording_,"explicit navigation enters only");
        window.open_navigation(Page::Settings);
        capture("03-settings",[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        check(window.motion_btn_.height()>=60&&window.motion_btn_.bottom()<=kContentBottom&&window.motion_btn_.left()>=kContentLeft,"layout control is >=60px and within content bounds");
        check(!window.clear_armed_,"disconnect starts unarmed");
        window.hit_settings(window.clear_btn_.center());check(window.clear_armed_,"first tap arms 2-step disconnect");
        window.hit_settings(QPoint(kContentLeft,kContentTop));check(!window.clear_armed_,"outside tap disarms disconnect");
        window.hit_settings(window.motion_btn_.center());check(window.ambient_studio_.editing(),"settings opens layout editor");
        capture("04-standby-editor",[&](QPainter* p){window.draw_public(p,1280,800);});
        window.ambient_studio_.cancelEditing();
        anyvia::display::SpeechOutputTest::desk_fixtures(window.session_);
        window.return_to_public();
        capture("01b-standby-unread",[&](QPainter* p){window.draw_public(p,1280,800);});
        check(!window.standby_presence_rect_.isEmpty()&&window.standby_presence_rect_.top()>=530&&window.standby_presence_rect_.bottom()<=586,"E1 unread capsule placed in y=530..586 zone");
        check(window.standby_presence_label_==QStringLiteral("⟋ 2 项待查看")&&!window.standby_presence_waiting_,"E1 unread abstract count without private titles");
        window.handle_tap(window.standby_presence_rect_.center(),1280,800);
        check(!window.public_standby_&&window.page_==Page::Inbox&&!window.show_tasks_,"tapping E1 standby presence pill jumps directly to Inbox unread view");
        anyvia::display::SpeechOutputTest::waiting_fixture(window.session_);
        window.return_to_public();
        capture("01c-standby-waiting",[&](QPainter* p){window.draw_public(p,1280,800);});
        check(!window.standby_presence_rect_.isEmpty()&&window.standby_presence_waiting_,"E2 waiting copper capsule rendered");
        check(window.standby_presence_label_==QStringLiteral("● 等待你确认 · 1")&&!window.standby_presence_label_.contains(QStringLiteral("私密")),"E2 waiting pill hides private title/body");
        window.handle_tap(window.standby_presence_rect_.center(),1280,800);
        check(!window.public_standby_&&window.page_==Page::Inbox,"tapping E2 waiting pill jumps directly to Inbox");
        window.return_to_public();
        anyvia::display::SpeechOutputTest::revoke_with_stale_rows(window.session_);
        capture("01d-standby-revoked",[&](QPainter* p){window.draw_public(p,1280,800);});
        check(window.standby_presence_rect_.isEmpty()&&window.standby_presence_label_.isEmpty(),"E5 revocation clears standby unread/waiting pill in 0ms");
        anyvia::display::SpeechOutputTest::disconnect_paired(window.session_);
        window.disconnected_since_ms_=QDateTime::currentMSecsSinceEpoch()-35000;
        capture("01e-standby-offline",[&](QPainter* p){window.draw_public(p,1280,800);});
        check(window.standby_presence_rect_.isEmpty()&&window.standby_presence_label_==QStringLiteral("· 等待重连"),"E5 >30s paired disconnect shows muted reconnect hint without clickable count");
        window.disconnected_since_ms_=0;
        anyvia::display::SpeechOutputTest::desk_fixtures(window.session_);
        window.public_standby_=false;window.page_=Page::Usage;
        capture("08-usage",[&](QPainter* p){window.draw_page(p,Page::Usage,1280,800);});
        check(window.usage_page_==0&&!window.usage_next_btn_.isEmpty(),"usage >4 providers shows pagination instead of 3-4 cramped columns");
        window.handle_tap(window.usage_next_btn_.center(),1280,800);
        check(window.usage_page_==1,"usage next page advances to second 2x2 deck page");
        window.usage_page_=0;
        window.show_tasks_=false;
        capture("06-reminders",[&](QPainter* p){window.draw_page(p,Page::Inbox,1280,800);});
        check(window.filter_btn_.height()==48&&window.read_btn_.height()==68&&window.inbox_voice_btn_.height()==68&&window.read_btn_.right()<window.inbox_voice_btn_.left(),"inbox 2-column split exposes 48px filter pills and 68px side-by-side detail buttons");
        anyvia::display::SpeechOutputTest::voice(window.session_,anyvia::display::VoiceUi::Idle);
        const Page pages[]={Page::Voice,Page::Inbox,Page::Personal,Page::Usage,Page::Consumption};
        const char* names[]={"05-voice","06-reminders-empty","07-personal","08-usage-unpaired","09-consumption"};
        for(int i=0;i<5;i++)capture(names[i],[&](QPainter* p){window.draw_page(p,pages[i],1280,800);});
        for(const auto phase:{anyvia::display::VoiceUi::Draft,anyvia::display::VoiceUi::Confirm,anyvia::display::VoiceUi::Reply}){
            anyvia::display::SpeechOutputTest::voice(window.session_,phase);window.voice_open_=true;
            const QString name=phase==anyvia::display::VoiceUi::Draft?"10-draft":phase==anyvia::display::VoiceUi::Confirm?"12-confirm":"13-reply";
            capture(name,[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
            if(phase==anyvia::display::VoiceUi::Draft){
                window.hit_voice(window.close_btn_.center());check(window.draft_discard_armed_&&!window.reviewed_draft_.isEmpty(),"cancel protects unsent text");
                capture("11-discard-protection",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
                window.hit_voice(window.discard_keep_btn_.center());check(!window.draft_discard_armed_&&!window.reviewed_draft_.isEmpty(),"keep draft preserves text");
            }
            if(phase==anyvia::display::VoiceUi::Confirm){
                check(!window.ok_btn_.isEmpty()&&!window.no_btn_.isEmpty()&&!window.ok_btn_.intersects(window.no_btn_),"confirm and cancel buttons are distinct large touch targets");
            }
        }
        for(int skin=0;skin<3;skin++){
            window.set_skin(static_cast<anyvia::display::DisplaySkin>(skin));
            capture(QString("14-settings-skin-%1").arg(skin),[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        }
        window.set_skin(anyvia::display::DisplaySkin::Night);window.set_console(true);
        capture("console-settings",[&](QPainter* p){window.draw_page(p,Page::Settings,1280,800);});
        check(window.prefs_.style=="console"&&window.style_row_[0].height()>=60,"console setting is selectable");
        anyvia::display::SpeechOutputTest::voice(window.session_,anyvia::display::VoiceUi::Idle);
        for(int i=0;i<5;i++)capture(QString("console-")+names[i],[&](QPainter* p){window.draw_page(p,pages[i],1280,800);});
        for(const auto phase:{anyvia::display::VoiceUi::Draft,anyvia::display::VoiceUi::Confirm,anyvia::display::VoiceUi::Reply}){
            anyvia::display::SpeechOutputTest::voice(window.session_,phase);window.voice_open_=true;
            capture(QString("console-voice-state-%1").arg(int(phase)),[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
        }
        anyvia::display::SpeechOutputTest::voice(window.session_,anyvia::display::VoiceUi::Draft);window.draft_discard_armed_=true;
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
        anyvia::display::SpeechOutputTest::append_checks(window.session_);
        capture("16-draft-review",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});
        check(!window.draft_continue_btn_.isEmpty()&&!window.draft_rerecord_btn_.isEmpty()&&!window.talk_btn_.isEmpty()&&window.voice_back_btn_.x()==416,"rerecord, continue, and confirm pills present with fixed header");
        check(window.draft_rerecord_btn_.height()>=72&&window.draft_continue_btn_.height()>=72&&window.talk_btn_.height()>=72,"draft touch pills are large >=72px targets");
        const QString original=window.session_->transcript();
        QKeyEvent typed(QEvent::KeyPress,Qt::Key_X,Qt::NoModifier,QStringLiteral("x"));window.keyPressEvent(&typed);
        check(window.session_->transcript()==original+"x","external hardware keyboard edits draft directly");
        QKeyEvent enter(QEvent::KeyPress,Qt::Key_Return,Qt::NoModifier,QStringLiteral("\r"));window.keyPressEvent(&enter);
        check(window.session_->voice_ui()==anyvia::display::VoiceUi::Draft&&window.session_->transcript().endsWith("\n"),"Enter edits without submitting");
        window.set_console(true);capture("18-console-draft",[&](QPainter* p){window.draw_voice(p,QRect(0,0,1280,800));});window.set_console(false);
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
