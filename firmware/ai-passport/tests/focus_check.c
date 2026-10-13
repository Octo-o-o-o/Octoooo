#define main legacy_ui_check_main
#include "ui_check.c"
#undef main

static void click_key(bsp_btn_t button) {
 press(button,BSP_BTN_PRESS); press(button,BSP_BTN_RELEASE); press(button,BSP_BTN_CLICK);
}
static void hold_key(bsp_btn_t button) {
 press(button,BSP_BTN_PRESS); press(button,BSP_BTN_LONG); press(button,BSP_BTN_RELEASE);
}
int main(void) {
 assert(octo_ui_start(action)==ESP_OK);
 cfg.sleep=3; idle_stage=0; reveal_active=false;
 octo_ui_set_status("已安全连接",true); tick(NULL);
 assert(page==VOICE && voice_phase==V_READY && !voice_target_chosen);
 assert(speech_ui_muted);
 octo_agent_project_t project={0};
 strcpy(project.id,"project-fixture"); strcpy(project.revision,"revision-fixture"); strcpy(project.name,"验收项目");
 octo_ui_agent_catalog(&project,1,NULL,0,NULL); tick(NULL);
 click_key(BSP_BTN_DOWN);
 assert(voice_target_chosen && voice_target==0);
 click_key(BSP_BTN_OK);
 assert(voice_phase==V_EDIT && agent_submits==0 && voice_starts==0);
 click_key(BSP_BTN_DOWN); click_key(BSP_BTN_OK);
 assert(!strcmp(voice_reply,"a"));
 strcpy(voice_reply,"中文🙂"); voice_pages_dirty=true;
 hold_key(BSP_BTN_DOWN);
 assert(!strcmp(voice_reply,"中文"));
 hold_key(BSP_BTN_OK);
 assert(voice_phase==V_DRAFT && agent_submits==0);
 press(BSP_BTN_OK,BSP_BTN_CLICK); // Late click from the same long press is inert.
 assert(voice_phase==V_DRAFT && agent_submits==0);
 shot("focus-draft");
 click_key(BSP_BTN_OK);
 assert(voice_phase==V_SEND && agent_submits==1 && !strcmp(submitted_draft,"中文"));
 click_key(BSP_BTN_OK); assert(agent_submits==1);
 octo_ui_agent_failed("回执未知"); tick(NULL);
 assert(agent_pending_live);
 click_key(BSP_BTN_DOWN); assert(voice_phase==V_FAILED && agent_pending_live);
 hold_key(BSP_BTN_UP); assert(page!=VOICE);
 hold_key(BSP_BTN_OK); assert(page==VOICE && agent_retries==1);
 octo_ui_agent_failed("回执仍未知"); tick(NULL);
 hold_key(BSP_BTN_OK); assert(agent_retries==2 && agent_submits==1);
 agent_pending=false; octo_ui_agent_done("original-session"); tick(NULL);
 octo_ui_agent_state("completed",NULL,LONG_REPLY); tick(NULL);
 assert(result_listens==0);
 click_key(BSP_BTN_OK); assert(result_listens==1 && voice_starts==0);
 unsigned before_cancel=speech_cancels;
 hold_key(BSP_BTN_DOWN); assert(speech_cancels>before_cancel && result_listens==1);
 assert(voice_phase==V_PROJECT_REPLY && voice_page_count>1);
 shot("focus-result-first");
 for(unsigned i=0;i<voice_page_count;++i) click_key(BSP_BTN_DOWN);
 assert(voice_page==voice_page_count-1); shot("focus-result-last");
 before_cancel=speech_cancels;
 cfg.sleep=0; music_idle_armed=false; wake_sound_pending=false;
 lv_tick_inc(135001); idle_tick();
 assert(idle_stage==2 && speech_cancels>before_cancel);
 idle_stage=0; cfg.sleep=3; last_input_tick=lv_tick_get();
 lv_timer_resume(lv_display_get_refr_timer(lv_display_get_default()));
 voice_status=voice_ready;
 hold_key(BSP_BTN_OK);
 assert(!voice_record_project.id[0] && !strcmp(voice_record_session,"original-session"));
 octo_ui_invalidate_projection(); tick(NULL);
 assert(!voice_reply[0] && !voice_transcript[0] && !voice_target_chosen && !voice_active_session[0]);
 assert(speech_ui_muted);
 puts("PASS: explicit target, keyboard editing, UTF-8 delete, long/short exclusion, single dispatch, original receipt and paginated result");
 return 0;
}
