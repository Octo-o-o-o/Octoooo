QT += gui svg
CONFIG += c++17 console
CONFIG -= app_bundle
INCLUDEPATH += ../src
SOURCES += test_ambient.cpp
TARGET = test-ambient

SOURCES += ../src/ui/DisplaySkin.cpp

SOURCES += ../src/ui/AgentMark.cpp
