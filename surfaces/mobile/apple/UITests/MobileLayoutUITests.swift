import XCTest
import Network
// Accessed only on the silent listener's serial queue, including cleanup.
private final class SilentConnections: @unchecked Sendable { var values=[NWConnection]() }
final class MobileLayoutUITests: XCTestCase {
 @MainActor private func navigate(_ title: String, in app: XCUIApplication) {
  let tabID: String = switch title {
  case "用量": "tab-usage"
  case "事项": "tab-inbox"
  case "我的": "tab-personal"
  case "消耗": "tab-consumption"
  case "设置": "tab-settings"
  case "待机", "首页": "tab-standby"
  default: "tab-usage"
  }
  if app.buttons["standby-exit"].exists && tabID != "tab-standby" {
   app.buttons["standby-exit"].tap()
  }
  if tabID == "tab-standby" {
   if app.otherElements["lock-screen"].exists { return }
   let railStandby = app.buttons["tab-standby"]
   if railStandby.waitForExistence(timeout: 2), railStandby.isHittable {
    railStandby.tap()
   } else {
    let settings = app.buttons["tab-settings"].firstMatch
    XCTAssertTrue(settings.waitForExistence(timeout: 10))
    settings.tap()
    let enterStandby = app.buttons["settings-enter-standby"]
    for _ in 0..<6 where !enterStandby.isHittable { app.swipeUp() }
    XCTAssertTrue(enterStandby.waitForExistence(timeout: 5))
    enterStandby.tap()
   }
   XCTAssertTrue(app.otherElements["lock-screen"].waitForExistence(timeout: 5))
   return
  }
  let target = app.buttons[tabID].firstMatch
  XCTAssertTrue(target.waitForExistence(timeout: 10))
  target.tap()
  expectation(for: NSPredicate(format: "selected == true"), evaluatedWith: target)
  waitForExpectations(timeout: 5)
 }
 override func setUp() { continueAfterFailure = false }
 @MainActor func testPhysicalLiveGatewaySyncAndReadSurvivesRelaunch() throws {
  let env=ProcessInfo.processInfo.environment
  guard env["ANYVIA_PHYSICAL_BUSINESS"] == "1",
        let id=env["ANYVIA_PHYSICAL_ACTIVITY_ID"],UUID(uuidString:id) != nil,
        let body=env["ANYVIA_PHYSICAL_ACTIVITY_BODY"],!body.isEmpty else {
   throw XCTSkip("Requires an explicitly selected physical device and a dedicated live-gateway activity")
  }
  let app=XCUIApplication();app.launchArguments=[];app.launch()
  func connected() {
   navigate("设置",in:app)
   let status=app.descendants(matching:.any).matching(identifier:"connection-status").firstMatch
   let synced=XCTNSPredicateExpectation(predicate:NSPredicate(format:"label CONTAINS %@","已同步"),object:status)
   XCTAssertEqual(XCTWaiter.wait(for:[synced],timeout:45),.completed)
  }
  connected();navigate("事项",in:app)
  let row=app.buttons["activity-"+id]
  XCTAssertTrue(row.waitForExistence(timeout:30));row.tap()
  XCTAssertTrue(app.staticTexts[body].waitForExistence(timeout:10))
  let read=app.buttons["mark-read"]
  XCTAssertTrue(read.isEnabled);read.tap()
  let committed=XCTNSPredicateExpectation(predicate:NSPredicate(format:"enabled == false"),object:read)
  XCTAssertEqual(XCTWaiter.wait(for:[committed],timeout:15),.completed)
  let first=XCTAttachment(screenshot:XCUIScreen.main.screenshot());first.name="physical-live-read-committed";first.lifetime = .keepAlways;add(first)
  app.terminate();app.launch();connected();navigate("事项",in:app)
  app.buttons["inbox-历史"].tap()
  XCTAssertTrue(row.waitForExistence(timeout:30));row.tap()
  XCTAssertTrue(app.staticTexts[body].waitForExistence(timeout:10));XCTAssertFalse(read.isEnabled)
  let restored=XCTAttachment(screenshot:XCUIScreen.main.screenshot());restored.name="physical-live-read-after-relaunch";restored.lifetime = .keepAlways;add(restored)
 }
 @MainActor func testPhysicalLiveProjectPreservesConversationContext() throws {
  let env=ProcessInfo.processInfo.environment
  guard env["ANYVIA_PHYSICAL_BUSINESS"] == "1",
        let code=env["ANYVIA_PHYSICAL_CONTEXT_CODE"],!code.isEmpty,
        let projectName=env["ANYVIA_PHYSICAL_PROJECT_NAME"],!projectName.isEmpty else {
   throw XCTSkip("Requires an explicitly selected physical device and a dedicated live project grant")
  }
  let app=XCUIApplication();app.launchArguments=[];app.launch();navigate("设置",in:app)
  let status=app.descendants(matching:.any).matching(identifier:"connection-status").firstMatch
  XCTAssertEqual(XCTWaiter.wait(for:[XCTNSPredicateExpectation(predicate:NSPredicate(format:"label CONTAINS %@","已同步"),object:status)],timeout:45),.completed)
  app.buttons["voice-fab"].firstMatch.tap();if app.buttons["voice-expand"].waitForExistence(timeout:2) {app.buttons["voice-expand"].tap()};app.buttons["voice-target"].tap()
  let project=app.buttons.matching(identifier:"project-choice").matching(NSPredicate(format:"label CONTAINS %@",projectName)).firstMatch
  XCTAssertTrue(project.waitForExistence(timeout:30));project.tap()
  XCTAssertFalse(app.staticTexts["project-pending-retained"].exists,"Keep any pre-existing unresolved request; do not overwrite or resend it")
  let completed=app.staticTexts.matching(identifier:"原生轮次已结束")
  XCTAssertEqual(completed.count,0,"Begin a fresh conversation instead of continuing an existing task")
  let field=app.textFields["project-question"]
  func send(_ text:String) {
   XCTAssertTrue(field.waitForExistence(timeout:10));field.tap();field.typeText(text)
   let hide=app.buttons["隐藏键盘"].firstMatch;if hide.exists {hide.tap()}
   let submit=app.buttons["project-send"];XCTAssertTrue(submit.isEnabled);XCTAssertTrue(submit.isHittable);submit.tap()
   XCTAssertTrue(app.staticTexts[text].waitForExistence(timeout:15))
  }
  send("Remember device code "+code+". Reply READY. Do not use tools or access files.")
  let first=XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in MainActor.assumeIsolated {completed.count==1} },object:nil)
  XCTAssertEqual(XCTWaiter.wait(for:[first],timeout:180),.completed)
  send("Reply with the device code followed by GATEWAY_ROUNDTRIP_OK, with a space. Do not use tools or access files.")
  let second=XCTNSPredicateExpectation(predicate:NSPredicate { _,_ in MainActor.assumeIsolated {completed.count==2} },object:nil)
  XCTAssertEqual(XCTWaiter.wait(for:[second],timeout:180),.completed)
  let reply=app.staticTexts.matching(NSPredicate(format:"label CONTAINS %@ AND label CONTAINS %@",code,"GATEWAY_ROUNDTRIP_OK")).firstMatch
  XCTAssertTrue(reply.waitForExistence(timeout:15))
  let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="physical-live-native-project-context";shot.lifetime = .keepAlways;add(shot)
 }
 @MainActor func testConsumptionMenuCanReachSettings() {
  let app=XCUIApplication()
  for state in ["long-content","no-permission"] {
   app.launchArguments=["--scenario",state,"--tab","consumption"];app.launch()
   for _ in 0..<3 {navigate("设置",in:app);navigate("消耗",in:app)}
   app.terminate()
  }
 }
 @MainActor func testFocusHomeKeepsVoiceExplicitAndOldPagesReachable() {
  let app=XCUIApplication()
  app.launchArguments=["--scenario","empty","--tab","settings"]
  app.launch()
  if app.buttons["其他功能"].exists && !app.buttons["tab-settings"].exists {
   app.buttons["其他功能"].tap();app.buttons["返回原首页"].tap()
  }
  navigate("设置", in: app)
  let enableFocus=app.buttons["enable-focus-home"]
  for _ in 0..<4 where !enableFocus.isHittable { app.swipeUp() }
  XCTAssertTrue(enableFocus.waitForExistence(timeout:5))
  enableFocus.tap()
  XCTAssertTrue(app.descendants(matching:.any)["focus-home"].waitForExistence(timeout:10))
  let microphone=app.buttons.matching(NSPredicate(format:"label == %@","开始本机语音草稿")).firstMatch
  XCTAssertTrue(microphone.waitForExistence(timeout:5))
  XCTAssertTrue(microphone.isHittable)
  XCTAssertGreaterThanOrEqual(microphone.frame.height,64)
  XCTAssertFalse(app.staticTexts["正在本机识别；结束后先核对文字"].exists)
  let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="focus-home-explicit-voice";shot.lifetime = .keepAlways;add(shot)
  app.buttons["其他功能"].tap()
  app.buttons["返回原首页"].tap()
  XCTAssertTrue(app.buttons["tab-usage"].waitForExistence(timeout:5))
  app.terminate()
 }
 @MainActor func testAllPagesAndConnectionStates() {
  let app=XCUIApplication()
  for state in ["unpaired","verifying","pairing","offline","revoked","empty","no-permission","attention","long-content"] {
   app.launchArguments=["--scenario",state,"--tab","usage"];app.launch()
   for title in ["用量","事项","我的","消耗","设置","待机"] {
    navigate(title, in: app)
    let voice=app.buttons["voice-fab"].firstMatch
    XCTAssertTrue(voice.waitForExistence(timeout:5));XCTAssertTrue(voice.isHittable)
    XCTAssertGreaterThanOrEqual(voice.frame.height,44);XCTAssertGreaterThan(voice.frame.midY,app.frame.height*0.55)
    XCTAssertLessThanOrEqual(voice.frame.maxX,app.frame.maxX)
    if title=="用量" && state=="verifying" {XCTAssertTrue(app.staticTexts["正在验证设备授权"].exists);XCTAssertFalse(app.staticTexts["还没有用量采样"].exists)}
    let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="\(state)-\(title)";shot.lifetime = .keepAlways;add(shot)
   };app.terminate()
  }
 }
 @MainActor func testLargeTextDarkAndVoice() {
  let app=XCUIApplication();app.launchArguments=["--scenario","long-content","--tab","inbox","--ui-dark","-UIPreferredContentSizeCategoryName","UICTContentSizeCategoryAccessibilityXXXL"];app.launch()
  XCTAssertTrue(app.buttons["voice-fab"].waitForExistence(timeout:5));let before=XCTAttachment(screenshot:XCUIScreen.main.screenshot());before.name="dark-large-inbox";before.lifetime = .keepAlways;add(before)
  app.buttons["voice-fab"].tap();XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout:5));let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="dark-large-voice";shot.lifetime = .keepAlways;add(shot);app.buttons["voice-cancel"].tap()
 }
 @MainActor func testSubpagesAndLandscape() {
  let app=XCUIApplication();app.launchArguments=["--scenario","unpaired","--tab","personal"];app.launch()
  XCTAssertTrue(app.descendants(matching:.any)["personal-device-input"].waitForExistence(timeout:5))
  XCTAssertTrue(app.descendants(matching:.any)["personal-device-artifacts"].exists || app.descendants(matching:.any)["personal-device-summary"].exists)
  let personalShot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());personalShot.name="personal-tab";personalShot.lifetime = .keepAlways;add(personalShot)
  XCUIDevice.shared.orientation = .landscapeLeft
  for title in ["用量","事项","我的","消耗","设置"] {
   navigate(title, in: app);XCTAssertTrue(app.buttons["voice-fab"].firstMatch.isHittable)
   let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="landscape-\(title)";shot.lifetime = .keepAlways;add(shot)
  }
  XCUIDevice.shared.orientation = .portrait
 }

 @MainActor func testWebsiteThemesPersist() {
  let app=XCUIApplication();app.launchArguments=["--scenario","attention","--tab","settings"];app.launch()
  for theme in ["Dark · 深色","Light · 浅色"] {
   navigate("设置", in: app)
   let picker=app.segmentedControls["theme-picker"]
   XCTAssertTrue(picker.waitForExistence(timeout:5));picker.buttons[theme].tap()
   XCTAssertTrue(picker.buttons[theme].isSelected)
   for title in ["设置","用量","事项","我的","消耗","待机"] {
    navigate(title, in: app)
    let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="theme-\(theme)-\(title)";shot.lifetime = .keepAlways;add(shot)
   }
   app.terminate();app.launch()
   XCTAssertTrue(app.segmentedControls["theme-picker"].waitForExistence(timeout:5))
   XCTAssertTrue(app.segmentedControls["theme-picker"].buttons[theme].isSelected)
  }
 }


 @MainActor func testAdaptiveNavigationAndVoice() {
  let app=XCUIApplication();app.launchArguments=["--scenario","long-content","--tab","inbox"];app.launch()
  let voice=app.buttons["voice-fab"].firstMatch
  XCTAssertTrue(voice.waitForExistence(timeout:10))
  XCTAssertGreaterThanOrEqual(voice.frame.height,44)
  for tabID in ["tab-usage","tab-inbox","tab-personal","tab-consumption","tab-settings"] {
   XCTAssertTrue(app.buttons[tabID].firstMatch.exists)
  }
  if app.frame.width >= 680 {
   XCTAssertTrue(app.descendants(matching:.any)["rail-brand"].exists)
   XCTAssertGreaterThan(voice.frame.midX,app.frame.midX)
   voice.tap()
   XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout:5))
   XCTAssertTrue(app.textFields["voice-text"].waitForExistence(timeout:5) || app.textViews["voice-text"].exists)
   let inlineShot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());inlineShot.name="wide-inline-voice";inlineShot.lifetime = .keepAlways;add(inlineShot)
   app.buttons["voice-cancel"].tap()
  } else {
   XCTAssertEqual(voice.frame.midX,app.frame.midX,accuracy:4)
   navigate("待机", in: app)
   XCTAssertTrue(voice.isHittable)
   let standby=XCTAttachment(screenshot:XCUIScreen.main.screenshot());standby.name="bottom-standby";standby.lifetime = .keepAlways;add(standby)
   navigate("事项", in: app)
   voice.tap();XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout:5))
   XCTAssertTrue(app.buttons["voice-capture-toggle"].exists)
   XCTAssertFalse(app.staticTexts["正在聆听"].exists)
   let card=XCTAttachment(screenshot:XCUIScreen.main.screenshot());card.name="compact-voice";card.lifetime = .keepAlways;add(card)
   app.buttons["voice-keyboard"].tap()
   XCTAssertTrue(app.textFields["voice-text"].waitForExistence(timeout:5) || app.textViews["voice-text"].exists)
   app.buttons["voice-cancel"].tap()
  }
  XCTAssertTrue(voice.waitForExistence(timeout:5))
 }
 @MainActor func testRecordingControlsRemainVisible() {
  let app=XCUIApplication()
  for expanded in [false,true] {
   for cancel in [false,true] {
    app.launchArguments=["--scenario","empty","--tab","inbox","--voice-preview-recording"]
    if expanded {app.launchArguments.append("--voice-preview-expanded")}
    app.launch();app.buttons["voice-fab"].tap()
    let stop=app.buttons.matching(NSPredicate(format:"label == %@","停止并发送")).firstMatch
    XCTAssertTrue(stop.waitForExistence(timeout:5));XCTAssertTrue(stop.isHittable)
    let cancelButton=app.buttons["voice-record-cancel"]
    XCTAssertTrue(cancelButton.isHittable)
    let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name=expanded ? "full-recording-controls" : "compact-recording-controls";shot.lifetime = .keepAlways;add(shot)
    if cancel {
     cancelButton.tap()
     XCTAssertTrue(app.staticTexts["已取消，没有发送"].waitForExistence(timeout:5) || !cancelButton.exists)
    } else {stop.tap()}
    XCTAssertTrue(app.buttons.matching(NSPredicate(format:"label == %@","开始说话")).firstMatch.waitForExistence(timeout:5))
    XCTAssertFalse(cancelButton.exists)
    app.buttons["voice-cancel"].tap();app.terminate()
   }
  }
 }

 @MainActor func testReplyCopyAndAutoSpeakPreference() {
  let app=XCUIApplication();app.launchArguments=["--scenario","empty","--tab","settings"];app.launch()
  let toggle=app.switches["settings-auto-speak"]
  for _ in 0..<4 { if toggle.isHittable {break};app.swipeUp() }
  XCTAssertTrue(toggle.isHittable)
  if toggle.value as? String != "1" {toggle.coordinate(withNormalizedOffset:CGVector(dx:0.92,dy:0.5)).tap()}
  expectation(for:NSPredicate(format:"value == %@","1"),evaluatedWith:toggle);waitForExpectations(timeout:5)
  navigate("用量",in:app)
  app.terminate();app.launch()
  for _ in 0..<4 { if toggle.isHittable {break};app.swipeUp() }
  XCTAssertEqual(toggle.value as? String,"1");toggle.coordinate(withNormalizedOffset:CGVector(dx:0.92,dy:0.5)).tap()
  app.terminate();app.launchArguments=["--scenario","empty","--tab","inbox","--voice-preview-replies","--voice-preview-muted"];app.launch()
  app.buttons["voice-fab"].tap()
  let secondPlay=app.buttons["reply-play-reply-two"]
  XCTAssertTrue(secondPlay.waitForExistence(timeout:5));secondPlay.tap()
  XCTAssertEqual(secondPlay.label,"停止朗读")
  XCTAssertTrue(app.staticTexts["媒体音量为 0，请调大音量"].waitForExistence(timeout:2))
  XCTAssertEqual(app.buttons["reply-play-reply-one"].label,"朗读这条回复")
  secondPlay.tap()
  XCTAssertEqual(secondPlay.label,"朗读这条回复")
  let copy=app.buttons["reply-copy-reply-one"]
  XCTAssertTrue(copy.waitForExistence(timeout:5));XCTAssertTrue(copy.isHittable);copy.tap()
  XCTAssertEqual(copy.label,"已复制")
  let field=app.textFields["voice-text"]
  field.tap();field.press(forDuration:1.1)
  let pasteCN=app.descendants(matching:.any).matching(NSPredicate(format:"label == %@","粘贴")).firstMatch,pasteEN=app.descendants(matching:.any).matching(NSPredicate(format:"label == %@","Paste")).firstMatch
  let paste=pasteCN.waitForExistence(timeout:3) ? pasteCN : pasteEN
  XCTAssertTrue(paste.waitForExistence(timeout:3));paste.tap()
  XCTAssertEqual(field.value as? String,"第一条回复的复制验证。")
  let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="reply-copy-pasted";shot.lifetime = .keepAlways;add(shot)
 }

 @MainActor func testSilentGatewayTimesOutAndHomeIsNamed() async throws {
  let queue=DispatchQueue(label:"anyvia.ui.silent-gateway")
  let parameters=NWParameters.tcp
  parameters.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:.any)
  let listener=try NWListener(using:parameters)
  let ready=expectation(description:"Silent TCP listener is accepting connections")
  let connections=SilentConnections()
  listener.newConnectionHandler={ connection in connections.values.append(connection);connection.start(queue:queue) }
  listener.stateUpdateHandler={ state in if case .ready=state {ready.fulfill()} }
  listener.start(queue:queue)
  defer {queue.sync {listener.cancel();connections.values.forEach {$0.cancel()}}}
  await fulfillment(of:[ready],timeout:5)
  let port=try XCTUnwrap(listener.port)
  let app=XCUIApplication();app.launchArguments=["--mock-gateway","--endpoint","http://127.0.0.1:\(port.rawValue)","--tab","standby"];app.launch()
  XCTAssertTrue(app.staticTexts["正在连接网关"].firstMatch.waitForExistence(timeout:5))
  XCTAssertTrue(app.otherElements["connection-panel-failed"].waitForExistence(timeout:15))
  XCTAssertTrue(app.buttons["state-primary-action"].isHittable)
  XCTAssertTrue(app.otherElements["lock-screen"].exists)
  XCTAssertFalse(app.staticTexts["正在验证设备授权"].exists)
  let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="home-connection-timeout";shot.lifetime = .keepAlways;add(shot)
 }

}
