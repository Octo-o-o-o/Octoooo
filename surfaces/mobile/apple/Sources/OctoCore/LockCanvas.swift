import Foundation

/// Shared lock-screen geometry for tablets.
///
/// One set of rules, not per-device hardcoding:
/// - **landscape split**: time + 7-day usage on the leading edge, tasks trailing, dock bottom.
///   Wider 16:10+ canvases (`wide`) keep a larger art gap; ~4:3 iPads grow the task column.
/// - **portrait split** (short side ≥ 680): stack usage under the clock when tasks leave enough
///   vertical room; otherwise park usage on the trailing side of the clock with a readable gap.
/// - **narrow stack** (phones): time, usage, tasks in one column.
///
/// Inputs are logical points / vp, not pixels. Reference canvases:
/// iPad Pro 11 1194×834 / 834×1194, iPad Pro 13 1366×1024, MatePad Mini / GM800 1280×800 / 800×1280.
public struct LockInsets: Equatable, Sendable {
    public var leading: Double
    public var trailing: Double
    public var top: Double
    public var bottom: Double
    public static let zero = LockInsets(leading: 0, trailing: 0, top: 0, bottom: 0)
    public init(leading: Double = 0, trailing: Double = 0, top: Double = 0, bottom: Double = 0) {
        self.leading = max(leading, 0)
        self.trailing = max(trailing, 0)
        self.top = max(top, 0)
        self.bottom = max(bottom, 0)
    }
}

public struct LockCanvas: Equatable, Sendable {
    public let width: Double
    public let height: Double
    public let cutout: LockInsets

    public init(width: Double, height: Double, cutout: LockInsets = .zero) {
        self.width = max(width, 1)
        self.height = max(height, 1)
        self.cutout = cutout
    }

    public var landscape: Bool { width > height }
    public var shortSide: Double { min(width, height) }
    public var longSide: Double { max(width, height) }
    public var aspect: Double { longSide / shortSide }
    /// 16:10 and wider (GM800, MatePad Mini). iPad Pro 11 is ~1.43.
    public var wide: Bool { landscape && aspect >= 1.52 }
    public var portraitSplit: Bool { !landscape && width >= 680 }

    public var insetX: Double {
        max(landscape ? clamp(shortSide * 0.042, 22, 44) : clamp(width * 0.038, 20, 32), cutout.leading + 10)
    }
    /// Trailing inset. Wide landscape tablets often park the system pill on the short edge.
    public var insetEnd: Double {
        let start = landscape ? clamp(shortSide * 0.042, 22, 44) : clamp(width * 0.038, 20, 32)
        return max(wide ? start + 20 : start, cutout.trailing + 10)
    }
    public var insetTop: Double {
        if landscape {
            return max(clamp(height * 0.028, 18, 28), cutout.top + 8)
        }
        // Portrait punch-hole / Face ID sits on the short edge.
        return max(clamp(width * 0.048, 36, 48), cutout.top + 16)
    }
    public var insetBottom: Double { 8 }
    public var dockBottom: Double {
        landscape ? max(12, cutout.bottom + 10) : max(8, min(cutout.bottom + 8, 12))
    }
    /// Keep transport controls inside the device corner radius.
    public var dockPadX: Double { max(insetX, 32) }
    public var dockPadEnd: Double { max(insetEnd, landscape ? 48 : 36) }
    public var dockHeight: Double { landscape ? 64 : 52 }
    public var gap: Double { portraitSplit ? 28 : (wide ? 20 : 14) }
    public var usageGap: Double { landscape ? 14 : 10 }

    public var usageWidth: Double {
        if landscape { return clamp(width * (wide ? 0.26 : 0.28), 260, 380) }
        if portraitSplit { return usageWidth(stacked: false) }
        return clamp(width * 0.88, 240, 420)
    }

    public var timeWidth: Double {
        if portraitSplit { return clamp(width * 0.42, 220, 300) }
        return usageWidth
    }

    public func usageWidth(stacked: Bool) -> Double {
        let content = width - insetX - insetEnd
        if stacked { return clamp(content * 0.64, 248, 400) }
        return clamp(content - timeWidth - gap, 176, 260)
    }

    /// Prefer usage under the clock when the task card still leaves a wallpaper band.
    public func stacksPortraitUsage(taskCount: Int, usageCount: Int) -> Bool {
        guard portraitSplit else { return !landscape }
        let timeH = clock + 58
        let usageH = 22 + Double(max(usageCount, 1)) * 30
        let taskH = 56 + Double(max(taskCount, 0)) * 46
        let chrome = insetTop + dockHeight + dockBottom + 40
        let leftover = height - timeH - usageH - taskH - chrome
        return leftover >= max(72, height * 0.10)
    }

    public var taskWidth: Double {
        if !landscape { return max(200, width - insetX - insetEnd) }
        let content = width - insetX - insetEnd
        let minGap = max(20, width * (wide ? 0.12 : 0.055))
        return clamp(content - usageWidth - minGap, 360, 720)
    }

    public var clock: Double {
        if landscape { return clamp(height * 0.122, 72, 116) }
        if portraitSplit { return clamp(width * 0.078, 56, 70) }
        return clamp(width * 0.14, 56, 86)
    }
    public var colon: Double { clock * 0.78 }
    public var metaSize: Double { landscape ? (wide ? 16 : 15) : 14 }
    public var weatherSize: Double { landscape ? (wide ? 19 : 17) : 16 }

    public var usageLimit: Int { 6 }
    public var taskLimit: Int {
        if portraitSplit { return 7 }
        if landscape { return height >= 780 ? 8 : 6 }
        return 6
    }

    public var artGap: Double {
        max(0, width - insetX - insetEnd - usageWidth - taskWidth)
    }
}

private func clamp(_ value: Double, _ low: Double, _ high: Double) -> Double {
    min(max(value, low), high)
}
