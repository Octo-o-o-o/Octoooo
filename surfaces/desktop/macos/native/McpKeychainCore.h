#import <Foundation/Foundation.h>
#import <Security/Security.h>
NS_ASSUME_NONNULL_BEGIN
// Synchronous OS primitive: invoke only on the dedicated helper process/work queue.
@interface AnyviaMcpKeychainCore : NSObject
- (nullable instancetype)initWithAccessGroup:(NSString *)group;
- (OSStatus)store:(NSData *)key account:(NSString *)account;
- (OSStatus)load:(NSString *)account output:(NSData *_Nullable *_Nonnull)output;
- (OSStatus)remove:(NSString *)account;
#ifdef ANYVIA_SYNTHETIC_KEYCHAIN_TEST
- (instancetype)initWithSyntheticKeychain:(SecKeychainRef)keychain;
#endif
@end
NS_ASSUME_NONNULL_END
