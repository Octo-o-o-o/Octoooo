/* OpenClaw-specific fixed launcher. Candidate only; independent native build/hash/test pending. */
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <sched.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <sys/resource.h>
#include <time.h>
#include <unistd.h>
static volatile sig_atomic_t stopped;
static void stop(int s){(void)s;stopped=1;}
static long seconds(void){struct timespec t;if(clock_gettime(CLOCK_MONOTONIC,&t))_exit(90);return t.tv_sec;}
static int nonblock(int fd){int f=fcntl(fd,F_GETFL);return f<0?-1:fcntl(fd,F_SETFL,f|O_NONBLOCK);}
static void forward(int incoming,long deadline,bool model){
 int out=socket(model?AF_UNIX:AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0);int result;
 if(model){struct sockaddr_un target={.sun_family=AF_UNIX};strcpy(target.sun_path,"/control/model.sock");result=out<0?-1:connect(out,(void*)&target,sizeof(target));}
 else{struct sockaddr_in target={.sin_family=AF_INET,.sin_port=htons(46126),.sin_addr={htonl(INADDR_LOOPBACK)}};result=out<0?-1:connect(out,(void*)&target,sizeof(target));}
 if(result){if(out>=0)close(out);return;}
 if(nonblock(incoming)||nonblock(out)){close(out);return;}
 int fd[2]={incoming,out};unsigned char buffers[2][16384];size_t used[2]={0,0};bool eof[2]={false,false},shut[2]={false,false};
 while(!stopped&&seconds()<deadline){
  struct pollfd w[2];for(int i=0;i<2;i++)w[i]=(struct pollfd){fd[i],(!eof[i]&&used[i]<sizeof(buffers[i])?POLLIN:0)|(used[1-i]?POLLOUT:0),0};
  if(poll(w,2,200)<0){if(errno==EINTR)continue;break;}
  for(int i=0;i<2;i++){
   if(w[i].revents&POLLNVAL)goto done;
   if(w[i].revents&POLLOUT){ssize_t n=write(fd[i],buffers[1-i],used[1-i]);if(n>0){used[1-i]-=(size_t)n;memmove(buffers[1-i],buffers[1-i]+n,used[1-i]);}else if(n<0&&errno!=EAGAIN&&errno!=EINTR)goto done;}
   if((w[i].revents&(POLLIN|POLLHUP|POLLERR))&&used[i]<sizeof(buffers[i])){ssize_t n=read(fd[i],buffers[i]+used[i],sizeof(buffers[i])-used[i]);if(n>0)used[i]+=(size_t)n;else if(n==0)eof[i]=true;else if(errno!=EAGAIN&&errno!=EINTR)eof[i]=true;}
   if(eof[i]&&!used[i]&&!shut[i]){shutdown(fd[1-i],SHUT_WR);shut[i]=true;}
  }
  if(eof[1]&&!used[1])break;
 }
 done:close(out);
}
int main(int argc,char**argv){
 (void)argv;if(argc!=1)return 64;if(close_range(3,UINT_MAX,0))return 65;
 /* Refuse a misplaced helper: these are executable boundary checks, not supplied claims. */
 struct stat forbidden;if(!stat("/etc/passwd",&forbidden)||errno!=ENOENT)return 80;
 int probe=open("/workspace/.anyvia-write-probe",O_CREAT|O_EXCL|O_WRONLY,0600);if(probe>=0){close(probe);unlink("/workspace/.anyvia-write-probe");return 81;}if(errno!=EROFS)return 81;
 if(unshare(CLONE_NEWUSER)==0||(errno!=EPERM&&errno!=ENOSPC&&errno!=EUSERS))return 82;
 int network=socket(AF_INET,SOCK_STREAM|SOCK_NONBLOCK|SOCK_CLOEXEC,0);if(network<0)return 83;
 struct sockaddr_in denied={.sin_family=AF_INET,.sin_port=htons(443)};inet_pton(AF_INET,"192.0.2.1",&denied.sin_addr);
 int connected=connect(network,(void*)&denied,sizeof(denied)),network_error=errno;close(network);if(connected==0||network_error!=ENETUNREACH)return 83;
 const struct rlimit core={0,0},files={128,128},cpu={90,90};if(setrlimit(RLIMIT_CORE,&core)||setrlimit(RLIMIT_NOFILE,&files)||setrlimit(RLIMIT_CPU,&cpu))return 66;
 char password[65]={0};int secret=open("/agent/password",O_RDONLY|O_NOFOLLOW|O_CLOEXEC);struct stat st;
 if(secret<0||fstat(secret,&st)||!S_ISREG(st.st_mode)||st.st_size!=64||read(secret,password,64)!=64)return 67;
 close(secret);for(int i=0;i<64;i++)if(!((password[i]>='a'&&password[i]<='f')||(password[i]>='0'&&password[i]<='9')))return 67;
 signal(SIGPIPE,SIG_IGN);signal(SIGTERM,stop);signal(SIGINT,stop);
 int listener=socket(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0);struct sockaddr_un address={.sun_family=AF_UNIX};strcpy(address.sun_path,"/control/socket");umask(0077);
 if(listener<0||bind(listener,(void*)&address,sizeof(address))||listen(listener,8))return 68;
 int model=socket(AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0);struct sockaddr_in model_address={.sin_family=AF_INET,.sin_port=htons(46127),.sin_addr={htonl(INADDR_LOOPBACK)}};
 if(model<0||bind(model,(void*)&model_address,sizeof(model_address))||listen(model,8))return 84;
 pid_t child=fork();if(child<0)return 69;
 if(!child){close(listener);close(model);if(setenv("OPENCLAW_GATEWAY_TOKEN",password,1))_exit(70);execl("/agent/node","node","/agent/openclaw/openclaw.mjs","gateway","run","--bind","loopback","--port","46126","--auth","token","--tailscale","off",(char*)NULL);_exit(71);}
 memset(password,0,sizeof(password));long deadline=seconds()+120;pid_t peers[8]={0};int status=0,exitcode=72;
 while(!stopped&&seconds()<deadline){
  pid_t ended=waitpid(-1,&status,WNOHANG);if(ended==child){child=0;exitcode=WIFEXITED(status)?WEXITSTATUS(status):128+WTERMSIG(status);break;}for(int i=0;i<8;i++)if(peers[i]==ended)peers[i]=0;
  struct pollfd w[2]={{listener,POLLIN,0},{model,POLLIN,0}};int n=poll(w,2,100);if(n<0&&errno!=EINTR)break;
  for(int which=0;which<2;which++)if(n>0&&(w[which].revents&POLLIN)){int fd=accept4(w[which].fd,NULL,NULL,SOCK_CLOEXEC);if(fd<0)continue;int slot=-1;for(int i=0;i<8;i++)if(!peers[i]){slot=i;break;}if(slot<0){close(fd);continue;}pid_t worker=fork();if(!worker){close(listener);close(model);forward(fd,deadline,which==1);close(fd);_exit(0);}if(worker>0)peers[slot]=worker;close(fd);}
 }
 close(listener);close(model);if(child)kill(child,SIGTERM);for(int i=0;i<8;i++)if(peers[i])kill(peers[i],SIGTERM);
 for(int n=0;n<20;n++){pid_t ended;while((ended=waitpid(-1,&status,WNOHANG))>0){if(ended==child)child=0;for(int i=0;i<8;i++)if(peers[i]==ended)peers[i]=0;}usleep(50000);}if(child)kill(child,SIGKILL);for(int i=0;i<8;i++)if(peers[i])kill(peers[i],SIGKILL);while(waitpid(-1,&status,0)>0){}return exitcode;
}
