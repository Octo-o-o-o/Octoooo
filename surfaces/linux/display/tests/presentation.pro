QT += core gui network websockets svg testlib
CONFIG += console c++17 testcase
INCLUDEPATH += ../src
LIBS += -lasound -lpthread
SOURCES += test_presentation.cpp \
 ../src/audio/MusicPlayer.cpp ../src/audio/HitlChime.cpp ../src/audio/PcmMix.cpp \
 ../src/media/Library.cpp ../src/session/GatewaySession.cpp ../src/session/Credentials.cpp \
 ../src/session/PairingPolicy.cpp ../src/platform/Endpoint.cpp ../src/platform/Uuid.cpp
HEADERS += ../src/audio/MusicPlayer.h ../src/session/GatewaySession.h
TARGET = test-presentation

SOURCES += ../src/sync/DisplayAmbient.cpp
