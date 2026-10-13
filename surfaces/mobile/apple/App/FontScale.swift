import SwiftUI
import OctoCore

/// 档位 → 系统 Dynamic Type 档位：semantic font（.body/.caption 等）整树映射。
extension FontStep {
    var dynamicTypeSize: DynamicTypeSize {
        switch self {
        case .minus1: .small
        case .base: .medium
        case .plus1: .large
        case .plus2: .xLarge
        case .plus3: .xxLarge
        }
    }
}

private struct FontStepKey: EnvironmentKey {
    static let defaultValue = FontStep.base
}

extension EnvironmentValues {
    /// 当前字号档位；固定字号与文本相关度量用 `fontStep.scale` 线性缩放。
    var fontStep: FontStep {
        get { self[FontStepKey.self] }
        set { self[FontStepKey.self] = newValue }
    }
}

private struct ScaledFontModifier: ViewModifier {
    @Environment(\.fontStep) private var step
    let size: Double
    let weight: Font.Weight
    let design: Font.Design

    func body(content: Content) -> some View {
        content.font(.system(size: size * step.scale, weight: weight, design: design))
    }
}

extension View {
    /// 固定点数字号按档位倍率缩放；语义化字体已由 `dynamicTypeSize` 统一处理。
    func scaledFont(size: Double, weight: Font.Weight = .regular, design: Font.Design = .default) -> some View {
        modifier(ScaledFontModifier(size: size, weight: weight, design: design))
    }
}
