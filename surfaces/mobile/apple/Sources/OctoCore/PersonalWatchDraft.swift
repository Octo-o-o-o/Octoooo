import Foundation
public struct PersonalWatchDraft:Codable,Sendable,Equatable,Identifiable {
 public let version:Int
 public let id:UUID
 public let text:String
 public let createdAt:Double
 public let expiresAt:Double
 public let purpose:String
 public init(text:String,now:Date=Date())throws{
  version=1;id=UUID();self.text=text;createdAt=now.timeIntervalSince1970*1000;expiresAt=createdAt+86400000;purpose="unbound_local_draft_only";try validate(now:now);guard try JSONEncoder().encode(self).count<=20000 else{throw PersonalSummaryError.oversized}
 }
 public func validate(now:Date=Date())throws{
  let time=now.timeIntervalSince1970*1000
  guard version==1,purpose=="unbound_local_draft_only",!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,text.utf8.count<=12000,createdAt.isFinite,expiresAt.isFinite,createdAt<=time+60000,createdAt>0,expiresAt>time,expiresAt-createdAt>0,expiresAt-createdAt<=86400000 else{throw PersonalSummaryError.invalid}
 }
 public static func decode(_ bytes:Data,now:Date=Date())throws->PersonalWatchDraft {guard bytes.count<=20000 else{throw PersonalSummaryError.oversized};let value=try JSONDecoder().decode(Self.self,from:bytes);try value.validate(now:now);return value}
}
