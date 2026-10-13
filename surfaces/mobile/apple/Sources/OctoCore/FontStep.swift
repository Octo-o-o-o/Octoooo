import Foundation

/// 五档字号：-1 紧凑 / 0 当前默认 / +1…+3 逐级放大，适合摆远观看。
/// 持久化写 UserDefaults 整型；缺失或越界值一律回落 0 档。
public enum FontStep: Int, CaseIterable, Sendable {
    case minus1 = -1
    case base = 0
    case plus1 = 1
    case plus2 = 2
    case plus3 = 3

    public static let defaultsKey = "octoooo.fontStep"

    public var label: String {
        switch self {
        case .minus1: "-1"
        case .base: "0"
        case .plus1: "+1"
        case .plus2: "+2"
        case .plus3: "+3"
        }
    }

    /// 相对 0 档的倍率，用于固定字号文本与文本相关布局度量的线性缩放。
    public var scale: Double {
        switch self {
        case .minus1: 0.87
        case .base: 1.0
        case .plus1: 1.15
        case .plus2: 1.30
        case .plus3: 1.45
        }
    }

    /// 待机/列表行数预算：大字少放几行避免溢出，小字可多放一行。
    public func rowLimit(_ base: Int) -> Int {
        switch self {
        case .minus1: base + 1
        case .base: base
        case .plus1: max(1, base - 1)
        case .plus2: max(1, base - 2)
        case .plus3: max(1, base - 3)
        }
    }

    public static func stored(_ defaults: UserDefaults = .standard) -> FontStep {
        FontStep(rawValue: defaults.integer(forKey: defaultsKey)) ?? .base
    }
}
