#include <node_api.h>
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <poll.h>
#include <fcntl.h>
#include <unistd.h>
#include <errno.h>
#include <arpa/inet.h>
#ifndef ANYVIA_PARENT_REQUIREMENT
#define ANYVIA_PARENT_REQUIREMENT ""
#endif
static void clearBytes(void *buffer, size_t size) { volatile unsigned char *p = buffer; while(size--) *p++ = 0; }
static bool ready = false, failed = false;
static bool trusted(void) {
  NSString *source = @ANYVIA_PARENT_REQUIREMENT;
  if (!source.length || getppid() <= 1) return false;
  SecRequirementRef requirement = NULL; SecCodeRef code = NULL;
  OSStatus status = SecRequirementCreateWithString((__bridge CFStringRef)source, 0, &requirement);
  if (!status) status = SecCodeCopyGuestWithAttributes(NULL, (__bridge CFDictionaryRef)@{(__bridge id)kSecGuestAttributePid:@(getppid())}, 0, &code);
  if (!status) status = SecCodeCheckValidity(code, kSecCSStrictValidate, requirement);
  if (code) CFRelease(code); if (requirement) CFRelease(requirement);
  return status == errSecSuccess;
}
static bool transfer(void *bytes, size_t count, bool writing) {
  // Each frame is <=4096B. Absolute deadline prevents a trickling peer from
  // retaining a synchronous Node call indefinitely.
  NSTimeInterval deadline = NSProcessInfo.processInfo.systemUptime + 18.0;
  unsigned char *p = bytes;
  while (count) {
    int remaining = (int)((deadline - NSProcessInfo.processInfo.systemUptime) * 1000);
    if (remaining <= 0) return false;
    struct pollfd pollfd = {3, writing ? POLLOUT : POLLIN, 0};
    int rc = poll(&pollfd, 1, remaining);
    if (rc < 0 && errno == EINTR) continue;
    if (rc <= 0 || (pollfd.revents & (POLLERR | POLLNVAL))) return false;
    ssize_t n = writing ? send(3, p, count, 0) : recv(3, p, count, 0);
    if (n < 0 && (errno == EINTR || errno == EAGAIN)) continue;
    if (n <= 0) return false;
    p += n; count -= (size_t)n;
  }
  return true;
}
static napi_value request(napi_env env, napi_callback_info info) {
  size_t argc = 1; napi_value input; void *bytes; size_t length;
  if (failed || napi_get_cb_info(env, info, &argc, &input, NULL, NULL) != napi_ok || argc != 1 || napi_get_buffer_info(env, input, &bytes, &length) != napi_ok || !length || length > 4096) goto error;
  if (!ready) {
    struct stat st; int flags = fcntl(3, F_GETFD), one = 1;
    if (!trusted() || fstat(3, &st) || !S_ISSOCK(st.st_mode) || flags < 0 || fcntl(3, F_SETFD, flags | FD_CLOEXEC) || setsockopt(3, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one))) goto error;
    int status = fcntl(3, F_GETFL);
    if (status < 0 || fcntl(3, F_SETFL, status | O_NONBLOCK)) goto error;
    ready = true;
  }
  uint32_t size = htonl((uint32_t)length);
  if (!transfer(&size, 4, true) || !transfer(bytes, length, true) || !transfer(&size, 4, false)) goto error;
  length = ntohl(size); if (!length || length > 1024) goto error;
  unsigned char reply[1024] = {0};
  if (!transfer(reply, length, false)) { clearBytes(reply, sizeof(reply)); goto error; }
  napi_value result;
  napi_status status = napi_create_buffer_copy(env, length, reply, NULL, &result);
  clearBytes(reply, sizeof(reply));
  if (status != napi_ok) goto error;
  return result;
error:
  failed = true; if (ready) { close(3); ready = false; }
  napi_throw_error(env, NULL, "Signed MCP credential channel unavailable; operation outcome may be unknown"); return NULL;
}
static napi_value available(napi_env env, napi_callback_info info) {
  (void)info; struct stat st; napi_value value;
  bool ok = !failed && trusted() && !fstat(3, &st) && S_ISSOCK(st.st_mode);
  if (ok) { int flags = fcntl(3, F_GETFD); ok = flags >= 0 && fcntl(3, F_SETFD, flags | FD_CLOEXEC) == 0; }
  napi_get_boolean(env, ok, &value); return value;
}
static napi_value init(napi_env env, napi_value exports) {
  napi_value fn; if (napi_create_function(env, "request", NAPI_AUTO_LENGTH, request, NULL, &fn) != napi_ok || napi_set_named_property(env, exports, "request", fn) != napi_ok) return NULL;
  if (napi_create_function(env, "available", NAPI_AUTO_LENGTH, available, NULL, &fn) != napi_ok || napi_set_named_property(env, exports, "available", fn) != napi_ok) return NULL; return exports;
}
NAPI_MODULE(NODE_GYP_MODULE_NAME, init)
