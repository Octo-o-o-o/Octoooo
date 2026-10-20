#include "../../../firmware/tab5/main/octo_ambient.c"
void ambient_geometry_check(void){
 lv_obj_update_layout(root);
 for(int i=0;i<3;i++){
  lv_area_t a,b;lv_obj_get_coords(labels[i],&a);lv_obj_get_coords(items[i],&b);
  printf("ambient %d text=%s label %d %d %d %d parent %d %d %d %d color=%x hidden=%d opa=%d\n",i,lv_label_get_text(labels[i]),a.x1,a.y1,a.x2,a.y2,b.x1,b.y1,b.x2,b.y2,lv_color_to_u32(lv_obj_get_style_text_color(labels[i],0)),lv_obj_has_flag(labels[i],LV_OBJ_FLAG_HIDDEN),lv_obj_get_style_opa(labels[i],0));
 }
}
