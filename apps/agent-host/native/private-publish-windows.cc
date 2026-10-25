// Node-API v8 and Windows APIs only. Do not add libuv/V8/Node C++ calls: the
// cached build headers and the separately pinned target runtime are distinct.
#include "../../../surfaces/desktop/windows/native/private_fs_common.h"
#include <cstring>
#include <climits>
#include <cmath>

static napi_value publish(napi_env env, napi_callback_info cb) {
  try {
    size_t argc = 4; napi_value args[4];
    check(napi_get_cb_info(env, cb, &argc, args, nullptr, nullptr) == napi_ok && argc == 4);
    auto source = pathArg(env, args[0]), destination = pathArg(env, args[1]);
    check(source != destination && source.substr(0, source.find_last_of(L'\\')) == destination.substr(0, destination.find_last_of(L'\\')));
    Handles held; ancestors(source, held);
    check(!held.values.empty() && privateAcl(held.values.back()));
    HANDLE file = CreateFileW(source.c_str(), FILE_READ_ATTRIBUTES | READ_CONTROL | DELETE | GENERIC_WRITE,
      FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING,
      FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
    check(file != INVALID_HANDLE_VALUE); held.values.push_back(file);
    auto opened = info(file);
    check(!(opened.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) && opened.nNumberOfLinks == 1 && privateAcl(file));
    double volume = 0;
    check(napi_get_value_double(env, args[3], &volume) == napi_ok && std::isfinite(volume) && volume >= 0 && volume <= 4294967295.0 && volume == opened.dwVolumeSerialNumber);
    size_t length = 0;
    check(napi_get_value_string_utf8(env, args[2], nullptr, 0, &length) == napi_ok && length > 0 && length <= 20);
    std::vector<char> encoded(length + 1);
    check(napi_get_value_string_utf8(env, args[2], encoded.data(), encoded.size(), &length) == napi_ok);
    unsigned long long expected = 0;
    for (size_t i = 0; i < length; ++i) {
      check(encoded[i] >= '0' && encoded[i] <= '9'); unsigned digit = encoded[i] - '0';
      check(expected <= (ULLONG_MAX - digit) / 10); expected = expected * 10 + digit;
    }
    auto actual = (static_cast<unsigned long long>(opened.nFileIndexHigh) << 32) | opened.nFileIndexLow;
    check(expected == actual && destination.size() <= 32760 && FlushFileBuffers(file));
    size_t bytes = sizeof(FILE_RENAME_INFO) + destination.size() * sizeof(wchar_t);
    std::vector<BYTE> storage(bytes);
    auto rename = reinterpret_cast<FILE_RENAME_INFO*>(storage.data());
    rename->ReplaceIfExists = FALSE; rename->RootDirectory = nullptr;
    rename->FileNameLength = static_cast<DWORD>(destination.size() * sizeof(wchar_t));
    std::memcpy(rename->FileName, destination.data(), rename->FileNameLength);
    if (!SetFileInformationByHandle(file, FileRenameInfo, rename, static_cast<DWORD>(bytes))) {
      DWORD error = GetLastError();
      napi_throw_error(env, error == ERROR_FILE_EXISTS || error == ERROR_ALREADY_EXISTS ? "EEXIST" : "EPRIVATEPUBLISH", "Private publication failed; retain the original intent and query its receipt");
      return nullptr;
    }
    check(FlushFileBuffers(file));
    auto published = info(file); check(published.dwVolumeSerialNumber == opened.dwVolumeSerialNumber && published.nFileIndexHigh == opened.nFileIndexHigh && published.nFileIndexLow == opened.nFileIndexLow);
    napi_value result; check(napi_get_undefined(env, &result) == napi_ok); return result;
  } catch (const std::exception& error) { napi_throw_error(env, "EPRIVATEPUBLISH", error.what()); return nullptr; }
}
static napi_value init(napi_env env, napi_value exports) {
  napi_value fn; napi_create_function(env, "publish", NAPI_AUTO_LENGTH, publish, nullptr, &fn);
  napi_set_named_property(env, exports, "publish", fn); return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
