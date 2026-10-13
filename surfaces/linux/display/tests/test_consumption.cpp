#include "ui/ConsumptionPanel.h"
#include <QGuiApplication>
#include <QImage>
#include <QJsonDocument>
#include <QFile>
#include <cassert>
using namespace anyvia::display;
int main(int argc,char **argv){
 QGuiApplication app(argc,argv);QJsonArray sources;
 for(const auto &tool:{"codex","claude"}){QJsonArray days;for(int i=0;i<7;++i)days.append(QJsonObject{{"date",QString("2026-09-%1").arg(17+i)},{"tokens",i==2?QJsonValue():QJsonValue((i+1)*180000000.0)},{"usd_micro",i==2?QJsonValue():QJsonValue(QString::number((i+1)*23100000))}});
 sources.append(QJsonObject{{"tool",tool},{"days",days},{"partial",true}});}
 assert(glance_number(QJsonValue(1260000000.0),false)=="1.26B");
 assert(glance_number(QJsonValue("161700000"),true)=="$161.70");
 assert(glance_number(QJsonValue("12"),true)=="<$0.01");
 assert(glance_number(QJsonValue(),false)==QStringLiteral("—"));
 for(int skin=0;skin<3;++skin){const auto pal=display_palette(static_cast<DisplaySkin>(skin));QImage image(1280,720,QImage::Format_ARGB32);image.fill(QColor::fromRgb(pal.bg));QPainter p(&image);
 QRect chips[3];int count=0;QRect plot;int days=0;draw_consumption_panel(&p,QRect(56,100,1168,540),QJsonObject{{"sources",sources}},-1,-1,pal,chips,3,&count,&plot,&days);p.end();assert(count==3&&days==7&&image.save(QString("linux-consumption-%1.png").arg(skin)));}
 return 0;
}
