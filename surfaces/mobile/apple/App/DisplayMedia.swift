#if os(iOS)
import AVFoundation
import Foundation
import SwiftUI
import UniformTypeIdentifiers
import OctoCore
import AudioToolbox

enum AudioOccupant { case none, music, speech, recording, interruption }

@MainActor
final class AudioCoordinator {
    static let shared = AudioCoordinator()
    private(set) var musicWanted = false
    private(set) var occupant = AudioOccupant.none
    func wantMusic(_ want: Bool) { musicWanted = want }
    func claim(_ next: AudioOccupant) -> Bool {
        if next == .recording || next == .interruption { occupant = next; return true }
        if occupant == .recording || occupant == .interruption { return false }
        occupant = next
        return true
    }
    func release(_ kind: AudioOccupant) { if occupant == kind { occupant = .none } }
    var shouldResumeMusic: Bool { musicWanted && occupant == .none }
}

@MainActor
final class DisplayMedia: ObservableObject {
    @Published var photos: [URL] = []
    @Published var photosOn: Bool
    @Published var idleSec: Int
    @Published var wakeChime: Bool
    @Published var lockMinimal: Bool
    @Published var hideBattery: Bool
    @Published var playing = false
    @Published var track = ""
    @Published var folder = DisplayAmbient.filterAll
    @Published var shuffle: Bool
    @Published var volume: Int
    @Published var folders: [String] = []
    @Published var weather = ""
    @Published var status = "正在查找音乐"
    private var player: AVPlayer?
    private var tracks: [(folder: String, url: URL)] = []
    private var index = 0
    private var wantPlay: Bool
    nonisolated(unsafe) private var endObserver: NSObjectProtocol?
    nonisolated(unsafe) private var weatherTask: Task<Void, Never>?

    var available: Bool { !tracks.isEmpty }
    var filterAll: Bool { folder == DisplayAmbient.filterAll }
    var hasNowPlaying: Bool { available && !track.isEmpty }

    init() {
        let defaults = UserDefaults.standard
        photosOn = defaults.object(forKey: "octoooo.photosOn") as? Bool ?? true
        idleSec = defaults.object(forKey: "octoooo.idleSec") as? Int ?? DisplayAmbient.idleDefault
        wakeChime = defaults.bool(forKey: "octoooo.wakeChime")
        lockMinimal = defaults.bool(forKey: "octoooo.lockMinimal")
        hideBattery = defaults.bool(forKey: "octoooo.hideBattery")
        shuffle = defaults.bool(forKey: "octoooo.shuffle")
        volume = DisplayAmbient.clampVolume(defaults.object(forKey: "octoooo.volume") as? Int ?? DisplayAmbient.volumeDefault)
        wantPlay = defaults.bool(forKey: "octoooo.wantPlay")
        folder = defaults.string(forKey: "octoooo.musicFolder") ?? DisplayAmbient.filterAll
        seedBundledIfNeeded()
        refreshLibraries()
        weatherTask = Task { [weak self] in
            while let self, !Task.isCancelled {
                await self.refreshWeather()
                try? await Task.sleep(for: .seconds(self.weather.isEmpty ? 120 : 900))
            }
        }
    }

    deinit {
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        weatherTask?.cancel()
    }

    func persist() {
        let defaults = UserDefaults.standard
        defaults.set(photosOn, forKey: "octoooo.photosOn")
        defaults.set(idleSec, forKey: "octoooo.idleSec")
        defaults.set(wakeChime, forKey: "octoooo.wakeChime")
        defaults.set(lockMinimal, forKey: "octoooo.lockMinimal")
        defaults.set(hideBattery, forKey: "octoooo.hideBattery")
        defaults.set(shuffle, forKey: "octoooo.shuffle")
        defaults.set(volume, forKey: "octoooo.volume")
        defaults.set(wantPlay, forKey: "octoooo.wantPlay")
        defaults.set(folder, forKey: "octoooo.musicFolder")
    }

    func cycleIdle() {
        idleSec = DisplayAmbient.cycleIdle(idleSec)
        persist()
    }

    func togglePhotos() {
        guard !photos.isEmpty else { return }
        photosOn.toggle()
        persist()
    }

    func toggleWake() {
        wakeChime.toggle()
        persist()
        if wakeChime { AudioServicesPlaySystemSound(1057) }
    }

    func playWakeIfNeeded() {
        if wakeChime { AudioServicesPlaySystemSound(1057) }
    }

    func toggleMinimal() {
        lockMinimal.toggle()
        persist()
    }

    func toggleBatteryHidden() {
        hideBattery.toggle()
        persist()
    }

    var photosRoot: URL { libraryRoot.appendingPathComponent("photos", isDirectory: true) }
    var musicRoot: URL { libraryRoot.appendingPathComponent("music", isDirectory: true) }
    private var documentsRoot: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("octoooo", isDirectory: true)
    }
    private var libraryRoot: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("octoooo", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base
    }

    private var photoRoots: [URL] {
        [photosRoot, documentsRoot.appendingPathComponent("photos", isDirectory: true)]
    }
    private var musicRoots: [URL] {
        [musicRoot, documentsRoot.appendingPathComponent("music", isDirectory: true)]
    }

    private func seedBundledIfNeeded() {
        let marker = libraryRoot.appendingPathComponent(".seeded-v2")
        if FileManager.default.fileExists(atPath: marker.path) { return }
        try? FileManager.default.createDirectory(at: photosRoot, withIntermediateDirectories: true)
        (try? FileManager.default.contentsOfDirectory(at: photosRoot, includingPropertiesForKeys: nil))?.forEach {
            if DisplayAmbient.isPhotoName($0.lastPathComponent) { try? FileManager.default.removeItem(at: $0) }
        }
        let photoDir = Bundle.main.resourceURL?.appendingPathComponent("LockMedia/photos", isDirectory: true)
        let bundled = (photoDir.flatMap { try? FileManager.default.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil) }) ?? []
        for file in bundled where DisplayAmbient.isPhotoName(file.lastPathComponent) {
            let dest = photosRoot.appendingPathComponent(file.lastPathComponent)
            try? FileManager.default.copyItem(at: file, to: dest)
        }
        let copies: [(String, String, String, URL)] = [
            ("blue-hour", "wav", "LockMedia/music/ambient", musicRoot.appendingPathComponent("ambient", isDirectory: true)),
            ("gymnopedie", "mp3", "LockMedia/music/piano", musicRoot.appendingPathComponent("piano", isDirectory: true))
        ]
        for (name, ext, directory, destDir) in copies {
            try? FileManager.default.createDirectory(at: destDir, withIntermediateDirectories: true)
            guard let source = Bundle.main.url(forResource: name, withExtension: ext, subdirectory: directory)
                    ?? Bundle.main.url(forResource: name, withExtension: ext) else { continue }
            let dest = destDir.appendingPathComponent("\(name).\(ext)")
            if !FileManager.default.fileExists(atPath: dest.path) {
                try? FileManager.default.copyItem(at: source, to: dest)
            }
        }
        try? Data("v2".utf8).write(to: marker)
        photosOn = true
        persist()
    }

    func refreshLibraries() {
        for root in photoRoots + musicRoots {
            try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        }
        var photoFiles: [URL] = []
        for root in photoRoots {
            let found = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
            photoFiles.append(contentsOf: found.filter { DisplayAmbient.isPhotoName($0.lastPathComponent) })
            if !photoFiles.isEmpty { break }
        }
        photos = photoFiles.sorted { $0.lastPathComponent.lowercased() < $1.lastPathComponent.lowercased() }
        if photos.isEmpty { photosOn = false }
        var found: [(String, URL)] = []
        var names: Set<String> = []
        let albums = musicRoots.flatMap { root in
            (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [.isDirectoryKey], options: [.skipsHiddenFiles])) ?? []
        }
        for album in albums {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: album.path, isDirectory: &isDir) else { continue }
            if isDir.boolValue {
                let tracksInAlbum = ((try? FileManager.default.contentsOfDirectory(at: album, includingPropertiesForKeys: nil)) ?? [])
                    .filter { DisplayAmbient.isTrackName($0.lastPathComponent) }
                    .sorted { $0.lastPathComponent.lowercased() < $1.lastPathComponent.lowercased() }
                if !tracksInAlbum.isEmpty {
                    names.insert(album.lastPathComponent)
                    found.append(contentsOf: tracksInAlbum.map { (album.lastPathComponent, $0) })
                }
            } else if DisplayAmbient.isTrackName(album.lastPathComponent) {
                names.insert("导入")
                found.append(("导入", album))
            }
        }
        folders = names.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
        tracks = found
        if folder != DisplayAmbient.filterAll && !folders.contains(folder) { folder = DisplayAmbient.filterAll }
        if visible.isEmpty { index = 0; track = ""; status = "把专辑文件夹导入到本 App"; playing = false }
        else {
            if index >= visible.count { index = 0 }
            track = visible[index].url.lastPathComponent
            status = playing ? "正在播放" : "已暂停"
        }
        objectWillChange.send()
    }

    func importPhoto(_ data: Data, name: String) {
        let safe = DisplayAmbient.isPhotoName(name) ? name : "photo-\(UUID().uuidString.lowercased()).jpg"
        let dest = photosRoot.appendingPathComponent(safe)
        try? data.write(to: dest, options: .atomic)
        refreshLibraries()
        if !photos.isEmpty { photosOn = true; persist() }
    }

    func importTrack(_ source: URL) {
        let scoped = source.startAccessingSecurityScopedResource()
        defer { if scoped { source.stopAccessingSecurityScopedResource() } }
        let album = musicRoot.appendingPathComponent("导入", isDirectory: true)
        try? FileManager.default.createDirectory(at: album, withIntermediateDirectories: true)
        let dest = album.appendingPathComponent(source.lastPathComponent)
        try? FileManager.default.removeItem(at: dest)
        try? FileManager.default.copyItem(at: source, to: dest)
        refreshLibraries()
    }

    func importAlbum(_ folderURL: URL) {
        let scoped = folderURL.startAccessingSecurityScopedResource()
        defer { if scoped { folderURL.stopAccessingSecurityScopedResource() } }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: folderURL.path, isDirectory: &isDir), isDir.boolValue else { return }
        let name = DisplayAmbient.isLibraryName(folderURL.lastPathComponent) ? folderURL.lastPathComponent : "专辑"
        let dest = musicRoot.appendingPathComponent(name, isDirectory: true)
        try? FileManager.default.createDirectory(at: dest, withIntermediateDirectories: true)
        let files = (try? FileManager.default.contentsOfDirectory(at: folderURL, includingPropertiesForKeys: nil)) ?? []
        for file in files where DisplayAmbient.isTrackName(file.lastPathComponent) {
            let target = dest.appendingPathComponent(file.lastPathComponent)
            try? FileManager.default.removeItem(at: target)
            try? FileManager.default.copyItem(at: file, to: target)
        }
        folder = name
        persist()
        refreshLibraries()
    }

    func clearPhotos() {
        (try? FileManager.default.contentsOfDirectory(at: photosRoot, includingPropertiesForKeys: nil))?.forEach { try? FileManager.default.removeItem(at: $0) }
        refreshLibraries()
        persist()
    }

    func toggle() {
        wantPlay.toggle()
        persist()
        if wantPlay { play() } else { pause() }
    }

    func nextTrack() {
        guard !visible.isEmpty else { return }
        wantPlay = true
        persist()
        index = (index + 1) % visible.count
        loadCurrent(play: true)
    }

    func prevFolder() { cycleFolder(-1) }
    func nextFolder() { cycleFolder(1) }

    func toggleShuffle() {
        shuffle.toggle()
        persist()
        refreshLibraries()
    }

    func volumeDown() { setVolume(volume - DisplayAmbient.volumeStep) }
    func volumeUp() { setVolume(volume + DisplayAmbient.volumeStep) }
    func setVolume(_ value: Int) {
        volume = DisplayAmbient.clampVolume(value)
        player?.volume = Float(volume) / 100
        persist()
    }

    func setReplySpeaking(_ speaking: Bool) {
        if speaking { pause() }
        else if wantPlay && AudioCoordinator.shared.shouldResumeMusic { play() }
    }

    func setRecording(_ recording: Bool) {
        if recording {
            AudioCoordinator.shared.claim(.recording)
            pause()
        } else {
            AudioCoordinator.shared.release(.recording)
            if wantPlay && AudioCoordinator.shared.shouldResumeMusic { play() }
        }
    }

    private var visible: [(folder: String, url: URL)] {
        let pool = folder == DisplayAmbient.filterAll ? tracks : tracks.filter { $0.folder == folder }
        return shuffle ? pool.shuffled() : pool
    }

    private func cycleFolder(_ step: Int) {
        let options = [DisplayAmbient.filterAll] + folders
        let current = options.firstIndex(of: folder) ?? 0
        folder = options[(current + step + options.count) % options.count]
        index = 0
        persist()
        refreshLibraries()
        if wantPlay { play() }
    }

    private func play() {
        AudioCoordinator.shared.wantMusic(wantPlay)
        guard AudioCoordinator.shared.claim(.music) else { return }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        if player == nil { loadCurrent(play: true); return }
        player?.volume = Float(volume) / 100
        player?.play()
        playing = true
        status = "正在播放"
    }

    private func pause() {
        player?.pause()
        playing = false
        status = "已暂停"
    }

    private func loadCurrent(play start: Bool) {
        let list = visible
        guard list.indices.contains(index) else {
            player = nil; track = ""; playing = false; status = "把专辑文件夹导入到本 App"
            return
        }
        let item = list[index]
        track = item.url.lastPathComponent
        let next = AVPlayer(url: item.url)
        next.volume = Float(volume) / 100
        if let endObserver { NotificationCenter.default.removeObserver(endObserver) }
        endObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: next.currentItem, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.nextTrack() }
        }
        player = next
        if start {
            next.play()
            playing = true
            status = "正在播放"
        }
    }

    private func refreshWeather() async {
        let url = URL(string: "https://api.open-meteo.com/v1/forecast?latitude=\(DisplayAmbient.weatherLat)&longitude=\(DisplayAmbient.weatherLon)&current=temperature_2m,weather_code&forecast_days=1")!
        var request = URLRequest(url: url)
        request.timeoutInterval = 8
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let current = object["current"] as? [String: Any],
              let temp = current["temperature_2m"] as? Double
        else { return }
        let code = (current["weather_code"] as? Int) ?? Int.min
        let line = DisplayAmbient.weatherText(code: code, temp: temp)
        if !line.isEmpty { weather = line }
    }
}
#endif
