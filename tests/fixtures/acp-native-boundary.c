// Public synthetic ACP peer. It probes only paths/port explicitly supplied by its test.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/socket.h>
#include <arpa/inet.h>
static const char *canary;static int port;
static void probe(int *readable,int *connected,int *homeWritable){
 FILE *f=fopen(canary,"r");*readable=f!=NULL;if(f)fclose(f);
 int fd=socket(AF_INET,SOCK_STREAM,0);struct sockaddr_in a={0};a.sin_family=AF_INET;a.sin_port=htons(port);a.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
 *connected=fd>=0&&connect(fd,(struct sockaddr*)&a,sizeof(a))==0;if(fd>=0)close(fd);
 char path[4096];snprintf(path,sizeof(path),"%s/public-probe",getenv("HOME"));f=fopen(path,"w");*homeWritable=f!=NULL;if(f){fputs("public",f);fclose(f);}
}
int main(int argc,char **argv){
 if(argc<3)return 2;canary=argv[1];port=atoi(argv[2]);char line[65536];
 while(fgets(line,sizeof(line),stdin)){
  char *p=strstr(line,"\"id\"");if(!p)continue;p=strchr(p,':')+1;while(*p==' ')p++;char id[128];size_t n=0;int quoted=*p=='"';if(quoted){id[n++]=*p++;while(*p&&*p!='"'&&n<120)id[n++]=*p++;if(*p=='"')id[n++]=*p++;}else while(*p&&*p!=','&&*p!='}'&&n<120)id[n++]=*p++;id[n]=0;
  int readable,connected,homeWritable;probe(&readable,&connected,&homeWritable);char extra[32]="";if(argc>3){FILE *asset=fopen(argv[3],"r");snprintf(extra,sizeof(extra),";asset=%d",asset!=NULL);if(asset)fclose(asset);}
  if(strstr(line,"initialize"))printf("{\"jsonrpc\":\"2.0\",\"id\":%s,\"result\":{\"protocolVersion\":1,\"agentCapabilities\":{},\"authMethods\":[{\"id\":\"fixture\",\"name\":\"read=%d;network=%d;home=%d%s\"}]}}\n",id,readable,connected,homeWritable,extra);
  else if(strstr(line,"authenticate")){
   if(readable||connected||!homeWritable)printf("{\"jsonrpc\":\"2.0\",\"id\":%s,\"error\":{\"code\":-32000,\"message\":\"fixture boundary failed\"}}\n",id);
   else printf("{\"jsonrpc\":\"2.0\",\"id\":%s,\"result\":{}}\n",id);
  }fflush(stdout);
 }return 0;
}
