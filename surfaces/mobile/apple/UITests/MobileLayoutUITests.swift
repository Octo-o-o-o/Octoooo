import XCTest
final class MobileLayoutUITests: XCTestCase {
 @MainActor private func navigate(_ title: String, in app: XCUIApplication) {
  let trigger=app.buttons["page-menu"]
  XCTAssertTrue(trigger.isHittable);trigger.tap()
  let item=app.collectionViews.buttons.matching(NSPredicate(format:"label == %@",title)).firstMatch
  XCTAssertTrue(item.waitForExistence(timeout:5));XCTAssertTrue(item.isHittable);item.tap()
  let selected=NSPredicate(format:"label == %@", "切换页面，当前" + title)
  expectation(for:selected,evaluatedWith:trigger);waitForExpectations(timeout:5)

 }
 override func setUp() { continueAfterFailure = false }
 @MainActor func testFocusHomeKeepsVoiceExplicitAndOldPagesReachable() {
  let app=XCUIApplication()
  app.launchArguments=["--scenario","empty","--tab","standby"]
  app.launch()
  if app.buttons["其他功能"].exists && !app.buttons["page-menu"].exists {
   app.buttons["其他功能"].tap();app.buttons["返回原首页"].tap()
  }
  XCTAssertTrue(app.buttons["page-menu"].waitForExistence(timeout:10))
  app.buttons["page-menu"].tap()
  app.buttons["体验当前意图首页"].tap()
  XCTAssertTrue(app.descendants(matching:.any)["focus-home"].waitForExistence(timeout:10))
  XCTAssertFalse(app.buttons["page-menu"].exists)
  let microphone=app.buttons.matching(NSPredicate(format:"label == %@","开始本机语音草稿")).firstMatch
  XCTAssertTrue(microphone.waitForExistence(timeout:5))
  XCTAssertTrue(microphone.isHittable)
  XCTAssertGreaterThanOrEqual(microphone.frame.height,64)
  XCTAssertFalse(app.staticTexts["正在本机识别；结束后先核对文字"].exists)
  let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="focus-home-explicit-voice";shot.lifetime = .keepAlways;add(shot)
  app.buttons["其他功能"].tap()
  app.buttons["返回原首页"].tap()
  XCTAssertTrue(app.buttons["page-menu"].waitForExistence(timeout:5))
  app.terminate()
 }
 @MainActor func testAllPagesAndConnectionStates() {
  let app=XCUIApplication()
  for state in ["unpaired","verifying","pairing","offline","revoked","empty","no-permission","attention","long-content"] {
   app.launchArguments=["--scenario",state,"--tab","standby"];app.launch()
   for title in ["首页","用量","事项","消耗","设置"] {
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
  let app=XCUIApplication();app.launchArguments=["--scenario","unpaired","--tab","inbox"];app.launch()
  for title in ["本人共享的事项","成果版本","手表草稿接续","本机草稿与任务输入"] {
   let row=app.buttons[title].firstMatch
   for _ in 0..<4 {if row.isHittable {break};app.swipeUp()}
   XCTAssertTrue(row.exists);row.tap()
   let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="detail-\(title)";shot.lifetime = .keepAlways;add(shot)
   app.navigationBars.buttons.firstMatch.tap()
  }
  XCUIDevice.shared.orientation = .landscapeLeft
  for title in ["首页","用量","事项","消耗","设置"] {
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
   for title in ["设置","用量","事项","消耗","首页"] {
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
  XCTAssertEqual(voice.frame.midX,app.frame.midX,accuracy:4)
  app.buttons["page-menu"].tap()
  XCTAssertTrue(app.buttons["navigate-settings"].waitForExistence(timeout:5))
  let menu=XCTAttachment(screenshot:XCUIScreen.main.screenshot());menu.name="bottom-page-menu";menu.lifetime = .keepAlways;add(menu)
  app.buttons["首页"].firstMatch.tap()
  XCTAssertTrue(voice.isHittable)
  let standby=XCTAttachment(screenshot:XCUIScreen.main.screenshot());standby.name="bottom-standby";standby.lifetime = .keepAlways;add(standby)
  voice.tap();XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout:5))
  XCTAssertTrue(app.buttons["voice-capture-toggle"].exists)
  XCTAssertFalse(app.staticTexts["正在聆听"].exists)
  let card=XCTAttachment(screenshot:XCUIScreen.main.screenshot());card.name="compact-voice";card.lifetime = .keepAlways;add(card)
  app.buttons["voice-keyboard"].tap()
  XCTAssertTrue(app.textFields["voice-text"].waitForExistence(timeout:5) || app.textViews["voice-text"].exists)
  app.buttons["voice-cancel"].tap()
  XCTAssertTrue(voice.waitForExistence(timeout:5))
  navigate("事项",in:app)
  // Rotation coverage lives in testSubpagesAndLandscape, independently of keyboard dismissal.
  app.buttons["page-menu"].tap();app.buttons["navigation-text-input"].tap()
  XCTAssertTrue(app.textFields["voice-text"].waitForExistence(timeout:5) || app.textViews["voice-text"].exists)
  app.buttons["voice-cancel"].tap()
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

 @MainActor func testSilentGatewayTimesOutAndHomeIsNamed() {
  let app=XCUIApplication();app.launchArguments=["--mock-gateway","--endpoint","http://127.0.0.1:19761","--tab","standby"];app.launch()
  XCTAssertTrue(app.staticTexts["正在连接网关"].firstMatch.waitForExistence(timeout:5))
  XCTAssertTrue(app.otherElements["connection-panel-failed"].waitForExistence(timeout:15))
  XCTAssertTrue(app.buttons["state-primary-action"].isHittable)
  XCTAssertEqual(app.buttons["page-menu"].label,"切换页面，当前首页")
  XCTAssertFalse(app.staticTexts["正在验证设备授权"].exists)
  let shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.name="home-connection-timeout";shot.lifetime = .keepAlways;add(shot)
 }

}
