QT += gui svg
CONFIG += c++17
INCLUDEPATH += ../src
TARGET = gen_motion_previews
SOURCES += \
    gen_motion_previews.cpp \
    ../src/ui/AgentMark.cpp \
    ../src/ui/DisplaySkin.cpp \
    ../src/ui/StandbyMotion.cpp
