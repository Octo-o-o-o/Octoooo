cmake_minimum_required(VERSION 3.16)
project(anyvia-display LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_library(anyvia_display_core STATIC
  src/assistant/RoundState.cpp
  src/audio/HitlChime.cpp
  src/audio/PcmMix.cpp
  src/identity/Identity.cpp
  src/platform/Endpoint.cpp
  src/platform/Uuid.cpp
  src/platform/DisplayOrient.cpp
  src/platform/TouchMap.cpp
  src/session/Credentials.cpp
  src/session/PairingPolicy.cpp
  src/session/Recovery.cpp
  src/sync/StagingStore.cpp
  src/sync/UsageBoard.cpp
  src/sync/DisplayAmbient.cpp
  src/ui/DisplaySkin.cpp
  src/session/AmbientPrefs.cpp
  src/media/Library.cpp
)
target_include_directories(anyvia_display_core PUBLIC src)

add_executable(anyvia-display-tests tests/test_core.cpp)
target_link_libraries(anyvia-display-tests PRIVATE anyvia_display_core)

enable_testing()
add_test(NAME anyvia-display-core COMMAND anyvia-display-tests)
