#pragma once
#include "ui/DisplaySkin.h"
#include <QPainter>
#include <QPainterPath>
#include <QJsonArray>
#include <QJsonObject>
#include <QFont>
#include <QFontMetrics>
#include <cmath>
#include <vector>
namespace anyvia::display {
inline QString glance_number(const QJsonValue& value,bool money) {
 if(value.isNull()||value.isUndefined())return QStringLiteral("—");
 if(money){bool ok=false;qulonglong n=value.toString().toULongLong(&ok);if(!ok)return QStringLiteral("—");
  if(n>0&&n<10000)return QStringLiteral("<$0.01");
  return QStringLiteral("$%1.%2").arg(n/1000000).arg((n%1000000)/10000,2,10,QLatin1Char('0'));}
 double n=value.toDouble();double unit=n>=1e9?1e9:n>=1e6?1e6:n>=1e3?1e3:1;
 return QString::number(n/unit,'f',unit==1?0:2)+(unit==1e9?"B":unit==1e6?"M":unit==1e3?"K":"");
}
inline QString glance_tool_name(const QString& tool) {
 if(tool=="codex")return QStringLiteral("Codex");
 if(tool=="claude")return QStringLiteral("Claude");
 if(tool=="cursor")return QStringLiteral("Cursor");
 if(tool=="antigravity")return QStringLiteral("Antigravity");
 if(tool=="grok")return QStringLiteral("Grok");
 if(tool=="zcode")return QStringLiteral("Zcode");
 if(tool=="kimi")return QStringLiteral("Kimi");
 if(tool=="devin")return QStringLiteral("Devin");
 if(tool=="opencode")return QStringLiteral("OpenCode");
 if(tool.isEmpty())return QStringLiteral("来源");
 return tool.left(1).toUpper()+tool.mid(1);
}
inline void draw_consumption_panel(QPainter *p,const QRect& area,const QJsonObject& snapshot,
                                  int selected,int focus,const DisplayPalette& pal,QRect chips[],int chip_cap,int* chip_count,
                                  QRect* plot_out,int* span_out) {
 p->save();p->setClipRect(area);p->setRenderHint(QPainter::Antialiasing);
 const auto sources=snapshot.value("sources").toArray();
 const int choices=qMin(chip_cap,sources.size()+1);
 if(chip_count)*chip_count=choices;
 auto text=[&](QRect r,const QString& value,int size,std::uint32_t color,int align=Qt::AlignLeft|Qt::AlignVCenter){
  QFont f(QStringLiteral("WenQuanYi Micro Hei"));f.setPixelSize(size);
  size=qMax(20,size);f.setPixelSize(size);
  while(size>18 && QFontMetrics(f).horizontalAdvance(value)>r.width())f.setPixelSize(--size);
  p->setFont(f);p->setPen(QColor::fromRgb(color));p->drawText(r,align,value);
 };
 int x=area.x(),chip_y=area.y(),chip_rows=1;
 for(int i=0;i<choices;++i){
  const QString name=i==0?QStringLiteral("全部"):glance_tool_name(sources.at(i-1).toObject().value("tool").toString());
  QFont chip(QStringLiteral("WenQuanYi Micro Hei"));chip.setPixelSize(22);
  const int w=qMax(72,QFontMetrics(chip).horizontalAdvance(name)+36);
  if(x+w>area.right()&&x>area.x()){x=area.x();chip_y+=56;++chip_rows;}
  chips[i]=QRect(x,chip_y,w,48);
  const bool on=selected==i-1 || (selected<0&&i==0);
  p->setPen(Qt::NoPen);p->setBrush(QColor::fromRgb(on?pal.accent:pal.card));
  p->drawRoundedRect(chips[i],pal.radius?20:0,pal.radius?20:0);
  text(chips[i],name,22,on?pal.bg:pal.secondary,Qt::AlignCenter);
  x+=w+12;
 }
 std::vector<double> tokens(30,0), money(30,0);
 std::vector<char> token_known(30,0), money_known(30,0);
 std::vector<QString> dates(30);
 int span=0;
 auto take=[&](const QJsonObject& source){
  const auto days=source.value("days").toArray();
  const int n=qMin(30,days.size());
  span=qMax(span,n);
  for(int i=0;i<n;++i){
   const auto day=days.at(i).toObject();
   const auto date=day.value("date").toString();
   if(dates[i].size()<10 && date.size()>=10)dates[i]=date;
   const auto token=day.value("tokens");
   if(token.isDouble()&&token.toDouble()>=0){tokens[i]+=token.toDouble();token_known[i]=1;}
   const auto cost=day.value("usd_micro");
   if(cost.isString()){bool ok=false;const auto n=cost.toString().toULongLong(&ok);if(ok){money[i]+=n;money_known[i]=1;}}
  }
 };
 if(selected>=0&&selected<sources.size())take(sources.at(selected).toObject());
 else for(const auto& source:sources)take(source.toObject());
 const int last=span-1;
 const QString token_now=last<0||!token_known[last]?QStringLiteral("—"):glance_number(QJsonValue(tokens[last]),false);
 const QString money_now=last<0||!money_known[last]?QStringLiteral("—"):glance_number(QJsonValue(QString::number(static_cast<qulonglong>(money[last]))),true);
 const int figures=area.y()+chip_rows*56+16;
 const int half=(area.width()-24)/2;
 text(QRect(area.x(),figures,half,24),QStringLiteral("最近记录 · Token"),15,pal.secondary);
 text(QRect(area.x()+half+24,figures,half,24),QStringLiteral("最近记录 · 费用 / USD"),15,pal.secondary);
 text(QRect(area.x(),figures+24,half,72),token_now,60,pal.accent);
 text(QRect(area.x()+half+24,figures+24,half,72),money_now,60,pal.ink);
 const int gutter_l=78,gutter_r=86;
 const int plot_top=figures+112;
 const int plot_h=qMax(96,area.bottom()-plot_top-30);
 const int count=qBound(0,span,30);
 const QRect plot(area.x()+gutter_l,plot_top+18,qMax(1,area.width()-gutter_l-gutter_r),qMax(1,plot_h-16));
 if(plot_out)*plot_out=count>0?plot:QRect();
 if(span_out)*span_out=count;
 if(count>0){
  p->setPen(Qt::NoPen);p->setBrush(QColor::fromRgb(pal.accent));
  p->drawRoundedRect(QRect(plot.x(),plot_top,14,10),2,2);
  text(QRect(plot.x()+20,plot_top-6,72,22),QStringLiteral("Token"),14,pal.secondary);
  p->setPen(QPen(QColor::fromRgb(pal.ink),2.4,Qt::SolidLine,Qt::RoundCap));
  p->drawLine(plot.x()+108,plot_top+5,plot.x()+128,plot_top+5);
  text(QRect(plot.x()+136,plot_top-6,72,22),QStringLiteral("金额"),14,pal.secondary);
  double token_max=1,money_max=1;
  for(int i=0;i<count;++i){if(token_known[i])token_max=qMax(token_max,tokens[i]);if(money_known[i])money_max=qMax(money_max,money[i]);}
  const double step=double(plot.width())/count;
  auto token_scale=[&](double value){return glance_number(QJsonValue(value),false);};
  auto money_scale=[&](double value){return glance_number(QJsonValue(QString::number(static_cast<qulonglong>(value))),true);};
  const QString left_marks[]={token_scale(token_max),token_scale(token_max/2),QStringLiteral("0")};
  const QString right_marks[]={money_scale(money_max),money_scale(money_max/2),QStringLiteral("$0")};
  QColor grid(QColor::fromRgb(pal.line));grid.setAlpha(160);
  for(int g=0;g<3;++g){
   const int y=plot.top()+g*(plot.height()/2);
   p->setPen(QPen(grid,1));p->drawLine(plot.left(),y,plot.right(),y);
   text(QRect(area.x(),y-12,gutter_l-10,24),left_marks[g],13,pal.accent,Qt::AlignRight|Qt::AlignVCenter);
   text(QRect(plot.right()+10,y-12,gutter_r-16,24),right_marks[g],13,pal.ink,Qt::AlignLeft|Qt::AlignVCenter);
  }
  for(int i=0;i<count;++i){
   if(!token_known[i])continue;
   const int bar=qMax(3,int(tokens[i]/token_max*plot.height()));
   const int bw=qMax(2,int(step*0.46));
   const int bx=plot.x()+int(i*step+(step-bw)/2);
   QColor bar_color(QColor::fromRgb(pal.accent));
   if(focus>=0&&i!=focus)bar_color.setAlpha(88);
   p->setPen(Qt::NoPen);p->setBrush(bar_color);
   p->drawRoundedRect(QRect(bx,plot.bottom()-bar,bw,bar),2,2);
  }
  QPainterPath path;bool drawing=false;
  for(int i=0;i<count;++i){
   if(!money_known[i]){drawing=false;continue;}
   const QPointF pt(plot.x()+(i+0.5)*step,plot.bottom()-money[i]/money_max*plot.height());
   if(!drawing){path.moveTo(pt);drawing=true;}else path.lineTo(pt);
  }
  p->setBrush(Qt::NoBrush);p->setPen(QPen(QColor::fromRgb(pal.ink),2.6,Qt::SolidLine,Qt::RoundCap,Qt::RoundJoin));
  p->drawPath(path);
  p->setPen(Qt::NoPen);p->setBrush(QColor::fromRgb(pal.ink));
  for(int i=0;i<count;++i)if(money_known[i])p->drawEllipse(QPointF(plot.x()+(i+0.5)*step,plot.bottom()-money[i]/money_max*plot.height()),i==focus?5.0:3.2,i==focus?5.0:3.2);
  auto month_day=[&](int index){
   const auto date=dates[qBound(0,index,29)];
   if(date.size()>=10)return QStringLiteral("%1/%2").arg(date.mid(5,2).toInt()).arg(date.mid(8,2).toInt());
   if(index<=0)return QStringLiteral("30日前");
   if(index>=count-1)return QStringLiteral("今天");
   return QStringLiteral("15日前");
  };
  if(focus>=0&&focus<count){
   const int cx=plot.x()+int((focus+0.5)*step);
   p->setPen(QPen(QColor::fromRgb(pal.secondary),1.5));
   p->drawLine(cx,plot.top(),cx,plot.bottom());
   const QString token_text=token_known[focus]?token_scale(tokens[focus]):QStringLiteral("—");
   const QString money_text=money_known[focus]?money_scale(money[focus]):QStringLiteral("—");
   const QString caption=month_day(focus);
   QFont tip(QStringLiteral("WenQuanYi Micro Hei"));tip.setPixelSize(15);
   const int tw=qBound(168,qMax(QFontMetrics(tip).horizontalAdvance(caption),QFontMetrics(tip).horizontalAdvance(token_text+QStringLiteral("   ")+money_text))+28,plot.width());
   const int tx=qBound(plot.left(),cx-tw/2,qMax(plot.left(),plot.right()-tw));
   const QRect card(tx,plot.top()+8,tw,52);
   p->setPen(Qt::NoPen);p->setBrush(QColor::fromRgb(pal.card));
   p->drawRoundedRect(card,12,12);
   text(QRect(card.x()+12,card.y()+4,card.width()-24,20),caption,14,pal.secondary);
   text(QRect(card.x()+12,card.y()+24,card.width()/2-16,22),token_text,16,pal.accent);
   text(QRect(card.x()+card.width()/2,card.y()+24,card.width()/2-12,22),money_text,16,pal.ink);
  }
  const int axis=plot.bottom()+8;
  text(QRect(plot.left(),axis,140,22),month_day(0),14,pal.meta,Qt::AlignLeft|Qt::AlignVCenter);
  text(QRect(plot.center().x()-70,axis,140,22),month_day(count/2),14,pal.meta,Qt::AlignCenter);
  text(QRect(plot.right()-140,axis,140,22),month_day(count-1),14,pal.meta,Qt::AlignRight|Qt::AlignVCenter);
 }else{if(plot_out)*plot_out=QRect();if(span_out)*span_out=0;}
 if(sources.isEmpty())text(QRect(area.x(),area.bottom()-28,area.width(),24),QStringLiteral("等待已授权数据"),16,pal.secondary);
 p->restore();
}
}
