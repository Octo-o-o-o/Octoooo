import XCTest
@testable import OctoCore

final class ReplySpeechPreferenceTests: XCTestCase {
    func testDisabledPreferenceBlocksGatewayRepliesAndActionResults() {
        for kind in ["reply", "action_result"] {
            let cue = SpeechCue.auto(turn: "turn", resultKind: kind, opaqueRef: "ref", generation: 1)
            XCTAssertFalse(cue.admittedForDevice(autoReplies: false, localReplyPlayback: false))
            XCTAssertFalse(cue.admittedForDevice(autoReplies: true, localReplyPlayback: true))
            XCTAssertTrue(cue.admittedForDevice(autoReplies: true, localReplyPlayback: false))
        }
    }
    func testApprovalSpeechRetainsItsIndependentAdmissionPath() {
        let cue = SpeechCue.hitl(jobID: "approval", clientGeneration: 1, generation: 1)
        XCTAssertTrue(cue.admittedForDevice(autoReplies: false, localReplyPlayback: true))
    }
}
