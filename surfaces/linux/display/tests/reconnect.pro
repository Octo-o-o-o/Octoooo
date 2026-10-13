QT += core network websockets testlib
QT -= gui
CONFIG += console c++17 testcase
INCLUDEPATH += ../src
HEADERS += ../src/session/GatewaySession.h
SOURCES += test_reconnect.cpp \
    ../src/session/GatewaySession.cpp \
    ../src/session/Credentials.cpp \
    ../src/session/PairingPolicy.cpp \
    ../src/platform/Endpoint.cpp \
    ../src/platform/Uuid.cpp \
    ../src/audio/PcmMix.cpp
TARGET = test-reconnect
