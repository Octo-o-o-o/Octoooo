#include "sync/StagingStore.h"

namespace anyvia::display {

void StagingStore::begin_snapshot(int total_pages) {
    expected_ = total_pages;
    staging_.clear();
}

void StagingStore::add_page(int index, std::string body) {
    if (index < 0 || expected_ <= 0 || index >= expected_) return;
    staging_[index] = std::move(body);
}

bool StagingStore::commit() {
    if (expected_ <= 0 || static_cast<int>(staging_.size()) != expected_) return false;
    for (int i = 0; i < expected_; ++i) {
        if (staging_.find(i) == staging_.end()) return false;
    }
    committed_.clear();
    committed_.reserve(static_cast<std::size_t>(expected_));
    for (int i = 0; i < expected_; ++i) committed_.push_back(staging_[i]);
    staging_.clear();
    expected_ = 0;
    return true;
}

}  // namespace anyvia::display
