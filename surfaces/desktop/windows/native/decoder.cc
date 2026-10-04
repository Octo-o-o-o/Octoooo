#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <userenv.h>
#include <aclapi.h>
#include <sddl.h>
#include <objbase.h>
#include <psapi.h>
#include <string>
#include <vector>
#include <stdexcept>
#include <cstdio>

// No shell, network capability, shared profile, inherited environment, or
// arbitrary executable option. Only the staged decoder can be launched.
struct Handle {
  HANDLE h = nullptr;
  ~Handle() { if (h && h != INVALID_HANDLE_VALUE) CloseHandle(h); }
};
static void require(bool ok, const char* what) {
  if (!ok) throw std::runtime_error(std::string(what) + ": " + std::to_string(GetLastError()));
}
static ULONGLONG decoderStarted = 0;
static void phase(const char* name) {
  fprintf(stderr,"Anyvia decoder phase=%s elapsedMs=%llu\n",name,
    static_cast<unsigned long long>(GetTickCount64()-decoderStarted));
  fflush(stderr);
}
static std::wstring quote(const std::wstring& s) {
  std::wstring out=L"\""; unsigned slashes=0;
  for (wchar_t c:s) {
    if(c==L'\\'){++slashes;continue;}
    if(c==L'\"')out.append(slashes*2+1,L'\\');else out.append(slashes,L'\\');
    slashes=0;out+=c;
  }
  out.append(slashes*2,L'\\');return out+L"\"";
}
struct Container {
  std::wstring name; PSID sid=nullptr;
  Container() {
    GUID id;require(CoCreateGuid(&id)==S_OK,"guid");
    wchar_t value[40];StringFromGUID2(id,value,40);name=L"Anyvia.Decoder."+std::wstring(value);
    require(SUCCEEDED(CreateAppContainerProfile(name.c_str(),L"Anyvia isolated decoder",L"Ephemeral decoder",nullptr,0,&sid)),"create sandbox");
  }
  ~Container(){if(sid){FreeSid(sid);phase("profile-cleanup-start");DeleteAppContainerProfile(name.c_str());phase("profile-cleanup-end");}}
};
// Pin each component; reject reparse points and hardlinks before granting the
// new sandbox SID read/execute on the staging directory and its decoder modules and Node executable.
struct Stage {
  std::vector<HANDLE> handles;
  ~Stage(){for(auto h:handles)CloseHandle(h);}
  HANDLE pin(const std::wstring& path,bool writable) {
    HANDLE h=CreateFileW(path.c_str(),READ_CONTROL|FILE_READ_ATTRIBUTES|(writable?WRITE_DAC:0),FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_BACKUP_SEMANTICS,nullptr);
    require(h!=INVALID_HANDLE_VALUE,"open stage");handles.push_back(h);
    BY_HANDLE_FILE_INFORMATION info;require(GetFileInformationByHandle(h,&info),"stage info");
    require(!(info.dwFileAttributes&FILE_ATTRIBUTE_REPARSE_POINT),"stage reparse");
    require((info.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)||info.nNumberOfLinks==1,"stage hardlink");return h;
  }
  void grant(HANDLE h,PSID sid) {
    PACL oldAcl=nullptr;PSECURITY_DESCRIPTOR sd=nullptr;PSID owner=nullptr;
    require(GetSecurityInfo(h,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION|DACL_SECURITY_INFORMATION,&owner,nullptr,&oldAcl,nullptr,&sd)==ERROR_SUCCESS,"get stage ACL");
    Handle token;require(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token.h),"token");DWORD size=0;GetTokenInformation(token.h,TokenUser,nullptr,0,&size);std::vector<BYTE> user(size);
    require(GetTokenInformation(token.h,TokenUser,user.data(),size,&size),"user");
    bool owned=owner&&EqualSid(owner,reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid);
    if(!owned){LocalFree(sd);throw std::runtime_error("foreign stage owner");}
    EXPLICIT_ACCESSW entry{};entry.grfAccessPermissions=FILE_GENERIC_READ|FILE_GENERIC_EXECUTE;entry.grfAccessMode=GRANT_ACCESS;entry.Trustee.TrusteeForm=TRUSTEE_IS_SID;entry.Trustee.ptstrName=static_cast<LPWSTR>(sid);
    PACL next=nullptr;DWORD error=SetEntriesInAclW(1,&entry,oldAcl,&next);LocalFree(sd);
    require(error==ERROR_SUCCESS,"sandbox ACL");error=SetSecurityInfo(h,SE_FILE_OBJECT,DACL_SECURITY_INFORMATION,nullptr,nullptr,next,nullptr);LocalFree(next);require(error==ERROR_SUCCESS,"set sandbox ACL");
  }
};
int wmain(int argc,wchar_t** argv) {
  decoderStarted=GetTickCount64();phase("helper-start");
  try {
    require(argc>=2&&argc<=8,"arguments");std::wstring dir=argv[1];
    require(dir.size()>3&&dir[1]==L':'&&dir[2]==L'\\'&&dir.find(L':',2)==std::wstring::npos,"stage path");
    require(dir.find(L"..") == std::wstring::npos&&dir.back()!=L'\\',"canonical stage");
    Container container;phase("profile-created");Stage stage;
    for(size_t i=3;i<dir.size();++i)if(dir[i]==L'\\')stage.pin(dir.substr(0,i),false);
    stage.grant(stage.pin(dir,true),container.sid);
    for(auto name:{L"node.exe",L"decode-pack.mjs",L"inspect-pack.mjs",L"avatar-limits.mjs"})stage.grant(stage.pin(dir+L"\\"+name,true),container.sid);
    phase("stage-granted");
    bool selfcheck=argc>2&&std::wstring(argv[2])==L"--self-check";
    std::wstring command=quote(dir+L"\\node.exe");
    // The OS selfcheck deliberately omits Node permissions to prove the Windows
    // token, not Node's JS guard, denies the supplied real outside-file probe.
    if(!selfcheck)command+=L" --permission "+quote(L"--allow-fs-read="+dir);
    command+=L" --preserve-symlinks --preserve-symlinks-main --max-old-space-size=64 "+quote(dir+L"\\decode-pack.mjs")+L" --stdio-json";
    for(int i=2;i<argc;++i){std::wstring arg=argv[i];require(arg==L"--self-check"||arg.rfind(L"--probe=",0)==0||arg.rfind(L"--probe-port=",0)==0,"decoder option");command+=L" "+quote(arg);}
    Handle job;job.h=CreateJobObjectW(nullptr,nullptr);require(job.h!=nullptr,"job");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE|JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    limits.BasicLimitInformation.ActiveProcessLimit=1;limits.ProcessMemoryLimit=256ULL*1024*1024;
    require(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits)),"job limits");
    PSID* groups=nullptr;PSID* capabilitySids=nullptr;DWORD groupCount=0,capabilityCount=0;
    require(DeriveCapabilitySidsFromName(L"registryRead",&groups,&groupCount,&capabilitySids,&capabilityCount),"registry capability");
    struct FreeCapabilities{PSID* groups;DWORD gc;PSID* sids;DWORD sc;~FreeCapabilities(){for(DWORD i=0;i<gc;++i)LocalFree(groups[i]);LocalFree(groups);for(DWORD i=0;i<sc;++i)LocalFree(sids[i]);LocalFree(sids);}} freeCapabilities{groups,groupCount,capabilitySids,capabilityCount};
    require(capabilityCount==1,"registry capability count");SID_AND_ATTRIBUTES registry{capabilitySids[0],SE_GROUP_ENABLED};
    SECURITY_CAPABILITIES capabilities{};capabilities.AppContainerSid=container.sid;capabilities.Capabilities=&registry;capabilities.CapabilityCount=1;
    SIZE_T size=0;InitializeProcThreadAttributeList(nullptr,3,0,&size);std::vector<BYTE> attributes(size);
    auto list=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(attributes.data());require(InitializeProcThreadAttributeList(list,3,0,&size),"attributes");
    struct FreeAttributes{LPPROC_THREAD_ATTRIBUTE_LIST list;~FreeAttributes(){DeleteProcThreadAttributeList(list);}} cleanup{list};
    require(UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,&capabilities,sizeof(capabilities),nullptr,nullptr),"sandbox capabilities");
    DWORD policy=PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT;
    require(UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY,&policy,sizeof(policy),nullptr,nullptr),"LPAC policy");
    Handle in,out,err;HANDLE source[]={GetStdHandle(STD_INPUT_HANDLE),GetStdHandle(STD_OUTPUT_HANDLE),GetStdHandle(STD_ERROR_HANDLE)};Handle* dest[]={&in,&out,&err};
    for(int i=0;i<3;++i)require(DuplicateHandle(GetCurrentProcess(),source[i],GetCurrentProcess(),&dest[i]->h,0,TRUE,DUPLICATE_SAME_ACCESS),"stdio");
    HANDLE inherited[]={in.h,out.h,err.h};require(UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_HANDLE_LIST,inherited,sizeof(inherited),nullptr,nullptr),"stdio handles");
    STARTUPINFOEXW startup{};startup.StartupInfo.cb=sizeof(startup);startup.lpAttributeList=list;startup.StartupInfo.dwFlags=STARTF_USESTDHANDLES;startup.StartupInfo.hStdInput=in.h;startup.StartupInfo.hStdOutput=out.h;startup.StartupInfo.hStdError=err.h;
    std::wstring environment;
    for(auto key:{L"ALLUSERSPROFILE",L"APPDATA",L"LOCALAPPDATA",L"ProgramData",L"ProgramFiles",L"SystemDrive",L"SystemRoot",L"TEMP",L"TMP",L"USERPROFILE",L"WINDIR"}){
      DWORD n=GetEnvironmentVariableW(key,nullptr,0);if(!n)continue;std::vector<wchar_t> value(n);GetEnvironmentVariableW(key,value.data(),n);environment+=std::wstring(key)+L"="+value.data();environment.push_back(0);
    }
    environment.push_back(0);
    PROCESS_INFORMATION process{};
    require(CreateProcessW((dir+L"\\node.exe").c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT|EXTENDED_STARTUPINFO_PRESENT,environment.data(),dir.c_str(),&startup.StartupInfo,&process),"create decoder");
    phase("child-created");
    Handle child,thread;child.h=process.hProcess;thread.h=process.hThread;
    if(!AssignProcessToJobObject(job.h,child.h)){TerminateProcess(child.h,1);throw std::runtime_error("assign decoder job");}
    Handle token;require(OpenProcessToken(child.h,TOKEN_QUERY,&token.h),"child token");DWORD appContainer=0,returned=0;
    require(GetTokenInformation(token.h,TokenIsAppContainer,&appContainer,sizeof(appContainer),&returned)&&appContainer==1,"sandbox token");
    require(ResumeThread(thread.h)!=DWORD(-1),"resume decoder");
    phase("child-resumed");
    if(WaitForSingleObject(child.h,7000)!=WAIT_OBJECT_0){TerminateJobObject(job.h,1);WaitForSingleObject(child.h,2000);throw std::runtime_error("decoder timeout");}
    phase("child-exited");
    PROCESS_MEMORY_COUNTERS memory{};memory.cb=sizeof(memory);
    require(GetProcessMemoryInfo(child.h,&memory,sizeof(memory)),"decoder memory");
    fprintf(stderr,"Anyvia decoder peakRss=%llu\n",static_cast<unsigned long long>(memory.PeakWorkingSetSize));
    DWORD exit=1;require(GetExitCodeProcess(child.h,&exit),"decoder exit");return static_cast<int>(exit);
  } catch(const std::exception& error) {fprintf(stderr,"Anyvia decoder: %s\n",error.what());return 1;}
}
