import Foundation
import Security
func packagedLocalUnlockBroker() -> DesktopLocalUnlockBroker? {
    let bundle=Bundle.main
    guard let resources=bundle.resourceURL else{return nil}
    // Missing product manifest means unavailable; ordinary CLI/external Gateway never gets a broker.
    let path=resources.appendingPathComponent("local-unlock-package.json")
    guard let data=try? Data(contentsOf:path),data.count<=4096,
          let manifest=(try? JSONSerialization.jsonObject(with:data)) as? [String:String],
          Set(manifest.keys)==["helperSHA256","helperRequirement"],
          let hash=manifest["helperSHA256"],let requirement=manifest["helperRequirement"],!requirement.isEmpty else{return nil}
    var own:SecStaticCode?
    guard SecStaticCodeCreateWithPath(bundle.bundleURL as CFURL,[],&own)==errSecSuccess,let own,
          SecStaticCodeCheckValidity(own,SecCSFlags(rawValue:kSecCSStrictValidate|kSecCSCheckAllArchitectures),nil)==errSecSuccess else{return nil}
    let helper=resources.appendingPathComponent("LocalUnlockHelper.app/Contents/MacOS/AnyviaLocalUnlockHelper")
    return DesktopLocalUnlockBroker(helper:LocalUnlockHelperClient(executable:helper,sha256:hash,codeRequirement:requirement))
}
