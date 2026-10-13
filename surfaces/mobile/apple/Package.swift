// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "OctoCore", platforms: [.macOS(.v13), .iOS(.v17), .watchOS(.v10)], products: [.library(name: "OctoCore", targets: ["OctoCore"])], targets: [.target(name: "OctoCore"), .testTarget(name: "OctoCoreTests", dependencies: ["OctoCore"])])
