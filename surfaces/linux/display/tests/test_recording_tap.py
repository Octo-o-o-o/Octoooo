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
struct Screen {
 bool focus_experience_=true,public_standby_=false,recording_=true;
 struct Ambient { bool editing() const { return false; } } ambient_studio_;
 int privacy_idle_ms_=0,idle_sec_=60,hidden=0;
 void return_to_public(){++hidden;public_standby_=true;}
'''
        cases=r'''
};
int main(){Screen screen;
 for(int i=0;i<180;++i)screen.advance_privacy_idle(1000);
 assert(!screen.hidden&&screen.privacy_idle_ms_==0);
 screen.recording_=false;screen.advance_privacy_idle(59000);assert(!screen.hidden);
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
        end=source.index('        if (!voice_open_ && !pages_editor_',start)
        self.assertLess(start,source.index('        if (voice_open_) {',begin))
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

if __name__=='__main__':unittest.main()
