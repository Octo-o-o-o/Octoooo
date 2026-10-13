/* Host checks for the shared device adapter. Modes:
 *   selftest                                   unit assertions
 *   frames <conv> <turn> <audio> <pcm> <chunk> <duration_ms>   print begin/chunk/end frames
 *   replay <conv> <turn> <audio>               read gateway JSON lines, print events; commands via stdin
 */
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "octo_assistant_client.h"

static const char *CONV = "11111111-1111-4111-8111-111111111111";
static const char *TURN = "22222222-2222-4222-8222-222222222222";
static const char *AUDIO = "33333333-3333-4333-8333-333333333333";
static const char *OTHER = "44444444-4444-4444-8444-444444444444";
static const char *CONFIRMATION = "55555555-5555-4555-8555-555555555555";

static const char *const KINDS[] = { "NONE", "STATUS", "ACCEPTED", "RECOGNIZED", "TRANSCRIBED",
                                     "REPLY", "CONFIRM", "ACTION_RESULT", "UNCONFIGURED",
                                     "FAILED", "CANCELLED" };

static bool feed(oac_client_t *client, const char *json, oac_event_t *event)
{
    cJSON *message = cJSON_Parse(json);
    assert(message != NULL);
    const bool produced = oac_handle_message(client, message, event);
    cJSON_Delete(message);
    return produced;
}

static const char *field(cJSON *object, const char *key)
{
    const cJSON *value = cJSON_GetObjectItemCaseSensitive(object, key);
    assert(cJSON_IsString(value));
    return value->valuestring;
}

static void selftest(void)
{
    char out[4200], json[4200], b64[16];
    oac_client_t c;
    oac_event_t ev;

    assert(oac_base64_encode((const uint8_t *)"f", 1, b64, sizeof(b64)) == 4 && strcmp(b64, "Zg==") == 0);
    assert(oac_base64_encode((const uint8_t *)"fo", 2, b64, sizeof(b64)) == 4 && strcmp(b64, "Zm8=") == 0);
    assert(oac_base64_encode((const uint8_t *)"foo", 3, b64, sizeof(b64)) == 4 && strcmp(b64, "Zm9v") == 0);
    assert(oac_base64_encode((const uint8_t *)"foobar", 6, b64, 8) == 0);

    uint8_t random16[16];
    memset(random16, 0xAB, sizeof(random16));
    char id[OAC_ID_LEN];
    oac_uuid4(id, random16);
    assert(strlen(id) == 36 && id[8] == '-' && id[14] == '4' && strchr("89ab", id[19]) != NULL);

    oac_init(&c);
    oac_new_conversation(&c, CONV);
    assert(oac_build_audio_begin(&c, out, sizeof(out), 16000, 1, 15000) == -1);
    oac_begin_voice_turn(&c, TURN, AUDIO);
    assert(oac_build_audio_begin(&c, out, sizeof(out), 16000, 1, 15000) > 0);
    cJSON *frame = cJSON_Parse(out);
    assert(frame && strcmp(field(frame, "type"), "audio.begin") == 0 && strcmp(field(frame, "turn_id"), TURN) == 0);
    assert(cJSON_GetObjectItemCaseSensitive(frame, "duration_ms")->valuedouble == 15000);
    cJSON_Delete(frame);

    uint8_t pcm[2880];
    for (size_t i = 0; i < sizeof(pcm); ++i) pcm[i] = (uint8_t)(i * 7);
    assert(oac_chunk_frame_capacity(sizeof(pcm)) <= 4096); /* Tab5 frame buffer */
    assert(oac_chunk_frame_capacity(1600) <= 2400);         /* Passport frame buffer */
    assert(oac_build_audio_chunk(&c, out, 200, pcm, sizeof(pcm)) == -1 && c.next_seq == 0);
    const int chunk = oac_build_audio_chunk(&c, out, sizeof(out), pcm, sizeof(pcm));
    assert(chunk > 0 && (size_t)chunk < oac_chunk_frame_capacity(sizeof(pcm)) && c.next_seq == 1);
    frame = cJSON_Parse(out);
    assert(frame && strlen(field(frame, "data")) == 3840 && cJSON_GetObjectItemCaseSensitive(frame, "seq")->valuedouble == 0);
    cJSON_Delete(frame);
    assert(oac_build_audio_chunk(&c, out, sizeof(out), pcm, 1000) > 0 && c.next_seq == 2 && c.sent_bytes == 3880);
    assert(oac_build_audio_end(&c, out, sizeof(out)) > 0 && c.phase == OAC_PHASE_UPLOADED);
    assert(oac_build_audio_chunk(&c, out, sizeof(out), pcm, 10) == -1);

    snprintf(json, sizeof(json), "{\"type\":\"audio.accepted\",\"audio_id\":\"%s\",\"bytes\":3880}", OTHER);
    assert(!feed(&c, json, &ev) && c.stale_dropped == 1);
    snprintf(json, sizeof(json), "{\"type\":\"audio.accepted\",\"audio_id\":\"%s\",\"bytes\":3880}", AUDIO);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_ACCEPTED && c.phase == OAC_PHASE_RECOGNIZING);
    assert(!feed(&c, json, &ev) && c.stale_dropped == 2);
    snprintf(json, sizeof(json), "{\"type\":\"audio.result\",\"audio_id\":\"%s\",\"status\":\"recognized\",\"text\":\"x\",\"turn_id\":\"%s\"}", AUDIO, OTHER);
    assert(!feed(&c, json, &ev));
    snprintf(json, sizeof(json), "{\"type\":\"audio.result\",\"audio_id\":\"%s\",\"status\":\"recognized\",\"text\":\"查看未读事项\",\"turn_id\":\"%s\",\"conversation_id\":\"%s\"}", AUDIO, TURN, CONV);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_RECOGNIZED && strcmp(ev.text, "查看未读事项") == 0 && c.phase == OAC_PHASE_PROCESSING);

    snprintf(json, sizeof(json), "{\"type\":\"assistant.reply\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"status\":\"completed\",\"text\":\"旧回复\"}", CONV, OTHER);
    assert(!feed(&c, json, &ev));
    snprintf(json, sizeof(json),
             "{\"type\":\"assistant.reply\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"status\":\"needs_confirmation\",\"text\":\"要标为已读吗？\","
             "\"confirmation\":{\"id\":\"%s\",\"options\":[{\"id\":\"confirm\",\"label\":\"确认标为已读\"},{\"id\":\"cancel\",\"label\":\"取消\"}]}}",
             CONV, TURN, CONFIRMATION);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_CONFIRM && c.phase == OAC_PHASE_CONFIRMING);
    assert(strcmp(ev.options[0], "确认标为已读") == 0 && strcmp(ev.options[1], "取消") == 0 && ev.option_count == 2);
    assert(oac_build_confirm(&c, out, sizeof(out), false) > 0 && c.phase == OAC_PHASE_EXECUTING);
    frame = cJSON_Parse(out);
    assert(frame && strcmp(field(frame, "option"), "cancel") == 0 && strcmp(field(frame, "confirmation_id"), CONFIRMATION) == 0);
    cJSON_Delete(frame);
    assert(oac_build_confirm(&c, out, sizeof(out), true) == -1);
    snprintf(json, sizeof(json), "{\"type\":\"assistant.action_result\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"confirmation_id\":\"%s\",\"status\":\"executed\",\"text\":\"x\"}", CONV, TURN, OTHER);
    assert(!feed(&c, json, &ev));
    snprintf(json, sizeof(json), "{\"type\":\"assistant.action_result\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"confirmation_id\":\"%s\",\"status\":\"cancelled\",\"text\":\"已取消，未做任何修改。\"}", CONV, TURN, CONFIRMATION);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_ACTION_RESULT && strcmp(ev.code, "cancelled") == 0 && c.phase == OAC_PHASE_DONE);
    assert(!feed(&c, json, &ev));

    oac_begin_text_turn(&c, OTHER);
    const char *tricky = "带\"引号\\与\n换行";
    assert(oac_build_turn(&c, out, sizeof(out), tricky) > 0);
    frame = cJSON_Parse(out);
    assert(frame && strcmp(field(frame, "text"), tricky) == 0 && strcmp(field(frame, "turn_id"), OTHER) == 0);
    cJSON_Delete(frame);
    snprintf(json, sizeof(json), "{\"type\":\"assistant.reply\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"status\":\"failed\",\"text\":\"请求太频繁\",\"error\":{\"code\":\"rate_limited\"}}", CONV, OTHER);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_FAILED && strcmp(ev.code, "rate_limited") == 0);

    oac_begin_text_turn(&c, TURN);
    assert(oac_handle_error(&c, "网关内部错误", &ev) && ev.kind == OAC_EVENT_FAILED && strcmp(ev.code, "gateway_error") == 0);
    assert(!oac_handle_error(&c, "无关错误", &ev));

    assert(oac_build_status(&c, out, sizeof(out), AUDIO, 15000, true) > 0 && c.status_pending);
    snprintf(json, sizeof(json), "{\"type\":\"assistant.status\",\"request_id\":\"%s\"}", OTHER);
    assert(!feed(&c, json, &ev));
    snprintf(json, sizeof(json),
             "{\"type\":\"assistant.status\",\"request_id\":\"%s\",\"service\":{\"stt\":{\"state\":\"configured\"}},"
             "\"permissions\":{\"voice_input\":true,\"assistant_query\":true,\"activity_actions\":false,\"task_sources\":\"not_granted\"},"
             "\"audio\":{\"compatible\":true,\"selected\":{\"max_duration_ms\":15000}}}", AUDIO);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_STATUS && !c.status_pending);
    assert(c.status.supported && c.status.stt_configured && c.status.voice_input && !c.status.activity_actions &&
           !c.status.task_sources_granted && c.status.audio_compatible && c.status.max_duration_ms == 15000);
    assert(oac_build_status(&c, out, sizeof(out), OTHER, 15000, true) > 0);
    assert(oac_handle_error(&c, "未知 WS 消息类型", &ev) && ev.kind == OAC_EVENT_STATUS && !c.status.supported);

    oac_begin_voice_turn(&c, TURN, AUDIO);
    assert(oac_handle_disconnect(&c, &ev) && ev.kind == OAC_EVENT_FAILED && strcmp(ev.code, "disconnected") == 0 && !c.status.received);

    oac_begin_voice_turn(&c, TURN, OTHER);
    assert(oac_build_audio_end(&c, out, sizeof(out)) > 0);
    oac_abandon_turn(&c);
    snprintf(json, sizeof(json), "{\"type\":\"audio.accepted\",\"audio_id\":\"%s\",\"bytes\":1}", OTHER);
    assert(!feed(&c, json, &ev) && c.phase == OAC_PHASE_IDLE);

    oac_begin_voice_turn(&c, TURN, AUDIO);
    assert(oac_build_audio_end(&c, out, sizeof(out)) > 0);
    char *long_json = malloc(8000);
    assert(long_json);
    int pos = snprintf(long_json, 8000, "{\"type\":\"audio.result\",\"audio_id\":\"%s\",\"status\":\"recognized\",\"text\":\"", AUDIO);
    for (int i = 0; i < 700; ++i) pos += snprintf(long_json + pos, 8000 - (size_t)pos, "中");
    snprintf(long_json + pos, 8000 - (size_t)pos, "\"}");
    assert(feed(&c, long_json, &ev) && ev.kind == OAC_EVENT_RECOGNIZED);
    assert(strlen(ev.text) < OAC_TEXT_MAX && strlen(ev.text) % 3 == 0);
    free(long_json);

    oac_begin_voice_turn(&c, TURN, AUDIO);
    assert(oac_build_audio_end(&c, out, sizeof(out)) > 0);
    snprintf(json, sizeof(json), "{\"type\":\"audio.result\",\"audio_id\":\"%s\",\"status\":\"failed\",\"code\":\"silent\",\"error\":\"没有听到声音\"}", AUDIO);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_FAILED && strcmp(ev.code, "silent") == 0 && c.phase == OAC_PHASE_FAILED);
    assert(!feed(&c, json, &ev));
    oac_begin_voice_turn(&c, TURN, AUDIO);
    snprintf(json, sizeof(json), "{\"type\":\"audio.result\",\"audio_id\":\"%s\",\"status\":\"unconfigured\"}", AUDIO);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_UNCONFIGURED);
    assert(oac_build_cancel(&c, out, sizeof(out)) > 0 && c.phase == OAC_PHASE_CANCELLED);

    /* 转写模式：agent-input.audio.begin 帧类型、recognized → TRANSCRIBED/DONE，
     * 不再等待 assistant.reply；迟到 reply 与新轮次无关。 */
    oac_begin_transcribe_turn(&c, TURN, AUDIO);
    assert(c.transcribe_only && c.phase == OAC_PHASE_CAPTURING);
    assert(oac_build_audio_begin(&c, out, sizeof(out), 16000, 1, 15000) > 0);
    frame = cJSON_Parse(out);
    assert(frame && strcmp(field(frame, "type"), "agent-input.audio.begin") == 0 &&
           strcmp(field(frame, "audio_id"), AUDIO) == 0 && strcmp(field(frame, "turn_id"), TURN) == 0);
    cJSON_Delete(frame);
    assert(oac_build_audio_end(&c, out, sizeof(out)) > 0 && c.phase == OAC_PHASE_UPLOADED);
    snprintf(json, sizeof(json), "{\"type\":\"audio.result\",\"audio_id\":\"%s\",\"status\":\"recognized\",\"text\":\"帮我总结进度\",\"turn_id\":\"%s\"}", AUDIO, TURN);
    assert(feed(&c, json, &ev) && ev.kind == OAC_EVENT_TRANSCRIBED && c.phase == OAC_PHASE_DONE &&
           strcmp(ev.text, "帮我总结进度") == 0);
    snprintf(json, sizeof(json), "{\"type\":\"assistant.reply\",\"conversation_id\":\"%s\",\"turn_id\":\"%s\",\"status\":\"completed\",\"text\":\"不应出现\"}", CONV, TURN);
    assert(!feed(&c, json, &ev));
    oac_begin_voice_turn(&c, TURN, AUDIO);
    assert(!c.transcribe_only);
    assert(oac_build_audio_begin(&c, out, sizeof(out), 16000, 1, 15000) > 0);
    frame = cJSON_Parse(out);
    assert(frame && strcmp(field(frame, "type"), "audio.begin") == 0);
    cJSON_Delete(frame);

    puts("PASS: shared assistant adapter frames, correlation, stale drops, HITL, status and disconnect");
}

static void print_event(const oac_client_t *client, const oac_event_t *event)
{
    cJSON *object = cJSON_CreateObject();
    cJSON_AddStringToObject(object, "kind", KINDS[event->kind]);
    cJSON_AddStringToObject(object, "phase", oac_phase_name(client->phase));
    cJSON_AddStringToObject(object, "code", event->code);
    cJSON_AddStringToObject(object, "text", event->text);
    if (event->kind == OAC_EVENT_CONFIRM) {
        cJSON *options = cJSON_AddArrayToObject(object, "options");
        cJSON_AddItemToArray(options, cJSON_CreateString(event->options[0]));
        cJSON_AddItemToArray(options, cJSON_CreateString(event->options[1]));
    }
    if (event->kind == OAC_EVENT_STATUS) {
        cJSON_AddBoolToObject(object, "stt_configured", client->status.stt_configured);
        cJSON_AddBoolToObject(object, "voice_input", client->status.voice_input);
    }
    char *text = cJSON_PrintUnformatted(object);
    puts(text);
    fflush(stdout);
    cJSON_free(text);
    cJSON_Delete(object);
}

static void print_frame(const char *frame)
{
    printf("{\"frame\":%s}\n", frame);
    fflush(stdout);
}

static int frames(char **argv)
{
    oac_client_t c;
    oac_init(&c);
    oac_new_conversation(&c, argv[2]);
    oac_begin_voice_turn(&c, argv[3], argv[4]);
    FILE *file = fopen(argv[5], "rb");
    if (file == NULL) return 2;
    const size_t chunk = (size_t)strtoul(argv[6], NULL, 10);
    static char out[40000];
    static uint8_t pcm[24000];
    if (chunk == 0 || chunk > sizeof(pcm)) return 2;
    if (oac_build_audio_begin(&c, out, sizeof(out), 16000, 1, (uint32_t)strtoul(argv[7], NULL, 10)) < 0) return 3;
    puts(out);
    size_t got;
    while ((got = fread(pcm, 1, chunk, file)) > 0) {
        if (oac_build_audio_chunk(&c, out, sizeof(out), pcm, got) < 0) return 4;
        puts(out);
    }
    fclose(file);
    if (oac_build_audio_end(&c, out, sizeof(out)) < 0) return 5;
    puts(out);
    return 0;
}

static int replay(char **argv)
{
    static oac_client_t c;
    static oac_event_t ev;
    static char line[65536], out[8192];
    oac_init(&c);
    oac_new_conversation(&c, argv[2]);
    oac_begin_voice_turn(&c, argv[3], argv[4]);
    if (oac_build_audio_begin(&c, out, sizeof(out), 16000, 1, 15000) < 0 || oac_build_audio_end(&c, out, sizeof(out)) < 0) return 3;
    while (fgets(line, sizeof(line), stdin) != NULL) {
        cJSON *message = cJSON_Parse(line);
        if (message == NULL) continue;
        const cJSON *command = cJSON_GetObjectItemCaseSensitive(message, "command");
        if (cJSON_IsString(command)) {
            if (strcmp(command->valuestring, "text") == 0) {
                oac_begin_text_turn(&c, cJSON_GetObjectItemCaseSensitive(message, "turn_id")->valuestring);
                if (oac_build_turn(&c, out, sizeof(out), cJSON_GetObjectItemCaseSensitive(message, "text")->valuestring) > 0) print_frame(out);
            } else if (strcmp(command->valuestring, "confirm") == 0) {
                if (oac_build_confirm(&c, out, sizeof(out), cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(message, "accept"))) > 0) print_frame(out);
            } else if (strcmp(command->valuestring, "stats") == 0) {
                printf("{\"stale_dropped\":%lu,\"phase\":\"%s\"}\n", (unsigned long)c.stale_dropped, oac_phase_name(c.phase));
                fflush(stdout);
            }
        } else if (oac_handle_message(&c, message, &ev)) {
            print_event(&c, &ev);
        }
        cJSON_Delete(message);
    }
    return 0;
}

int main(int argc, char **argv)
{
    if (argc == 2 && strcmp(argv[1], "selftest") == 0) {
        selftest();
        return 0;
    }
    if (argc == 8 && strcmp(argv[1], "frames") == 0) return frames(argv);
    if (argc == 5 && strcmp(argv[1], "replay") == 0) return replay(argv);
    fputs("usage: client_check selftest | frames conv turn audio pcm chunk duration_ms | replay conv turn audio\n", stderr);
    return 2;
}
