#include "audio/AlsaCapture.h"

#include "audio/PcmMix.h"

#include <alsa/asoundlib.h>

#include <chrono>
#include <cstdlib>
#include <fstream>
#include <thread>

namespace anyvia::display {
namespace {

long long now_ms() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now().time_since_epoch())
        .count();
}

}  // namespace

AlsaCapture::~AlsaCapture() { cancel(); }

bool AlsaCapture::start(const char* device) {
    bool expected = false;
    if (!running_.compare_exchange_strong(expected, true)) return false;
    {
        std::lock_guard<std::mutex> guard(lock_);
        mono_.clear();
    }
    level_.store(0);
    opened_.store(false);
    failed_.store(false);
    started_ms_.store(now_ms());
    thread_ = std::thread(&AlsaCapture::loop, this, std::string(device ? device : "hw:0,0"));
    for (int i = 0; i < 25 && !opened_.load() && !failed_.load(); ++i) {
        std::this_thread::sleep_for(std::chrono::milliseconds(20));
    }
    if (!opened_.load()) {
        running_.store(false);
        if (thread_.joinable()) thread_.join();
        started_ms_.store(0);
        return false;
    }
    return true;
}

std::vector<std::int16_t> AlsaCapture::stop() {
    running_.store(false);
    if (thread_.joinable()) thread_.join();
    started_ms_.store(0);
    level_.store(0);
    std::lock_guard<std::mutex> guard(lock_);
    auto sent = drop_settle(mono_);
    mono_.clear();
    return sent;
}

void AlsaCapture::cancel() {
    stop();
}

int AlsaCapture::elapsed_ms() const {
    const auto started = started_ms_.load();
    if (started == 0) return 0;
    const auto elapsed = static_cast<int>(now_ms() - started);
    return elapsed > kMaxVoiceMs ? kMaxVoiceMs : elapsed;
}

void AlsaCapture::loop(std::string device) {
    const char* feed = std::getenv("ANYVIA_MIC_FILE");
    if (feed != nullptr && feed[0] != '\0') {
        std::ifstream in(feed, std::ios::binary);
        if (!in) {
            failed_.store(true);
            running_.store(false);
            return;
        }
        opened_.store(true);
        const std::size_t frames = 1024;
        std::vector<std::int16_t> raw(frames);
        const std::size_t limit = static_cast<std::size_t>(kSampleRate) * static_cast<std::size_t>(kMaxVoiceMs) / 1000;
        const auto period = std::chrono::nanoseconds(
            static_cast<long long>(frames) * 1000000000LL / kSampleRate);
        while (running_.load()) {
            const auto tick = std::chrono::steady_clock::now();
            in.read(reinterpret_cast<char*>(raw.data()), static_cast<std::streamsize>(frames * 2));
            const auto got = static_cast<std::size_t>(in.gcount()) / 2;
            if (got < frames) {
                if (in.eof()) in.clear();
                std::fill(raw.begin() + static_cast<std::ptrdiff_t>(got), raw.end(), 0);
            }
            if (elapsed_ms() >= kSettleMs) {
                level_.store(smooth_level(level_.load(), voice_meter(raw.data(), frames)));
            }
            {
                std::lock_guard<std::mutex> guard(lock_);
                if (mono_.size() < limit) {
                    const auto room = limit - mono_.size();
                    const auto take = frames < room ? frames : room;
                    mono_.insert(mono_.end(), raw.begin(), raw.begin() + static_cast<std::ptrdiff_t>(take));
                }
            }
            if (elapsed_ms() >= kMaxVoiceMs) break;
            const auto spent = std::chrono::steady_clock::now() - tick;
            if (spent < period) std::this_thread::sleep_for(period - spent);
        }
        running_.store(false);
        return;
    }
    snd_pcm_t* pcm = nullptr;
    if (snd_pcm_open(&pcm, device.c_str(), SND_PCM_STREAM_CAPTURE, 0) < 0) {
        failed_.store(true);
        running_.store(false);
        return;
    }
    snd_pcm_hw_params_t* params = nullptr;
    snd_pcm_hw_params_alloca(&params);
    snd_pcm_hw_params_any(pcm, params);
    snd_pcm_hw_params_set_access(pcm, params, SND_PCM_ACCESS_RW_INTERLEAVED);
    snd_pcm_hw_params_set_format(pcm, params, SND_PCM_FORMAT_S16_LE);
    unsigned int rate = static_cast<unsigned int>(kSampleRate);
    snd_pcm_hw_params_set_rate_near(pcm, params, &rate, nullptr);
    snd_pcm_hw_params_set_channels(pcm, params, static_cast<unsigned int>(kCaptureChannels));
    if (snd_pcm_hw_params(pcm, params) < 0) {
        snd_pcm_close(pcm);
        failed_.store(true);
        running_.store(false);
        return;
    }
    opened_.store(true);
    const std::size_t frames = 1024;
    std::vector<std::int16_t> raw(frames * static_cast<std::size_t>(kCaptureChannels));
    const std::size_t limit = static_cast<std::size_t>(kSampleRate) * static_cast<std::size_t>(kMaxVoiceMs) / 1000;
    while (running_.load()) {
        const snd_pcm_sframes_t got = snd_pcm_readi(pcm, raw.data(), frames);
        if (got == -EAGAIN) continue;
        if (got < 0) {
            if (snd_pcm_recover(pcm, static_cast<int>(got), 1) < 0) break;
            continue;
        }
        const auto mixed = downmix_s16le(raw.data(), static_cast<std::size_t>(got), kCaptureChannels, kLiveChannels);
        if (elapsed_ms() >= kSettleMs) {
            level_.store(smooth_level(level_.load(), voice_meter(mixed.data(), mixed.size())));
        }
        {
            std::lock_guard<std::mutex> guard(lock_);
            if (mono_.size() < limit) {
                const auto room = limit - mono_.size();
                mono_.insert(mono_.end(), mixed.begin(), mixed.begin() + static_cast<std::ptrdiff_t>(
                    mixed.size() < room ? mixed.size() : room));
            }
        }
        if (elapsed_ms() >= kMaxVoiceMs) break;
    }
    snd_pcm_close(pcm);
    running_.store(false);
}

}  // namespace anyvia::display
