import Foundation

public enum JSONValue: Codable, Equatable, Sendable {
    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null
    public init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode([String: JSONValue].self) { self = .object(v) }
        else { self = .array(try c.decode([JSONValue].self)) }
    }
    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }
    public var string: String? { if case .string(let v) = self { return v }; return nil }
    public var number: Double? { if case .number(let v) = self { return v }; return nil }
    public var bool: Bool? { if case .bool(let v) = self { return v }; return nil }
    public subscript(_ key: String) -> JSONValue { if case .object(let v) = self { return v[key] ?? .null }; return .null }
}
public struct SyncItem: Codable, Equatable, Identifiable, Sendable {
    public let kind: String
    public let id: String
    public let value: JSONValue
    public var key: String { "\(kind):\(id)" }
    public var valid: Bool {
        guard ["activity", "source", "usage"].contains(kind), !id.isEmpty, case .object = value else { return false }
        return true
    }
    public init(kind: String, id: String, value: JSONValue) { self.kind = kind; self.id = id; self.value = value }
}
public struct SnapshotPage: Codable, Sendable {
    public let schema_version: String
    public let snapshot_id: String
    public let authorization: String
    public let watermark: Int
    public let offset: Int
    public let total: Int
    public let items: [SyncItem]
    public let complete: Bool
    public let next_page: String?
    public let cursor: String?
    public let expires_at: String
}
public struct SyncChange: Codable, Sendable {
    public let sequence: Int
    public let operation: String
    public let kind: String
    public let id: String
    public let value: JSONValue?
}
public struct DeltaPage: Codable, Sendable {
    public let schema_version: String
    public let authorization: String
    public let from: Int
    public let through: Int
    public let changes: [SyncChange]
    public let cursor: String
    public let has_more: Bool
}
public func parsedDate(_ value: String) -> Date? {
    let fractional = ISO8601DateFormatter(); fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return fractional.date(from: value) ?? ISO8601DateFormatter().date(from: value)
}
public struct SyncCache: Sendable {
    public private(set) var epoch = 0
    public private(set) var cursor: String?
    public private(set) var authorization: String?
    public private(set) var sequence = 0
    private var values: [String: SyncItem] = [:]
    private var pending: SnapshotPage?
    private var staged: [SyncItem] = []
    private var stagedKeys: Set<String> = []
    public var items: [SyncItem] { values.values.sorted { $0.key < $1.key } }
    public init() {}
    @discardableResult public mutating func invalidate() -> Int {
        epoch += 1; cursor = nil; authorization = nil; sequence = 0
        values.removeAll(); staged.removeAll(); stagedKeys.removeAll(); pending = nil
        return epoch
    }
    private mutating func fail() -> Bool { invalidate(); return false }
    public mutating func snapshot(_ page: SnapshotPage, epoch expected: Int, now: Date = Date()) -> Bool {
        guard expected == epoch, cursor == nil else { return false }
        guard page.schema_version == "1.2.0", page.total >= 0, page.offset >= 0, page.watermark >= 0,
              let expiry = parsedDate(page.expires_at), expiry > now else { return fail() }
        if pending == nil { guard page.offset == 0 else { return fail() }; pending = page }
        guard let p = pending, p.snapshot_id == page.snapshot_id, p.authorization == page.authorization,
              p.total == page.total, p.watermark == page.watermark, page.offset == staged.count,
              page.items.count <= page.total - page.offset else { return fail() }
        if page.complete {
            guard page.next_page == nil, let c = page.cursor, !c.isEmpty else { return fail() }
        } else {
            guard page.cursor == nil, let n = page.next_page, !n.isEmpty, !page.items.isEmpty else { return fail() }
        }
        for item in page.items { guard item.valid, stagedKeys.insert(item.key).inserted else { return fail() } }
        staged.append(contentsOf: page.items)
        if page.complete {
            guard staged.count == page.total else { return fail() }
            values = Dictionary(uniqueKeysWithValues: staged.map { ($0.key, $0) })
            cursor = page.cursor; authorization = page.authorization; sequence = page.watermark
            staged.removeAll(); stagedKeys.removeAll(); pending = nil
        }
        return true
    }
    public mutating func delta(_ page: DeltaPage, epoch expected: Int, requestedCursor: String) -> Bool {
        guard expected == epoch, requestedCursor == cursor else { return false }
        guard page.schema_version == "1.2.0", page.authorization == authorization, page.from == sequence,
              page.through >= page.from, !page.cursor.isEmpty else { return fail() }
        var next = values; var previous = page.from
        for change in page.changes {
            guard change.sequence > previous, change.sequence <= page.through,
                  ["activity", "source", "usage"].contains(change.kind), !change.id.isEmpty else { return fail() }
            previous = change.sequence
            let key = "\(change.kind):\(change.id)"
            if change.operation == "remove" { next.removeValue(forKey: key) }
            else if change.operation == "upsert", let v = change.value {
                let item = SyncItem(kind: change.kind, id: change.id, value: v)
                guard item.valid else { return fail() }; next[key] = item
            } else { return fail() }
        }
        values = next; cursor = page.cursor; sequence = page.through
        return true
    }
}
