#pragma once

#include <atomic>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace anyvia::display {

class AlsaCapture {
public:
    ~AlsaCapture();
    bool start(const char* device = "hw:0,0");
    std::vector<std::int16_t> stop();
    void cancel();
    bool running() const { return running_.load(); }
    int level() const { return level_.load(); }
    int elapsed_ms() const;

private:
    void loop(std::string device);

    std::thread thread_;
    std::mutex lock_;
    std::vector<std::int16_t> mono_;
    std::atomic<bool> running_{false};
    std::atomic<bool> opened_{false};
    std::atomic<bool> failed_{false};
    std::atomic<int> level_{0};
    std::atomic<long long> started_ms_{0};
};

}  // namespace anyvia::display
