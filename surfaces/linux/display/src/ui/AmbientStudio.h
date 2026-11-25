#pragma once

#include "ui/ConsolePanel.h"
#include "ui/DisplayFont.h"
#include "ui/AgentMark.h"
#include <QDateTime>
#include <QElapsedTimer>
#include <QFile>
#include <QFileInfo>
#include <QDir>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QImage>
#include <QLineF>
#include <QFontMetrics>
#include <QPainter>
#include <QPainterPath>
#include <QSaveFile>
#include <QSet>
#include <QRegularExpression>
#include <QVector>
#include <cmath>

namespace anyvia::display {

// Local, anonymous ambient surface. It never reads personal projections or credentials.
// Public clock, date and weather. Legacy celestial preferences are ignored.
class AmbientStudio {
public:
    struct Component { QString type; QRectF rect; };
    struct Layout { QVector<Component> components; bool celestial = false; int focus_minutes = 25; };
    struct Tone { QColor sky, ink, glow, cool, earth, rim; };
    enum class Action { None, EnterPersonal };
    explicit AmbientStudio(QString path = QStringLiteral("/var/lib/anyvia-display/ambient-layout.json")) : path_(std::move(path)),simple_path_(path_) {
        saved_ = defaults(); load(); draft_ = saved_; activity_.start();
    }
    static Layout defaults() {
        return {{{QStringLiteral("clock"),QRectF(.12,.225,.76,.31)},
                 {QStringLiteral("weather"),QRectF(.34,.555,.32,.105)}},false,25};
    }
    void setConsole(bool enabled,DisplaySkin skin=DisplaySkin::Night){
        skin_=skin;if(console_==enabled)return;
        cancelEditing();console_=enabled;path_=simple_path_+(enabled?QStringLiteral(".console"):QString());
        saved_=enabled?consoleDefaults():defaults();load();draft_=saved_;cache_minute_=-1;
    }
    static Layout consoleDefaults(){
        return {{{"clock",QRectF(.055,.20,.54,.56)},{"date",QRectF(.64,.20,.30,.20)},
                 {"weather",QRectF(.64,.43,.30,.20)},{"connection",QRectF(.64,.66,.30,.12)}},false,25};
    }
    static QStringList types() { return {"clock","weather","focus","date","connection"}; }
    static QString title(const QString& type) {
        if(type=="clock")return QStringLiteral("时钟");
        if(type=="weather")return QStringLiteral("天气");
        if(type=="focus")return QStringLiteral("专注");
        if(type=="date")return QStringLiteral("日期");
        return QStringLiteral("连接");
    }
    static bool valid(const Component& c,const QVector<Component>& others,int ignore=-1) {
        const auto r=c.rect;
        if(!types().contains(c.type)||!std::isfinite(r.x())||!std::isfinite(r.y())||!std::isfinite(r.width())||!std::isfinite(r.height())||
           r.width()<.15||r.height()<.10||r.width()>.90||r.height()>.65||r.left()<.04||r.top()<.05||r.right()>.96||r.bottom()>.85)return false;
        for(int i=0;i<others.size();++i)if(i!=ignore&&r.adjusted(-.008,-.008,.008,.008).intersects(others[i].rect))return false;
        return true;
    }
    static QColor blend(const QColor& a,const QColor& b,double t) {
        return QColor::fromRgbF(a.redF()*(1-t)+b.redF()*t,a.greenF()*(1-t)+b.greenF()*t,a.blueF()*(1-t)+b.blueF()*t);
    }
    static double luminance(const QColor& c) {
        const auto linear=[](double v){return v<=.04045?v/12.92:std::pow((v+.055)/1.055,2.4);};
        return .2126*linear(c.redF())+.7152*linear(c.greenF())+.0722*linear(c.blueF());
    }
    static Tone tone(double minute) {
        struct Stop { double m; const char *sky,*ink,*glow,*cool,*earth,*rim; };
        static const Stop stops[]={
          {0,"#101c30","#d6d2c4","#3a4050","#1a2a40","#070f1b","#787783"},
          {270,"#203659","#e4dbcf","#775b71","#29435c","#102039","#b58d9b"},
          {360,"#c68769","#252e39","#edb692","#a8bfce","#6a5858","#f1d3b4"},
          {480,"#83b9d0","#303c42","#f5d1b1","#c0d8e6","#426b81","#fff4de"},
          {720,"#74b2d2","#334249","#e7e4c8","#c4dfe9","#396b87","#f8faf2"},
          {900,"#a2bbc5","#3b4141","#ebcca3","#c5d3dc","#526f7b","#f7e5c7"},
          {1050,"#c77e58","#322e38","#efb283","#a4a9bf","#664b55","#ffdab1"},
          {1140,"#243e68","#f2e2cf","#a97763","#435d7c","#101e37","#d8ac8c"},
          {1290,"#132944","#e6dac7","#765343","#223951","#081629","#c79f77"},
          {1440,"#101c30","#d6d2c4","#3a4050","#1a2a40","#070f1b","#787783"}};
        minute=std::fmod(std::fmod(minute,1440.)+1440.,1440.);
        int i=0;while(i<8&&minute>=stops[i+1].m)++i;
        const auto &a=stops[i],&b=stops[i+1];const double t=(minute-a.m)/(b.m-a.m);
        Tone out{blend(a.sky,b.sky,t),blend(a.ink,b.ink,t),blend(a.glow,b.glow,t),blend(a.cool,b.cool,t),blend(a.earth,b.earth,t),blend(a.rim,b.rim,t)};
        const double bg=luminance(out.sky),fg=luminance(out.ink);
        if((qMax(bg,fg)+.05)/(qMin(bg,fg)+.05)<4.5)out.ink=bg>.179?QColor("#000000"):QColor("#ffffff");
        return out;
    }
    static void scene(QPainter& p,int w,int h,double minute,bool /*legacy_celestial*/,const QVector<Component>& /*components*/) {
        const Tone c=tone(minute);p.save();enable_crisp_render(p);p.fillRect(0,0,w,h,c.sky);
        // Clear sky: time changes the base colour, without a translucent fog wash.
        // Opaque foreground horizon occludes the lower portion at rising/setting.
        QPainterPath earth;earth.moveTo(0,h*.92);earth.quadTo(w*.5,h*.60,w,h*.92);earth.lineTo(w,h);earth.lineTo(0,h);earth.closeSubpath();
        QLinearGradient earth_fill(0,h*.76,0,h);earth_fill.setColorAt(0,c.earth);earth_fill.setColorAt(1,c.earth.darker(130));p.fillPath(earth,earth_fill);
        QPainterPath crest;crest.moveTo(0,h*.92);crest.quadTo(w*.5,h*.60,w,h*.92);QColor rim=c.rim;rim.setAlpha(65);p.setPen(QPen(rim,1.4));p.drawPath(crest);p.restore();
    }
    bool navigationVisible() const { return navigation_revealed_ && activity_.elapsed()<10000; }
    void hideNavigation() { navigation_revealed_=false; }
    bool editing() const { return editing_; }
    bool interacting() const { return drag_>=0; }
    const Layout& layout() const { return editing_?draft_:saved_; }
    const QString& message() const { return message_; }
    QRect enterRect() const { return enter_.toRect(); }
    void cancelEditing() { navigation_revealed_=false;editing_=false;draft_=saved_;selected_=-1;drag_=-1;preview_=-1;activity_.restart(); }
    void beginEditing() { draft_=saved_;editing_=true;selected_=draft_.components.isEmpty()?-1:0;preview_=-1;activity_.restart();message_.clear(); }
    bool apply() {
        if(!write(draft_)){message_=QStringLiteral("保存失败，请重试；原布局仍保留");return false;}
        saved_=draft_;cache_minute_=-1;cancelEditing();message_.clear();return true;
    }
    bool add(const QString& type) {
        if(!editing_||!types().contains(type)||draft_.components.size()>=5)return false;
        for(const auto& c:draft_.components)if(c.type==type)return false;
        const QSizeF size=type=="clock"?QSizeF(.60,.26):QSizeF(.30,.14);
        for(int y=6;y<80;y+=2)for(int x=5;x<90;x+=2){Component c{type,QRectF(QPointF(x/100.,y/100.),size)};if(valid(c,draft_.components)){draft_.components.push_back(c);selected_=draft_.components.size()-1;message_.clear();return true;}}
        message_=QStringLiteral("空间不足，请先移动或缩小组件");return false;
    }
    bool setRect(int index,const QRectF& rect) {
        if(!editing_||index<0||index>=draft_.components.size())return false;
        Component c=draft_.components[index];c.rect=rect;
        if(!valid(c,draft_.components,index)){message_=QStringLiteral("保留边距，组件不能重叠");return false;}
        draft_.components[index]=c;message_.clear();return true;
    }
    void removeSelected() { if(editing_&&selected_>=0&&selected_<draft_.components.size())draft_.components.removeAt(selected_);selected_=-1; }
    void setCelestial(bool enabled) { (void)enabled;if(editing_)draft_.celestial=false; }
    void select(int index) { selected_=index; }
    void previewMinute(int value) { if(editing_)preview_=value; }
    qint64 remainingMs() const { return focus_running_?qMax<qint64>(0,focus_remaining_-focus_clock_.elapsed()):focus_remaining_; }
    void toggleFocus() {
        if(focus_running_){focus_remaining_=remainingMs();focus_running_=false;}
        else {if(focus_remaining_<=0)focus_remaining_=saved_.focus_minutes*60000;focus_clock_.restart();focus_running_=true;}
    }
    void draw(QPainter& p,int w,int h,const QDateTime& now,const QString& weather,bool online) {
        enable_crisp_render(p);
        w_=w;h_=h;controls_.clear();const double real_minute=now.time().hour()*60+now.time().minute()+now.time().second()/60.;
        const double minute=editing_&&preview_>=0?preview_:real_minute;const auto colors=tone(minute);
        if(editing_){
            p.fillRect(0,0,w,h,QColor("#222520"));const qreal scale=qMin((w-330.)/w,(h-160.)/h);canvas_=QRectF(24,45,w*scale,h*scale);canvas_.moveTop((h-160-canvas_.height())/2+20);
        } else canvas_=QRectF(0,0,w,h);
        p.save();p.translate(canvas_.topLeft());p.scale(canvas_.width()/w,canvas_.height()/h);p.setClipRect(0,0,w,h);
        if(console_){
            const auto palette=display_palette(skin_,true);p.fillRect(0,0,w,h,console_color(palette.bg));console_frame(p,w,h,palette);
            paint_anyvia_mark(&p,QRect(40,37,48,38),console_color(palette.bg).lightness()>140);
            console_text(p,QRectF(100,24,300,64),QStringLiteral("Anyvia"),32,console_color(palette.ink));
        }
        else if(editing_) scene(p,w,h,minute,layout().celestial,layout().components);
        else {
            // Slow ambient changes need one gradient render per minute, not 30 fps.
            if(cache_minute_!=int(minute)||background_.size()!=QSize(w,h)){
                background_=QImage(w,h,QImage::Format_RGB32);QPainter bg(&background_);
                enable_crisp_render(bg);
                scene(bg,w,h,int(minute),saved_.celestial,saved_.components);cache_minute_=int(minute);
            }
            p.drawImage(0,0,background_);
        }
        enable_crisp_render(p);
        for(int i=0;i<layout().components.size();++i){const auto& c=layout().components[i];QRectF r(c.rect.x()*w,c.rect.y()*h,c.rect.width()*w,c.rect.height()*h);if(console_)drawConsoleComponent(p,c.type,r,now,weather,online);else drawComponent(p,c.type,r,now,minute,weather,online,colors.ink);if(editing_){QColor stroke=colors.ink;stroke.setAlpha(i==selected_?180:60);p.setBrush(Qt::NoBrush);p.setPen(QPen(stroke,i==selected_?2:1));p.drawRoundedRect(r,10,10);if(i==selected_){p.setBrush(colors.ink);p.setPen(Qt::NoPen);p.drawEllipse(r.bottomRight(),9,9);}}}
        p.restore();
        if(editing_)drawEditor(p,w,h);
        else {
            enter_=QRectF(0,0,w,h);
        }
    }
    void press(const QPointF& pt) {
        press_=pt;moved_=false;drag_=-1;resize_=false;
        was_visible_=navigationVisible();activity_.restart();
        if(!editing_||!canvas_.contains(pt))return;
        const QPointF normalized((pt.x()-canvas_.x())/canvas_.width(),(pt.y()-canvas_.y())/canvas_.height());
        // Handle hit target is larger than its visual mark for touch input.
        if(selected_>=0&&selected_<draft_.components.size()){
            const auto r=draft_.components[selected_].rect;const QPointF handle(canvas_.x()+r.right()*canvas_.width(),canvas_.y()+r.bottom()*canvas_.height());
            if(QLineF(handle,pt).length()<24){drag_=selected_;resize_=true;}
        }
        if(drag_<0)for(int i=draft_.components.size()-1;i>=0;--i)if(draft_.components[i].rect.contains(normalized)){selected_=drag_=i;break;}
        if(drag_>=0)original_=draft_.components[drag_].rect;
    }
    void move(const QPointF& pt) {
        if(!editing_||drag_<0)return;const QPointF delta=pt-press_;if(QLineF(pt,press_).length()>5)moved_=true;
        const double dx=std::round(delta.x()/canvas_.width()*100)/100,dy=std::round(delta.y()/canvas_.height()*100)/100;
        QRectF r=original_;if(resize_)r.setSize(QSizeF(r.width()+dx,r.height()+dy));else r.translate(dx,dy);setRect(drag_,r);
    }
    Action release(const QPointF& pt) {
        if(drag_>=0){move(pt);drag_=-1;return Action::None;}
        if(QLineF(pt,press_).length()>32)return Action::None;
        return tap(pt,was_visible_);
    }
    Action tap(const QPointF& pt) { return tap(pt,navigationVisible()); }
    Action tap(const QPointF& pt,bool controls_visible) {
        activity_.restart();
        if(editing_){
            for(const auto& hit:controls_)if(hit.first.contains(pt)){const QString cmd=hit.second;
                if(cmd=="save"){apply();return Action::None;}if(cmd=="cancel"){cancelEditing();return Action::None;}
                if(cmd.startsWith("add:")){add(cmd.mid(4));return Action::None;}
                if(cmd=="remove")removeSelected();
                else if(cmd=="preview"){static const int times[]={360,504,780,1050,1290,-1};int j=0;while(j<5&&times[j]!=preview_)++j;preview_=times[(j+1)%6];}
                else if(cmd=="focus-toggle")toggleFocus();
                else if(cmd=="focus-")draft_.focus_minutes=qMax(5,draft_.focus_minutes-5);
                else if(cmd=="focus+")draft_.focus_minutes=qMin(120,draft_.focus_minutes+5);
                else if(selected_>=0&&selected_<draft_.components.size()){
                    auto r=draft_.components[selected_].rect;
                    if(cmd=="w-")r.setWidth(r.width()-.02);if(cmd=="w+")r.setWidth(r.width()+.02);
                    if(cmd=="h-")r.setHeight(r.height()-.02);if(cmd=="h+")r.setHeight(r.height()+.02);
                    setRect(selected_,r);
                }return Action::None;
            }return Action::None;
        }
        navigation_revealed_=!controls_visible;return Action::None;
    }
private:
    void load() {
        QFile file(path_);if(!file.open(QIODevice::ReadOnly)||file.size()>16384)return;
        const auto doc=QJsonDocument::fromJson(file.readAll());if(!doc.isObject())return;const auto o=doc.object();
        if(o["version"].toInt()!=1||!o["components"].isArray())return;
        Layout candidate;candidate.celestial=false;candidate.focus_minutes=qBound(5,o["focusMinutes"].toInt(25),120);
        QSet<QString> seen;const auto array=o["components"].toArray();if(array.size()>5)return;
        for(const auto& v:array){if(!v.isObject())return;const auto c=v.toObject();for(const auto* key:{"x","y","w","h"})if(!c[key].isDouble())return;
            Component item{c["type"].toString(),QRectF(c["x"].toDouble(),c["y"].toDouble(),c["w"].toDouble(),c["h"].toDouble())};if(seen.contains(item.type)||!valid(item,candidate.components))return;candidate.components.push_back(item);seen.insert(item.type);}
        saved_=candidate;
    }
    bool write(const Layout& value) {
        if(!QDir().mkpath(QFileInfo(path_).absolutePath()))return false;
        QJsonArray array;for(const auto& c:value.components)array.append(QJsonObject{{"type",c.type},{"x",c.rect.x()},{"y",c.rect.y()},{"w",c.rect.width()},{"h",c.rect.height()}});
        const QByteArray bytes=QJsonDocument(QJsonObject{{"version",1},{"celestial",value.celestial},{"focusMinutes",value.focus_minutes},{"components",array}}).toJson(QJsonDocument::Compact);
        QSaveFile file(path_);if(!file.open(QIODevice::WriteOnly))return false;
        if(!file.setPermissions(QFile::ReadOwner|QFile::WriteOwner)||file.write(bytes)!=bytes.size()){file.cancelWriting();return false;}
        return file.commit();
    }
    void drawConsoleComponent(QPainter& p,const QString& type,const QRectF& r,const QDateTime& now,const QString& weather,bool online){
        const auto t=display_palette(skin_,true);const QColor ink=console_color(t.ink);
        const QColor quiet=console_color(t.meta);
        const bool synced=now.isValid()&&now.date().year()>=2025;
        const QString clean_weather=weather.trimmed();
        p.save();
        if(type=="clock"){
            const int px=qBound(48,int(qMin(r.width()*.28,r.height()*.42)),168);
            const QString clock_str=(editing_&&preview_>=0)?QTime(preview_/60,preview_%60).toString("HH:mm"):(synced?now.toString("HH:mm"):QStringLiteral("--:--"));
            p.setFont(font(px,true));p.setPen(ink);
            p.drawText(r.adjusted(8,0,-8,0),Qt::AlignLeft|Qt::AlignVCenter,clock_str);
        }
        else if(type=="date"){
            if(!synced){
                console_text(p,r.adjusted(8,0,-8,0),QStringLiteral("等待校时"),36,quiet,Qt::AlignLeft|Qt::AlignVCenter);
            }else{
                console_text(p,QRectF(r.x()+8,r.y()+8,r.width()-16,36),now.toString("yyyy / MM"),24,quiet);
                const QString weekday=QStringLiteral("周")+QStringLiteral("一二三四五六日").mid(now.date().dayOfWeek()-1,1);
                const QString date_line=now.toString(QStringLiteral("M月d日 "))+weekday;
                console_text(p,QRectF(r.x()+8,r.y()+46,r.width()-16,qMax(44.,r.height()-54)),date_line,36,ink,Qt::AlignLeft|Qt::AlignVCenter);
            }
        }
        else if(type=="weather"){
            if(!clean_weather.isEmpty()){
                console_text(p,QRectF(r.x()+8,r.y()+8,r.width()-16,34),QStringLiteral("天气"),24,quiet);
                console_text(p,QRectF(r.x()+8,r.y()+44,r.width()-16,qMax(44.,r.height()-52)),clean_weather,36,ink,Qt::AlignLeft|Qt::AlignVCenter);
            }else if(editing_){
                console_text(p,r.adjusted(8,0,-8,0),QStringLiteral("天气 · 未配置"),28,quiet,Qt::AlignLeft|Qt::AlignVCenter);
            }
        }
        else if(type=="connection"){
            const QColor status=console_color(online?t.accent:t.meta);
            p.fillRect(QRectF(r.x()+8,r.center().y()-4,8,8),status);
            console_text(p,r.adjusted(28,0,-8,0),online?QStringLiteral("Anyvia · 已连接"):QStringLiteral("Anyvia · 离线"),26,status);
        }
        else {
            const QRectF body=r.adjusted(16,16,-16,-16);
            const qint64 sec=(remainingMs()+999)/1000;
            console_text(p,body,QString("%1:%2").arg(sec/60,2,10,QChar('0')).arg(sec%60,2,10,QChar('0')),48,ink,Qt::AlignCenter);
        }
        p.restore();
    }
    static QFont font(int px,bool clock=false) {
        QFont f=ui_font(qMax(12,px),clock?QFont::Light:QFont::Normal,clock);
        if(clock)f.setLetterSpacing(QFont::PercentageSpacing,98.0);
        return f;
    }
    static void text(QPainter& p,const QRectF& r,const QString& s,int px,const QColor& ink,bool clock=false) {
        p.setFont(font(px,clock));p.setPen(ink);p.drawText(r,Qt::AlignCenter,QFontMetrics(p.font()).elidedText(s,Qt::ElideRight,qMax(1,int(r.width()-8))));
    }
    void drawComponent(QPainter& p,const QString& type,const QRectF& r,const QDateTime& now,double minute,const QString& weather,bool online,const QColor& ink) {
        QColor quiet=ink;quiet.setAlpha(205);const int small=qMax(18,qMin(28,int(r.height()*.23)));
        const bool synced=now.isValid()&&now.date().year()>=2025;
        const QString clean_weather=weather.trimmed();
        if(type=="clock"){
            const int size=qBound(36,int(qMin(r.width()*.22,r.height()*.63)),164);
            const QString clock_str=(editing_&&preview_>=0)?QTime(int(minute)/60,int(minute)%60).toString("HH:mm"):(synced?QTime(int(minute)/60,int(minute)%60).toString("HH:mm"):QStringLiteral("--:--"));
            text(p,QRectF(r.x(),r.y(),r.width(),r.height()*.76),clock_str,size,ink,true);
            if(!synced){
                text(p,QRectF(r.x(),r.y()+r.height()*.76,r.width(),r.height()*.24),QStringLiteral("等待校时"),qMax(28,qMin(34,int(r.height()*.15))),quiet);
            }else{
                const QString weekday=QStringLiteral("一二三四五六日").mid(now.date().dayOfWeek()-1,1);
                text(p,QRectF(r.x(),r.y()+r.height()*.76,r.width(),r.height()*.24),now.toString(QStringLiteral("M月d日 周"))+weekday,qMax(28,qMin(34,int(r.height()*.15))),quiet);
            }
        } else if(type=="weather"){
            if(!clean_weather.isEmpty())text(p,r,clean_weather,qMax(28,qMin(34,int(r.height()*.36))),quiet);
            else if(editing_)text(p,r,QStringLiteral("天气 · 未配置"),qMax(24,qMin(30,int(r.height()*.34))),quiet);
        } else if(type=="focus"){
            const qint64 ms=remainingMs();const qint64 sec=ms>0?(ms+999)/1000:(!focus_running_?saved_.focus_minutes*60:0);
            text(p,QRectF(r.x(),r.y(),r.width(),r.height()*.32),focus_running_?(ms>0?QStringLiteral("专注中"):QStringLiteral("专注完成")):QStringLiteral("专注 · 在设置中控制"),small,quiet);
            text(p,QRectF(r.x(),r.y()+r.height()*.32,r.width(),r.height()*.68),QStringLiteral("%1:%2").arg(sec/60,2,10,QChar('0')).arg(sec%60,2,10,QChar('0')),int(qMin(r.width()*.2,r.height()*.48)),ink,true);
        } else if(type=="date"){
            text(p,r,synced?now.toString(QStringLiteral("M月d日")):QStringLiteral("等待校时"),qMax(28,qMin(36,int(r.height()*.32))),quiet);
        } else text(p,r,online?QStringLiteral("Anyvia · 已连接"):QStringLiteral("Anyvia · 离线"),qMax(20,qMin(30,int(r.height()*.30))),quiet);
    }
    void button(QPainter& p,const QRectF& r,const QString& label,const QColor& ink,bool filled,bool register_hit,const QString& command={}) {
        p.save();p.setRenderHint(QPainter::Antialiasing);if(filled){p.setPen(Qt::NoPen);p.setBrush(console_?console_color(display_palette(skin_,true).card):QColor("#343A31"));if(console_){p.setPen(console_color(display_palette(skin_,true).line));p.drawRect(r);}else p.drawRoundedRect(r,10,10);}text(p,r,label,20,ink);p.restore();if(register_hit)controls_.push_back(qMakePair(r,command));
    }
    void drawEditor(QPainter& p,int w,int h) {
        const int x=w-282;const QColor ink("#F2EEE5");text(p,QRectF(x,24,258,44),QStringLiteral("待机布局"),25,ink);
        int y=82;const auto list=types();for(int i=0;i<list.size();++i){bool exists=false;for(const auto& c:draft_.components)if(c.type==list[i])exists=true;
            button(p,QRectF(x+(i%2)*130,y+(i/2)*54,120,46),(exists?QStringLiteral("✓ "):QStringLiteral("＋ "))+title(list[i]),ink,true,true,"add:"+list[i]);}
        y+=176;const QString label=selected_>=0&&selected_<draft_.components.size()?title(draft_.components[selected_].type):QStringLiteral("轻点组件以选择");text(p,QRectF(x,y,250,38),label,22,ink);y+=42;
        button(p,QRectF(x,y,120,46),QStringLiteral("宽 −"),ink,true,true,"w-");button(p,QRectF(x+130,y,120,46),QStringLiteral("宽 ＋"),ink,true,true,"w+");y+=54;
        button(p,QRectF(x,y,120,46),QStringLiteral("高 −"),ink,true,true,"h-");button(p,QRectF(x+130,y,120,46),QStringLiteral("高 ＋"),ink,true,true,"h+");y+=54;
        button(p,QRectF(x,y,250,44),QStringLiteral("移除所选组件"),ink,true,true,"remove");y+=54;
        button(p,QRectF(x,y,250,44),console_?QStringLiteral("配色跟随界面"):preview_<0?QStringLiteral("光色预览 · 跟随时间"):QStringLiteral("光色预览 · %1:%2").arg(preview_/60,2,10,QChar('0')).arg(preview_%60,2,10,QChar('0')),ink,true,!console_,"preview");y+=52;
        button(p,QRectF(x,y,62,42),QStringLiteral("−"),ink,true,true,"focus-");text(p,QRectF(x+63,y,124,42),QStringLiteral("专注 %1 分").arg(draft_.focus_minutes),18,ink);button(p,QRectF(x+190,y,60,42),QStringLiteral("＋"),ink,true,true,"focus+");
        button(p,QRectF(x,y+48,250,42),focus_running_?QStringLiteral("暂停专注"):QStringLiteral("开始 / 继续专注"),ink,true,true,"focus-toggle");
        text(p,QRectF(24,h-130,w-330,32),message_.isEmpty()?QStringLiteral("拖动移动 · 右下角缩放 · 保存后应用"):message_,20,ink);
        if(!console_)text(p,QRectF(24,h-96,w-330,30),QStringLiteral("预览光色不会修改系统时间"),17,QColor("#A4AD9C"));
        button(p,QRectF(w-282,h-76,120,54),QStringLiteral("取消"),ink,true,true,"cancel");button(p,QRectF(w-152,h-76,120,54),QStringLiteral("保存"),ink,true,true,"save");
    }
    QString path_,simple_path_,message_;bool console_=false;DisplaySkin skin_=DisplaySkin::Night;Layout saved_,draft_;bool navigation_revealed_=false;bool editing_=false,resize_=false,moved_=false,was_visible_=true;
    int selected_=-1,drag_=-1,preview_=-1,w_=1280,h_=800;QRectF canvas_,original_,edit_,enter_;QPointF press_;
    QVector<QPair<QRectF,QString>> controls_;QElapsedTimer activity_,focus_clock_;bool focus_running_=false;qint64 focus_remaining_=0;
    QImage background_;int cache_minute_=-1;
};
} // namespace anyvia::display
