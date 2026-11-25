QT += gui network websockets svg
CONFIG += c++17
INCLUDEPATH += src
LIBS += -lasound -lpthread
HEADERS += \
    src/audio/DoubaoResponse.h \
    src/audio/SpeechOutput.h \
    src/audio/MusicPlayer.h \
    src/media/WeatherClient.h \
    src/platform/KeyPad.h \
    src/session/GatewaySession.h \
    src/ui/DisplayFont.h \
    src/ui/StandbyMotion.h \
    src/ui/AmbientStudio.h
SOURCES += \
    src/app/main.cpp \
    src/audio/AlsaCapture.cpp \
    src/audio/HitlChime.cpp \
    src/audio/MusicPlayer.cpp \
    src/audio/PcmMix.cpp \
    src/identity/Identity.cpp \
    src/media/Library.cpp \
    src/media/WeatherClient.cpp \
    src/platform/DisplayOrient.cpp \
    src/platform/Endpoint.cpp \
    src/platform/KeyPad.cpp \
    src/platform/TouchMap.cpp \
    src/platform/Uuid.cpp \
    src/session/AmbientPrefs.cpp \
    src/session/Credentials.cpp \
    src/session/GatewaySession.cpp \
    src/session/PairingPolicy.cpp \
    src/sync/DisplayAmbient.cpp \
    src/sync/UsageBoard.cpp \
    src/ui/AgentMark.cpp \
    src/ui/DisplaySkin.cpp \
    src/ui/StandbyMotion.cpp
TARGET = anyvia-display

# make install also carries the optional backgrounds and selector previews.
target.path = /usr/local/bin
motionAssets.files = $$PWD/assets/motion/*
motionAssets.path = /var/lib/anyvia-display/motion
motionAssets.CONFIG += nostrip
INSTALLS += target motionAssets
