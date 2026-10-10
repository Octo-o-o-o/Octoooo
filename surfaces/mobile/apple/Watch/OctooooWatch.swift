import SwiftUI
@main struct OctooooWatch: App {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var store = SurfaceStore(readonly:true, formFactor:"wearable")
    var body: some Scene { WindowGroup { SurfaceView(store:store).task {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if args.contains("--restore-paired") { store.restore(); return }
        if args.contains("--mock-gateway"), let index = args.firstIndex(of:"--endpoint"), args.count > index + 1 { store.connect(args[index+1]); return }
        if let index = args.firstIndex(of:"--scenario"), args.count > index + 1 { store.mock(state:args[index+1]); return }
        #endif
        PersonalWatchHandoff.shared.activate()
        store.restore()
    }.onChange(of: scenePhase) { _, phase in
        let args = ProcessInfo.processInfo.arguments
        guard !args.contains("--scenario"), !args.contains("--mock-gateway") || args.contains("--restore-paired") else { return }
        if phase == .background { PersonalWatchHandoff.shared.suspend();store.stop() }
        else if phase == .active { PersonalWatchHandoff.shared.activate();store.restore() }
    } } }
}
