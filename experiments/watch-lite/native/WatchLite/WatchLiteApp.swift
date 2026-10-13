import SwiftUI

@main
struct WatchLiteApp: App {
  @StateObject private var session = DemoSession()

  var body: some Scene {
    WindowGroup {
      ContentView(display: session.display)
        .onOpenURL { url in
          session.apply(url: url)
        }
    }
  }
}

final class DemoSession: ObservableObject {
  @Published var display: WatchLiteDisplay

  init() {
    let launch = DemoLaunch.parse(arguments: ProcessInfo.processInfo.arguments, url: nil)
    display = DemoStore.display(for: launch)
  }

  func apply(url: URL) {
    let launch = DemoLaunch.parse(arguments: ProcessInfo.processInfo.arguments, url: url)
    display = DemoStore.display(for: launch)
  }
}
