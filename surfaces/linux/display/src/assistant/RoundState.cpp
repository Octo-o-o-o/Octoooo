#include "assistant/RoundState.h"

namespace anyvia::display {

void VoiceRound::start(std::uint64_t generation, std::string conversation_id, std::string turn_id, std::string audio_id) {
    generation_ = generation;
    conversation_id_ = std::move(conversation_id);
    turn_id_ = std::move(turn_id);
    audio_id_ = std::move(audio_id);
    phase_ = VoicePhase::Uploading;
    live_ = true;
}

bool VoiceRound::matches(std::uint64_t generation, std::string_view conversation_id, std::string_view turn_id,
    std::string_view audio_id) const {
    return live_ && generation == generation_ && conversation_id == conversation_id_ && turn_id == turn_id_
        && audio_id == audio_id_;
}

bool VoiceRound::on_event(std::string_view type, std::uint64_t generation, std::string_view conversation_id,
    std::string_view turn_id, std::string_view audio_id) {
    if (!matches(generation, conversation_id, turn_id, audio_id)) return false;
    if (type == "audio.accepted") {
        if (phase_ != VoicePhase::Uploading) return false;
        phase_ = VoicePhase::Accepted;
        return true;
    }
    if (type == "audio.result") {
        if (phase_ != VoicePhase::Accepted) return false;
        phase_ = VoicePhase::Recognized;
        return true;
    }
    if (type == "assistant.reply") {
        if (phase_ != VoicePhase::Recognized && phase_ != VoicePhase::Processing) return false;
        phase_ = VoicePhase::Processing;
        return true;
    }
    return false;
}

bool VoiceRound::accept(std::string_view type, std::uint64_t generation, std::string_view conversation_id,
    std::string_view turn_id, std::string_view audio_id) {
    return on_event(type, generation, conversation_id, turn_id, audio_id);
}

void VoiceRound::cancel() {
    live_ = false;
    phase_ = VoicePhase::Failed;
}

}  // namespace anyvia::display
