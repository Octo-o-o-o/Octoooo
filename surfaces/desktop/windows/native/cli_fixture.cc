// Test-only native launcher for synthetic Node CLI fixtures; never shipped.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <string>
#include <fstream>
#include <filesystem>
static std::wstring quote(const std::wstring&s){std::wstring r=L"\"";unsigned n=0;for(auto c:s){if(c==L'\\'){++n;continue;}r.append(c==L'"'?n*2+1:n,L'\\');n=0;r+=c;}r.append(n*2,L'\\');return r+L"\"";}
int wmain(int argc,wchar_t**argv){
  wchar_t path[32768];if(!GetModuleFileNameW(nullptr,path,32768))return 1;std::wstring base(path);base.resize(base.size()-4);
  std::ifstream file(std::filesystem::path(base+L".nodepath"),std::ios::binary);std::string bytes((std::istreambuf_iterator<char>(file)),{});file.close();if(bytes.empty())return 2;
  int length=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,bytes.data(),static_cast<int>(bytes.size()),nullptr,0);if(length<=0)return 3;std::wstring node(length,0);MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,bytes.data(),static_cast<int>(bytes.size()),node.data(),length);
  std::wstring script=std::filesystem::exists(base+L".mjs")?base+L".mjs":std::filesystem::exists(base+L".cjs")?base+L".cjs":base;
  std::wstring command=quote(node)+L" "+quote(script);for(int i=1;i<argc;++i)command+=L" "+quote(argv[i]);
  HANDLE job=CreateJobObjectW(nullptr,nullptr);if(!job)return 4;JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit{};limit.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;if(!SetInformationJobObject(job,JobObjectExtendedLimitInformation,&limit,sizeof(limit))){CloseHandle(job);return 5;}
  STARTUPINFOW startup{};startup.cb=sizeof(startup);startup.dwFlags=STARTF_USESTDHANDLES;startup.hStdInput=GetStdHandle(STD_INPUT_HANDLE);startup.hStdOutput=GetStdHandle(STD_OUTPUT_HANDLE);startup.hStdError=GetStdHandle(STD_ERROR_HANDLE);PROCESS_INFORMATION child{};
  if(!CreateProcessW(node.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_SUSPENDED|CREATE_NO_WINDOW,nullptr,nullptr,&startup,&child)){CloseHandle(job);return 6;}
  if(!AssignProcessToJobObject(job,child.hProcess)){TerminateProcess(child.hProcess,7);CloseHandle(child.hThread);CloseHandle(child.hProcess);CloseHandle(job);return 7;}
  ResumeThread(child.hThread);CloseHandle(child.hThread);WaitForSingleObject(child.hProcess,INFINITE);DWORD code=1;GetExitCodeProcess(child.hProcess,&code);CloseHandle(child.hProcess);CloseHandle(job);return static_cast<int>(code);
}
