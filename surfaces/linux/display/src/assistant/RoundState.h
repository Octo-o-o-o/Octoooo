#pragma once

#include <cstdint>
#include <string>
#include <string_view>

namespace anyvia::display {

enum class VoicePhase {
    Idle,
    Uploading,
    Accepted,
    Recognized,
    Processing,
    Confirm,
    Done,
    Failed,
};

class VoiceRound {
public:
    void start(std::uint64_t generation, std::string conversation_id, std::string turn_id, std::string audio_id);
    bool on_event(std::string_view type, std::uint64_t generation, std::string_view conversation_id,
        std::string_view turn_id, std::string_view audio_id);
    bool accept(std::string_view type, std::uint64_t generation, std::string_view conversation_id,
        std::string_view turn_id, std::string_view audio_id);
    void cancel();
    VoicePhase phase() const { return phase_; }

private:
    bool matches(std::uint64_t generation, std::string_view conversation_id, std::string_view turn_id,
        std::string_view audio_id) const;

    std::uint64_t generation_ = 0;
    std::string conversation_id_;
    std::string turn_id_;
    std::string audio_id_;
    VoicePhase phase_ = VoicePhase::Idle;
    bool live_ = false;
};

}  // namespace anyvia::display
