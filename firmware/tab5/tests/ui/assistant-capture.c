
#include <assert.h>
#include "../../main/octo_assistant_ui.c"
void capture_assistant_state(int phase){
  s_status=(oac_status_t){.received=true,.supported=true,.stt_configured=true,.voice_input=true,.assistant_query=true,.activity_actions=true,.audio_compatible=true};
  s_status_tick=lv_tick_get();s_status_error[0]=s_catalog_error[0]=0;s_catalog_loaded=true;
  s_picker_open=false;hidden(s_picker,true);
  if(phase==100){
    s_project_count=2;s_session_count=1;
    strcpy(s_projects[0].id,"demo-a");strcpy(s_projects[0].name,"Anyvia · 开发项目");
    strcpy(s_projects[1].id,"demo-b");strcpy(s_projects[1].name,"界面改进计划");
    strcpy(s_sessions[0].id,"demo-session");strcpy(s_sessions[0].title,"继续上一次的设计讨论");
    set_phase(A_READY,NULL);show_picker();return;
  }
  s_target_chosen=true;s_target=0;button_text(s_target_btn,"Anyvia · 开发项目");
  lv_label_set_text(s_transcript,"请帮我核对今天的界面改进方案，并列出需要我确认的地方。");
  lv_label_set_text(s_reply,"当前有两项工作等待你核对。\n\n1. 界面改进方案已准备好，主要调整了导航、内容层级和语音操作路径。\n\n2. 设备验证正在等待本轮设计完成。\n\n这些是用于主机布局验证的演示内容。");
  lv_textarea_set_text(s_draft,"请帮我核对今天的界面改进方案，并列出需要我确认的地方。");
  set_phase((assistant_phase_t)phase,NULL);
}

void assistant_interaction_checks(void)
{
    capture_assistant_state(A_DRAFT);
    strcpy(s_record_project.id,"demo-a");strcpy(s_record_project.revision,"full-test-revision");
    lv_textarea_set_text(s_draft," \n ");apply_layout();assert(lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    mic_event(NULL);assert(s_phase_id==A_DRAFT);
    lv_textarea_set_text(s_draft,"keep this draft");apply_layout();assert(!lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    const octo_key_event_t enter={.id=OCTO_KEY_ENTER};octo_assistant_ui_key(&enter);
    assert(s_phase_id==A_DRAFT&&strchr(lv_textarea_get_text(s_draft),'\n'));
    back_event(NULL);assert(!lv_obj_has_flag(s_discard,LV_OBJ_FLAG_HIDDEN));
    const octo_key_event_t escape={.id=OCTO_KEY_ESC};octo_assistant_ui_key(&escape);
    assert(lv_obj_has_flag(s_discard,LV_OBJ_FLAG_HIDDEN)&&strstr(lv_textarea_get_text(s_draft),"keep this draft"));
    mic_event(NULL);assert(s_phase_id==A_SUBMITTING);
    mic_event(NULL);assert(s_phase_id==A_SUBMITTING);
    puts("PASS: blank draft disabled, Enter edits only, discard keeps content, explicit submit once, busy repeat ignored");
}

extern unsigned assistant_record_starts;
void assistant_readiness_checks(void)
{
    capture_assistant_state(A_READY);
    unsigned before=assistant_record_starts;
    memset(&s_status,0,sizeof(s_status));s_catalog_loaded=false;
    set_phase(A_READY,NULL);mic_event(NULL);
    assert(assistant_record_starts==before&&s_phase_id==A_READY&&target_total()==0&&lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    capture_assistant_state(A_READY);
    octo_assistant_ui_catalog(NULL,0,NULL,0,"目录读取失败");
    mic_event(NULL);assert(assistant_record_starts==before&&!s_catalog_loaded&&target_total()==0);
    assert(strstr(lv_label_get_text(s_support),"目录读取失败"));
    octo_agent_project_t projects[1]={0};octo_agent_session_t sessions[1]={0};
    octo_assistant_ui_catalog(projects,0,sessions,0,NULL);
    assert(s_catalog_loaded&&target_total()==1);assert(picker_select(0));
    lv_tick_inc(30001);mic_event(NULL);assert(assistant_record_starts==before&&lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    oac_status_t healthy={.received=true,.supported=true,.stt_configured=true,.voice_input=true,.assistant_query=true};
    oac_event_t status={.kind=OAC_EVENT_STATUS};octo_assistant_ui_event(&status,&healthy);
    assert(!lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    healthy.assistant_query=false;octo_assistant_ui_event(&status,&healthy);mic_event(NULL);
    assert(assistant_record_starts==before&&lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    healthy.assistant_query=true;octo_assistant_ui_event(&status,&healthy);
    show_picker();assert(s_picker_open&&target_total()==1);
    octo_assistant_ui_invalidate();mic_event(NULL);
    assert(assistant_record_starts==before&&!s_status.received&&target_total()==0&&lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    assert(lv_obj_check_type(lv_obj_get_child(s_picker_list,0),&lv_label_class));
    assert(strstr(lv_label_get_text(s_support),"已中断"));
    capture_assistant_state(A_DRAFT);lv_textarea_set_text(s_draft,"keep draft during a status timeout");
    octo_assistant_ui_status_unavailable("网关暂不可达");draft_changed(NULL);mic_event(NULL);
    assert(s_phase_id==A_DRAFT&&strstr(lv_textarea_get_text(s_draft),"keep draft")&&lv_obj_has_state(s_mic,LV_STATE_DISABLED));
    capture_assistant_state(A_READY);octo_assistant_ui_catalog(projects,0,sessions,0,NULL);assert(picker_select(0));
    mic_event(NULL);assert(assistant_record_starts==before+1&&s_phase_id==A_RECORDING);
    lv_tick_inc(30001);mic_event(NULL);assert(s_phase_id==A_UPLOADING);
    capture_assistant_state(A_READY);
    puts("PASS: unknown/expired status and unavailable catalog block recording; disconnect clears readiness; draft stays editable; verified empty catalog permits general assistant; stop remains available");
}

void assistant_status_bounds_check(void) {
    lv_area_t phase, label;
    lv_obj_get_coords(s_phase,&phase);lv_obj_get_coords(s_phase_label,&label);
    assert(phase.x2 < 1176 && label.x2 <= phase.x2);
}
