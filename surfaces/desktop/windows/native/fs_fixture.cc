// Test-only ACL fixtures. This addon is never copied into delivery or installer.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <node_api.h>
#include <string>
#include <vector>
#include <stdexcept>
#include <map>
#include <mutex>
static std::map<std::wstring,HANDLE> restoreHandles;
static std::mutex restoreMutex;
static void check(bool v){if(!v)throw std::runtime_error("Windows ACL fixture failed: "+std::to_string(GetLastError()));}
static napi_value call(napi_env env,napi_callback_info cb){
  try{
    size_t argc=2;napi_value args[2];void* op;check(napi_get_cb_info(env,cb,&argc,args,nullptr,&op)==napi_ok);
    size_t n;check(napi_get_value_string_utf16(env,args[0],nullptr,0,&n)==napi_ok);std::vector<char16_t> path(n+1);check(napi_get_value_string_utf16(env,args[0],path.data(),path.size(),&n)==napi_ok);
    if(reinterpret_cast<intptr_t>(op)==2){
      std::wstring name(reinterpret_cast<wchar_t*>(path.data()));check(name.rfind(L"\\\\.\\pipe\\anyvia-test-",0)==0);
      HANDLE pipe=CreateNamedPipeW(name.c_str(),PIPE_ACCESS_DUPLEX|FILE_FLAG_OVERLAPPED|FILE_FLAG_FIRST_PIPE_INSTANCE,PIPE_TYPE_BYTE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,1024,1024,0,nullptr);check(pipe!=INVALID_HANDLE_VALUE);
      check(napi_add_env_cleanup_hook(env,[](void* value){CloseHandle(static_cast<HANDLE>(value));},pipe)==napi_ok);
      napi_value value;napi_get_undefined(env,&value);return value;
    }
    std::lock_guard<std::mutex> guard(restoreMutex);
    std::wstring fixturePath(reinterpret_cast<wchar_t*>(path.data()));
    bool setOwner=op!=nullptr;
    HANDLE h=CreateFileW(reinterpret_cast<wchar_t*>(path.data()),READ_CONTROL|(op?(WRITE_DAC|WRITE_OWNER):FILE_READ_ATTRIBUTES),FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_BACKUP_SEMANTICS,nullptr);if(h==INVALID_HANDLE_VALUE&&op){setOwner=false;h=CreateFileW(reinterpret_cast<wchar_t*>(path.data()),READ_CONTROL|WRITE_DAC|FILE_READ_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT|FILE_FLAG_BACKUP_SEMANTICS,nullptr);}if(h==INVALID_HANDLE_VALUE&&op){auto found=restoreHandles.find(fixturePath);if(found!=restoreHandles.end()){h=found->second;restoreHandles.erase(found);setOwner=true;}}
    if(h==INVALID_HANDLE_VALUE)throw std::runtime_error("Open fixture ACL failed: "+std::to_string(GetLastError()));
    struct Close{HANDLE h;~Close(){CloseHandle(h);}} close{h};
    HANDLE token;check(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token));DWORD size=0;GetTokenInformation(token,TokenUser,nullptr,0,&size);std::vector<BYTE> user(size);check(GetTokenInformation(token,TokenUser,user.data(),size,&size));CloseHandle(token);auto sid=reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid;
    if(op){
      int mode;check(napi_get_value_int32(env,args[1],&mode)==napi_ok);
      // Hold an already-authorized administrator handle solely to restore a
      // deliberately unreadable fixture. Production opens still fail on its ACL.
      if(mode==0&&!restoreHandles.count(fixturePath)){HANDLE saved;check(DuplicateHandle(GetCurrentProcess(),h,GetCurrentProcess(),&saved,0,FALSE,DUPLICATE_SAME_ACCESS));restoreHandles.emplace(fixturePath,saved);}
      LPWSTR sidText;check(ConvertSidToStringSidW(sid,&sidText));
      // Preserve permission administration while denying data access for mode 000.
      std::wstring rights=(mode&0200)?L"FA":(mode&0400)?((mode&0100)?L"FRFXWD":L"FRWD"):L"0x00060080";
      std::wstring sddl=L"D:P(A;OICI;"+rights+L";;;"+sidText+L")";LocalFree(sidText);
      if(mode&0077)sddl+=L"(A;OICI;"+std::wstring((mode&0022)?L"FA":(mode&0011)?L"FRFX":L"FR")+L";;;BU)";
      PSECURITY_DESCRIPTOR sd;check(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(),SDDL_REVISION_1,&sd,nullptr));PACL acl;BOOL present,def;check(GetSecurityDescriptorDacl(sd,&present,&acl,&def));DWORD code=SetSecurityInfo(h,SE_FILE_OBJECT,DACL_SECURITY_INFORMATION|PROTECTED_DACL_SECURITY_INFORMATION|(setOwner?OWNER_SECURITY_INFORMATION:0),setOwner?sid:nullptr,nullptr,acl,nullptr);LocalFree(sd);if(code!=ERROR_SUCCESS)throw std::runtime_error("Set fixture ACL failed: "+std::to_string(code));
      napi_value value;napi_get_undefined(env,&value);return value;
    }
    PSID owner;PACL acl;PSECURITY_DESCRIPTOR sd;check(GetSecurityInfo(h,SE_FILE_OBJECT,OWNER_SECURITY_INFORMATION|DACL_SECURITY_INFORMATION,&owner,nullptr,&acl,nullptr,&sd)==ERROR_SUCCESS);
    BY_HANDLE_FILE_INFORMATION info;check(GetFileInformationByHandle(h,&info));bool directory=(info.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY)!=0;int mode=0;
    if(acl)for(DWORD i=0;i<acl->AceCount;++i){void* entry;check(GetAce(acl,i,&entry));auto ace=static_cast<ACCESS_ALLOWED_ACE*>(entry);if(ace->Header.AceType!=ACCESS_ALLOWED_ACE_TYPE||ace->Header.AceFlags&INHERIT_ONLY_ACE)continue;int bits=0;if(ace->Mask&FILE_READ_DATA)bits|=4;if(ace->Mask&FILE_WRITE_DATA)bits|=2;if(directory&&(ace->Mask&FILE_EXECUTE))bits|=1;if(EqualSid(&ace->SidStart,sid))mode|=bits<<6;else mode|=(bits<<3)|bits;}
    LocalFree(sd);napi_value value;napi_create_int32(env,mode,&value);return value;
  }catch(const std::exception&e){napi_throw_error(env,"EACCES",e.what());return nullptr;}
}
static napi_value init(napi_env env,napi_value exports){const char* names[]={"mode","chmod","pipe"};for(intptr_t i=0;i<3;++i){napi_value fn;napi_create_function(env,"fixture",NAPI_AUTO_LENGTH,call,reinterpret_cast<void*>(i),&fn);napi_set_named_property(env,exports,names[i],fn);}return exports;}
NAPI_MODULE(NODE_GYP_MODULE_NAME,init)
