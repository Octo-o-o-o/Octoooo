#pragma once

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
#include <QVector>
#include <cmath>

namespace anyvia::display {

// Local, anonymous ambient surface. It never reads personal projections or credentials.
// The celestial path is decorative, not location-dependent astronomical data.
class AmbientStudio {
public:
    struct Component { QString type; QRectF rect; };
    struct Layout { QVector<Component> components; bool celestial = true; int focus_minutes = 25; };
    struct Tone { QColor sky, ink, glow, cool, earth, rim; };
    struct Body { QPointF center; qreal radius; bool sun; };
    enum class Action { None, EnterPersonal };
    explicit AmbientStudio(QString path = QStringLiteral("/var/lib/anyvia-display/ambient-layout.json")) : path_(std::move(path)) {
        saved_ = defaults(); load(); draft_ = saved_; activity_.start();
    }
    static Layout defaults() {
        return {{{QStringLiteral("clock"),QRectF(.12,.25,.76,.31)},
                 {QStringLiteral("weather"),QRectF(.34,.68,.32,.15)}},true,25};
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
    static Body body(double minute,int w,int h) {
        minute=std::fmod(std::fmod(minute,1440.)+1440.,1440.);
        const bool sun=minute>=360&&minute<1080;
        const double t=sun?(minute-360)/720:(minute>=1080?(minute-1080)/720:(minute+360)/720);
        const double x=.08+.84*t, ground=.76+.16*std::pow((x-.5)/.5,2),r=qMin(w,h)*.065;
        return {{x*w,ground*h+r*.36-std::sin(t*3.141592653589793)*h*.52},r,sun};
    }
    static void scene(QPainter& p,int w,int h,double minute,bool celestial,const QVector<Component>& components) {
        const Tone c=tone(minute);p.save();p.setRenderHint(QPainter::Antialiasing);p.fillRect(0,0,w,h,c.sky);
        // Clear sky: time changes the base colour, without a translucent fog wash.
        if(celestial){
            const Body b=body(minute,w,h);const QRectF disk(b.center.x()-b.radius,b.center.y()-b.radius,b.radius*2,b.radius*2);
            bool behind_text=false;for(const auto& item:components){const QRectF r(item.rect.x()*w,item.rect.y()*h,item.rect.width()*w,item.rect.height()*h);if(r.adjusted(-20,-20,20,20).intersects(disk))behind_text=true;}
            p.save();p.setOpacity(behind_text?.24:.88);
            p.setPen(Qt::NoPen);
            QRadialGradient orb(b.center-QPointF(b.radius*.25,b.radius*.25),b.radius*1.7);orb.setColorAt(0,b.sun?QColor("#fff8d9"):QColor("#e9e7df"));orb.setColorAt(1,b.sun?QColor("#e5a965"):QColor("#a4b2c2"));p.setBrush(orb);p.drawEllipse(disk);
            if(!b.sun){p.setBrush(QColor(80,100,125,22));p.drawEllipse(b.center+QPointF(-b.radius*.24,b.radius*.1),b.radius*.23,b.radius*.32);p.drawEllipse(b.center+QPointF(b.radius*.35,-b.radius*.26),b.radius*.15,b.radius*.12);}
            p.restore();
        }
        // Opaque foreground horizon occludes the lower portion at rising/setting.
        QPainterPath earth;earth.moveTo(0,h*.92);earth.quadTo(w*.5,h*.60,w,h*.92);earth.lineTo(w,h);earth.lineTo(0,h);earth.closeSubpath();
        QLinearGradient earth_fill(0,h*.76,0,h);earth_fill.setColorAt(0,c.earth);earth_fill.setColorAt(1,c.earth.darker(130));p.fillPath(earth,earth_fill);
        QPainterPath crest;crest.moveTo(0,h*.92);crest.quadTo(w*.5,h*.60,w,h*.92);QColor rim=c.rim;rim.setAlpha(65);p.setPen(QPen(rim,1.4));p.drawPath(crest);p.restore();
    }
    bool editing() const { return editing_; }
    bool interacting() const { return drag_>=0; }
    const Layout& layout() const { return editing_?draft_:saved_; }
    const QString& message() const { return message_; }
    QRect enterRect() const { return enter_.toRect(); }
    void cancelEditing() { editing_=false;draft_=saved_;selected_=-1;drag_=-1;preview_=-1;activity_.restart(); }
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
    void setCelestial(bool enabled) { if(editing_)draft_.celestial=enabled; }
    void select(int index) { selected_=index; }
    void previewMinute(int value) { if(editing_)preview_=value; }
    qint64 remainingMs() const { return focus_running_?qMax<qint64>(0,focus_remaining_-focus_clock_.elapsed()):focus_remaining_; }
    void toggleFocus() {
        if(focus_running_){focus_remaining_=remainingMs();focus_running_=false;}
        else {if(focus_remaining_<=0)focus_remaining_=saved_.focus_minutes*60000;focus_clock_.restart();focus_running_=true;}
    }
    void draw(QPainter& p,int w,int h,const QDateTime& now,const QString& weather,bool online) {
        w_=w;h_=h;controls_.clear();const double real_minute=now.time().hour()*60+now.time().minute()+now.time().second()/60.;
        const double minute=editing_&&preview_>=0?preview_:real_minute;const auto colors=tone(minute);
        if(editing_){
            p.fillRect(0,0,w,h,QColor("#eeeee8"));const qreal scale=qMin((w-330.)/w,(h-160.)/h);canvas_=QRectF(24,45,w*scale,h*scale);canvas_.moveTop((h-160-canvas_.height())/2+20);
        } else canvas_=QRectF(0,0,w,h);
        p.save();p.translate(canvas_.topLeft());p.scale(canvas_.width()/w,canvas_.height()/h);p.setClipRect(0,0,w,h);
        if(editing_) scene(p,w,h,minute,layout().celestial,layout().components);
        else {
            // Slow ambient changes need one gradient render per minute, not 30 fps.
            if(cache_minute_!=int(minute)||background_.size()!=QSize(w,h)){
                background_=QImage(w,h,QImage::Format_RGB32);QPainter bg(&background_);
                scene(bg,w,h,int(minute),saved_.celestial,saved_.components);cache_minute_=int(minute);
            }
            p.drawImage(0,0,background_);
        }
        p.setRenderHint(QPainter::TextAntialiasing,true);
        for(int i=0;i<layout().components.size();++i){const auto& c=layout().components[i];QRectF r(c.rect.x()*w,c.rect.y()*h,c.rect.width()*w,c.rect.height()*h);drawComponent(p,c.type,r,now,minute,weather,online,colors.ink);if(editing_){QColor stroke=colors.ink;stroke.setAlpha(i==selected_?180:60);p.setBrush(Qt::NoBrush);p.setPen(QPen(stroke,i==selected_?2:1));p.drawRoundedRect(r,10,10);if(i==selected_){p.setBrush(colors.ink);p.setPen(Qt::NoPen);p.drawEllipse(r.bottomRight(),9,9);}}}
        p.restore();
        if(editing_)drawEditor(p,w,h);
        else {
            enter_=QRectF(0,0,w,h);
        }
    }
    void press(const QPointF& pt) {
        press_=pt;moved_=false;drag_=-1;resize_=false;
        was_visible_=activity_.elapsed()<10000;activity_.restart();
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
    Action tap(const QPointF& pt,bool /*controls_visible*/=true) {
        activity_.restart();
        if(editing_){
            for(const auto& hit:controls_)if(hit.first.contains(pt)){const QString cmd=hit.second;
                if(cmd=="save"){apply();return Action::None;}if(cmd=="cancel"){cancelEditing();return Action::None;}
                if(cmd.startsWith("add:")){add(cmd.mid(4));return Action::None;}
                if(cmd=="body")draft_.celestial=!draft_.celestial;
                else if(cmd=="remove")removeSelected();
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
        return Action::EnterPersonal;
    }
private:
    void load() {
        QFile file(path_);if(!file.open(QIODevice::ReadOnly)||file.size()>16384)return;
        const auto doc=QJsonDocument::fromJson(file.readAll());if(!doc.isObject())return;const auto o=doc.object();
        if(o["version"].toInt()!=1||!o["components"].isArray())return;
        Layout candidate;candidate.celestial=o["celestial"].toBool(true);candidate.focus_minutes=qBound(5,o["focusMinutes"].toInt(25),120);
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
    static QFont font(int px,bool clock=false) { QFont f(clock?QStringLiteral("Noto Sans"):QStringLiteral("Noto Sans CJK SC"));f.setPixelSize(qMax(12,px));f.setWeight(clock?QFont::Light:QFont::Normal);return f; }
    static void text(QPainter& p,const QRectF& r,const QString& s,int px,const QColor& ink,bool clock=false) {
        p.setFont(font(px,clock));p.setPen(ink);p.drawText(r,Qt::AlignCenter,QFontMetrics(p.font()).elidedText(s,Qt::ElideRight,qMax(1,int(r.width()-8))));
    }
    void drawComponent(QPainter& p,const QString& type,const QRectF& r,const QDateTime& now,double minute,const QString& weather,bool online,const QColor& ink) {
        QColor quiet=ink;quiet.setAlpha(205);const int small=qMax(18,qMin(28,int(r.height()*.23)));
        if(type=="clock"){
            const int size=int(qMin(r.width()*.235,r.height()*.70));text(p,QRectF(r.x(),r.y(),r.width(),r.height()*.76),QTime(int(minute)/60,int(minute)%60).toString("HH:mm"),size,ink,true);
            const QString weekday=QStringLiteral("一二三四五六日").mid(now.date().dayOfWeek()-1,1);text(p,QRectF(r.x(),r.y()+r.height()*.76,r.width(),r.height()*.24),now.toString(QStringLiteral("M月d日"))+QStringLiteral(" · 周")+weekday,qMax(20,qMin(30,int(r.height()*.13))),quiet);
        } else if(type=="weather"){
            if(!weather.isEmpty()||editing_)text(p,r,weather.isEmpty()?QStringLiteral("天气 · 暂无数据"):weather,qMax(20,qMin(34,int(r.height()*.32))),quiet);
        } else if(type=="focus"){
            const qint64 ms=remainingMs();const qint64 sec=ms>0?(ms+999)/1000:(!focus_running_?saved_.focus_minutes*60:0);
            text(p,QRectF(r.x(),r.y(),r.width(),r.height()*.32),focus_running_?(ms>0?QStringLiteral("专注中"):QStringLiteral("专注完成")):QStringLiteral("专注 · 在设置中控制"),small,quiet);
            text(p,QRectF(r.x(),r.y()+r.height()*.32,r.width(),r.height()*.68),QStringLiteral("%1:%2").arg(sec/60,2,10,QChar('0')).arg(sec%60,2,10,QChar('0')),int(qMin(r.width()*.2,r.height()*.48)),ink,true);
        } else if(type=="date"){
            text(p,r,now.toString(QStringLiteral("yyyy年 M月 d日")),qMax(20,qMin(34,int(r.height()*.30))),quiet);
        } else text(p,r,online?QStringLiteral("Anyvia · 已连接"):QStringLiteral("Anyvia · 离线"),qMax(20,qMin(30,int(r.height()*.30))),quiet);
    }
    void button(QPainter& p,const QRectF& r,const QString& label,const QColor& ink,bool filled,bool register_hit,const QString& command={}) {
        p.save();p.setRenderHint(QPainter::Antialiasing);if(filled){p.setPen(Qt::NoPen);p.setBrush(QColor("#e1e5dc"));p.drawRoundedRect(r,10,10);}text(p,r,label,20,ink);p.restore();if(register_hit)controls_.push_back(qMakePair(r,command));
    }
    void drawEditor(QPainter& p,int w,int h) {
        const int x=w-282;const QColor ink("#303b34");text(p,QRectF(x,24,258,44),QStringLiteral("光屿 · 自定义布局"),25,ink);
        int y=82;const auto list=types();for(int i=0;i<list.size();++i){bool exists=false;for(const auto& c:draft_.components)if(c.type==list[i])exists=true;
            button(p,QRectF(x+(i%2)*130,y+(i/2)*54,120,46),(exists?QStringLiteral("✓ "):QStringLiteral("＋ "))+title(list[i]),ink,true,true,"add:"+list[i]);}
        y+=176;const QString label=selected_>=0&&selected_<draft_.components.size()?title(draft_.components[selected_].type):QStringLiteral("轻点组件以选择");text(p,QRectF(x,y,250,38),label,22,ink);y+=42;
        button(p,QRectF(x,y,120,46),QStringLiteral("宽 −"),ink,true,true,"w-");button(p,QRectF(x+130,y,120,46),QStringLiteral("宽 ＋"),ink,true,true,"w+");y+=54;
        button(p,QRectF(x,y,120,46),QStringLiteral("高 −"),ink,true,true,"h-");button(p,QRectF(x+130,y,120,46),QStringLiteral("高 ＋"),ink,true,true,"h+");y+=54;
        button(p,QRectF(x,y,250,44),QStringLiteral("移除所选组件"),ink,true,true,"remove");y+=54;
        button(p,QRectF(x,y,250,44),draft_.celestial?QStringLiteral("日月轨迹 · 开"):QStringLiteral("日月轨迹 · 关"),ink,true,true,"body");y+=52;
        button(p,QRectF(x,y,250,44),preview_<0?QStringLiteral("光色预览 · 跟随时间"):QStringLiteral("光色预览 · %1:%2").arg(preview_/60,2,10,QChar('0')).arg(preview_%60,2,10,QChar('0')),ink,true,true,"preview");y+=52;
        button(p,QRectF(x,y,62,42),QStringLiteral("−"),ink,true,true,"focus-");text(p,QRectF(x+63,y,124,42),QStringLiteral("专注 %1 分").arg(draft_.focus_minutes),18,ink);button(p,QRectF(x+190,y,60,42),QStringLiteral("＋"),ink,true,true,"focus+");
        button(p,QRectF(x,y+48,250,42),focus_running_?QStringLiteral("暂停专注"):QStringLiteral("开始 / 继续专注"),ink,true,true,"focus-toggle");
        text(p,QRectF(24,h-130,w-330,32),message_.isEmpty()?QStringLiteral("拖动移动 · 右下角缩放 · 保存后应用"):message_,20,ink);
        text(p,QRectF(24,h-96,w-330,30),QStringLiteral("日月为氛围轨迹；预览时间不会修改系统时间"),17,QColor("#657064"));
        button(p,QRectF(w-282,h-76,120,54),QStringLiteral("取消"),ink,true,true,"cancel");button(p,QRectF(w-152,h-76,120,54),QStringLiteral("保存"),ink,true,true,"save");
    }
    QString path_,message_;Layout saved_,draft_;bool editing_=false,resize_=false,moved_=false,was_visible_=true;
    int selected_=-1,drag_=-1,preview_=-1,w_=1280,h_=800;QRectF canvas_,original_,edit_,enter_;QPointF press_;
    QVector<QPair<QRectF,QString>> controls_;QElapsedTimer activity_,focus_clock_;bool focus_running_=false;qint64 focus_remaining_=0;
    QImage background_;int cache_minute_=-1;
};
} // namespace anyvia::display
