#define main legacy_ui_check_main
#include "ui_check.c"
#undef main

static void click_key(bsp_btn_t button)
{
    press(button, BSP_BTN_PRESS); press(button, BSP_BTN_RELEASE); press(button, BSP_BTN_CLICK);
}

int main(void)
{
    assert(octo_ui_start(action)==ESP_OK);
    cfg.sleep=0; idle_stage=0; reveal_active=false; wake_keys=0;
    octo_ui_show_pairing("123456","2026-11-06T12:00:00Z"); tick(NULL);
    assert(page==PAIR && pair_state==PAIR_WAITING && pair_has_code);
    shot("pairing-wait");
    click_key(BSP_BTN_UP);
    assert(pair_state==PAIR_CANCELLING && pair_actions[0]==1);
    octo_ui_set_status("已安全连接",true); tick(NULL);
    assert(page==PAIR && pair_state==PAIR_CANCELLING); /* An in-flight auth cannot bypass cancel. */
    octo_ui_pairing_cancelled(false); tick(NULL);
    assert(page==PAIR && pair_state==PAIR_CANCELLED);
    shot("pairing-cancelled");
    click_key(BSP_BTN_OK);
    assert(pair_state==PAIR_WAITING && !pair_has_code && pair_actions[1]==1);
    octo_ui_pairing_retry_failed(); tick(NULL);
    assert(pair_state==PAIR_CANCELLED && pair_retry_error);
    click_key(BSP_BTN_OK);
    assert(pair_state==PAIR_WAITING && pair_actions[1]==2);
    octo_ui_pairing_cancel_failed(); tick(NULL);
    assert(pair_state==PAIR_WAITING && pair_cancel_error);
    octo_ui_pairing_success(); octo_ui_set_status("已安全连接",true); tick(NULL);
    assert(page==PAIR && pair_state==PAIR_SUCCESS && authenticated);
    shot("pairing-success");
    octo_ui_set_status("连接中断",false); tick(NULL);
    assert(page==PAIR && pair_state==PAIR_WAITING && !pair_has_code && !authenticated);
    octo_ui_pairing_success(); octo_ui_set_status("已安全连接",true); tick(NULL);
    click_key(BSP_BTN_OK);
    assert(page==VOICE && pair_actions[2]==1 && authenticated);
    puts("PASS: physical-key pairing cancel, retry and confirmed success");
    return 0;
}
