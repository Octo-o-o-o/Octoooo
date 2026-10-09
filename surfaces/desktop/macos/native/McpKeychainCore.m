#import "McpKeychainCore.h"
#import <Security/SecTask.h>
#import <LocalAuthentication/LocalAuthentication.h>
@implementation AnyviaMcpKeychainCore {
  NSString *_group;
#ifdef ANYVIA_SYNTHETIC_KEYCHAIN_TEST
  SecKeychainRef _synthetic;
#endif
}
- (nullable instancetype)initWithAccessGroup:(NSString *)group {
  if (!group.length || group.length > 200) return nil;
  SecTaskRef task = SecTaskCreateFromSelf(NULL);
  if (!task) return nil;
  CFTypeRef value = SecTaskCopyValueForEntitlement(task, CFSTR("keychain-access-groups"), NULL);
  CFRelease(task);
  BOOL allowed = value && CFGetTypeID(value) == CFArrayGetTypeID() && [(__bridge NSArray *)value containsObject:group];
  if (value) CFRelease(value);
  if (!allowed) return nil; // Never probe a user's DP keychain to infer eligibility.
  if ((self = [super init])) _group = [group copy];
  return self;
}
#ifdef ANYVIA_SYNTHETIC_KEYCHAIN_TEST
- (instancetype)initWithSyntheticKeychain:(SecKeychainRef)keychain {
  if (!keychain) return nil;
  if ((self = [super init])) _synthetic = (SecKeychainRef)CFRetain(keychain);
  return self;
}
- (void)dealloc { if (_synthetic) CFRelease(_synthetic); }
#endif
- (NSMutableDictionary *)query:(NSString *)account {
  if (!account.length || account.length > 160) return nil;
  LAContext *context = [LAContext new]; context.interactionNotAllowed = YES;
  NSMutableDictionary *q = [@{(__bridge id)kSecClass:(__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService:@"com.anyvia.mcp.credentials.v1",
    (__bridge id)kSecAttrAccount:account,
    (__bridge id)kSecUseAuthenticationContext:context} mutableCopy];
#ifdef ANYVIA_SYNTHETIC_KEYCHAIN_TEST
  if (_synthetic) { q[(__bridge id)kSecMatchSearchList] = @[(__bridge id)_synthetic]; return q; }
#endif
  q[(__bridge id)kSecUseDataProtectionKeychain] = @YES;
  q[(__bridge id)kSecAttrAccessGroup] = _group;
  q[(__bridge id)kSecAttrSynchronizable] = @NO;
  return q;
}
- (OSStatus)store:(NSData *)key account:(NSString *)account {
  if (key.length != 32) return errSecParam;
  NSMutableDictionary *q = [self query:account]; if (!q) return errSecParam;
#ifdef ANYVIA_SYNTHETIC_KEYCHAIN_TEST
  if (_synthetic) { [q removeObjectForKey:(__bridge id)kSecMatchSearchList]; q[(__bridge id)kSecUseKeychain] = (__bridge id)_synthetic; }
  else
#endif
  q[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleWhenUnlockedThisDeviceOnly;
  q[(__bridge id)kSecValueData] = key;
  return SecItemAdd((__bridge CFDictionaryRef)q, NULL); // Duplicate is a conflict, never overwrite.
}
- (OSStatus)load:(NSString *)account output:(NSData **)output {
  *output = nil; NSMutableDictionary *q = [self query:account]; if (!q) return errSecParam;
  q[(__bridge id)kSecReturnData] = @YES; q[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;
  CFTypeRef result = NULL; OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)q, &result);
  if (status == errSecSuccess) {
    if (!result || CFGetTypeID(result) != CFDataGetTypeID() || CFDataGetLength((CFDataRef)result) != 32) status = errSecDecode;
    else *output = [(__bridge NSData *)result copy];
  }
  if (result) CFRelease(result); return status;
}
- (OSStatus)remove:(NSString *)account { NSMutableDictionary *q = [self query:account]; return q ? SecItemDelete((__bridge CFDictionaryRef)q) : errSecParam; }
@end
