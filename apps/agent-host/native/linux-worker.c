#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <grp.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/landlock.h>
#include <linux/seccomp.h>
#include <linux/magic.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/statfs.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <unistd.h>
#include <sched.h>
#include <sys/ioctl.h>
#include <sys/un.h>
#include <net/if.h>
#include <netinet/in.h>
#include <poll.h>

/* UAPI ABI v3 value, for toolchains whose installed headers predate v3.
 * Runtime support is mandatory: https://docs.kernel.org/userspace-api/landlock.html */
#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#define LANDLOCK_ACCESS_FS_TRUNCATE (1ULL << 14)
#endif

/* Dedicated Linux control identity only. This launcher accepts no credentials,
 * does not authorize effects, and cannot provide a VM tenancy attestation. */
static void deny(void) { fputs("anyvia_worker_boundary_unavailable\n", stderr); _exit(125); }
static uint64_t number(const char *s) { if (!s || !*s || strlen(s)>19 || (*s=='0' && s[1])) deny(); for (const char *p=s; *p; p++) if (*p<'0'||*p>'9') deny(); errno=0; char *end; unsigned long long n=strtoull(s,&end,10); if (errno||*end) deny(); return n; }
static int owned_dir(const char *path, uid_t owner) { if (!path || path[0]!='/') deny(); int fd=open(path,O_PATH|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC); struct stat st; if(fd<0||fstat(fd,&st)||st.st_uid!=owner||(st.st_mode&0022)) deny(); return fd; }
static void read_limit(int fd, const char *name, char *buffer, size_t length) { int f=openat(fd,name,O_RDONLY|O_NOFOLLOW|O_CLOEXEC); struct stat st; if(f<0||fstat(f,&st)||st.st_uid!=0||(st.st_mode&0022)) deny(); ssize_t n=read(f,buffer,length-1); close(f); if(n<=0||(size_t)n>=length-1) deny(); buffer[n]=0; char *p=strchr(buffer,'\n'); if(p)*p=0; }
static void rule(int rules, const char *path, uint64_t access) { int fd=open(path,O_PATH|O_NOFOLLOW|O_CLOEXEC); if(fd<0)deny(); struct stat st; if(fstat(fd,&st))deny(); if(!S_ISDIR(st.st_mode)) access&=LANDLOCK_ACCESS_FS_READ_FILE|LANDLOCK_ACCESS_FS_WRITE_FILE; struct landlock_path_beneath_attr a={.allowed_access=access,.parent_fd=fd}; if(syscall(SYS_landlock_add_rule,rules,LANDLOCK_RULE_PATH_BENEATH,&a,0))deny(); close(fd); }
static void no_network(int bridge) {
#if defined(__x86_64__)
 const unsigned int arch=AUDIT_ARCH_X86_64;
#elif defined(__aarch64__)
 const unsigned int arch=AUDIT_ARCH_AARCH64;
#else
 deny();
#endif
 struct sock_filter code[]={
  BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,arch)), BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,arch,1,0), BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_KILL_PROCESS),
  BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,nr)), BPF_JUMP(BPF_JMP|BPF_JSET|BPF_K,0x40000000,0,1), BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_KILL_PROCESS),
  /* Async socket/open operations must not bypass syscall/FS restrictions. */
  BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,SYS_io_uring_setup,0,1), BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ERRNO|EPERM), BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,SYS_socket,0,5),
  BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,args[0])), BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,AF_UNIX,3,0),
  BPF_JUMP(BPF_JMP|BPF_JEQ|BPF_K,bridge?AF_INET:AF_UNIX,2,0), BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ERRNO|EPERM),
  BPF_STMT(BPF_LD|BPF_W|BPF_ABS,offsetof(struct seccomp_data,nr)), BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ALLOW), BPF_STMT(BPF_RET|BPF_K,SECCOMP_RET_ALLOW)
 }; struct sock_fprog program={.len=sizeof(code)/sizeof(code[0]),.filter=code}; if(prctl(PR_SET_SECCOMP,SECCOMP_MODE_FILTER,&program))deny();
}
/* A namespace with only loopback has no route to a vendor, metadata service,
 * host LAN or another task. The only cross-namespace transport is this fixed
 * Unix socket to the controller's scoped HTTP broker. No credential enters it. */
static int bridge_socket(uint64_t port) {
 if(unshare(CLONE_NEWNET))deny();
 int fd=socket(AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0); if(fd<0)deny();
 struct ifreq device={0}; strcpy(device.ifr_name,"lo"); if(ioctl(fd,SIOCGIFFLAGS,&device))deny(); device.ifr_flags|=IFF_UP; if(ioctl(fd,SIOCSIFFLAGS,&device))deny();
 struct sockaddr_in address={.sin_family=AF_INET,.sin_port=htons((uint16_t)port),.sin_addr={.s_addr=htonl(INADDR_LOOPBACK)}};
 if(bind(fd,(struct sockaddr*)&address,sizeof(address))||listen(fd,8))deny();
 return fd;
}
static void bridge_copy(int tcp,const char *path) {
 int unixfd=socket(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0); if(unixfd<0)_exit(126);
 struct sockaddr_un address={.sun_family=AF_UNIX}; strcpy(address.sun_path,path); if(connect(unixfd,(struct sockaddr*)&address,sizeof(address)))_exit(126);
 struct pollfd sockets[2]={{.fd=tcp,.events=POLLIN},{.fd=unixfd,.events=POLLIN}}; char buffer[16384];
 for(;;) { int ready=poll(sockets,2,60000); if(ready<=0)break; for(int i=0;i<2;i++) if(sockets[i].revents) { if(sockets[i].revents&(POLLERR|POLLNVAL))_exit(0); ssize_t n=read(sockets[i].fd,buffer,sizeof(buffer)); if(n<=0)_exit(0); ssize_t at=0; while(at<n) { ssize_t sent=write(sockets[1-i].fd,buffer+at,(size_t)(n-at)); if(sent<=0)_exit(0); at+=sent; } } }
 _exit(0);
}
static void serve_bridge(int listener,const char *path,pid_t owner) {
 if(prctl(PR_SET_PDEATHSIG,SIGKILL)||getppid()!=owner)_exit(126);
 close(0);close(1);close(2); signal(SIGPIPE,SIG_IGN);signal(SIGCHLD,SIG_IGN);
 for(;;) { int peer=accept4(listener,NULL,NULL,SOCK_CLOEXEC); if(peer<0) { if(errno==EINTR)continue;_exit(126); } pid_t parent=getpid(),child=fork(); if(child==0) { if(prctl(PR_SET_PDEATHSIG,SIGKILL)||getppid()!=parent)_exit(126);close(listener);bridge_copy(peer,path); } close(peer); }
}
int main(int argc,char **argv) {
 pid_t parent=getppid();
 /* uid gid cgroup task-root cpu-millis memory-bytes processes disk-bytes
  * readonly-root-count [readonly roots] -- absolute-program [args] */
 if(argc<12 || geteuid()!=0 || getuid()!=0)deny();
 uint64_t uid=number(argv[1]),gid=number(argv[2]),cpu=number(argv[5]),memory=number(argv[6]),pids=number(argv[7]),disk=number(argv[8]),count=number(argv[9]);
 int end=10+(int)count,listener=-1; const char *broker=NULL;
 if(uid<1000||uid>2147483647||gid<1000||gid>2147483647||!cpu||!memory||!pids||!disk||count<1||count>16||argc<(int)(12+count))deny();
 if(!strcmp(argv[end],"--bridge")) { if(argc<end+5)deny(); uint64_t port=number(argv[end+1]); broker=argv[end+2]; struct stat st; if(!port||port>65535||broker[0]!='/'||strlen(broker)>=sizeof(((struct sockaddr_un*)0)->sun_path)||lstat(broker,&st)||!S_ISSOCK(st.st_mode)||st.st_uid!=0)deny(); listener=bridge_socket(port);end+=3; }
 if(strcmp(argv[end],"--")||argv[end+1][0]!='/')deny();
 char current[4096],expected[8192]; int self=open("/proc/self/cgroup",O_RDONLY|O_CLOEXEC); ssize_t n=self<0?-1:read(self,current,sizeof(current)-1); if(self>=0)close(self); if(n<4||(size_t)n>=sizeof(current)-1)deny(); current[n]=0; char *line=strchr(current,'\n'); if(line)*line=0; if(strncmp(current,"0::/",4))deny(); snprintf(expected,sizeof(expected),"/sys/fs/cgroup%s",strcmp(current+3,"/")?current+3:""); if(strcmp(expected,argv[3]))deny();
 int cg=owned_dir(argv[3],0),root=owned_dir(argv[4],(uid_t)uid); char buffer[128]; uint64_t quota,period;
 struct statfs cgroupfs; if(fstatfs(cg,&cgroupfs)||cgroupfs.f_type!=CGROUP2_SUPER_MAGIC)deny();
 read_limit(cg,"cpu.max",buffer,sizeof(buffer)); char *space=strchr(buffer,' '); if(!space)deny(); *space++=0; quota=number(buffer);period=number(space); if(!period || (__uint128_t)quota*1000>(__uint128_t)cpu*period)deny();
 read_limit(cg,"memory.max",buffer,sizeof(buffer));if(number(buffer)>memory)deny(); read_limit(cg,"pids.max",buffer,sizeof(buffer));if(number(buffer)>pids)deny();
 /* An explicit finite mount covers all writable task home/workspace/tmp data. */
 struct statfs fs; if(fstatfs(root,&fs)||fs.f_type!=TMPFS_MAGIC||(__uint128_t)fs.f_blocks*fs.f_bsize>disk)deny();
 int abi=(int)syscall(SYS_landlock_create_ruleset,NULL,0,LANDLOCK_CREATE_RULESET_VERSION); if(abi<3)deny();
 uint64_t read=LANDLOCK_ACCESS_FS_EXECUTE|LANDLOCK_ACCESS_FS_READ_FILE|LANDLOCK_ACCESS_FS_READ_DIR;
 uint64_t write=LANDLOCK_ACCESS_FS_WRITE_FILE|LANDLOCK_ACCESS_FS_REMOVE_DIR|LANDLOCK_ACCESS_FS_REMOVE_FILE|LANDLOCK_ACCESS_FS_MAKE_CHAR|LANDLOCK_ACCESS_FS_MAKE_DIR|LANDLOCK_ACCESS_FS_MAKE_REG|LANDLOCK_ACCESS_FS_MAKE_SOCK|LANDLOCK_ACCESS_FS_MAKE_FIFO|LANDLOCK_ACCESS_FS_MAKE_BLOCK|LANDLOCK_ACCESS_FS_MAKE_SYM|LANDLOCK_ACCESS_FS_REFER|LANDLOCK_ACCESS_FS_TRUNCATE;
 struct landlock_ruleset_attr attr={.handled_access_fs=read|write}; int rules=(int)syscall(SYS_landlock_create_ruleset,&attr,sizeof(attr),0); if(rules<0)deny();
 struct landlock_path_beneath_attr own={.allowed_access=read|write,.parent_fd=root}; if(syscall(SYS_landlock_add_rule,rules,LANDLOCK_RULE_PATH_BENEATH,&own,0))deny();
 for(uint64_t i=0;i<count;i++) { if(strncmp(argv[10+i],argv[4],strlen(argv[4]))==0)deny(); rule(rules,argv[10+i],read); }
 close(cg);close(root);
 /* No control environment reaches the task, even if a caller skipped the TS
  * environment broker. Only a task-owned home can be selected. */
 char home[4096],cwd[4096]; const char *requested_home=getenv("HOME"); size_t root_length=strlen(argv[4]);
 if(!getcwd(cwd,sizeof(cwd))||strncmp(cwd,argv[4],root_length)||(cwd[root_length]&&cwd[root_length]!='/'))deny();
 if(requested_home&&(!strncmp(requested_home,argv[4],root_length))&&(!requested_home[root_length]||requested_home[root_length]=='/')) { if(strlen(requested_home)>=sizeof(home))deny(); strcpy(home,requested_home); } else { if(strlen(argv[4])>=sizeof(home))deny(); strcpy(home,argv[4]); }
 char capability[129]; const char *opaque=getenv("ANYVIA_MODEL_CAPABILITY"); capability[0]=0; if(opaque) { if(strlen(opaque)!=64)deny(); for(const char *p=opaque;*p;p++)if(!((*p>='0'&&*p<='9')||(*p>='a'&&*p<='f')))deny();strcpy(capability,opaque); }
 if(clearenv()||setenv("HOME",home,1)||setenv("TMPDIR",argv[4],1)||setenv("PATH","/usr/local/bin:/usr/bin:/bin",1)||setenv("LANG","C.UTF-8",1)||(capability[0]&&setenv("ANYVIA_MODEL_CAPABILITY",capability,1)))deny();
 if(setgroups(0,NULL)||setgid((gid_t)gid)||setuid((uid_t)uid)||prctl(PR_SET_NO_NEW_PRIVS,1,0,0,0)||syscall(SYS_landlock_restrict_self,rules,0))deny();
 close(rules);
 if(prctl(PR_SET_DUMPABLE,0)||prctl(PR_SET_PDEATHSIG,SIGKILL)||getppid()!=parent)deny();
 no_network(listener>=0);
 long descriptors=sysconf(_SC_OPEN_MAX); if(descriptors<0||descriptors>1048576)descriptors=1048576; for(int fd=3;fd<descriptors;fd++)if(fd!=listener)close(fd);
 if(listener>=0) { pid_t owner=getpid(),child=fork(); if(child<0)deny();if(child==0)serve_bridge(listener,broker,owner);close(listener); }
 execv(argv[end+1],&argv[end+1]);deny();
}
