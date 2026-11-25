"""Compile the production recording-tap priority block with page/network seams."""
from pathlib import Path
import os
import subprocess
import tempfile
import unittest

class RecordingTapTest(unittest.TestCase):
    def test_long_recording_keeps_automatic_idle_from_cancelling_input(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/'src/app/main.cpp').read_text(encoding='utf8')
        start=source.index('    void advance_privacy_idle(')
        function=source[start:source.index('\n    }',start)+6]
        harness=r'''
#include <algorithm>
#include <cassert>
template<class T>T qBound(T low,T value,T high){return std::clamp(value,low,high);}
namespace anyvia::display {
enum class VoiceUi { Idle, Uploading, Recognizing, Processing, Reply, Confirm, Failed, Draft };
}
struct SessionMock {
 anyvia::display::VoiceUi ui=anyvia::display::VoiceUi::Idle;
 bool pairing=false;
 anyvia::display::VoiceUi voice_ui() const { return ui; }
 bool pairing_in_progress() const { return pairing; }
};
struct Screen {
 bool focus_experience_=true,public_standby_=false,recording_=true;
 struct Ambient { bool ed=false; bool editing() const { return ed; } } ambient_studio_;
 SessionMock session_obj_;
 SessionMock* session_=&session_obj_;
 int privacy_idle_ms_=0,idle_sec_=60,hidden=0;
 void return_to_public(){++hidden;public_standby_=true;}
'''
        cases=r'''
};
int main(){Screen screen;
 for(int i=0;i<180;++i)screen.advance_privacy_idle(1000);
 assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.recording_=false;
 screen.session_obj_.ui=anyvia::display::VoiceUi::Recognizing;
 screen.advance_privacy_idle(120000);assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.session_obj_.ui=anyvia::display::VoiceUi::Draft;
 screen.advance_privacy_idle(120000);assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.session_obj_.ui=anyvia::display::VoiceUi::Confirm;
 screen.advance_privacy_idle(120000);assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.session_obj_.ui=anyvia::display::VoiceUi::Idle;
 screen.session_obj_.pairing=true;
 screen.advance_privacy_idle(120000);assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.session_obj_.pairing=false;
 screen.ambient_studio_.ed=true;
 screen.advance_privacy_idle(120000);assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.ambient_studio_.ed=false;
 screen.advance_privacy_idle(59000);assert(!screen.hidden);
 screen.advance_privacy_idle(1000);assert(screen.hidden==1);
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            c=Path(tmp)/'idle.cpp';exe=Path(tmp)/'idle'
            c.write_text(harness+function+cases)
            subprocess.run([os.environ.get('CXX','c++'),'-std=c++17','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',str(c),'-o',str(exe)],check=True)
            subprocess.run([str(exe)],check=True)

    def test_manual_stop_owns_the_visible_button_before_page_dispatch(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/'src/app/main.cpp').read_text(encoding='utf8')
        begin=source.index('void handle_tap(')
        start=source.index('        if (recording_) {',begin)
        pair_idx=source.index('        if ((session_->pairing_in_progress()',start)
        end=source.index('        if (!voice_open_ && !pages_editor_',start)
        self.assertLess(start,pair_idx)
        self.assertLess(pair_idx,end)
        self.assertLess(end,source.index('        if (voice_open_) {',begin))
        block=source[start:end]
        harness=r'''
#include <cassert>
#include <cstddef>
struct QPoint{int x,y;};
struct QRect{int x,y,w,h;bool contains(QPoint p)const{return p.x>=x&&p.x<x+w&&p.y>=y&&p.y<y+h;}};
struct Log{template<class T>Log&operator<<(const T&){return *this;}};
Log qInfo(){return {};}
struct Capture{int cancelled=0;void cancel(){++cancelled;}};
struct Music{void set_recording(bool){}};
struct Session{int cancelled=0,append_cancelled=0,pair_requested=0,pair_cancelled=0;bool appending=false,pairing=false,is_paired=true;void cancel_voice(){++cancelled;}bool voice_append_pending()const{return appending;}void cancel_voice_append(){++append_cancelled;appending=false;}bool pairing_in_progress()const{return pairing;}bool paired()const{return is_paired;}void request_pair(){++pair_requested;pairing=true;}void cancel_pairing(){++pair_cancelled;pairing=false;}};
enum class Page{Home,Settings};
struct Screen{
 bool recording_=true,focus_experience_=true;
 QRect focus_talk_btn_{446,684,388,72},talk_btn_{976,684,240,72},focus_cancel_btn_{1064,684,168,72},cancel_btn_{268,684,180,72},pair_btn_{446,684,388,72},settings_link_{10,10,20,20};
 Page page_=Page::Home;
 Capture capture_;Music music_;Session session;Session*session_=&session;
 int finished=0,page_dispatch=0;
 void finish_talk(){++finished;recording_=false;}
 void tap(QPoint pt){
'''
        cases=r'''
 ++page_dispatch;
 }
};
int main(){
 Screen s;s.tap({640,720});assert(s.finished==1&&!s.recording_&&s.page_dispatch==0&&s.session.cancelled==0);
 s.recording_=true;s.tap({1100,720});assert(s.capture_.cancelled==1&&s.session.cancelled==1&&s.finished==1&&s.page_dispatch==0);
 s.recording_=true;s.tap({10,10});assert(s.recording_&&s.page_dispatch==0);
 s.recording_=false;s.tap({640,720});assert(s.page_dispatch==1);
 s.recording_=true;s.focus_experience_=false;s.tap({1090,720});assert(s.finished==2&&s.page_dispatch==1);
 s.recording_=true;s.focus_experience_=true;s.session.appending=true;s.tap({1100,720});assert(s.session.append_cancelled==1&&s.session.cancelled==1&&s.page_dispatch==1);
 s.session.is_paired=false;s.recording_=true;s.tap({640,720});assert(s.finished==3&&s.session.pair_requested==0&&s.page_dispatch==1);
 s.tap({640,720});assert(s.session.pair_requested==1&&s.session.pairing&&s.page_dispatch==1);
 s.recording_=true;s.tap({640,720});assert(s.finished==4&&s.session.pairing&&s.session.pair_cancelled==0);
 s.tap({640,720});assert(!s.session.pairing&&s.session.pair_cancelled==1&&s.page_dispatch==1);
 s.tap({15,15});assert(s.page_==Page::Settings&&s.session.pair_cancelled==2&&s.page_dispatch==1);
 s.tap({640,720});assert(s.page_dispatch==2);
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            c=Path(tmp)/'tap.cpp';exe=Path(tmp)/'tap'
            c.write_text(harness+block+cases)
            subprocess.run([os.environ.get('CXX','c++'),'-std=c++17','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',str(c),'-o',str(exe)],check=True)
            subprocess.run([str(exe)],check=True)

    def test_standby_presence_pill_routing_tts_cancel_and_revocation_clear(self):
        root=Path(__file__).resolve().parents[1]
        source=(root/'src/app/main.cpp').read_text(encoding='utf8')
        counts_start=source.index('    void standby_presence_counts(')
        counts_fn=source[counts_start:source.index('\n    }\n',counts_start)+6]
        tap_start=source.index('    bool handle_public_standby_tap(')
        tap_fn=source[tap_start:source.index('\n    }\n',tap_start)+6]
        harness=r'''
#include <cassert>
#include <cstring>
#include <string>
#include <vector>
struct QString {
 std::string s;
 QString()=default;
 QString(const char* v):s(v?v:""){}
 QString(std::string v):s(std::move(v)){}
 bool isEmpty()const{return s.empty();}
 bool contains(const QString& sub)const{return s.find(sub.s)!=std::string::npos;}
 bool operator==(const QString& o)const{return s==o.s;}
};
inline QString QStringLiteral_fn(const char* v){return QString(v);}
#define QStringLiteral(x) QStringLiteral_fn(x)
#define QLatin1String(x) QStringLiteral_fn(x)
struct QPoint{int x_,y_;int x()const{return x_;}int y()const{return y_;}};
struct QRect{
 int x=0,y=0,w=0,h=0;
 bool isEmpty()const{return w<=0||h<=0;}
 bool contains(const QPoint& p)const{return !isEmpty()&&p.x()>=x&&p.x()<x+w&&p.y()>=y&&p.y()<y+h;}
};
namespace anyvia::display {
struct ActivityRow{QString id,title,body,status,source,parent_native_id,read_at;};
}
static bool activity_closed(const anyvia::display::ActivityRow& row){
 return row.status==QLatin1String("read")||row.status==QLatin1String("dismissed")||!row.read_at.isEmpty();
}
constexpr int kRail = 156;
struct SessionMock {
 bool auth=true;
 int speech_cancels=0;
 std::vector<anyvia::display::ActivityRow> acts,srcs;
 bool is_authenticated()const{return auth;}
 const std::vector<anyvia::display::ActivityRow>& activities()const{return acts;}
 const std::vector<anyvia::display::ActivityRow>& sources()const{return srcs;}
 void cancel_speech(){++speech_cancels;}
};
struct SpeechMock {
 bool active=false;
 int cancels=0;
 bool speaking()const{return active;}
 void cancel(){active=false;++cancels;}
};
struct Screen {
 SessionMock sess;
 SessionMock* session_=&sess;
 SpeechMock sp;
 SpeechMock* speech_=&sp;
 QRect standby_presence_rect_{510,532,260,54};
 bool standby_presence_source_attention_=false;
 int nav_hits=0,inbox_opens=0;
 bool last_source_attn=false;
 bool hit_navigation(const QPoint& pt,int,int){if(pt.x()<kRail&&pt.y()<400){++nav_hits;return true;}return false;}
 void open_standby_inbox(bool src){++inbox_opens;last_source_attn=src;}
'''
        cases=r'''
};
int main(){
 Screen s;
 s.sess.acts.push_back({"1","normal","b","unread","codex","",""});
 s.sess.acts.push_back({"2","done","b","read","codex","","2026-11-16T00:00:00Z"});
 int w=0,u=0;bool src=false;
 s.standby_presence_counts(&w,&u,&src);
 assert(w==0&&u==1&&!src);
 s.sess.acts.push_back({"3","secret","b","waiting","claude","",""});
 s.standby_presence_counts(&w,&u,&src);
 assert(w==1&&u==1&&!src);
 // E5 revocation: 0ms instant zero even if stale rows exist
 s.sess.auth=false;
 s.standby_presence_counts(&w,&u,&src);
 assert(w==0&&u==0&&!src);
 assert(!s.handle_public_standby_tap({640,555},1280,800,false)&&s.inbox_opens==0);
 // Restore auth: TTS active cancels speech first without jumping to Inbox
 s.sess.auth=true;s.sp.active=true;
 assert(s.handle_public_standby_tap({640,555},1280,800,false));
 assert(s.sess.speech_cancels==1&&s.sp.cancels==1&&s.inbox_opens==0);
 // Next tap on presence pill jumps directly to Inbox
 assert(s.handle_public_standby_tap({640,555},1280,800,false));
 assert(s.inbox_opens==1&&!s.last_source_attn);
 // Blank tap returns false so AmbientStudio reveals 156px left rail
 assert(!s.handle_public_standby_tap({640,300},1280,800,false));
 // Left rail tap when visible routes to nav
 assert(s.handle_public_standby_tap({60,120},1280,800,true)&&s.nav_hits==1);
}
'''
        with tempfile.TemporaryDirectory() as tmp:
            c=Path(tmp)/'presence.cpp';exe=Path(tmp)/'presence'
            c.write_text(harness+counts_fn+'\n'+tap_fn+cases)
            subprocess.run([os.environ.get('CXX','c++'),'-std=c++17','-Wall','-Wextra','-Werror','-fsanitize=address,undefined',str(c),'-o',str(exe)],check=True)
            subprocess.run([str(exe)],check=True)

if __name__=='__main__':unittest.main()
