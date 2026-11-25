#include "assistant/RoundState.h"
#include "audio/PcmMix.h"
#include "identity/Identity.h"
#include "platform/Uuid.h"
#include "platform/VolumeKeyGesture.h"
#include "platform/AdjustmentKeyMode.h"
#include "platform/DisplayOrient.h"
#include "platform/Endpoint.h"
#include "platform/TouchMap.h"
#include "session/Credentials.h"
#include "session/PairingPolicy.h"
#include "session/Recovery.h"
#include "media/Library.h"
#include "audio/HitlChime.h"
#include "session/AmbientPrefs.h"
#include "sync/DisplayAmbient.h"
#include "sync/StagingStore.h"
#include "sync/UsageBoard.h"
#include "ui/DisplaySkin.h"
#include "ui/StandbyMotion.h"
#include "audio/SpeechMode.h"

#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <sys/stat.h>
#include <vector>

namespace {

int failures = 0;

void expect(bool ok, const char* name) {
    if (ok) {
        std::cout << "ok  " << name << "\n";
        return;
    }
    std::cerr << "FAIL " << name << "\n";
    failures += 1;
}

void test_endpoint() {
    using anyvia::display::parse_endpoint;
    using anyvia::display::EndpointError;
    EndpointError err = EndpointError::empty;
    expect(!parse_endpoint("http://127.0.0.1:8788", &err), "http loopback rejected");
    expect(err == EndpointError::not_rfc1918, "loopback error is not_rfc1918");
    expect(!parse_endpoint("http://localhost:8788", &err), "localhost rejected");
    expect(!parse_endpoint("http://169.254.1.1:8788", &err), "link-local rejected");
    expect(!parse_endpoint("ftp://192.168.1.8:8788", &err), "ftp rejected");
    expect(err == EndpointError::bad_scheme, "ftp error is bad_scheme");
    const auto lan = parse_endpoint("http://192.168.31.132:18787");
    expect(lan.has_value() && lan->scheme == "http" && lan->host == "192.168.31.132" && lan->port == 18787, "rfc1918 http accepted");
    expect(lan && lan->ws_url() == "ws://192.168.31.132:18787/ws", "ws url");
    expect(parse_endpoint("https://gw.example:9443").has_value(), "https hostname accepted");
    expect(!parse_endpoint("http://192.168.31.132:18787/extra", &err), "non-root path rejected");
}

void test_touch_map() {
    using anyvia::display::TouchMap;
    TouchMap map;
    map.abs_x_max = 799;
    map.abs_y_max = 1279;
    map.fb_width = 800;
    map.fb_height = 1280;
    const auto origin = map.map(0, 0);
    expect(origin.x == 0 && origin.y == 0, "identity origin");
    const auto far = map.map(799, 1279);
    expect(far.x == 799 && far.y == 1279, "identity far corner");
    map.invert_x = true;
    map.invert_y = true;
    const auto flipped = map.map(0, 0);
    expect(flipped.x == 799 && flipped.y == 1279, "180 maps origin to far corner");
    map.invert_x = false;
    map.invert_y = false;
    map.swap_xy = true;
    map.abs_y_max = 799;
    map.fb_height = 800;
    const auto swapped = map.map(100, 400);
    expect(swapped.x == 400 && swapped.y == 100, "swap uses the other raw axis");
}

void test_display_orient() {
    using anyvia::display::DisplayOrient;
    using anyvia::display::ScreenTurn;
    DisplayOrient o;
    o.fb_width = 800;
    o.fb_height = 1280;
    o.turn = ScreenTurn::cw90;
    expect(o.logical_width() == 1280 && o.logical_height() == 800, "cw90 logical size is landscape");
    const auto origin = o.fb_from_logical(0, 0);
    expect(origin.x == 799 && origin.y == 0, "cw90 origin to right-top of fb");
    const auto back = o.logical_from_fb(origin.x, origin.y);
    expect(back.x == 0 && back.y == 0, "cw90 roundtrip origin");
    const auto far = o.fb_from_logical(1279, 799);
    expect(far.x == 0 && far.y == 1279, "cw90 far corner");
    o.turn = ScreenTurn::cw270;
    expect(o.logical_width() == 1280 && o.logical_height() == 800, "cw270 logical size is landscape");
    const auto left = o.fb_from_logical(0, 0);
    expect(left.x == 0 && left.y == 1279, "cw270 origin to left-bottom of fb");
    const auto back270 = o.logical_from_fb(left.x, left.y);
    expect(back270.x == 0 && back270.y == 0, "cw270 roundtrip origin");
    const auto desk_left_bottom = o.logical_from_pointer(0, 1279);
    expect(desk_left_bottom.x == 0 && desk_left_bottom.y == 799, "pointer left-bottom is logical left-bottom");
    const auto desk_right_bottom = o.logical_from_pointer(799, 1279);
    expect(desk_right_bottom.x == 1279 && desk_right_bottom.y == 799, "pointer right-bottom is logical right-bottom");
}

void test_identity() {
    using anyvia::display::load_or_create_identity;
    using anyvia::display::is_display_id;
    const auto dir = std::filesystem::temp_directory_path() / ("anyvia-id-" + std::to_string(std::rand()));
    std::filesystem::create_directories(dir);
    const auto file = dir / "identity.json";
    const auto first = load_or_create_identity(file);
    const auto second = load_or_create_identity(file);
    expect(is_display_id(first.device_id), "id uses display- prefix");
    expect(first.device_id == second.device_id, "id persists across load");
    expect(first.label == "Anyvia 智慧屏 Linux", "linux label");
    expect(first.form_factor == "ambient" && first.mobility == "fixed" && first.auth_class == "weak", "weak ambient profile");
    std::filesystem::remove_all(dir);
}

void test_uuid() {
    const auto a = anyvia::display::make_uuid();
    const auto b = anyvia::display::make_uuid();
    expect(a.size() == 36 && a != b, "uuid v4 distinct");
}

void test_pcm_mix() {
    using anyvia::display::downmix_s16le;
    using anyvia::display::drop_settle;
    using anyvia::display::pcm_silent;
    const std::int16_t frame[] = {1000, 3000, 0, 0, -1000, -3000, 9, 9};
    const auto mono = downmix_s16le(frame, 2, 4, 2);
    expect(mono.size() == 2 && mono[0] == 2000 && mono[1] == -2000, "4ch live pair averages");
    std::vector<std::int16_t> quiet(16000, 10);
    expect(pcm_silent(quiet.data(), quiet.size()), "idle-level pcm is silent");
    std::vector<std::int16_t> loud(16000, 4000);
    expect(!pcm_silent(loud.data(), loud.size()), "speech-level pcm is not silent");
    const auto trimmed = drop_settle(loud, 16000, 250);
    expect(trimmed.size() == 16000 - 4000, "250ms settle dropped from send buffer");
    expect(anyvia::display::voice_meter(nullptr, 0) == 0, "empty meter is 0");
    std::vector<std::int16_t> zeros(32, 0);
    expect(anyvia::display::voice_meter(zeros.data(), zeros.size()) == 0, "zero pcm meter is 0");
    std::vector<std::int16_t> speech(32, 0x4000);
    expect(anyvia::display::voice_meter(speech.data(), speech.size()) > 40, "speech-level meter above 40");
    expect(anyvia::display::smooth_level(20, 80) == 65, "android VoiceMeter.smooth(20,80)");
}

void test_credentials() {
    using anyvia::display::save_credentials;
    using anyvia::display::load_credentials;
    using anyvia::display::clear_credentials;
    const auto dir = std::filesystem::temp_directory_path() / ("anyvia-creds-" + std::to_string(std::rand()));
    const auto file = dir / "credentials.json";
    expect(!load_credentials(file).has_value(), "missing credentials is empty");
    save_credentials(file, {"http://192.168.31.132:8788", "display-11111111-1111-4111-8111-111111111111", "tok"});
    const auto loaded = load_credentials(file);
    expect(loaded && loaded->endpoint == "http://192.168.31.132:8788" && loaded->token == "tok", "credentials roundtrip");
    struct stat st {};
    expect(::stat(file.c_str(), &st) == 0 && (st.st_mode & 0777) == 0600, "credentials 0600");
    clear_credentials(file);
    expect(!load_credentials(file).has_value(), "cleared credentials gone");
    std::filesystem::remove_all(dir);
}

void test_pairing() {
    using anyvia::display::inspect_scopes;
    const auto ok = inspect_scopes({"activity:view", "activity:read", "quota:view"});
    expect(ok.daily_ok && !ok.has_reply, "weak display scopes ok");
    const auto wide = inspect_scopes({"activity:view", "activity:read", "reply:create", "quota:view"});
    expect(!wide.daily_ok && wide.has_reply, "reply blocks daily use");
}

void test_recovery() {
    using anyvia::display::Failure;
    using anyvia::display::decide_recovery;
    expect(decide_recovery(Failure::RateLimited).keep_credentials && !decide_recovery(Failure::RateLimited).re_pair, "429 keeps binding");
    expect(decide_recovery(Failure::Paused).keep_credentials && decide_recovery(Failure::Paused).clear_projection, "423 keeps binding clears content");
    expect(!decide_recovery(Failure::Revoked).keep_credentials && decide_recovery(Failure::Revoked).re_pair, "revoke clears binding");
    expect(decide_recovery(Failure::Resync).keep_credentials && decide_recovery(Failure::Resync).drop_cursor, "409 keeps binding drops cursor");
}

void test_staging() {
    anyvia::display::StagingStore store;
    store.begin_snapshot(2);
    store.add_page(0, R"({"items":[1]})");
    expect(!store.commit(), "partial snapshot does not commit");
    store.add_page(1, R"({"items":[2]})");
    expect(store.commit(), "full snapshot commits");
    expect(store.page_count() == 2, "committed page count");
}

void test_usage_board() {
    using anyvia::display::UsageWindow;
    using anyvia::display::usage_label;
    using anyvia::display::usage_window_name;
    using anyvia::display::usage_row_sizes;
    using anyvia::display::usage_account_label;
    using anyvia::display::usage_cards;
    UsageWindow unknown;
    expect(usage_label(unknown) == "未知", "missing usage is 未知");
    UsageWindow tokens;
    tokens.metric = "token_count";
    tokens.has_value = true;
    tokens.value = 15000;
    expect(usage_label(tokens) == "1.5 万 token", "token wan label");
    UsageWindow balance;
    balance.window = "money:balance:cny";
    balance.metric = "token_count";
    balance.has_value = true;
    balance.value = 370.72;
    balance.title = "余额";
    expect(usage_label(balance) == "¥370.72", "money balance label");
    expect(usage_window_name(balance) == "余额", "money balance name");
    UsageWindow weekly;
    weekly.window = "token:7d";
    expect(usage_window_name(weekly) == "7 天", "7d window name");
    const auto sizes = usage_row_sizes(5);
    expect(sizes.size() == 3 && sizes[0] == 2 && sizes[1] == 2 && sizes[2] == 1, "pack 5 cards 2-2-1");
    UsageWindow claude;
    claude.provider = "claude";
    claude.window = "token:5h";
    claude.title = "5 小时";
    claude.has_value = true;
    claude.value = 40;
    claude.window_minutes = 300;
    UsageWindow week = weekly;
    week.provider = "claude";
    week.has_value = true;
    week.value = 12;
    week.window_minutes = 10080;
    const auto cards = usage_cards({claude, week});
    expect(!cards.empty() && cards[0].name == "Claude" && cards[0].rows.size() == 2, "claude featured two windows");
    UsageWindow named;
    named.provider = "codex";
    named.account = std::string(64, 'b');
    named.account_label = "wyxgcp";
    UsageWindow hashed;
    hashed.provider = "claude";
    hashed.account_label = std::string(64, 'a');
    hashed.account = hashed.account_label;
    UsageWindow relay;
    relay.provider = "claude";
    relay.account = std::string(64, 'c');
    relay.account_label = "7gt28f5nmz";
    expect(usage_account_label(named) == "wyxgcp" && usage_account_label(hashed).empty() && usage_account_label(relay).empty(),
           "opaque usage accounts hidden");
}

void test_ambient_and_skin() {
    using anyvia::display::clamp_volume;
    using anyvia::display::cycle_idle;
    using anyvia::display::display_palette;
    using anyvia::display::idle_label;
    using anyvia::display::is_photo_name;
    using anyvia::display::is_track_name;
    using anyvia::display::skin_from_id;
    using anyvia::display::skin_title;
    using anyvia::display::track_title;
    using anyvia::display::weather_text;
    using anyvia::display::DisplaySkin;
    expect(idle_label(0) == "常亮" && idle_label(30) == "30秒", "idle labels");
    expect(cycle_idle(60) == 90 && cycle_idle(0) == 30, "idle cycle");
    expect(clamp_volume(-4) == 0 && clamp_volume(108) == 100 && clamp_volume(36) == 36, "volume clamp");
    expect(is_photo_name("athens.jpg") && !is_photo_name("../x.jpg"), "photo names");
    expect(is_track_name("blue-hour.wav") && is_track_name("gymnopedie.mp3"), "track names");
    expect(track_title("blue-hour.wav") == "blue-hour", "track title");
    expect(weather_text(0, 24.4) == "晴 24度" && weather_text(3, 18.0) == "阴 18度", "weather text");
    expect(skin_from_id("mist") == DisplaySkin::Mist && std::string(skin_title(DisplaySkin::Matrix)) == "高对比",
           "skin titles");
    expect(display_palette(DisplaySkin::Night).accent == 0xD99A7C &&
               display_palette(DisplaySkin::Night).bg == 0x262321,
           "night accent");
    expect(display_palette(DisplaySkin::Mist).bg == 0xFAF9F6 &&
               display_palette(DisplaySkin::Mist).card == 0xFFFFFF,
           "mist bg");
    expect(display_palette(DisplaySkin::Matrix).radius == 16, "matrix radius");
    using anyvia::display::StandbyMotion;
    using anyvia::display::cycle_motion;
    using anyvia::display::motion_animated;
    using anyvia::display::motion_from_id;
    using anyvia::display::motion_scene;
    expect(motion_from_id("chimes") == StandbyMotion::Chimes && motion_from_id("lanterns") == StandbyMotion::Lanterns &&
               motion_from_id("loop") == StandbyMotion::Loop && motion_from_id("photos") == StandbyMotion::Photos,
           "motion ids");
    expect(cycle_motion(StandbyMotion::Photos) == StandbyMotion::Tide &&
               cycle_motion(StandbyMotion::Loop) == StandbyMotion::None &&
               cycle_motion(StandbyMotion::None) == StandbyMotion::Photos,
           "motion cycle wraps");
    expect(!motion_animated(StandbyMotion::Photos) && motion_animated(StandbyMotion::Chimes) &&
               motion_scene(StandbyMotion::Lanterns) && !motion_scene(StandbyMotion::Loop),
           "motion flags");
}

void test_prefs_and_library() {
    expect(anyvia::display::AmbientPrefs{}.motion == "photos", "new prefs retain photo background default");
    using anyvia::display::AmbientPrefs;
    using anyvia::display::DisplaySkin;
    using anyvia::display::load_ambient_prefs;
    using anyvia::display::save_ambient_prefs;
    using anyvia::display::cycle_hitl_chime;
    using anyvia::display::hitl_chime_known;
    using anyvia::display::hitl_chime_label;
    using anyvia::display::scan_media;
    using anyvia::display::synth_hitl_wav;
    const auto dir = std::filesystem::temp_directory_path() / "anyvia-ambient-test";
    std::filesystem::remove_all(dir);
    const auto prefs_file = dir / "prefs.json";
    AmbientPrefs prefs;
    prefs.skin = DisplaySkin::Mist;
    prefs.idle_sec = 90;
    prefs.photos = false;
    prefs.volume = 45;
    prefs.folder = "piano";
    prefs.shuffle = true;
    prefs.hitl_chime = "knock";
    prefs.page_order = {"inbox", "usage", "consumption", "settings", "standby"};
    prefs.page_hidden = {"standby"};
    prefs.motion = "orbit";
    prefs.style="console";
    save_ambient_prefs(prefs_file, prefs);
    struct stat st {};
    expect(::stat(prefs_file.c_str(), &st) == 0 && (st.st_mode & 0777) == 0600, "prefs 0600");
    const auto loaded = load_ambient_prefs(prefs_file);
    expect(loaded.style=="console"&&loaded.skin==prefs.skin,"console style persists independently from palette");
    expect(loaded.skin == DisplaySkin::Mist && loaded.idle_sec == 90 && !loaded.photos && loaded.volume == 45 &&
               loaded.folder == "piano" && loaded.shuffle && loaded.hitl_chime == "knock",
           "prefs roundtrip");
    expect(loaded.motion == "orbit", "motion roundtrip");
    expect(loaded.page_order.size() == 5 && loaded.page_order.front() == "inbox" &&
               loaded.page_order.back() == "standby" && loaded.page_hidden.size() == 1 &&
               loaded.page_hidden.front() == "standby",
           "page config roundtrip");
    expect(cycle_hitl_chime("bell") == "drop" && cycle_hitl_chime("off") == "bell", "chime cycle");
    expect(std::string(hitl_chime_label("drop")) == "水滴" && !hitl_chime_known("nope"), "chime names");
    const auto bell = synth_hitl_wav("bell");
    const auto drop = synth_hitl_wav("drop");
    const auto knock = synth_hitl_wav("knock");
    expect(bell.size() > 44 && drop.size() > 44 && knock.size() > 44 && synth_hitl_wav("off").empty(), "chime wavs");
    expect(bell[0] == 'R' && bell[8] == 'W' && drop != knock, "chime distinct");
    {
        std::ofstream(prefs_file) << "{\"hitl_chime\":\"nope\"}\n";
    }
    expect(load_ambient_prefs(prefs_file).hitl_chime == "bell", "unknown chime falls back");
    {
        std::ofstream(prefs_file) << "{\"motion\":\"nope\"}\n";
    }
    expect(load_ambient_prefs(prefs_file).motion == "none", "unknown motion falls back");
    {
        std::ofstream(prefs_file) << "{\"photos\":true}\n";
    }
    expect(load_ambient_prefs(prefs_file).motion == "photos", "legacy prefs default to photos preset");
    {
        std::ofstream(prefs_file) << "{\"photos\":false}\n";
    }
    expect(load_ambient_prefs(prefs_file).motion == "none", "legacy prefs without photos stay off");
    expect(load_ambient_prefs(prefs_file).style=="simple","legacy prefs preserve original presentation");
    {std::ofstream(prefs_file)<<"{\"style\":\"unknown\",\"skin\":\"mist\"}";}
    expect(load_ambient_prefs(prefs_file).style=="simple"&&load_ambient_prefs(prefs_file).skin==DisplaySkin::Mist,"invalid style falls back without changing palette");
    const auto photos = dir / "octoooo" / "photos";
    const auto music = dir / "octoooo" / "music" / "ambient";
    std::filesystem::create_directories(photos);
    std::filesystem::create_directories(music);
    {
        std::ofstream(photos / "athens.jpg") << "jpg";
        std::ofstream(music / "blue-hour.wav") << "wav";
        std::ofstream(dir / "octoooo" / "music" / "skip.txt") << "no";
    }
    const auto lib = scan_media({photos}, {dir / "octoooo" / "music"});
    expect(lib.photos.size() == 1 && lib.photos[0].name == "athens.jpg", "scan photos");
    expect(lib.folders.size() == 1 && lib.folders[0] == "ambient" && lib.tracks.size() == 1, "scan music folders");
    std::filesystem::remove_all(dir);
}

void test_voice_round() {
    using anyvia::display::VoiceRound;
    using anyvia::display::VoicePhase;
    VoiceRound round;
    round.start(1, "conv", "turn", "audio");
    expect(round.phase() == VoicePhase::Uploading, "start waits for accepted not sent");
    expect(!round.accept("assistant.reply", 1, "conv", "turn", "audio"), "reply before subscribe window still needs accepted first");
    expect(round.on_event("audio.accepted", 1, "conv", "turn", "audio"), "accepted advances");
    expect(round.phase() == VoicePhase::Accepted, "accepted phase");
    expect(round.on_event("audio.result", 1, "conv", "turn", "audio"), "recognized");
    expect(round.phase() == VoicePhase::Recognized, "recognized phase");
    expect(round.on_event("assistant.reply", 1, "conv", "turn", "audio"), "reply after listen");
    expect(round.phase() == VoicePhase::Processing, "processing after reply");
    expect(!round.on_event("assistant.reply", 2, "conv", "turn", "audio"), "other generation dropped");
    round.cancel();
    expect(round.phase() == VoicePhase::Failed, "cancel fails current round");
    expect(!round.on_event("assistant.reply", 1, "conv", "turn", "audio"), "late reply dropped");
}

}  // namespace

void test_volume_gesture() {
    using Gesture = anyvia::display::VolumeKeyGesture;
    using Action = Gesture::Action;
    Gesture key;
    key.press(0);
    expect(key.tick(699) == Action::None, "hold threshold does not fire early");
    expect(key.release(699) == Action::Volume, "short press changes volume on release");
    expect(key.release(700) == Action::None, "duplicate release ignored");
    key.press(1000);
    key.press(1200);
    expect(key.tick(1700) == Action::Brightness, "long press starts brightness despite repeat press");
    expect(key.tick(1750) == Action::None, "brightness repeat bounded");
    expect(key.tick(1880) == Action::Brightness, "long hold repeats brightness");
    expect(key.release(1900) == Action::None, "long release never changes volume");
    key.press(2000);
    expect(key.release(2700) == Action::Brightness, "release at threshold remains long press");
    key.press(3000);
    key.reset();
    expect(key.tick(5000) == Action::None, "lost input resets held key");
}

void test_adjustment_mode() {
    using Mode = anyvia::display::AdjustmentKeyMode;
    Mode mode;
    mode.press(1, false, true);
    expect(!mode.brightness(1, false), "expired brightness HUD allows short volume press");
    expect(mode.brightness(1, true), "hidden HUD allows long brightness press");
    mode.press(1, true, false);
    expect(!mode.brightness(1, false) && !mode.brightness(1, true), "volume HUD locks short and long presses to volume");
    mode.press(-1, true, true);
    expect(mode.brightness(-1, false) && mode.brightness(-1, true), "brightness HUD locks short and long presses to brightness");
    expect(!mode.brightness(1, true), "opposite key does not change held key mode");
    mode.press(1, 3999 < Mode::display_ms, false);
    expect(!mode.brightness(1, true), "hold begun before expiry retains volume mode");
    mode.press(1, 4000 < Mode::display_ms, false);
    expect(mode.brightness(1, true), "new press at expiry restores long brightness gesture");
    expect(Mode::display_ms == 1600 * 5 / 2, "HUD duration is two and a half times original");
}

void test_speech_mode() {
    using anyvia::display::SpeechSourceMode;
    using anyvia::display::select_speech_mode;
    using anyvia::display::sprite_pose;
    expect(select_speech_mode("", true) == SpeechSourceMode::Gateway, "leftover direct key stays on the gateway path");
    expect(select_speech_mode("direct", true) == SpeechSourceMode::Direct, "explicit direct still uses the key");
    expect(select_speech_mode("direct", false) == SpeechSourceMode::None, "direct without a key stays off");
    expect(select_speech_mode("gateway", true) == SpeechSourceMode::Gateway, "gateway mode ignores a leftover key");
    const double energy[] = {0.01, 0.10, 0.40};
    expect(std::string(sprite_pose(0, 20, energy, 3, false, true)) == "idle", "no mouth image stays on the poster");
    expect(std::string(sprite_pose(20, 20, energy, 3, true, true)) == "mouth_half", "player clock selects half mouth");
    expect(std::string(sprite_pose(40, 20, energy, 3, true, true)) == "mouth_open", "player clock selects open mouth");
    expect(std::string(sprite_pose(40, 20, energy, 3, true, false)) == "mouth_closed", "stopped playback closes the mouth");
}

int main() {
    test_adjustment_mode();
    test_volume_gesture();
    test_endpoint();
    test_touch_map();
    test_display_orient();
    test_identity();
    test_uuid();
    test_pcm_mix();
    test_credentials();
    test_pairing();
    test_recovery();
    test_staging();
    test_usage_board();
    test_ambient_and_skin();
    test_prefs_and_library();
    test_voice_round();
    test_speech_mode();
    if (failures != 0) {
        std::cerr << failures << " failed\n";
        return 1;
    }
    std::cout << "all passed\n";
    return 0;
}
