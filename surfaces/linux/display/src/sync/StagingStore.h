#pragma once

#include <map>
#include <string>
#include <vector>

namespace anyvia::display {

class StagingStore {
public:
    void begin_snapshot(int total_pages);
    void add_page(int index, std::string body);
    bool commit();
    std::size_t page_count() const { return committed_.size(); }

private:
    int expected_ = 0;
    std::map<int, std::string> staging_;
    std::vector<std::string> committed_;
};

}  // namespace anyvia::display
