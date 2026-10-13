#pragma once
#include "ui/DisplaySkin.h"
#include <QPainter>
#include <QJsonArray>
#include <QJsonObject>
#include <QFont>
#include <QFontMetrics>
#include <cmath>
namespace anyvia::display {
inline QString glance_number(const QJsonValue& value,bool money) {
 if(value.isNull()||value.isUndefined())return QStringLiteral("—");
 if(money){bool ok=false;qulonglong n=value.toString().toULongLong(&ok);if(!ok)return QStringLiteral("—");
  if(n>0&&n<10000)return QStringLiteral("<$0.01");
  return QStringLiteral("$%1.%2").arg(n/1000000).arg((n%1000000)/10000,2,10,QLatin1Char('0'));}
 double n=value.toDouble();double unit=n>=1e9?1e9:n>=1e6?1e6:n>=1e3?1e3:1;
 return QString::number(n/unit,'f',unit==1?0:2)+(unit==1e9?"B":unit==1e6?"M":unit==1e3?"K":"");
}
inline void draw_consumption_panel(QPainter *p,const QRect& area,const QJsonObject& snapshot,
                                  bool money,int selected,const DisplayPalette& pal) {
 p->save();p->setClipRect(area);p->setRenderHint(QPainter::Antialiasing);
 auto text=[&](QRect r,const QString& value,int size,std::uint32_t color){QFont f(QStringLiteral("WenQuanYi Micro Hei"));f.setPixelSize(size);while(size>16 && QFontMetrics(f).horizontalAdvance(value)>r.width()){f.setPixelSize(--size);}p->setFont(f);p->setPen(QColor::fromRgb(color));p->drawText(r,Qt::AlignLeft|Qt::AlignVCenter,value);};
 const auto sources=snapshot.value("sources").toArray();int n=qMax(1,sources.size());int width=(area.width()-32*(n-1))/n;
 for(int j=0;j<n;++j){const QRect a(area.x()+j*(width+32),area.y(),width,area.height());
  p->setPen(Qt::NoPen);p->setBrush(QColor::fromRgb(pal.card));p->drawRoundedRect(a,pal.radius,pal.radius);
  QRect box=a.adjusted(28,20,-28,-20);const auto source=(j<sources.size()?sources.at(j):QJsonValue()).toObject();const auto days=source.value("days").toArray();const auto day=(selected<days.size()?days.at(selected):QJsonValue()).toObject();
  text(QRect(box.x(),box.y(),box.width(),36),source.isEmpty()?QStringLiteral("AI 消耗"):source.value("tool").toString()+"   "+day.value("date").toString(),24,pal.secondary);
  text(QRect(box.x(),box.y()+48,box.width(),100),glance_number(day.value(money?"usd_micro":"tokens"),money),qMin(80,box.width()/6),pal.accent);
  text(QRect(box.x(),box.y()+152,box.width(),32),money?QStringLiteral("USD 参考成本 · 七日独立刻度"):QStringLiteral("当日 token · 七日独立刻度"),22,pal.secondary);
  int bottom=box.bottom()-84,top=box.y()+208;double maximum=1;
  for(const auto &d:days){const auto v=d.toObject().value(money?"usd_micro":"tokens");double raw=money?v.toString().toDouble():v.toDouble();maximum=qMax(maximum,raw);}
  int step=box.width()/7;
  for(int i=0;i<7;++i){const auto d=(i<days.size()?days.at(i):QJsonValue()).toObject();const auto v=d.value(money?"usd_micro":"tokens");bool known=!v.isNull()&&!v.isUndefined();double raw=money?v.toString().toDouble():v.toDouble();int height=known?qMax(3,int(raw/maximum*qMax(0,bottom-top))):1;
   p->setPen(Qt::NoPen);p->setBrush(QColor::fromRgb(known?(i==selected?pal.accent:pal.meta):pal.line));p->drawRoundedRect(QRect(box.x()+i*step,bottom-height,step-12,height),3,3);
   text(QRect(box.x()+i*step,bottom+8,step,24),known?d.value("date").toString().right(2):QStringLiteral("—"),18,pal.secondary);
  }
  QString note=source.isEmpty()?QStringLiteral("请在电脑授权概览并接入来源"):source.value("stale").toBool()||source.value("failed").toBool()?QStringLiteral("历史采样 · 等待更新"):QStringLiteral("参考估算 · 缺失不计零");
  text(QRect(box.x(),box.bottom()-32,box.width(),32),note,20,pal.secondary);
 }
 p->restore();
}
}
