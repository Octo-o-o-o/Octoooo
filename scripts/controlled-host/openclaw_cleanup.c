#define _GNU_SOURCE
#include <sys/types.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <dirent.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <linux/openat2.h>
#include <sys/syscall.h>
/* Cleanup only an exact already-stopped owned directory. All traversal remains
 * on opened directory handles, and symlinks are unlinked, never followed. */
/* Dedicated OpenClaw per-instance snapshot: <=100000 manifest entries plus runtime files. */
static size_t entries=0;
static int clear_dir(int fd,unsigned depth){
 if(depth>26){errno=E2BIG;return -1;}
 /* Only an identity-verified owned directory; restore owner write for readonly snapshot cleanup. */
 if(fchmod(fd,0700)<0)return -1;
 int scan=dup(fd);if(scan<0)return -1;DIR *dir=fdopendir(scan);if(!dir){close(scan);return -1;}
 struct dirent *entry;int result=0;
 while((entry=readdir(dir))){
  if(!strcmp(entry->d_name,".")||!strcmp(entry->d_name,".."))continue;
  if(++entries>110000){errno=E2BIG;result=-1;break;}
  struct stat before;if(fstatat(fd,entry->d_name,&before,AT_SYMLINK_NOFOLLOW)<0){result=-1;break;}
  if(S_ISDIR(before.st_mode)){
   struct open_how how={.flags=O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC,.resolve=RESOLVE_BENEATH|RESOLVE_NO_SYMLINKS|RESOLVE_NO_XDEV};
   int child=(int)syscall(SYS_openat2,fd,entry->d_name,&how,sizeof(how));struct stat actual;
   if(child<0){result=-1;break;}
   if(fstat(child,&actual)<0||actual.st_dev!=before.st_dev||actual.st_ino!=before.st_ino||actual.st_uid!=getuid()){close(child);errno=EPERM;result=-1;break;}
   result=clear_dir(child,depth+1);close(child);if(result<0)break;
   /* unlinkat never traverses the leaf; a substituted nonempty/symlink fails. */
   if(unlinkat(fd,entry->d_name,AT_REMOVEDIR)<0){result=-1;break;}
  }else if(unlinkat(fd,entry->d_name,0)<0){result=-1;break;}
 }
 closedir(dir);return result;
}
int main(int argc,char **argv){
 if(argc!=4)return 64;
 char *end1,*end2;errno=0;
 unsigned long long dev=strtoull(argv[2],&end1,10),ino=strtoull(argv[3],&end2,10);
 if(errno||!*argv[2]||!*argv[3]||*end1||*end2)return 64;
 int fd=open(argv[1],O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);if(fd<0)return 65;
 struct stat st;if(fstat(fd,&st)<0||(unsigned long long)st.st_dev!=dev||(unsigned long long)st.st_ino!=ino||st.st_uid!=getuid()||(st.st_mode&0077)){close(fd);return 66;}
 int result=clear_dir(fd,0);close(fd);if(result<0){perror("owned cleanup retained");return 67;}
 /* Parent removes only the now-empty exact root; no recursive pathname delete. */
 return 0;
}
