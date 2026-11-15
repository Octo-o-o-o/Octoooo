#include "sync/UsageBoard.h"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <map>
#include <set>
#include <sstream>

namespace anyvia::display {
namespace {

std::string lower(std::string text) {
    for (char& ch : text) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    return text;
}

std::string trim(std::string text) {
    const auto begin = text.find_first_not_of(" \t");
    if (begin == std::string::npos) return {};
    const auto end = text.find_last_not_of(" \t");
    return text.substr(begin, end - begin + 1);
}

bool contains(const std::string& hay, const char* needle) { return hay.find(needle) != std::string::npos; }

std::string title_case(const std::string& part) {
    if (part.empty()) return part;
    std::string out = part;
    out[0] = static_cast<char>(std::toupper(static_cast<unsigned char>(out[0])));
    return out;
}

std::string minutes_label(const UsageWindow& item) {
    if (item.window_minutes < 0) return "窗口未知";
    const int minutes = item.window_minutes;
    if (minutes <= 0) return "窗口未知";
    if (minutes == 1440) return "今日";
    if (minutes % 1440 == 0) return std::to_string(minutes / 1440) + " 天";
    if (minutes < 1440 && minutes % 60 == 0) return std::to_string(minutes / 60) + " 小时";
    return std::to_string(minutes) + " 分钟";
}

std::string humanize_extra(const std::string& window) {
    std::string id = window.size() > 6 && window.compare(0, 6, "extra:") == 0 ? window.substr(6) : window;
    if (lower(id) == "mcp") return "MCP";
    if (id == "antigravity-3p-5h") return "Claude/GPT · 5 小时";
    if (id == "antigravity-3p-weekly") return "Claude/GPT · 7 天";
    const char* prefixes[] = {"antigravity-", "cursor-", "codex-", "claude-", "kimi-", "devin-", "grok-"};
    for (const char* prefix : prefixes) {
        const std::size_t n = std::char_traits<char>::length(prefix);
        if (id.compare(0, n, prefix) == 0) {
            id = id.substr(n);
            break;
        }
    }
    std::string out;
    std::string part;
    for (char ch : id) {
        if (ch == '-') {
            if (!part.empty()) {
                if (!out.empty()) out += ' ';
                out += title_case(part);
                part.clear();
            }
        } else {
            part += ch;
        }
    }
    if (!part.empty()) {
        if (!out.empty()) out += ' ';
        out += title_case(part);
    }
    return out.empty() ? (id.empty() ? "窗口未知" : id) : out;
}

std::string token_label(double value) {
    const long long n = static_cast<long long>(std::llround(value));
    if (n >= 10000) {
        const double wan = static_cast<double>(n) / 10000.0;
        std::ostringstream oss;
        if (wan >= 100) oss << static_cast<long long>(std::llround(wan));
        else {
            oss.setf(std::ios::fixed);
            oss.precision(1);
            oss << wan;
        }
        std::string text = oss.str();
        if (text.size() >= 2 && text.compare(text.size() - 2, 2, ".0") == 0) text.resize(text.size() - 2);
        return text + " 万 token";
    }
    return std::to_string(n) + " token";
}

bool is_scoped_extra(const UsageWindow& item) {
    if (item.window.compare(0, 6, "extra:") != 0) return false;
    const auto hay = lower(item.window + " " + item.title);
    return contains(hay, "fable") || contains(hay, "scoped") || contains(hay, "spark") || contains(hay, "reserve") ||
           contains(hay, "bot");
}

enum class CursorLane { None, Own, ThirdParty };

CursorLane cursor_lane(const UsageWindow& item) {
    if (lower(item.provider) != "cursor") return CursorLane::None;
    const auto hay = lower(item.window + " " + item.title);
    const char* marks[] = {"grok", "claude", "gemini", "gpt", "openai", "sonnet", "haiku", "opus",
                           "kimi", "qwen",  "deepseek", "llama", "mistral", "fable", "devin"};
    if (item.window.compare(0, 6, "extra:") == 0) return CursorLane::ThirdParty;
    for (const char* mark : marks) {
        if (contains(hay, mark)) return CursorLane::ThirdParty;
    }
    return CursorLane::Own;
}

std::vector<std::pair<std::string, UsageWindow>> featured(const std::string& provider,
                                                          const std::vector<UsageWindow>& windows) {
    std::vector<std::pair<std::string, UsageWindow>> out;
    if (windows.empty()) return out;
    if (lower(provider) == "cursor") {
        std::vector<UsageWindow> own;
        for (const auto& item : windows) {
            if (cursor_lane(item) != CursorLane::ThirdParty) own.push_back(item);
        }
        const UsageWindow* pick = nullptr;
        for (const auto& item : own) {
            if (item.window == "primary") pick = &item;
        }
        if (pick == nullptr) {
            for (const auto& item : own) {
                if (pick == nullptr || (item.has_value && (!pick->has_value || item.value > pick->value))) pick = &item;
            }
        }
        if (pick != nullptr) out.push_back({"自有", *pick});
        return out;
    }
    std::vector<UsageWindow> filtered;
    for (const auto& item : windows) {
        if (!is_scoped_extra(item)) filtered.push_back(item);
    }
    std::sort(filtered.begin(), filtered.end(), [](const UsageWindow& a, const UsageWindow& b) {
        const int ra = usage_window_rank(a);
        const int rb = usage_window_rank(b);
        if (ra != rb) return ra < rb;
        const double va = a.has_value ? a.value : -1;
        const double vb = b.has_value ? b.value : -1;
        return va > vb;
    });
    if (filtered.size() > 3) filtered.resize(3);
    std::sort(filtered.begin(), filtered.end(), [](const UsageWindow& a, const UsageWindow& b) {
        const int ma = a.window_minutes < 0 ? 2147483647 : a.window_minutes;
        const int mb = b.window_minutes < 0 ? 2147483647 : b.window_minutes;
        return ma < mb;
    });
    for (const auto& item : filtered) out.push_back({usage_window_name(item), item});
    return out;
}

std::string board_id(const std::string& provider) {
    const auto key = lower(provider);
    if (key == "glm" || key == "zai") return "zai";
    return key;
}

int card_rank(const std::string& id) {
    static const char* priority[] = {"claude", "codex", "antigravity", "cursor", "grok",      "kimi",
                                     "glm",    "zai",   "devin",       "grok-bot", "dsh",     "opencode",
                                     "codebuddy", "qwen", "qoder", "workbuddy"};
    std::string key = lower(id);
    const auto cut = key.find(':');
    if (cut != std::string::npos) key = key.substr(0, cut);
    for (std::size_t i = 0; i < sizeof(priority) / sizeof(priority[0]); ++i) {
        if (key == priority[i]) return static_cast<int>(i);
    }
    return 100;
}

int card_sub_rank(const std::string& id) {
    if (id.find(':') == std::string::npos) return 0;
    if (id.size() >= 3 && id.compare(id.size() - 3, 3, ":3p") == 0) return 1;
    if (id.size() >= 6 && id.compare(id.size() - 6, 6, ":money") == 0) return 2;
    if (id.size() >= 7 && id.compare(id.size() - 7, 7, ":tokens") == 0) return 3;
    return 1;
}

const std::set<std::string> kSubscription{"antigravity", "kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin"};

bool seven_day(const UsageWindow& item) {
    if (item.window == "token:7d") return true;
    if (item.window_minutes == 10080) return true;
    const auto name = usage_window_name(item);
    return name == "7 天" || (name.size() >= 5 && name.compare(name.size() - 5, 5, " · 7 天") == 0);
}

bool short_window(const UsageWindow& item) { return item.window_minutes > 0 && item.window_minutes < 10080; }

bool hex64(const std::string& value) {
    if (value.size() != 64) return false;
    for (unsigned char ch : value) {
        if (!std::isxdigit(ch)) return false;
    }
    return true;
}

bool opaque_account_text(const std::string& value) {
    const auto at = value.find('@');
    const auto local = at == std::string::npos ? value : value.substr(0, at);
    const auto domain = at == std::string::npos ? std::string() : lower(value.substr(at + 1));
    if (domain == "privaterelay.appleid.com" || domain.rfind("privaterelay.appleid.com", 0) == 0) return true;
    if (hex64(local)) return true;
    if (local.rfind("user_", 0) == 0 && local.size() >= 13) return true;
    if (local.size() < 8 || !std::isdigit(static_cast<unsigned char>(local[0]))) return false;
    for (unsigned char ch : local) {
        if (!std::isalnum(ch)) return false;
    }
    return true;
}

}  // namespace

std::string usage_label(const UsageWindow& item) {
    if (!item.has_value || !std::isfinite(item.value) || item.value < 0) return "未知";
    if (item.window.rfind("money:", 0) == 0) {
        const bool usd = item.window.size() >= 4 && item.window.compare(item.window.size() - 4, 4, ":usd") == 0;
        std::ostringstream oss;
        oss.setf(std::ios::fixed);
        oss.precision(2);
        oss << (usd ? "$" : "¥") << item.value;
        return oss.str();
    }
    if (item.metric == "token_count") return token_label(item.value);
    std::ostringstream oss;
    if (item.value == static_cast<int>(item.value)) oss << static_cast<int>(item.value);
    else {
        oss.setf(std::ios::fixed);
        oss.precision(1);
        oss << item.value;
    }
    return "已用 " + oss.str() + "%";
}

std::string usage_window_name(const UsageWindow& item) {
    if (item.window == "token:24h") return "24 小时";
    if (item.window == "token:7d") return "7 天";
    const auto titled = trim(item.title);
    if (!titled.empty()) return titled;
    if (item.window.rfind("money:balance", 0) == 0) return "余额";
    if (item.window.rfind("money:today", 0) == 0) return "今日";
    const auto duration = minutes_label(item);
    if (lower(item.provider) == "antigravity") {
        if (item.window.compare(0, 6, "extra:") == 0) {
            return duration == "窗口未知" ? humanize_extra(item.window) : std::string("Claude/GPT · ") + duration;
        }
        if (item.window == "primary" || item.window == "secondary") {
            return duration == "窗口未知" ? std::string("Gemini") : std::string("Gemini · ") + duration;
        }
    }
    if (lower(item.provider) == "cursor") {
        if (item.window.compare(0, 6, "extra:") == 0) return humanize_extra(item.window);
        const char* slot = item.window == "primary"     ? "主要"
                           : item.window == "secondary" ? "第二"
                           : item.window == "tertiary"  ? "第三"
                                                        : nullptr;
        if (slot != nullptr) return duration == "窗口未知" ? slot : std::string(slot) + " · " + duration;
        return duration;
    }
    if (item.window.compare(0, 6, "extra:") == 0) return humanize_extra(item.window);
    return duration == "窗口未知" ? "额度" : duration;
}

std::string usage_duration_label(const UsageWindow& item) {
    const auto duration = minutes_label(item);
    return duration == "窗口未知" ? "额度" : duration;
}

std::string usage_display_name(const std::string& provider) {
    const auto key = lower(provider);
    if (key == "antigravity") return "Antigravity";
    if (key == "grok") return "Grok Build";
    if (key == "glm" || key == "zai") return "GLM";
    if (key == "dsh") return "DeepSeek Harness";
    if (key == "codebuddy") return "CodeBuddy";
    if (key == "workbuddy") return "WorkBuddy";
    if (key == "opencode") return "OpenCode";
    if (key == "qwen") return "Qwen";
    if (key == "qoder") return "Qoder";
    if (provider.empty()) return provider;
    return title_case(provider);
}

std::string usage_account_label(const UsageWindow& item) {
    auto raw = trim(item.account);
    auto labeled = trim(item.account_label);
    if (!labeled.empty() && !opaque_account_text(labeled)) return labeled;
    if (raw.empty() || lower(raw) == "default" || opaque_account_text(raw)) return {};
    const auto at = raw.find('@');
    const auto cut = at == std::string::npos ? raw : raw.substr(0, at);
    if (opaque_account_text(cut) || lower(cut) == lower(item.provider) || lower(cut) == lower(usage_display_name(item.provider))) return {};
    return cut;
}

int usage_window_rank(const UsageWindow& item) {
    if (item.window == "token:24h" || item.window == "primary") return 0;
    if (item.window == "token:7d" || item.window == "secondary") return 1;
    if (item.window == "tertiary") return 2;
    if (item.window.compare(0, 6, "extra:") == 0) return 10;
    return 5;
}

std::vector<int> usage_row_sizes(int count) {
    std::vector<int> packed;
    if (count <= 0) return packed;
    int sizes[3] = {0, 0, 0};
    int left = count;
    for (int index = 0; index < 3; ++index) {
        const int take = std::min(2, left);
        sizes[index] = take;
        left -= take;
    }
    const int grow[] = {2, 1, 0};
    for (int row : grow) {
        while (left > 0 && sizes[row] >= 1 && sizes[row] <= 3) {
            sizes[row] += 1;
            left -= 1;
        }
    }
    for (int size : sizes) {
        if (size > 0) packed.push_back(size);
    }
    while (left > 0) {
        const int take = std::min(4, left);
        packed.push_back(take);
        left -= take;
    }
    return packed;
}

std::vector<UsageCard> usage_cards(const std::vector<UsageWindow>& items) {
    std::map<std::string, std::map<std::string, std::vector<UsageWindow>>> grouped;
    for (const auto& item : items) {
        const auto provider = item.provider.empty() ? std::string("订阅") : item.provider;
        grouped[board_id(provider)][item.account].push_back(item);
    }
    std::vector<UsageCard> out;
    for (auto& provider_pair : grouped) {
        const auto& provider = provider_pair.first;
        for (auto& account_pair : provider_pair.second) {
            auto& account_windows = account_pair.second;
            if (account_windows.empty()) continue;
            const auto account = usage_account_label(account_windows.front());
            std::vector<UsageWindow> percents;
            std::vector<UsageWindow> tokens;
            for (const auto& item : account_windows) {
                if (item.metric == "token_count") {
                    if (kSubscription.find(provider) == kSubscription.end()) tokens.push_back(item);
                } else {
                    percents.push_back(item);
                }
            }
            const auto percent_account = percents.empty() ? account : usage_account_label(percents.front());
            if (provider == "antigravity") {
                std::vector<UsageWindow> gemini;
                std::vector<UsageWindow> third_party;
                for (const auto& item : percents) {
                    if (item.window.compare(0, 6, "extra:") == 0) third_party.push_back(item);
                    else gemini.push_back(item);
                }
                auto by_minutes = [](const UsageWindow& a, const UsageWindow& b) {
                    const int ma = a.window_minutes <= 0 ? 2147483647 : a.window_minutes;
                    const int mb = b.window_minutes <= 0 ? 2147483647 : b.window_minutes;
                    return ma < mb;
                };
                std::sort(gemini.begin(), gemini.end(), by_minutes);
                std::sort(third_party.begin(), third_party.end(), by_minutes);
                if (!gemini.empty()) {
                    std::vector<std::pair<std::string, UsageWindow>> rows;
                    for (const auto& item : gemini) rows.push_back({usage_duration_label(item), item});
                    const auto title = third_party.empty() ? usage_display_name("antigravity") : std::string("Antigravity · Gemini");
                    out.push_back({"antigravity", title, percent_account, rows});
                }
                if (!third_party.empty()) {
                    std::vector<std::pair<std::string, UsageWindow>> rows;
                    for (const auto& item : third_party) rows.push_back({usage_duration_label(item), item});
                    out.push_back({"antigravity:3p", "Antigravity · Claude/GPT", percent_account, rows});
                }
            } else if (provider == "cursor") {
                const auto featured_rows = featured(provider, percents);
                if (!featured_rows.empty()) {
                    out.push_back({"cursor", usage_display_name("cursor"), percent_account, featured_rows});
                }
                std::map<std::string, std::vector<UsageWindow>> extras;
                for (const auto& item : percents) {
                    if (cursor_lane(item) == CursorLane::ThirdParty) extras[item.window].push_back(item);
                }
                for (auto& extra : extras) {
                    if (extra.second.empty()) continue;
                    const auto name = usage_window_name(extra.second.front());
                    const auto id = lower(name) == "grok bot" ? "grok-bot" : "cursor:" + extra.first;
                    std::vector<std::pair<std::string, UsageWindow>> rows;
                    for (std::size_t i = 0; i < extra.second.size() && i < 2; ++i) {
                        rows.push_back({usage_duration_label(extra.second[i]), extra.second[i]});
                    }
                    out.push_back({id, name, percent_account, rows});
                }
            } else {
                const auto featured_rows = featured(provider, percents);
                if (!featured_rows.empty()) {
                    out.push_back({provider, usage_display_name(provider), percent_account, featured_rows});
                }
            }
            if (!tokens.empty()) {
                std::sort(tokens.begin(), tokens.end(), [](const UsageWindow& a, const UsageWindow& b) {
                    const int ra = usage_window_rank(a);
                    const int rb = usage_window_rank(b);
                    if (ra != rb) return ra < rb;
                    const int ma = a.window_minutes < 0 ? 2147483647 : a.window_minutes;
                    const int mb = b.window_minutes < 0 ? 2147483647 : b.window_minutes;
                    return ma < mb;
                });
                std::vector<std::pair<std::string, UsageWindow>> rows;
                for (const auto& item : tokens) rows.push_back({usage_window_name(item), item});
                const auto inner = usage_account_label(tokens.front());
                std::string token_account = inner;
                if (!percents.empty()) token_account = inner.empty() || inner == "本机 token" ? "本机 token" : "本机 token · " + inner;
                out.push_back({provider + ":tokens", usage_display_name(provider), token_account, rows});
            }
        }
    }
    std::sort(out.begin(), out.end(), [](const UsageCard& a, const UsageCard& b) {
        const int ra = card_rank(a.id);
        const int rb = card_rank(b.id);
        if (ra != rb) return ra < rb;
        if (lower(a.account) != lower(b.account)) return lower(a.account) < lower(b.account);
        const int sa = card_sub_rank(a.id);
        const int sb = card_sub_rank(b.id);
        if (sa != sb) return sa < sb;
        return lower(a.name) < lower(b.name);
    });
    return out;
}

std::vector<std::vector<UsageCard>> usage_pack(const std::vector<UsageCard>& cards) {
    const auto sizes = usage_row_sizes(static_cast<int>(cards.size()));
    std::vector<std::vector<UsageCard>> rows;
    int offset = 0;
    for (int size : sizes) {
        rows.emplace_back(cards.begin() + offset, cards.begin() + offset + size);
        offset += size;
    }
    return rows;
}

std::vector<SaverUsage> saver_usage_rows(const std::vector<UsageCard>& cards, int limit) {
    std::vector<SaverUsage> out;
    for (const auto& card : cards) {
        const std::pair<std::string, UsageWindow>* pick = nullptr;
        for (const auto& row : card.rows) {
            if (seven_day(row.second)) {
                pick = &row;
                break;
            }
        }
        if (pick == nullptr) {
            for (const auto& row : card.rows) {
                if (!short_window(row.second)) {
                    pick = &row;
                    break;
                }
            }
        }
        if (pick == nullptr) continue;
        out.push_back({card.id, card.name, card.account, pick->first, pick->second});
        if (static_cast<int>(out.size()) >= limit) break;
    }
    return out;
}

}  // namespace anyvia::display
