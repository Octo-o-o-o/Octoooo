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

/// Approved Brand01 image sets preserve path geometry and reverse colors.
struct AnyviaMark: View {
    var size: CGFloat = 24
    @Environment(\.colorScheme) private var colorScheme
    private var role: String { size <= 24 ? "Micro" : size <= 32 ? "Small" : "Compact" }
    var body: some View {
        Image("AnyviaMark" + role).resizable().aspectRatio(contentMode: .fit)
            .frame(width: size, height: size).accessibilityHidden(true)
    }
}
#endif
