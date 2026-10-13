#pragma once

#include <string>
#include <utility>
#include <vector>

namespace anyvia::display {

struct UsageWindow {
    std::string provider;
    std::string account;
    std::string account_label;
    std::string window;
    std::string title;
    std::string metric;
    double value = 0;
    bool has_value = false;
    bool stale = false;
    int window_minutes = -1;
};

struct UsageCard {
    std::string id;
    std::string name;
    std::string account;
    std::vector<std::pair<std::string, UsageWindow>> rows;
};

std::string usage_label(const UsageWindow& item);
std::string usage_window_name(const UsageWindow& item);
std::string usage_duration_label(const UsageWindow& item);
std::string usage_display_name(const std::string& provider);
std::string usage_account_label(const UsageWindow& item);
int usage_window_rank(const UsageWindow& item);
std::vector<int> usage_row_sizes(int count);
std::vector<UsageCard> usage_cards(const std::vector<UsageWindow>& items);
std::vector<std::vector<UsageCard>> usage_pack(const std::vector<UsageCard>& cards);

struct SaverUsage {
    std::string id;
    std::string name;
    std::string account;
    std::string window;
    UsageWindow item;
};

std::vector<SaverUsage> saver_usage_rows(const std::vector<UsageCard>& cards, int limit = 6);

}  // namespace anyvia::display
