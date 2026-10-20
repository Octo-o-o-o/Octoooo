include(../anyvia-display.pro)
SOURCES -= src/app/main.cpp
for(source, SOURCES): DESIGN_SOURCES += $$PWD/../$$source
SOURCES = $$DESIGN_SOURCES $$PWD/test_design.cpp
for(header, HEADERS): DESIGN_HEADERS += $$PWD/../$$header
HEADERS = $$DESIGN_HEADERS
INCLUDEPATH = $$PWD/../src
TARGET = test-design
CONFIG += console
