#include "ui/AmbientStudio.h"
#include <QGuiApplication>
#include <QTemporaryDir>
#include <QThread>
#include <iostream>
#include <stdexcept>
using anyvia::display::AmbientStudio;
static void check(bool v,const char* msg){if(!v)throw std::runtime_error(msg);}
int main(int argc,char** argv){
    QGuiApplication app(argc,argv);
    try{
        QTemporaryDir temp;check(temp.isValid(),"temporary folder");const auto path=temp.path()+"/ambient.json";
        AmbientStudio a(path);check(a.layout().components.size()==2,"defaults");
        check(!a.navigationVisible(),"standby starts without navigation");check(a.tap(QPointF(20,20),false)==AmbientStudio::Action::None&&a.navigationVisible(),"first touch reveals navigation only");a.hideNavigation();
        a.press(QPointF(640,400));check(a.release(QPointF(640,400))==AmbientStudio::Action::None&&a.navigationVisible(),"center touch reveals navigation");
        a.press(QPointF(640,400));check(a.release(QPointF(640,400))==AmbientStudio::Action::None&&!a.navigationVisible(),"second blank touch hides navigation");
        a.tap(QPointF(20,20));check(a.navigationVisible(),"direct tap reveals navigation");a.tap(QPointF(20,20));check(!a.navigationVisible(),"direct tap toggles navigation off");
        a.press(QPointF(100,100));check(a.release(QPointF(200,100))==AmbientStudio::Action::None,"drag does not enter");
        a.beginEditing();a.tap(QPointF(20,20));check(a.editing()&&!a.navigationVisible(),"editor touch does not reveal navigation");check(a.add("focus"),"add focus");check(!a.add("focus"),"deduplicate");
        check(a.setRect(2,QRectF(.55,.06,.3,.14)),"move");
        check(a.setRect(2,QRectF(.55,.06,.28,.15)),"resize");
        check(!a.setRect(2,QRectF(.2,.3,.3,.14)),"reject overlap");
        check(!a.setRect(2,QRectF(.9,.1,.3,.14)),"reject edge");
        a.cancelEditing();check(a.layout().components.size()==2,"cancel transaction");
        a.beginEditing();check(a.add("focus"),"re-add");a.setCelestial(false);check(a.apply(),"atomic save");
        AmbientStudio restored(path);check(restored.layout().components.size()==3&&!restored.layout().celestial,"persist and reload");
        check(!(QFileInfo(path).permissions()&(QFile::ReadGroup|QFile::WriteGroup|QFile::ReadOther|QFile::WriteOther)),"private permissions");
        restored.toggleFocus();const auto before=restored.remainingMs();QThread::msleep(15);check(restored.remainingMs()<before,"monotonic countdown");restored.toggleFocus();const auto paused=restored.remainingMs();QThread::msleep(15);check(paused==restored.remainingMs(),"pause");
        restored.beginEditing();restored.select(2);restored.removeSelected();check(restored.apply(),"remove save");
        AmbientStudio again(path);check(again.layout().components.size()==2,"remove reload");
        QFile invalid(path);check(invalid.open(QIODevice::WriteOnly),"fixture open");invalid.write("{\"version\":1,\"components\":[{\"type\":\"clock\",\"x\":0,\"y\":0,\"w\":100,\"h\":100}]}");invalid.close();AmbientStudio recovered(path);check(recovered.layout().components.size()==2,"invalid layout fallback");
        AmbientStudio failure(temp.path());failure.beginEditing();check(!failure.apply()&&failure.editing(),"failed save remains editable");
        QImage with(1280,800,QImage::Format_RGB32),without(1280,800,QImage::Format_RGB32);
        {QPainter p(&with);AmbientStudio::scene(p,1280,800,720,true,{});}
        {QPainter p(&without);AmbientStudio::scene(p,1280,800,720,false,{});}
        check(with==without,"legacy sun/moon preferences cannot draw celestial bodies");
        check(AmbientStudio::tone(0).sky==AmbientStudio::tone(1440).sky,"midnight continuity");
        for(int m=0;m<1440;++m){auto t=AmbientStudio::tone(m);double bg=AmbientStudio::luminance(t.sky),fg=AmbientStudio::luminance(t.ink);check((qMax(bg,fg)+.05)/(qMin(bg,fg)+.05)>=4.4,"sky text contrast");}
        const QString out=argc>1?QString::fromLocal8Bit(argv[1]):temp.path();QDir().mkpath(out);
        for(int minute:{360,504,780,1050,1115,1290,0}){
            QImage img(1280,800,QImage::Format_RGB32);QPainter p(&img);const auto date=QDateTime(QDate(2026,10,19),QTime(minute/60,minute%60));recovered.draw(p,1280,800,date,QString(),true);p.end();check(img.save(out+QString("/ambient-%1.png").arg(minute)),"render image");
        }
        recovered.beginEditing();QImage img(1280,800,QImage::Format_RGB32);QPainter p(&img);recovered.draw(p,1280,800,QDateTime::currentDateTime(),{},false);
        // Actual pointer handlers: resize the selected clock via its handle.
        const double scale=950./1280.;const QRectF canvas(24,(800-160-800*scale)/2+20,1280*scale,800*scale);
        const auto cr=recovered.layout().components[0].rect;const QPointF handle(canvas.x()+cr.right()*canvas.width(),canvas.y()+cr.bottom()*canvas.height());
        recovered.press(handle);recovered.move(handle+QPointF(-20,-10));recovered.release(handle+QPointF(-20,-10));check(recovered.layout().components[0].rect.width()<cr.width(),"touch resize");
        recovered.draw(p,1280,800,QDateTime::currentDateTime(),{},false);p.end();check(img.save(out+"/ambient-editor.png"),"editor image");
        AmbientStudio styled(temp.path()+"/style-layout.json");styled.setConsole(true);check(styled.layout().components.size()==4,"console default grid");
        {
            QImage unsynced(1280,800,QImage::Format_RGB32),synced_console(1280,800,QImage::Format_RGB32);
            {QPainter p(&unsynced);recovered.cancelEditing();recovered.draw(p,1280,800,QDateTime(QDate(1970,1,1),QTime(8,0)),QString(),false);}
            {QPainter p(&synced_console);styled.draw(p,1280,800,QDateTime(QDate(2026,11,16),QTime(9,42)),QString(),true);}
            check(unsynced.save(out+"/ambient-unsynced.png"),"unsynced guard render");
            check(synced_console.save(out+"/ambient-console.png"),"console editorial render");
        }
        styled.beginEditing();styled.select(3);styled.removeSelected();check(styled.apply(),"console layout saves");
        styled.setConsole(false);check(styled.layout().components.size()==2,"original layout restored");styled.setConsole(true);check(styled.layout().components.size()==3,"console layout reloads separately");
        std::cout<<"PASS ambient: separate console layout save/reload, legacy layout restoration; persistence/cancel/invalid-state/save-failure, geometry, touch resize, timer, 1440 contrast samples, no celestial rendering, hidden navigation, seven renders\n";
        return 0;
    }catch(const std::exception& e){std::cerr<<e.what()<<"\n";return 1;}
}
