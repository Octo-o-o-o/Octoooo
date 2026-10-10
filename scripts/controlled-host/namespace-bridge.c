/* Fixed Unix-to-loopback bridge inside the private network namespace.
 * No destination argument, DNS, CONNECT proxy or inherited authority channel.
 * The Unix peer enforces HTTP purpose and the current Dispatch boundary.
 */
#define _GNU_SOURCE
#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <poll.h>
#include <signal.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <sys/resource.h>
#include <time.h>
#include <unistd.h>

static volatile sig_atomic_t stopped;
static void stop(int sig) { (void)sig; stopped=1; }
static long seconds(void) { struct timespec t; if(clock_gettime(CLOCK_MONOTONIC,&t)) _exit(90); return t.tv_sec; }
static int nonblock(int fd) { int flags=fcntl(fd,F_GETFL);return flags<0?-1:fcntl(fd,F_SETFL,flags|O_NONBLOCK); }
static void bridge(int incoming, long end) {
    int outgoing=socket(AF_UNIX,SOCK_STREAM|SOCK_CLOEXEC,0);
    struct sockaddr_un target={.sun_family=AF_UNIX};
    strcpy(target.sun_path,"/relay/socket");
    if(outgoing<0 || connect(outgoing,(void*)&target,sizeof(target))) { if(outgoing>=0)close(outgoing);return; }
    if(nonblock(incoming)||nonblock(outgoing)){close(outgoing);return;}
    int fds[2]={incoming,outgoing};
    unsigned char buffers[2][16384];size_t used[2]={0,0};bool eof[2]={false,false}, shut[2]={false,false};
    while(!stopped && seconds()<end) {
        struct pollfd waits[2];
        for(int i=0;i<2;i++) waits[i]=(struct pollfd){fds[i],(!eof[i]&&used[i]<sizeof(buffers[i])?POLLIN:0)|(used[1-i]?POLLOUT:0),0};
        if(poll(waits,2,200)<0){if(errno==EINTR)continue;break;}
        for(int i=0;i<2;i++) {
            if(waits[i].revents&POLLNVAL)goto done;
            if(waits[i].revents&POLLOUT){ssize_t n=write(fds[i],buffers[1-i],used[1-i]);if(n>0){used[1-i]-=(size_t)n;memmove(buffers[1-i],buffers[1-i]+n,used[1-i]);}else if(n<0&&errno!=EAGAIN&&errno!=EINTR)goto done;}
            if((waits[i].revents&(POLLIN|POLLHUP|POLLERR))&&used[i]<sizeof(buffers[i])){ssize_t n=read(fds[i],buffers[i]+used[i],sizeof(buffers[i])-used[i]);if(n>0)used[i]+=(size_t)n;else if(n==0)eof[i]=true;else if(errno!=EAGAIN&&errno!=EINTR)eof[i]=true;}
            if(eof[i]&&!used[i]&&!shut[i]){shutdown(fds[1-i],SHUT_WR);shut[i]=true;}
        }
        if(eof[1]&&!used[1])break;
    }
done: close(outgoing);
}
#define main owned_cleanup_main
#include "owned-cleanup.c"
#undef main
int main(int argc,char **argv) {
    if(argc==5&&!strcmp(argv[1],"--cleanup"))return owned_cleanup_main(argc-1,argv+1);
    if(argc<2 || strcmp(argv[1],"/agent/codex"))return 64;
    if(close_range(3,UINT_MAX,0))return 65;
    const struct rlimit cpu={30,30},memory={2147483648ULL,2147483648ULL},core={0,0},files={128,128};
    if(setrlimit(RLIMIT_CPU,&cpu)||setrlimit(RLIMIT_AS,&memory)||setrlimit(RLIMIT_CORE,&core)||setrlimit(RLIMIT_NOFILE,&files))return 73;
    signal(SIGPIPE,SIG_IGN);signal(SIGTERM,stop);signal(SIGINT,stop);
    int listener=socket(AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0);if(listener<0)return 66;
    struct sockaddr_in addr={.sin_family=AF_INET,.sin_port=htons(46123),.sin_addr={htonl(INADDR_LOOPBACK)}};
    if(bind(listener,(void*)&addr,sizeof(addr))||listen(listener,2))return 67;
    pid_t child=fork();if(child<0)return 68;
    if(!child){close(listener);execv(argv[1],argv+1);_exit(69);}
    long end=seconds()+120;int result=0;
    while(!stopped&&seconds()<end){
        if(waitpid(child,&result,WNOHANG)==child){close(listener);return WIFEXITED(result)?WEXITSTATUS(result):70;}
        struct pollfd wait={listener,POLLIN,0};int ready=poll(&wait,1,200);
        if(ready<0&&errno!=EINTR)break;
        if(ready>0&&(wait.revents&POLLIN)){int fd=accept4(listener,NULL,NULL,SOCK_CLOEXEC);if(fd>=0){bridge(fd,end);close(fd);}}
    }
    kill(child,SIGTERM);close(listener);
    for(int i=0;i<20;i++){if(waitpid(child,&result,WNOHANG)==child)return 71;usleep(50000);}
    kill(child,SIGKILL);waitpid(child,&result,0);return 72;
}
