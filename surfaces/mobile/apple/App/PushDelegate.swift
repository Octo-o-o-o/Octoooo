#if os(iOS)
import UIKit
import UserNotifications

@MainActor final class PushDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    private var intent = 0
    weak var store: SurfaceStore?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }
    func enable() {
        intent += 1; let generation = intent
        Task {
            guard let store, await store.pushAvailable(), generation == intent else { return }
            do {
                let allowed = try await UNUserNotificationCenter.current().requestAuthorization(options:[.alert, .sound])
                guard generation == intent else { return }
                guard allowed else { store.pushStatus = "系统通知权限未允许"; return }
                UserDefaults.standard.set(true, forKey:"octoooo.push.enabled")
                UIApplication.shared.registerForRemoteNotifications()
                store.pushStatus = "正在向 APNs 注册"
            } catch { if generation == intent { store.pushStatus = "系统通知注册失败" } }
        }
    }
    func restoreRegistration() {
        if UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { UIApplication.shared.registerForRemoteNotifications() }
    }
    func disableLocal() {
        intent += 1
        UserDefaults.standard.set(false, forKey:"octoooo.push.enabled")
        UIApplication.shared.unregisterForRemoteNotifications()
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    }
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        guard UserDefaults.standard.bool(forKey:"octoooo.push.enabled") else { return }
        let token = deviceToken.map { String(format:"%02x", $0) }.joined()
        Task { await store?.registerPush(token) }
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) { if UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { store?.pushStatus = "APNs 不可用，请核对签名和网络" } }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        await MainActor.run { Task { await self.store?.refresh() } }
        return [.banner, .list, .sound]
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        await MainActor.run { PersonalDraftEntry.shared.request(opensDraft:false); guard let store = self.store else { return }; if !store.connected || store.isMock { store.restoreIfPaired() }; Task { await store.refresh() } }
    }
}
#endif
