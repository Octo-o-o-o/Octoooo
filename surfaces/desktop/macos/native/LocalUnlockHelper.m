#import "KeychainCore.h"
#include <unistd.h>
#include <sys/stat.h>
static void clearBytes(void *buffer, size_t size) { volatile unsigned char *p = buffer; while (size--) *p++ = 0; }
#ifndef ANYVIA_KEYCHAIN_ACCESS_GROUP
#define ANYVIA_KEYCHAIN_ACCESS_GROUP ""
#endif
#ifndef ANYVIA_PARENT_REQUIREMENT
#define ANYVIA_PARENT_REQUIREMENT ""
#endif
static BOOL trustedParent(void) {
  NSString *source = @ANYVIA_PARENT_REQUIREMENT;
  if (!source.length || getppid() <= 1) return NO;
  SecRequirementRef requirement = NULL; SecCodeRef code = NULL;
  OSStatus status = SecRequirementCreateWithString((__bridge CFStringRef)source, kSecCSDefaultFlags, &requirement);
  if (status == errSecSuccess) status = SecCodeCopyGuestWithAttributes(NULL, (__bridge CFDictionaryRef)@{(__bridge id)kSecGuestAttributePid:@(getppid())}, kSecCSDefaultFlags, &code);
  if (status == errSecSuccess) status = SecCodeCheckValidity(code, kSecCSStrictValidate, requirement);
  if (code) CFRelease(code); if (requirement) CFRelease(requirement); return status == errSecSuccess;
}
static void reply(NSString *state, OSStatus status, NSData *key) {
  NSMutableDictionary *value = [@{@"version":@1,@"state":state,@"osStatus":@(status)} mutableCopy];
  if (key) value[@"key"] = [key base64EncodedStringWithOptions:0];
  NSData *bytes = [NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
  if (bytes.length < 1024) { fwrite(bytes.bytes, 1, bytes.length, stdout); fputc('\n', stdout); fflush(stdout); }
}
int main(void) { @autoreleasepool {
  // Build defaults are unavailable. No Keychain calls occur before code identity checks.
  if (!trustedParent()) { reply(@"unavailable", errSecMissingEntitlement, nil); return 3; }
  AnyviaKeychainCore *core = [[AnyviaKeychainCore alloc] initWithAccessGroup:@ANYVIA_KEYCHAIN_ACCESS_GROUP];
  if (!core) { reply(@"unavailable", errSecMissingEntitlement, nil); return 3; }
  struct stat input; if (fstat(STDIN_FILENO, &input) || !S_ISFIFO(input.st_mode)) { reply(@"invalid_request", errSecParam, nil); return 2; }
  alarm(15); // Bounded one-shot child; a killed store has unknown outcome and requires ledger reconciliation.
  unsigned char raw[4097] = {0}; size_t used = 0; ssize_t n;
  while (used < sizeof(raw) && (n = read(STDIN_FILENO, raw + used, sizeof(raw)-used)) > 0) used += (size_t)n;
  if (used == 0 || used > 4096) { clearBytes(raw,sizeof(raw)); reply(@"invalid_request",errSecParam,nil); return 2; }
  NSData *wire = [NSData dataWithBytesNoCopy:raw length:used freeWhenDone:NO];
  NSDictionary *r = [NSJSONSerialization JSONObjectWithData:wire options:0 error:nil];
  clearBytes(raw,sizeof(raw));
  if (![r isKindOfClass:NSDictionary.class] || ![r[@"version"] isEqual:@1] || ![r[@"ownerId"] isEqual:@"owner"] || ![r[@"nodeId"] isKindOfClass:NSString.class] || ![r[@"registrationId"] isKindOfClass:NSString.class]) { reply(@"invalid_request",errSecParam,nil); return 2; }
  NSUUID *node = [[NSUUID alloc] initWithUUIDString:r[@"nodeId"]], *registration = [[NSUUID alloc] initWithUUIDString:r[@"registrationId"]];
  if (!node || !registration) { reply(@"invalid_request",errSecParam,nil); return 2; }
  NSString *account = [NSString stringWithFormat:@"v1:%@:owner:%@",node.UUIDString.lowercaseString,registration.UUIDString.lowercaseString];
  NSString *operation = r[@"operation"]; OSStatus status = errSecParam; NSData *key = nil;
  NSSet *expected = [NSSet setWithArray:[operation isEqual:@"store"] ? @[@"version",@"operation",@"nodeId",@"ownerId",@"registrationId",@"key"] : @[@"version",@"operation",@"nodeId",@"ownerId",@"registrationId"]];
  if (![[NSSet setWithArray:r.allKeys] isEqual:expected]) { reply(@"invalid_request",errSecParam,nil); return 2; }
  if ([operation isEqual:@"store"] && [r[@"key"] isKindOfClass:NSString.class]) {
    NSMutableData *material = [[[NSData alloc] initWithBase64EncodedString:r[@"key"] options:0] mutableCopy];
    status = [core store:material account:account]; if (material.length) clearBytes(material.mutableBytes,material.length);
  } else if ([operation isEqual:@"load"]) status = [core load:account output:&key];
  else if ([operation isEqual:@"remove"]) status = [core remove:account];
  NSString *state = status == errSecSuccess ? @"ok" : status == errSecItemNotFound ? @"not_found" : status == errSecDuplicateItem ? @"conflict" : status == errSecInteractionNotAllowed ? @"interaction_required" : @"unavailable";
  reply(state,status,key); return status == errSecSuccess || status == errSecItemNotFound ? 0 : 3;
} }
