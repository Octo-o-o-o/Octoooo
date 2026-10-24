#pragma once
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <node_api.h>
#include <string>
#include <vector>
#include <stdexcept>
// Every path component is opened without following reparse points and without
// FILE_SHARE_DELETE. Ancestor handles live for the entire Node descriptor life.
struct Handles {
  std::vector<HANDLE> values;
  bool adoptCreatorOwner = false;
  ~Handles() { for (auto h : values) CloseHandle(h); }
};
static void check(bool ok) { if (!ok) throw std::runtime_error("Windows private filesystem validation failed"); }
static std::vector<BYTE> user() {
  HANDLE token; check(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token));
  DWORD size = 0; GetTokenInformation(token, TokenUser, nullptr, 0, &size);
  std::vector<BYTE> data(size);
  BOOL ok = GetTokenInformation(token, TokenUser, data.data(), size, &size);
  CloseHandle(token); check(ok); return data;
}
static std::vector<BYTE> defaultOwner() {
  HANDLE token; check(OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token));
  DWORD size = 0; GetTokenInformation(token, TokenOwner, nullptr, 0, &size);
  std::vector<BYTE> data(size);
  BOOL ok = GetTokenInformation(token, TokenOwner, data.data(), size, &size);
  CloseHandle(token); check(ok); return data;
}
static bool privateAcl(HANDLE h, bool strict = true, bool adoptCreatorOwner = false) {
  PSID owner = nullptr; PACL acl = nullptr; PSECURITY_DESCRIPTOR sd = nullptr;
  check(GetSecurityInfo(h, SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
    &owner, nullptr, &acl, nullptr, &sd) == ERROR_SUCCESS);
  auto current = user(); PSID sid = reinterpret_cast<TOKEN_USER*>(current.data())->User.Sid;
  auto creatorOwner = defaultOwner();
  bool owns = owner && (EqualSid(owner, sid) || (adoptCreatorOwner && EqualSid(owner, reinterpret_cast<TOKEN_OWNER*>(creatorOwner.data())->Owner)));
  SECURITY_DESCRIPTOR_CONTROL control; DWORD revision;
  bool valid = GetSecurityDescriptorControl(sd, &control, &revision) &&
    (!strict || (control & SE_DACL_PROTECTED)) && owns && acl;
  bool grants = false;
  if (valid) for (DWORD i = 0; i < acl->AceCount; ++i) {
    void* raw = nullptr;
    if (!GetAce(acl, i, &raw)) { valid = false; break; }
    auto ace = static_cast<ACCESS_ALLOWED_ACE*>(raw);
    if (ace->Header.AceType != ACCESS_ALLOWED_ACE_TYPE ||
        (strict && (ace->Header.AceFlags & INHERITED_ACE)) || !EqualSid(&ace->SidStart, sid)) { valid = false; break; }
    if (!(ace->Header.AceFlags & INHERIT_ONLY_ACE) && (ace->Mask & FILE_ALL_ACCESS) == FILE_ALL_ACCESS) grants = true;
  }
  LocalFree(sd); return valid && grants;
}
static BY_HANDLE_FILE_INFORMATION info(HANDLE h) {
  BY_HANDLE_FILE_INFORMATION out{}; check(GetFileInformationByHandle(h, &out));
  check(!(out.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT));
  check((out.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || out.nNumberOfLinks == 1);
  return out;
}
static std::wstring pathArg(napi_env env, napi_value value) {
  size_t count; check(napi_get_value_string_utf16(env, value, nullptr, 0, &count) == napi_ok);
  std::vector<char16_t> chars(count + 1);
  check(napi_get_value_string_utf16(env, value, chars.data(), chars.size(), &count) == napi_ok);
  std::wstring path(reinterpret_cast<wchar_t*>(chars.data()), count);
  check(path.size() > 3 && path[1] == L':' && path[2] == L'\\');
  check(path.find_first_of(L"\0", 0, 1) == std::wstring::npos);
  check(path.find(L':', 2) == std::wstring::npos && path.find(L'/') == std::wstring::npos);
  size_t start = 3;
  while (start < path.size()) {
    auto end = path.find(L'\\', start); if (end == std::wstring::npos) end = path.size();
    auto part = path.substr(start, end - start);
    check(!part.empty() && part != L"." && part != L".." && part.back() != L'.' && part.back() != L' ');
    start = end + 1;
  }
  return path;
}
static void ancestors(const std::wstring& path, Handles& handles) {
  for (size_t pos = 3; pos < path.size(); ++pos) if (path[pos] == L'\\') {
    auto p = path.substr(0, pos);
    HANDLE h = CreateFileW(p.c_str(), FILE_READ_ATTRIBUTES | READ_CONTROL,
      FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
      FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    check(h != INVALID_HANDLE_VALUE); handles.values.push_back(h);
    check(info(h).dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY);
  }
}
struct Descriptor {
  PSECURITY_DESCRIPTOR value = nullptr;
  Descriptor() {
    auto current = user(); LPWSTR sid = nullptr;
    check(ConvertSidToStringSidW(reinterpret_cast<TOKEN_USER*>(current.data())->User.Sid, &sid));
    std::wstring sddl = L"O:" + std::wstring(sid) + L"D:P(A;OICI;FA;;;" + sid + L")";
    LocalFree(sid);
    check(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(), SDDL_REVISION_1, &value, nullptr));
  }
  ~Descriptor() { if (value) LocalFree(value); }
};
