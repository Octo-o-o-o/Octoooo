#if !defined(__linux__) && !defined(__APPLE__)
#error This publication binding requires Linux or macOS
#endif
#include <node_api.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <stdio.h>
#include <cmath>
#include <climits>
#include <string>
#include <vector>
#include <stdexcept>
#ifdef __linux__
#include <sys/syscall.h>
#include <linux/fs.h>
#endif

struct File {int value; explicit File(int fd):value(fd){if(fd<0)throw std::runtime_error("Private publication open failed");}~File(){if(value>=0)close(value);} File(const File&)=delete;File& operator=(const File&)=delete;};
static void check(bool ok){if(!ok)throw std::runtime_error("Private publication validation failed");}
static std::string text(napi_env env,napi_value value){size_t size=0;check(napi_get_value_string_utf8(env,value,nullptr,0,&size)==napi_ok&&size>0&&size<32768);std::vector<char> bytes(size+1);check(napi_get_value_string_utf8(env,value,bytes.data(),bytes.size(),&size)==napi_ok);std::string result(bytes.data(),size);check(result.find('\0')==std::string::npos);return result;}
static unsigned long long number(const std::string& value){check(value.size()<=20);unsigned long long result=0;for(char c:value){check(c>='0'&&c<='9');unsigned digit=c-'0';check(result<=(ULLONG_MAX-digit)/10);result=result*10+digit;}return result;}
static int parent(const std::string& path){
  check(path.front()=='/'&&path.back()!='/');File directory(open("/",O_RDONLY|O_DIRECTORY|O_CLOEXEC));size_t start=1;
  while(true){size_t end=path.find('/',start);if(end==std::string::npos)break;auto component=path.substr(start,end-start);check(!component.empty()&&component!="."&&component!="..");int next=openat(directory.value,component.c_str(),O_RDONLY|O_DIRECTORY|O_NOFOLLOW|O_CLOEXEC);check(next>=0);close(directory.value);directory.value=next;start=end+1;}
  struct stat info{};check(fstat(directory.value,&info)==0&&S_ISDIR(info.st_mode)&&info.st_uid==getuid()&&(info.st_mode&0077)==0);int fd=directory.value;directory.value=-1;return fd;
}
static napi_value publish(napi_env env,napi_callback_info cb){
  try{
    size_t argc=4;napi_value args[4];check(napi_get_cb_info(env,cb,&argc,args,nullptr,nullptr)==napi_ok&&argc==4);
    auto source=text(env,args[0]),target=text(env,args[1]);auto sourceEnd=source.find_last_of('/'),targetEnd=target.find_last_of('/');
    check(source!=target&&sourceEnd!=std::string::npos&&targetEnd!=std::string::npos&&source.substr(0,sourceEnd)==target.substr(0,targetEnd));
    auto from=source.substr(sourceEnd+1),to=target.substr(targetEnd+1);check(!from.empty()&&!to.empty()&&from!="."&&from!=".."&&to!="."&&to!="..");
    auto inode=number(text(env,args[2]));double device=0;check(napi_get_value_double(env,args[3],&device)==napi_ok&&std::isfinite(device)&&device>=0&&device<=9007199254740991.0&&std::floor(device)==device);
    File directory(parent(source)),file(openat(directory.value,from.c_str(),O_RDWR|O_NOFOLLOW|O_CLOEXEC));struct stat info{};
    check(fstat(file.value,&info)==0&&S_ISREG(info.st_mode)&&info.st_nlink==1&&info.st_uid==getuid()&&(info.st_mode&0077)==0&&static_cast<unsigned long long>(info.st_ino)==inode&&static_cast<unsigned long long>(info.st_dev)==static_cast<unsigned long long>(device));
    check(fsync(file.value)==0);
#ifdef __APPLE__
    check(fcntl(file.value,F_FULLFSYNC)==0);
    check(renameatx_np(directory.value,from.c_str(),directory.value,to.c_str(),RENAME_EXCL)==0);
#else
    check(syscall(SYS_renameat2,directory.value,from.c_str(),directory.value,to.c_str(),RENAME_NOREPLACE)==0);
#endif
    struct stat published{};check(fstatat(directory.value,to.c_str(),&published,AT_SYMLINK_NOFOLLOW)==0&&published.st_dev==info.st_dev&&published.st_ino==info.st_ino&&published.st_nlink==1);
    check(fsync(directory.value)==0);napi_value result;check(napi_get_undefined(env,&result)==napi_ok);return result;
  }catch(const std::exception& error){napi_throw_error(env,"EPRIVATEPUBLISH",error.what());return nullptr;}
}
static napi_value init(napi_env env,napi_value exports){napi_value fn;napi_create_function(env,"publish",NAPI_AUTO_LENGTH,publish,nullptr,&fn);napi_set_named_property(env,exports,"publish",fn);return exports;}
NAPI_MODULE(NODE_GYP_MODULE_NAME,init)
