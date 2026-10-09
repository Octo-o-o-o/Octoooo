#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <aclapi.h>
#include <sddl.h>
#include <node_api.h>
#include <uv.h>
#include <string>
#include <vector>
#include <map>
#include <stdexcept>
#include <mutex>
#include <climits>
#include <dpapi.h>

// Every path component is opened without following reparse points and without
// FILE_SHARE_DELETE. Ancestor handles live for the entire Node descriptor life.
struct Handles {
  std::vector<HANDLE> values;
  bool adoptCreatorOwner = false;
  ~Handles() { for (auto h : values) CloseHandle(h); }
};
static std::map<int, Handles*> pins;
static std::mutex pinsMutex;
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
static napi_value run(napi_env env, napi_callback_info cb) {
  try {
    size_t argc = 4; napi_value args[4]; void* data;
    check(napi_get_cb_info(env, cb, &argc, args, nullptr, &data) == napi_ok);
    int op = static_cast<int>(reinterpret_cast<intptr_t>(data));
    napi_value result; napi_get_undefined(env, &result);
    if (op == 4) {
      int fd; check(napi_get_value_int32(env, args[0], &fd) == napi_ok);
      std::lock_guard<std::mutex> lock(pinsMutex);
      auto found = pins.find(fd); if (found != pins.end()) { delete found->second; pins.erase(found); }
      return result;
    }
    if (op == 2 || op == 3) {
      int fd; check(napi_get_value_int32(env, args[0], &fd) == napi_ok);
      HANDLE h = reinterpret_cast<HANDLE>(uv_get_osfhandle(fd)); info(h);
      if (op == 3) {
        bool sidecar = false;
        { std::lock_guard<std::mutex> lock(pinsMutex); auto found = pins.find(fd); sidecar = found != pins.end() && found->second->adoptCreatorOwner; }
        // Only newly observed SQLite sidecars or generated tool output may adopt the creator token's
        // default owner. Their pinned parent and every ACE remain owner-only.
        check(privateAcl(h, false, sidecar));
        PSID owner = nullptr; PACL acl = nullptr; PSECURITY_DESCRIPTOR sd = nullptr;
        check(GetSecurityInfo(h, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, &owner, nullptr, &acl, nullptr, &sd) == ERROR_SUCCESS);
        for (DWORD i=0; i<acl->AceCount; ++i) { void* ace; check(GetAce(acl,i,&ace)); static_cast<ACE_HEADER*>(ace)->AceFlags &= ~INHERITED_ACE; }
        auto current = user(); PSID sid = reinterpret_cast<TOKEN_USER*>(current.data())->User.Sid;
        DWORD result = SetSecurityInfo(h, SE_FILE_OBJECT, DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION | (sidecar ? OWNER_SECURITY_INFORMATION : 0), sidecar ? sid : nullptr, nullptr, acl, nullptr);
        LocalFree(sd); check(result == ERROR_SUCCESS); check(privateAcl(h));
      }
      napi_get_boolean(env, privateAcl(h), &result); return result;
    }
    auto path = pathArg(env, args[0]); Handles* held = new Handles();
    try {
      ancestors(path, *held);
      if (op == 5) {
        Descriptor sd; SECURITY_ATTRIBUTES sa{sizeof(sa), sd.value, FALSE};
        check(CreateDirectoryW(path.c_str(), &sa));
      }
      bool sidecar = op == 7 || op == 8;
      if (sidecar) { check(!held->values.empty()); check(privateAcl(held->values.back())); held->adoptCreatorOwner = true; }
      int flags = sidecar ? UV_FS_O_WRONLY : 0; if (op == 1 || op == 6) check(napi_get_value_int32(env, args[1], &flags) == napi_ok);
      bool create = op == 1 && (flags & UV_FS_O_CREAT);
      check(!create || (flags & UV_FS_O_EXCL));
      Descriptor sd; SECURITY_ATTRIBUTES sa{sizeof(sa), sd.value, FALSE};
      DWORD access = FILE_READ_ATTRIBUTES | READ_CONTROL;
      if (op == 9) access |= DELETE;
      if (op == 6) access |= ((flags & 4) ? GENERIC_READ : 0) | ((flags & 2) ? GENERIC_WRITE : 0) | ((flags & 1) ? GENERIC_EXECUTE : 0);
      if (op == 1 || sidecar) access |= (flags & UV_FS_O_WRONLY) ? (GENERIC_WRITE | WRITE_DAC) : GENERIC_READ;
      if (sidecar) access |= WRITE_OWNER;
      if (op == 1 && (flags & UV_FS_O_RDWR)) access |= GENERIC_READ | GENERIC_WRITE | WRITE_DAC;
      HANDLE h = CreateFileW(path.c_str(), access, FILE_SHARE_READ | FILE_SHARE_WRITE,
        create ? &sa : nullptr, create ? CREATE_NEW : OPEN_EXISTING,
        FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
      if (h == INVALID_HANDLE_VALUE) {
        DWORD error = GetLastError(); delete held; held = nullptr;
        napi_throw_error(env, error == ERROR_FILE_NOT_FOUND || error == ERROR_PATH_NOT_FOUND ? "ENOENT" :
          error == ERROR_FILE_EXISTS || error == ERROR_ALREADY_EXISTS ? "EEXIST" : "EACCES", "Windows private open failed"); return nullptr;
      }
      held->values.push_back(h); auto openedInfo = info(h);
      if (op == 9) {
        // Delete the authenticated open object, never resolve its pathname again.
        check(argc == 4 && privateAcl(h));
        double volume = 0; check(napi_get_value_double(env, args[3], &volume) == napi_ok);
        check(volume >= 0 && volume <= 4294967295.0 && volume == openedInfo.dwVolumeSerialNumber);
        bool directory = false; check(napi_get_value_bool(env, args[2], &directory) == napi_ok);
        check(directory == !!(openedInfo.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY));
        check(openedInfo.nNumberOfLinks == 1);
        size_t length = 0; check(napi_get_value_string_utf8(env, args[1], nullptr, 0, &length) == napi_ok);
        check(length > 0 && length <= 20); std::vector<char> encoded(length + 1);
        check(napi_get_value_string_utf8(env, args[1], encoded.data(), encoded.size(), &length) == napi_ok);
        unsigned long long expected = 0;
        for (size_t i = 0; i < length; ++i) {
          check(encoded[i] >= '0' && encoded[i] <= '9');
          unsigned digit = encoded[i] - '0'; check(expected <= (ULLONG_MAX - digit) / 10); expected = expected * 10 + digit;
        }
        unsigned long long actual = (static_cast<unsigned long long>(openedInfo.nFileIndexHigh) << 32) | openedInfo.nFileIndexLow;
        check(expected == actual);
        FILE_DISPOSITION_INFO disposition{}; disposition.DeleteFile = TRUE;
        check(SetFileInformationByHandle(h, FileDispositionInfo, &disposition, sizeof(disposition)));
        // Close target while ancestor pins still exist; empty-directory checks are enforced by Windows.
        CloseHandle(h); held->values.pop_back(); delete held; return result;
      }
      if (op == 7) check(!(openedInfo.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY));
      if (op == 1 || sidecar) {
        if (create || sidecar || (flags & (UV_FS_O_WRONLY | UV_FS_O_RDWR))) check(privateAcl(h, false, sidecar));
        if (flags & UV_FS_O_APPEND) { LARGE_INTEGER offset{}; check(SetFilePointerEx(h, offset, nullptr, FILE_END)); }
        int fd = uv_open_osfhandle(h); check(fd >= 0);
        held->values.pop_back(); { std::lock_guard<std::mutex> lock(pinsMutex); pins.emplace(fd, held); } held = nullptr;
        napi_create_int32(env, fd, &result);
      } else { napi_get_boolean(env, privateAcl(h), &result); }
      delete held; return result;
    } catch (...) { delete held; throw; }
  } catch (const std::exception& e) { napi_throw_error(env, "EACCES", e.what()); return nullptr; }
}
static napi_value localProtect(napi_env env, napi_callback_info cb) {
  DATA_BLOB result{};
  try {
    size_t argc = 2; napi_value args[2]; void* operation;
    check(napi_get_cb_info(env, cb, &argc, args, nullptr, &operation) == napi_ok && argc == 2);
    void *input = nullptr, *entropy = nullptr; size_t inputSize = 0, entropySize = 0;
    check(napi_get_buffer_info(env, args[0], &input, &inputSize) == napi_ok);
    check(napi_get_buffer_info(env, args[1], &entropy, &entropySize) == napi_ok);
    bool decrypt = operation != nullptr;
    check(inputSize > 0 && inputSize <= (decrypt ? 16384 : 512) && entropySize > 0 && entropySize <= 512);
    DATA_BLOB source{static_cast<DWORD>(inputSize), static_cast<BYTE*>(input)};
    DATA_BLOB binding{static_cast<DWORD>(entropySize), static_cast<BYTE*>(entropy)};
    check(decrypt ? CryptUnprotectData(&source, nullptr, &binding, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &result) :
      CryptProtectData(&source, L"Anyvia local unlock v1", &binding, nullptr, nullptr, CRYPTPROTECT_UI_FORBIDDEN, &result));
    check(result.cbData > 0 && result.cbData <= (decrypt ? 512 : 16384));
    napi_value value; check(napi_create_buffer_copy(env, result.cbData, result.pbData, nullptr, &value) == napi_ok);
    SecureZeroMemory(result.pbData, result.cbData); LocalFree(result.pbData); return value;
  } catch (...) {
    if (result.pbData) { SecureZeroMemory(result.pbData, result.cbData); LocalFree(result.pbData); }
    napi_throw_error(env, "ELOCALPROTECTION", "OS local protection unavailable or invalid"); return nullptr;
  }
}
static napi_value init(napi_env env, napi_value exports) {
  const char* names[] = {"inspect", "open", "isPrivate", "secure", "release", "mkdir", "access", "openSqliteSidecar", "openGeneratedOutput", "remove"};
  for (intptr_t i = 0; i < 10; ++i) {
    napi_value fn; napi_create_function(env, names[i], NAPI_AUTO_LENGTH, run, reinterpret_cast<void*>(i), &fn);
    napi_set_named_property(env, exports, names[i], fn);
  }
  for (intptr_t i = 0; i < 2; ++i) {
    napi_value fn; napi_create_function(env, i ? "unprotectLocal" : "protectLocal", NAPI_AUTO_LENGTH, localProtect, reinterpret_cast<void*>(i), &fn);
    napi_set_named_property(env, exports, i ? "unprotectLocal" : "protectLocal", fn);
  }
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
