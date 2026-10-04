include(../anyvia-display.pro)
SOURCES -= src/app/main.cpp
for(source, SOURCES): MOTION_SOURCES += $$PWD/../$$source
SOURCES = $$MOTION_SOURCES $$PWD/test_motion.cpp
for(header, HEADERS): MOTION_HEADERS += $$PWD/../$$header
HEADERS = $$MOTION_HEADERS
INCLUDEPATH = $$PWD/../src
TARGET = test-motion
CONFIG += console
