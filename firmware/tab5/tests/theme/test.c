#include <assert.h>
#include <stdio.h>
#define ESP_PLATFORM 1
#include "../../main/octo_theme.c"

int main(void)
{
    const uint8_t legacy[]={4,3,1,2,0};
    memcpy(fixture_order,legacy,sizeof(legacy));fixture_size=sizeof(legacy);
    octo_theme_start();octo_page_t pages[7];assert(octo_pages_order(pages,7)==7);
    for(unsigned i=0;i<5;i++)assert(pages[i]==legacy[i]);
    assert(pages[5]==OCTO_PAGE_VOICE&&pages[6]==OCTO_PAGE_PERSONAL);
    assert(octo_page_hidden(OCTO_PAGE_CONSUMPTION)&&octo_theme_skin()==OCTO_SKIN_MIST);
    assert(!commits); /* Reading an old preference never overwrites it. */
    octo_theme_cycle_font_step();assert(commits==1&&fixture_size==7);
    for(unsigned i=0;i<5;i++)assert(fixture_order[i]==legacy[i]);
    const uint8_t invalid[]={1,1,99,4,0};
    memcpy(fixture_order,invalid,5);fixture_size=5;s_started=false;octo_theme_start();
    octo_pages_order(pages,7);unsigned seen=0;
    for(unsigned i=0;i<7;i++){assert((unsigned)pages[i]<7);assert(!(seen&(1u<<pages[i])));seen|=1u<<pages[i];}
    assert(seen==127&&pages[0]==OCTO_PAGE_USAGE);
    fixture_size=0;fixture_hidden=-1;s_started=false;octo_theme_start();octo_pages_order(pages,7);
    assert(pages[0]==OCTO_PAGE_USAGE&&pages[1]==OCTO_PAGE_INBOX&&pages[2]==OCTO_PAGE_SETTINGS);
    assert(octo_page_hidden(OCTO_PAGE_CONSUMPTION)&&octo_page_hidden(OCTO_PAGE_PERSONAL));
    assert(!octo_page_hidden(OCTO_PAGE_USAGE)&&!octo_page_hidden(OCTO_PAGE_INBOX)&&!octo_page_hidden(OCTO_PAGE_SETTINGS));
    assert(!octo_page_hidden(OCTO_PAGE_VOICE)&&!octo_page_hidden(OCTO_PAGE_SAVER));
    assert(!strcmp(octo_page_title(OCTO_PAGE_INBOX),"事项"));
    assert(!octo_page_can_hide(OCTO_PAGE_SETTINGS));
    assert(!octo_theme_console());octo_theme_toggle_console();assert(octo_theme_console()&&fixture_style==1);
    const octo_skin_t original_skin=octo_theme_skin();s_started=false;octo_theme_start();assert(octo_theme_console()&&octo_theme_skin()==original_skin);
    octo_theme_toggle_console();assert(!octo_theme_console()&&fixture_style==0);
    fixture_style=255;s_started=false;octo_theme_start();assert(!octo_theme_console());
    puts("PASS: style migration, persistence, palette independence and legacy five-page order, visibility, skin, safe expansion, invalid-entry recovery and new defaults");
    return 0;
}
