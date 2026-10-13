#if os(iOS)
import SwiftUI
import UIKit

/// 阅读区的轻量块级渲染：段落/标题/列表/引用/代码块/表格。
/// 代码与表格各自横滑，不撑宽阅读区；不解析 HTML 与图片。
enum VoiceBlock: Equatable {
    case paragraph(String)
    case heading(Int, String)
    case items([String], ordered: Bool)
    case quote(String)
    case code(String)
    case table([String], [[String]])
}

enum VoiceMarkdown {
    static func parse(_ text: String) -> [VoiceBlock] {
        var blocks: [VoiceBlock] = []
        var paragraph: [String] = []
        var list: [String] = []
        var ordered = false
        var quote: [String] = []
        var code: [String] = []
        var inCode = false
        var tableRows: [[String]] = []

        func flushParagraph() {
            guard !paragraph.isEmpty else { return }
            blocks.append(.paragraph(paragraph.joined(separator: "\n")))
            paragraph = []
        }
        func flushList() {
            guard !list.isEmpty else { return }
            blocks.append(.items(list, ordered: ordered))
            list = []
        }
        func flushQuote() {
            guard !quote.isEmpty else { return }
            blocks.append(.quote(quote.joined(separator: "\n")))
            quote = []
        }
        func flushTable() {
            guard !tableRows.isEmpty else { return }
            blocks.append(.table(tableRows.first ?? [], tableRows.count > 1 ? Array(tableRows.dropFirst()) : []))
            tableRows = []
        }
        func flushAll() {
            flushParagraph(); flushList(); flushQuote(); flushTable()
        }
        func tableCells(_ line: String) -> [String] {
            var value = line.trimmingCharacters(in: .whitespaces)
            if value.hasPrefix("|") { value.removeFirst() }
            if value.hasSuffix("|") { value.removeLast() }
            return value.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
        }
        func tableSeparator(_ cells: [String]) -> Bool {
            !cells.isEmpty && cells.allSatisfy { cell in
                !cell.isEmpty && cell.allSatisfy { "-: ".contains($0) }
            }
        }

        for line in text.components(separatedBy: .newlines) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("```") {
                if inCode {
                    blocks.append(.code(code.joined(separator: "\n")))
                    code = []
                    inCode = false
                } else {
                    flushAll()
                    inCode = true
                }
                continue
            }
            if inCode {
                code.append(line)
                continue
            }
            if trimmed.isEmpty {
                flushAll()
                continue
            }
            if trimmed.hasPrefix("|") {
                flushParagraph(); flushList(); flushQuote()
                let cells = tableCells(line)
                if !tableSeparator(cells) { tableRows.append(cells) }
                continue
            }
            flushTable()
            if let marker = trimmed.range(of: #"^#{1,6}\s"#, options: .regularExpression) {
                flushAll()
                let level = trimmed[marker].trimmingCharacters(in: .whitespaces).count
                blocks.append(.heading(level, String(trimmed[marker.upperBound...])))
                continue
            }
            if trimmed.hasPrefix(">") {
                flushParagraph(); flushList()
                quote.append(String(trimmed.dropFirst()).trimmingCharacters(in: .whitespaces))
                continue
            }
            let bullet = trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ")
            let number = trimmed.range(of: #"^\d+[.)]\s"#, options: .regularExpression)
            if bullet || number != nil {
                flushParagraph(); flushQuote()
                let isOrdered = number != nil
                if !list.isEmpty && ordered != isOrdered { flushList() }
                ordered = isOrdered
                list.append(bullet ? String(trimmed.dropFirst(2)) : String(trimmed[number!.upperBound...]))
                continue
            }
            flushList(); flushQuote()
            paragraph.append(line)
        }
        if inCode { blocks.append(.code(code.joined(separator: "\n"))) }
        flushAll()
        return blocks
    }
}

struct VoiceBlocks: View {
    let text: String
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(VoiceMarkdown.parse(text).enumerated()), id: \.offset) { _, block in
                blockView(block)
            }
        }
    }

    @ViewBuilder private func blockView(_ block: VoiceBlock) -> some View {
        switch block {
        case .paragraph(let body):
            inlineText(body).textSelection(.enabled)
        case .heading(let level, let body):
            inlineText(body)
                .font(level <= 2 ? .headline : .subheadline.weight(.semibold))
                .textSelection(.enabled)
        case .items(let rows, let ordered):
            VStack(alignment: .leading, spacing: 6) {
                ForEach(rows.indices, id: \.self) { i in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(ordered ? "\(i + 1)." : "•").foregroundStyle(.secondary)
                        inlineText(rows[i]).textSelection(.enabled)
                    }
                }
            }
        case .quote(let body):
            HStack(alignment: .top, spacing: 8) {
                RoundedRectangle(cornerRadius: 2).fill(Color.secondary.opacity(0.5)).frame(width: 3)
                inlineText(body).foregroundStyle(.secondary).textSelection(.enabled)
            }
        case .code(let body):
            ScrollView(.horizontal, showsIndicators: true) {
                Text(body)
                    .font(.system(.callout, design: .monospaced))
                    .textSelection(.enabled)
                    .padding(12)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
            .overlay(alignment: .topTrailing) {
                Button {
                    UIPasteboard.general.string = body
                } label: {
                    Image(systemName: "doc.on.doc").font(.caption)
                }
                .padding(6)
                .accessibilityLabel("复制代码")
                .accessibilityIdentifier("voice-code-copy")
            }
        case .table(let head, let rows):
            ScrollView(.horizontal, showsIndicators: true) {
                Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 6) {
                    GridRow {
                        ForEach(head.indices, id: \.self) { i in
                            inlineText(head[i]).font(.subheadline.weight(.semibold))
                        }
                    }
                    Divider()
                    ForEach(rows.indices, id: \.self) { r in
                        GridRow {
                            ForEach(0..<(rows[r].count), id: \.self) { c in
                                inlineText(rows[r][c]).font(.subheadline)
                            }
                        }
                    }
                }
                .padding(12)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 12))
        }
    }

    private func inlineText(_ string: String) -> Text {
        if let attributed = try? AttributedString(markdown: string, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)) {
            return Text(attributed)
        }
        return Text(string)
    }
}

/// anyvia-mark.svg 几何：主笔画（左斜 A）+ 铜色副笔画；深色主题用浅色主笔画。
struct AnyviaMark: View {
    var size: CGFloat = 24
    @Environment(\.colorScheme) private var colorScheme

    private var primary: Color {
        colorScheme == .dark ? Color(red: 0.93, green: 0.95, blue: 0.98) : Color(red: 0.13, green: 0.14, blue: 0.12)
    }
    private var copper: Color {
        colorScheme == .dark ? Color(red: 0.85, green: 0.57, blue: 0.44) : Color(red: 0.72, green: 0.40, blue: 0.27)
    }

    var body: some View {
        Canvas { context, canvasSize in
            let scale = min(canvasSize.width / 162.9, canvasSize.height / 124)
            let transform = CGAffineTransform(scaleX: scale, y: scale).translatedBy(x: 12 * scale, y: 12 * scale)
            var main = Path()
            main.move(to: CGPoint(x: 3.27, y: 94.71))
            main.addQuadCurve(to: CGPoint(x: 6.22, y: 100), control: CGPoint(x: 2.4, y: 98.2))
            main.addLine(to: CGPoint(x: 40.27, y: 100))
            main.addQuadCurve(to: CGPoint(x: 44.88, y: 97.43), control: CGPoint(x: 43.2, y: 100))
            main.addLine(to: CGPoint(x: 88.15, y: 27.15))
            main.addQuadCurve(to: CGPoint(x: 88.21, y: 24.07), control: CGPoint(x: 88.4, y: 25.6))
            main.addLine(to: CGPoint(x: 77.55, y: 5.16))
            main.addQuadCurve(to: CGPoint(x: 58.92, y: 4.79), control: CGPoint(x: 73.6, y: -1.2))
            main.closeSubpath()
            var accent = Path()
            accent.move(to: CGPoint(x: 77.46, y: 52.01))
            accent.addQuadCurve(to: CGPoint(x: 79.74, y: 48.16), control: CGPoint(x: 77.2, y: 49.9))
            accent.addLine(to: CGPoint(x: 106.75, y: 48.16))
            accent.addQuadCurve(to: CGPoint(x: 109.75, y: 49.88), control: CGPoint(x: 108.4, y: 48.16))
            accent.addLine(to: CGPoint(x: 136.59, y: 96.1))
            accent.addQuadCurve(to: CGPoint(x: 134.34, y: 100), control: CGPoint(x: 137.2, y: 98.6))
            accent.addLine(to: CGPoint(x: 106.65, y: 100))
            accent.addQuadCurve(to: CGPoint(x: 102.47, y: 97.53), control: CGPoint(x: 104.6, y: 100))
            accent.closeSubpath()
            context.fill(main.applying(transform), with: .color(primary))
            context.fill(accent.applying(transform), with: .color(copper))
        }
        .frame(width: size * 1.314, height: size)
        .accessibilityHidden(true)
    }
}
#endif
