import Foundation
import SwiftUI

// MARK: - Enums

enum Priority: Int, Codable, CaseIterable, Identifiable {
    case none = 0, low = 1, medium = 2, high = 3

    var id: Int { rawValue }
    var label: String {
        switch self {
        case .none: return "No priority"
        case .low: return "Low"
        case .medium: return "Medium"
        case .high: return "High"
        }
    }
    var short: String {
        switch self {
        case .none: return "—"
        case .low: return "P3"
        case .medium: return "P2"
        case .high: return "P1"
        }
    }
    var tint: Color {
        switch self {
        case .none: return Theme.textFaint
        case .low: return Theme.blue
        case .medium: return Theme.amber
        case .high: return Theme.red
        }
    }
}

enum TaskStatus: String, Codable, CaseIterable, Identifiable {
    case backlog, active, blocked, done

    var id: String { rawValue }
    var label: String {
        switch self {
        case .backlog: return "Backlog"
        case .active: return "In progress"
        case .blocked: return "Blocked"
        case .done: return "Done"
        }
    }
    var icon: String {
        switch self {
        case .backlog: return "tray"
        case .active: return "bolt.fill"
        case .blocked: return "exclamationmark.triangle.fill"
        case .done: return "checkmark.circle.fill"
        }
    }
    var tint: Color {
        switch self {
        case .backlog: return Theme.textFaint
        case .active: return Theme.blue
        case .blocked: return Theme.red
        case .done: return Theme.green
        }
    }
}

/// What kind of thing this is. Chosen when the task is created, because
/// a multi-step project, something you're learning and a one-day event
/// want to be treated differently.
enum ItemKind: String, Codable, CaseIterable, Identifiable {
    case project      // multi-step work with a span and checkpoints
    case learning     // ongoing, no deadline pressure
    case event        // happens on one day, at a time
    case task         // a plain one-off

    var id: String { rawValue }

    var label: String {
        switch self {
        case .project: return "Project"
        case .learning: return "Learning"
        case .event: return "Event"
        case .task: return "Task"
        }
    }
    var blurb: String {
        switch self {
        case .project: return "Multi-step, over days"
        case .learning: return "Ongoing, no deadline"
        case .event: return "Happens on one day"
        case .task: return "A single thing to do"
        }
    }
    var icon: String {
        switch self {
        case .project: return "square.stack.3d.up.fill"
        case .learning: return "book.fill"
        case .event: return "calendar.badge.clock"
        case .task: return "checkmark.circle"
        }
    }
    var tint: Color {
        switch self {
        case .project: return Theme.accent
        case .learning: return Theme.teal
        case .event: return Theme.pink
        case .task: return Theme.textDim
        }
    }
    /// Events sit at a single point in time, so the timeline draws them as a milestone.
    var isMilestone: Bool { self == .event }
}

enum FieldKind: String, Codable, CaseIterable, Identifiable {
    case text, number, url, date, select

    var id: String { rawValue }
    var label: String {
        switch self {
        case .text: return "Text"
        case .number: return "Number"
        case .url: return "Link"
        case .date: return "Date"
        case .select: return "Dropdown"
        }
    }
    var icon: String {
        switch self {
        case .text: return "textformat"
        case .number: return "number"
        case .url: return "link"
        case .date: return "calendar"
        case .select: return "chevron.down.square"
        }
    }
}

// MARK: - Leaf models

struct Tag: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var name: String
    var colorHex: String
    var color: Color { Color(hex: colorHex) }
}

struct Checkpoint: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var title: String
    var done: Bool = false
    var due: Date? = nil
    var completedAt: Date? = nil
}

struct Page: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var title: String = "Untitled page"
    var body: String = ""
    var updatedAt: Date = Date()
}

/// A link collected under a topic you are learning: an article, a video, a doc.
struct Resource: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var url: String
    var title: String = ""
    var note: String = ""
    var done: Bool = false          // read / watched / worked through
    var addedAt: Date = Date()

    /// What to show when nothing was typed: the host, then the last path piece,
    /// so a bare pasted URL still reads as something.
    var displayTitle: String {
        let t = title.trimmingCharacters(in: .whitespaces)
        if !t.isEmpty { return t }
        guard hasLink, let u = URL(string: normalizedURL) else { return url.isEmpty ? "Untitled" : url }
        let host = (u.host ?? url).replacingOccurrences(of: "www.", with: "")
        let last = u.pathComponents.last.flatMap { $0 == "/" ? nil : $0 } ?? ""
        let tidy = last.replacingOccurrences(of: "-", with: " ")
                       .replacingOccurrences(of: "_", with: " ")
        return tidy.isEmpty ? host : "\(host) · \(tidy)"
    }

    var host: String {
        guard let u = URL(string: normalizedURL), let h = u.host else { return "" }
        return h.replacingOccurrences(of: "www.", with: "")
    }

    /// People paste "github.com/x" as often as a full URL.
    var normalizedURL: String {
        let t = url.trimmingCharacters(in: .whitespaces)
        if t.isEmpty { return "" }
        if t.contains("://") { return t }
        return "https://" + t
    }

    /// Not every entry has a link. "Andrej Karpathy - LLMs course" is a note to
    /// self about what to find, and it is kept as one rather than turned into a
    /// dead link called "Andrej".
    var hasLink: Bool { !url.trimmingCharacters(in: .whitespaces).isEmpty }

    /// Does this word look like somewhere you could actually go?
    static func looksLikeURL(_ token: String) -> Bool {
        let t = token.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty, !t.contains(" ") else { return false }
        if t.contains("://") { return true }
        if t.lowercased().hasPrefix("www.") { return true }
        // host.tld, optionally with a path: the bit after the last dot in the
        // host must read like a TLD, so "Chapter 4.1" and "e.g" do not qualify.
        let host = t.split(separator: "/", maxSplits: 1).first.map(String.init) ?? t
        let parts = host.split(separator: ".")
        guard parts.count >= 2, let tld = parts.last, tld.count >= 2,
              tld.allSatisfy({ $0.isLetter }), !(parts.first?.isEmpty ?? true) else { return false }
        return true
    }

    /// Splits a pasted line into a link and a label, wherever the link sits.
    ///
    ///   "https://x.com/a Great intro"  -> url, title
    ///   "Great intro https://x.com/a"  -> url, title
    ///   "Andrej Karpathy - LLMs"       -> no url, the whole line is the title
    ///
    /// Newlines become spaces: pasting from a page often brings the title twice
    /// on two lines, and a title with a newline in it renders badly everywhere.
    static func parse(_ raw: String) -> (url: String, title: String) {
        let flat = raw.replacingOccurrences(of: "\n", with: " ")
                      .replacingOccurrences(of: "\r", with: " ")
                      .trimmingCharacters(in: .whitespaces)
        let tokens = flat.split(separator: " ", omittingEmptySubsequences: true).map(String.init)
        guard let i = tokens.firstIndex(where: { looksLikeURL($0) }) else {
            return ("", collapse(tokens))
        }
        var rest = tokens
        let url = rest.remove(at: i)
        return (url, collapse(rest))
    }

    /// Pasting a page title often repeats it; keep one copy.
    private static func collapse(_ tokens: [String]) -> String {
        let joined = tokens.joined(separator: " ")
        let half = joined.count / 2
        if half > 3, joined.count % 2 == 1 {
            let a = String(joined.prefix(half))
            let b = String(joined.suffix(half))
            if a == b, joined[joined.index(joined.startIndex, offsetBy: half)] == " " { return a }
        }
        return joined
    }
}

struct FieldDef: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var name: String
    var kind: FieldKind
    var options: [String] = []
}

struct Project: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var name: String
    var colorHex: String
    var icon: String = "folder.fill"
    var fields: [FieldDef] = []
    var archived: Bool = false
    var color: Color { Color(hex: colorHex) }
}

struct Item: Identifiable, Codable, Hashable {
    var id: UUID = UUID()
    var projectID: UUID?
    var title: String
    /// Optional so stores written before categories existed still decode.
    var kind: ItemKind? = nil
    var notes: String = ""
    var status: TaskStatus = .backlog
    var priority: Priority = .none
    var start: Date? = nil
    var due: Date? = nil
    var tagIDs: [UUID] = []
    var checkpoints: [Checkpoint] = []
    var pages: [Page] = []
    /// Links collected under this topic. Optional so stores written before
    /// the Learning section existed still decode.
    var resources: [Resource]? = nil
    var values: [String: String] = [:]      // FieldDef.id.uuidString -> raw value
    var dependsOn: [UUID] = []
    var estimateHours: Double? = nil
    var createdAt: Date = Date()
    var completedAt: Date? = nil

    // MARK: Derived

    var isDone: Bool { status == .done }

    var links: [Resource] { resources ?? [] }
    var unreadLinks: Int { links.filter { !$0.done }.count }

    /// The category, falling back for anything created before categories existed.
    var category: ItemKind {
        if let kind { return kind }
        if !checkpoints.isEmpty || start != nil { return .project }
        return .task
    }

    var progress: Double {
        guard !checkpoints.isEmpty else { return isDone ? 1 : 0 }
        let done = checkpoints.filter { $0.done }.count
        return Double(done) / Double(checkpoints.count)
    }

    var checkpointSummary: String? {
        guard !checkpoints.isEmpty else { return nil }
        return "\(checkpoints.filter { $0.done }.count)/\(checkpoints.count)"
    }

    /// Timeline span used by the Gantt chart. Always returns something sensible.
    var span: (start: Date, end: Date) {
        let cal = Calendar.current
        if let s = start, let d = due { return (min(s, d), max(s, d)) }
        if let d = due { return (cal.startOfDay(for: d), d) }
        if let s = start { return (s, cal.date(byAdding: .day, value: 1, to: s) ?? s) }
        let today = cal.startOfDay(for: Date())
        return (today, cal.date(byAdding: .day, value: 1, to: today) ?? today)
    }

    var isOverdue: Bool {
        guard let due, !isDone else { return false }
        return due < Date()
    }

    var dueDayOffset: Int? {
        guard let due else { return nil }
        let cal = Calendar.current
        return cal.dateComponents([.day], from: cal.startOfDay(for: Date()), to: cal.startOfDay(for: due)).day
    }

    /// The next thing to actually do — surfaces the earliest unfinished checkpoint.
    var nextCheckpoint: Checkpoint? {
        checkpoints.first { !$0.done }
    }
}

// MARK: - Documents

/// A note kept for its own sake. With a PIN its text lives only in `cipher`
/// (see Vault.swift) and `body` is absent; the title always stays readable.
struct DocItem: Identifiable, Codable, Hashable {
    /// A string, not a UUID: the id is bound into the encryption, so it must
    /// keep exactly the spelling it was written with. Swift's UUID upper-cases
    /// it, and the Windows app writes lower case.
    var id: String = UUID().uuidString.lowercased()
    var title: String = ""
    var body: String? = ""
    var cipher: DocCipher? = nil
    var createdAt: Date = Date()
    var updatedAt: Date = Date()

    var isProtected: Bool { cipher != nil }
}

// MARK: - Routing

enum Route: Hashable {
    case today
    case upcoming
    case all
    case learning
    case documents
    case document(String)
    case project(UUID)
    case tag(UUID)

    var isDocuments: Bool {
        switch self {
        case .documents, .document: return true
        default: return false
        }
    }
}

enum ViewMode: String, CaseIterable, Identifiable {
    case list, board, calendar, gantt

    var id: String { rawValue }
    var label: String {
        switch self {
        case .list: return "List"
        case .board: return "Board"
        case .calendar: return "Calendar"
        case .gantt: return "Timeline"
        }
    }
    var icon: String {
        switch self {
        case .list: return "list.bullet"
        case .board: return "square.grid.3x1.below.line.grid.1x2"
        case .calendar: return "calendar"
        case .gantt: return "chart.bar.xaxis"
        }
    }
}

enum SortKey: String, CaseIterable, Identifiable {
    case due, priority, created, title
    var id: String { rawValue }
    var label: String {
        switch self {
        case .due: return "Due date"
        case .priority: return "Priority"
        case .created: return "Date added"
        case .title: return "Name"
        }
    }
}

// MARK: - Persisted snapshot

struct Snapshot: Codable {
    var version: Int = 1
    var projects: [Project] = []
    var tasks: [Item] = []
    var tags: [Tag] = []
    var seeded: Bool = false
    /// Optional so stores written before Documents existed still decode.
    var documents: [DocItem]? = nil
}

extension JSONDecoder.DateDecodingStrategy {
    /// ISO 8601 with or without fractional seconds. The Windows app writes
    /// "2026-12-19T21:42:56.613Z", which plain .iso8601 rejects, and one bad
    /// date makes the whole store unreadable.
    static let momentum = custom { decoder in
        let container = try decoder.singleValueContainer()
        let text = try container.decode(String.self)
        if let d = ISO8601Flex.plain.date(from: text) ?? ISO8601Flex.fractional.date(from: text) { return d }
        throw DecodingError.dataCorruptedError(in: container, debugDescription: "Not an ISO 8601 date: \(text)")
    }
}

private enum ISO8601Flex {
    static let plain = ISO8601DateFormatter()
    static let fractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}
