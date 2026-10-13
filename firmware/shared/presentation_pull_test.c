#include "presentation_pull.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int failures = 0;

static void expect(int cond, const char *name) {
    if (!cond) {
        fprintf(stderr, "FAIL %s\n", name);
        failures += 1;
    }
}

static void put_u16(unsigned char *p, unsigned value) {
    p[0] = (unsigned char)value;
    p[1] = (unsigned char)(value >> 8);
}

static void put_u32(unsigned char *p, unsigned value) {
    p[0] = (unsigned char)value;
    p[1] = (unsigned char)(value >> 8);
    p[2] = (unsigned char)(value >> 16);
    p[3] = (unsigned char)(value >> 24);
}

static size_t make_wav(unsigned char *out, uint32_t rate, const unsigned char *pcm, size_t pcm_len) {
    put_u32(out, 0x46464952);
    put_u32(out + 4, (unsigned)(36 + pcm_len));
    put_u32(out + 8, 0x45564157);
    put_u32(out + 12, 0x20746d66);
    put_u32(out + 16, 16);
    put_u16(out + 20, 1);
    put_u16(out + 22, 1);
    put_u32(out + 24, rate);
    put_u32(out + 28, rate * 2);
    put_u16(out + 32, 2);
    put_u16(out + 34, 16);
    put_u32(out + 36, 0x61746164);
    put_u32(out + 40, (unsigned)pcm_len);
    memcpy(out + 44, pcm, pcm_len);
    return 44 + pcm_len;
}

typedef struct {
    int polls;
    int may_play;
    int writes;
    int cancels;
    int begins;
    long long now;
    unsigned char pcm[64];
    size_t pcm_len;
    int stop_after_write;
    int stop_before_job;
    int job_posts;
    int manual_posts;
    unsigned char wav[128];
    size_t wav_len;
    int audio_calls;
    int step_ms;
    int late_start;
    int terminal_done;
    int terminal_cancel;
    int start_generation;
    int server_clock;
    int start_delay;
} fake_t;

static int fake_http(void *ctx, const char *method, const char *path, const char *body,
                     unsigned char *out, size_t cap, size_t *used, int *status) {
    fake_t *fake = ctx;
    const char *json = "{\"tts\":{\"desired_enabled\":false},\"avatar\":{\"desired_enabled\":true}}";
    (void)method;
    (void)body;
    (void)cap;
    fake->now += fake->step_ms;
    if (strcmp(path, "/v2/presentation/bootstrap") == 0) json = "{\"tts\":{\"desired_enabled\":true},\"avatar\":{\"desired_enabled\":false}}";
    else if (strcmp(path, "/v2/presentation/references") == 0) {
        json = "{\"references\":[{\"opaque_ref\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":\"action_result\",\"turn\":\"22222222-2222-4222-8222-222222222222\"}},{\"opaque_ref\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":\"reply\",\"turn\":\"22222222-2222-4222-8222-222222222222\"}}]}";
    } else if (strcmp(path, "/v2/presentation/speech-jobs") == 0) {
        fake->job_posts += 1;
        if (body && strstr(body, "\"intent\":\"manual\"")) fake->manual_posts++;
        if (body == NULL || strstr(body, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2") == NULL) return -1;
        json = "{\"id\":\"cccccccccccccccccccccccccccccccc\"}";
        *status = 202;
        *used = strlen(json);
        memcpy(out, json, *used);
        return 0;
    } else if (strstr(path, "/playback") != NULL || strstr(path, "/cancel") != NULL) {
        if (body != NULL && strstr(body, "done") != NULL) fake->terminal_done++;
        else fake->terminal_cancel++;
        json = "{}";
    } else if (strstr(path, "/renew") != NULL) {
        fake->now += 1000;
        json = "{\"fence_id\":\"ddddddddddddddddddddddddddddddd4\",\"expires_at\":9000}";
    } else if (strstr(path, "/start") != NULL) {
        if (body != NULL) (void)sscanf(body, "{\"client_generation\":%d}", &fake->start_generation);
        json = fake->may_play
            ? "{\"may_play\":true,\"fence_id\":\"ddddddddddddddddddddddddddddddd4\",\"expires_at\":5000}"
            : "{\"may_play\":false}";
    } else if (strstr(path, "/speech-jobs/") != NULL) {
        fake->polls += 1;
        json = fake->polls < 2 ? "{\"state\":\"submitting\"}" : "{\"state\":\"ready\"}";
    }
    if (fake->late_start && strstr(path, "/start") != NULL) {
        fake->now += 8000;
        json = "{\"may_play\":true,\"fence_id\":\"ddddddddddddddddddddddddddddddd4\",\"expires_at\":13000}";
    }
    if (fake->server_clock && strstr(path, "/start") != NULL) {
        fake->now += fake->start_delay;
        json = "{\"may_play\":true,\"fence_id\":\"ddddddddddddddddddddddddddddddd4\",\"issued_at\":1790158159000,\"expires_at\":1790158164000}";
    }
    *status = 200;
    *used = strlen(json);
    if (*used >= cap) return -1;
    memcpy(out, json, *used);
    return 0;
}

static int fake_audio(void *ctx, const char *path, int (*on_chunk)(void *, const unsigned char *, size_t), void *chunk_ctx) {
    fake_t *fake = ctx;
    size_t offset = 0;
    (void)path;
    fake->audio_calls += 1;
    while (offset < fake->wav_len) {
        const size_t n = fake->wav_len - offset > 20 ? 20 : fake->wav_len - offset;
        if (on_chunk(chunk_ctx, fake->wav + offset, n) != 0) return -1;
        offset += n;
    }
    return 0;
}

static int fake_begin(void *ctx, uint32_t rate, unsigned channels) {
    fake_t *fake = ctx;
    if (rate != 24000 || channels != 1) return -1;
    fake->begins += 1;
    return 0;
}

static int fake_write(void *ctx, const unsigned char *pcm, size_t len) {
    fake_t *fake = ctx;
    if (fake->pcm_len + len > sizeof(fake->pcm)) return -1;
    memcpy(fake->pcm + fake->pcm_len, pcm, len);
    fake->pcm_len += len;
    fake->writes += 1;
    fake->now += 2000;
    if (fake->stop_after_write && fake->writes == 1) return 0;
    return 0;
}

static void fake_cancel(void *ctx) { ((fake_t *)ctx)->cancels += 1; }
static int fake_stopped(void *ctx) {
    fake_t *fake = ctx;
    if (fake->stop_before_job) return 1;
    return fake->stop_after_write && fake->writes >= 1;
}
static long long fake_now(void *ctx) { return ((fake_t *)ctx)->now; }
static void fake_sleep(void *ctx, int ms) { (void)ctx; (void)ms; }

static pull_ops_t ops = {
    fake_http, fake_audio, fake_begin, fake_write, fake_cancel, fake_stopped, fake_now, fake_sleep,
};

int main(void) {
    const char *terminal = "/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/playback";
    expect(pull_terminal_request("POST", terminal, "{\"state\":\"cancelled\"}"), "cancel receipt survives local stop");
    expect(pull_terminal_request("POST", terminal, "{\"state\":\"done\"}"), "done receipt allowed");
    expect(!pull_terminal_request("GET", terminal, "{}"), "cleanup does not allow GET");
    expect(!pull_terminal_request("POST", terminal, "{\"state\":\"playing\"}"), "cleanup cannot announce new playback");
    expect(!pull_terminal_request("POST", "/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/start", "{}"), "cleanup cannot start");
    expect(!pull_terminal_request("POST", "/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/renew", "{}"), "cleanup cannot renew");
    expect(!pull_terminal_request("POST", "/v2/presentation/speech-jobs/bad/cancel", "{}"), "cleanup validates job id");
    expect(pull_terminal_request("POST", "/v2/presentation/speech-jobs/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/cancel", "{}"), "unstarted cancel receipt allowed");
    long long expiry = 0;
    char decoded[40];
    expect(!pull_may_play("{\"nested\":{\"may_play\":true},\"may_play\":false}"), "nested permit cannot override root");
    expect(!pull_may_play("{\"may_play\":trueX}"), "invalid true suffix");
    expect(!pull_may_play("{\"may_play\":true,\"may_play\":false}"), "duplicate permit denied");
    expect(!pull_may_play("{\"may_play\":true"), "truncated permit denied");
    expect(pull_may_play("{ \"may_play\" : true }"), "permit whitespace");
    expect(!pull_expires_at("{\"expires_at\":1e9}", &expiry), "fractional exponent lease denied");
    expect(!pull_expires_at("{\"expires_at\":9999999999999999999999999}", &expiry), "overflow lease denied");
    expect(!pull_json_state("{\"nested\":{\"state\":\"ready\"},\"state\":\"failed\"}", decoded, sizeof(decoded)) || strcmp(decoded, "failed") == 0, "nested state ignored");
    expect(!pull_json_state("{\"state\":\"rea\\qdy\"}", decoded, sizeof(decoded)), "invalid escape denied");

    const char *partial = "{\"references\":[{\"opaque_ref\":\"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":\"reply\",\"turn\":\"turn1234\"}}]";
    expect(!pull_ref_for_turn(partial, "turn1234", "reply", decoded, sizeof(decoded)), "missing root brace denied");
    unsigned char wav_buf[128];
    const unsigned char pcm[] = { 1, 2, 3, 4, 5, 6, 7, 8 };
    pull_wav_t layout;
    fake_t fake;
    const size_t wav_len = make_wav(wav_buf, 24000, pcm, sizeof(pcm));
    expect(pull_wav_layout(wav_buf, wav_len, &layout) == 1, "wav");
    expect(layout.sample_rate == 24000 && layout.data_offset == 44 && layout.data_bytes == sizeof(pcm), "wav fields");
    expect(pull_tts_desired("{\"avatar\":{\"desired_enabled\":true},\"tts\":{\"desired_enabled\":false}}") == 0, "tts off");
    expect(pull_tts_desired("{\"tts\":{\"desired_enabled\":true},\"avatar\":{\"desired_enabled\":true}}") == 1, "tts on");
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.now = 1000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) == 1, "played");
    expect(fake.begins == 1 && fake.pcm_len == sizeof(pcm) && memcmp(fake.pcm, pcm, sizeof(pcm)) == 0, "pcm");
    expect(fake.polls >= 2 && fake.cancels == 0, "polled");
    expect(fake.terminal_done == 1 && fake.start_generation == 1, "auto settles with generation");
    memset(&fake, 0, sizeof(fake));
    fake.now = 1000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) == -1, "denied");
    expect(fake.begins == 0 && fake.pcm_len == 0, "no pcm when denied");
    expect(fake.terminal_cancel == 1, "denied job cancelled");
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.stop_after_write = 1;
    fake.now = 1000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) == -1, "stopped");
    expect(fake.cancels >= 1, "cancel on stop");
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.now = 1000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len - 2;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) == -1, "truncated wav fails");
    expect(fake.cancels > 0, "truncated wav cancels");
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.now = 5000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_ref_for_turn("{\"references\":[", "22222222-2222-4222-8222-222222222222", "reply", (char[40]){0}, 40) == 0, "truncated json");
    expect(pull_ref_for_turn("{\"references\":[{\"opaque_ref\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":1,\"turn\":\"22222222-2222-4222-8222-222222222222\"}}]}", "22222222-2222-4222-8222-222222222222", "reply", (char[40]){0}, 40) == 0, "typed result_kind");
    expect(pull_ref_for_turn("{\"references\":[{\"opaque_ref\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2\",\"note\":\"\\\"turn\\\":\\\"22222222-2222-4222-8222-222222222222\\\"\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":\"reply\",\"turn\":\"00000000-0000-4000-8000-000000000000\"}}]}", "22222222-2222-4222-8222-222222222222", "reply", (char[40]){0}, 40) == 0, "string decoy");
    expect(pull_ref_for_turn("{\"references\":[{\"opaque_ref\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":\"reply\",\"turn\":\"22222222-2222-4222-8222-222222222222\"},\"nested\":{\"turn\":\"99999999-9999-4999-8999-999999999999\",\"result_kind\":\"reply\",\"kind\":\"assistant_reply\"}}]}", "99999999-9999-4999-8999-999999999999", "reply", (char[40]){0}, 40) == 0, "nested decoy");
    {
        char found[40];
        expect(pull_ref_for_turn("{\"references\":[{\"opaque_ref\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2\",\"origin\":{\"kind\":\"assistant_reply\",\"result_kind\":\"reply\",\"turn\":\"22222222-2222-4222-8222-222222222222\"},\"nested\":{\"turn\":\"99999999-9999-4999-8999-999999999999\"}}]}", "22222222-2222-4222-8222-222222222222", "reply", found, sizeof(found)) == 1, "real origin");
        expect(strcmp(found, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2") == 0, "real ref");
    }
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.stop_before_job = 1;
    fake.now = 1000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) != 1, "stop before billing job");
    expect(fake.job_posts == 0 && fake.begins == 0 && fake.audio_calls == 0, "stopped request does not open codec");
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.now = 5000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "action_result", 4) == -1, "action result is not the reply ref");
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) == -1, "expired start rejected");
    expect(fake.begins == 0, "expired start never opens codec");
    memset(&fake, 0, sizeof(fake));
    fake.may_play = 1;
    fake.now = 1000;
    fake.step_ms = 9000;
    memcpy(fake.wav, wav_buf, wav_len);
    fake.wav_len = wav_len;
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) != 1, "setup budget stops the exchange");
    expect(fake.job_posts == 0 && fake.begins == 0, "over-budget setup does not open a job or codec");

    memset(&fake, 0, sizeof(fake));
    fake.now = 1000;
    fake.may_play = 1;
    fake.late_start = 1;
    fake.wav_len = make_wav(fake.wav, 24000, pcm, sizeof(pcm));
    expect(pull_speak(&ops, &fake, "22222222-2222-4222-8222-222222222222", "reply", 4) != 1, "late valid start still obeys setup budget");
    expect(fake.begins == 0, "late valid start never opens codec after budget");

    memset(&fake, 0, sizeof(fake));
    fake.now = 1000; fake.may_play = 1;
    fake.wav_len = make_wav(fake.wav, 24000, pcm, sizeof(pcm));
    expect(pull_play_job(&ops, &fake, "cccccccccccccccccccccccccccccccc", 0, 4) == 1, "assigned HITL plays");
    expect(fake.job_posts == 0 && fake.start_generation == 0 && fake.terminal_done == 1, "HITL consumes existing job without billing twice");
    expect(pull_play_job(&ops, &fake, "ccccccccccccccccccccccccccccccc/", 0, 4) == -1, "invalid assigned id rejected");
    memset(&fake, 0, sizeof(fake));
    fake.now = 1000; fake.may_play = 1; fake.server_clock = 1;
    fake.wav_len = make_wav(fake.wav, 24000, pcm, sizeof(pcm));
    expect(pull_play_job(&ops, &fake, "cccccccccccccccccccccccccccccccc", 0, 4) == 1, "server wall clock converts to local monotonic lease");
    memset(&fake, 0, sizeof(fake));
    fake.now = 1000; fake.may_play = 1; fake.server_clock = 1; fake.start_delay = 6000;
    fake.wav_len = make_wav(fake.wav, 24000, pcm, sizeof(pcm));
    expect(pull_play_job(&ops, &fake, "cccccccccccccccccccccccccccccccc", 0, 4) == -1 && fake.begins == 0, "network delay consumes the lease before codec opens");
    expect(!pull_lease_deadline("{\"issued_at\":1000,\"expires_at\":7000}", 50, &expiry), "oversized relative lease denied");
    expect(!pull_lease_deadline("{\"issued_at\":\"bad\",\"expires_at\":7000}", 50, &expiry), "malformed issued time cannot fall back");
    memset(&fake, 0, sizeof(fake));
    fake.now = 1000; fake.may_play = 1;
    fake.wav_len = make_wav(fake.wav, 24000, pcm, sizeof(pcm));
    expect(pull_speak_reference(&ops, &fake, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 4) == 1, "explicit reference uses leased playback");
    expect(fake.manual_posts == 1 && fake.job_posts == 1 && fake.terminal_done == 1, "manual creates one authorized job and settles");
    expect(pull_speak_reference(&ops, &fake, "bad/ref", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 4) == -1, "reject reference injection");
    memset(&fake, 0, sizeof(fake)); fake.now = 1000; fake.may_play = 0;
    fake.wav_len = make_wav(fake.wav, 24000, pcm, sizeof(pcm));
    expect(pull_speak_reference(&ops, &fake, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb2", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 4) != 1 && fake.begins == 0, "manual may not bypass playback denial");
    if (failures != 0) return 1;
    puts("presentation_pull ok");
    return 0;
}
