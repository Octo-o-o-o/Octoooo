#include <node_api.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include <stdbool.h>

/* Called synchronously before importing Gateway or creating any child/worker.
 * Failure terminates this bootstrap: continuing with partially detached stdio
 * would expose the broker. No path, descriptor or destination is caller chosen. */
static bool taken = false;
static napi_value take(napi_env env, napi_callback_info info) {
  (void)info;
  if (taken) { napi_throw_error(env, NULL, "Private descriptors already detached"); return NULL; }
  taken = true;
  struct stat input, output, errors;
  if (fstat(0, &input) || fstat(1, &output) || fstat(2, &errors) ||
      !S_ISFIFO(input.st_mode) || !S_ISFIFO(output.st_mode) ||
      (errors.st_dev == output.st_dev && errors.st_ino == output.st_ino)) _exit(78);
  int read_fd = fcntl(0, F_DUPFD_CLOEXEC, 3);
  int write_fd = fcntl(1, F_DUPFD_CLOEXEC, 3);
  int null_fd = open("/dev/null", O_RDONLY | O_CLOEXEC);
  if (read_fd < 0 || write_fd < 0 || null_fd < 0 ||
      dup2(null_fd, 0) < 0 || dup2(2, 1) < 0) _exit(78);
  close(null_fd);
  napi_value result, value;
  if (napi_create_object(env, &result) != napi_ok ||
      napi_create_int32(env, read_fd, &value) != napi_ok ||
      napi_set_named_property(env, result, "readFd", value) != napi_ok ||
      napi_create_int32(env, write_fd, &value) != napi_ok ||
      napi_set_named_property(env, result, "writeFd", value) != napi_ok) _exit(78);
  return result;
}
static napi_value init(napi_env env, napi_value exports) {
  napi_value fn;
  if (napi_create_function(env, "take", NAPI_AUTO_LENGTH, take, NULL, &fn) != napi_ok ||
      napi_set_named_property(env, exports, "take", fn) != napi_ok) return NULL;
  return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
