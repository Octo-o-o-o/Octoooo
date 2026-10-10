import AppIntents
import SwiftUI
@main struct OctooooApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @UIApplicationDelegateAdaptor(PushDelegate.self) private var push
    @StateObject private var store = SurfaceStore(formFactor: UIDevice.current.userInterfaceIdiom == .pad ? "tablet" : "mobile")
    var body: some Scene { WindowGroup { SurfaceView(store:store).task {
        push.store = store; store.requestNotifications = { push.enable() }; store.stopNotifications = { push.disableLocal() }
        let args = ProcessInfo.processInfo.arguments
        if args.contains("--mock-gateway"), let index = args.firstIndex(of:"--endpoint"), args.count > index + 1 { store.connect(args[index+1]); return }
        if let index = args.firstIndex(of:"--scenario"), args.count > index + 1 { store.mock(state:args[index+1]); return }
        if let index = args.firstIndex(of:"--endpoint"), args.count > index + 1 { store.connect(args[index+1]); return }
        PersonalWatchHandoff.shared.activate()
        store.restoreIfPaired(); push.restoreRegistration()
        AnyviaShortcuts.updateAppShortcutParameters()
    }.onChange(of: scenePhase) { _, phase in
        let args = ProcessInfo.processInfo.arguments
        guard !args.contains("--scenario"), !args.contains("--mock-gateway"), !args.contains("--endpoint") else { return }
        if phase == .background { PersonalWatchHandoff.shared.suspend();store.stop() }
        else if phase == .active {
            PersonalWatchHandoff.shared.activate()
            store.restoreIfPaired(); push.restoreRegistration()
            AnyviaShortcuts.updateAppShortcutParameters()
        }
    } } }
}
