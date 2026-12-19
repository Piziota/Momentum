import Foundation
import AppKit

/// Getting everything back out of Momentum, in three shapes:
///
///   .json      the whole store, byte-for-byte what the app reads — a real backup
///   .markdown  everything, readable, for notes apps or just for keeping
///   .csv       one row per task, for a spreadsheet
///
/// Nothing is left behind in the JSON: it is the store file itself, so a copy
/// put back in Application Support restores the app exactly.
enum ExportFormat: String, CaseIterable, Identifiable {
    case json, markdown, csv

    var id: String { rawValue }

    var label: String {
        switch self {
        case .json:     return "Full Backup (JSON)…"
        case .markdown: return "Readable Copy (Markdown)…"
        case .csv:      return "Tasks for a Spreadsheet (CSV)…"
        }
    }

    var ext: String {
        switch self {
        case .json: return "json"
        case .markdown: return "md"
        case .csv: return "csv"
        }
    }
}

enum Exporter {

    // MARK: - Entry point

    static func data(_ format: ExportFormat,
                     projects: [Project], tasks: [Item], tags: [Tag],
                     documents: [DocItem] = []) throws -> Data {
        let text: String
        switch format {
        case .json:     return try json(projects: projects, tasks: tasks, tags: tags, documents: documents)
        case .markdown: text = markdown(projects: projects, tasks: tasks, tags: tags, documents: documents)
        case .csv:      text = csv(projects: projects, tasks: tasks, tags: tags)
        }
        guard let d = text.data(using: .utf8) else {
            throw ExportError.encodingFailed
        }
        return d
    }

    static func suggestedName(_ format: ExportFormat) -> String {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        return "Momentum-\(f.string(from: Date())).\(format.ext)"
    }

    // MARK: - JSON

    /// The same shape `AppStore` writes, so this file can simply be copied back
    /// into Application Support to restore everything.
    private static func json(projects: [Project], tasks: [Item], tags: [Tag],
                             documents: [DocItem]) throws -> Data {
        let snap = Snapshot(version: 1, projects: projects, tasks: tasks, tags: tags, seeded: true,
                            documents: documents)
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        enc.dateEncodingStrategy = .iso8601
        return try enc.encode(snap)
    }

    // MARK: - Markdown

    private static func markdown(projects: [Project], tasks: [Item], tags: [Tag],
                                 documents: [DocItem]) -> String {
        var out: [String] = []
        let stamp = DateFormatter()
        stamp.dateFormat = "d MMMM yyyy 'at' HH:mm"

        out.append("# Momentum")
        out.append("")
        out.append("Exported \(stamp.string(from: Date())) · \(tasks.count) task\(tasks.count == 1 ? "" : "s")"
                   + " · \(projects.count) project\(projects.count == 1 ? "" : "s")"
                   + " · \(tags.count) tag\(tags.count == 1 ? "" : "s")")

        func tagNames(_ item: Item) -> String {
            let names = item.tagIDs.compactMap { id in tags.first { $0.id == id }?.name }
            return names.isEmpty ? "" : names.map { "#" + $0 }.joined(separator: " ")
        }

        func render(_ item: Item, fields: [FieldDef]) {
            let box = item.isDone ? "x" : " "
            var line = "- [\(box)] **\(item.title)**"
            var meta: [String] = [item.category.rawValue.capitalized]
            if let due = item.due {
                meta.append("due " + (DateFmt.hasTime(due)
                                      ? DateFmt.dayMonthYear.string(from: due) + " " + DateFmt.time.string(from: due)
                                      : DateFmt.dayMonthYear.string(from: due)))
            }
            if let start = item.start {
                meta.append("starts " + DateFmt.dayMonthYear.string(from: start))
            }
            if item.priority != .none { meta.append(item.priority.label.lowercased() + " priority") }
            if item.status != .backlog && item.status != .done { meta.append(item.status.label.lowercased()) }
            if let e = item.estimateHours { meta.append(String(format: "~%.1fh", e)) }
            let t = tagNames(item)
            if !t.isEmpty { meta.append(t) }
            line += "  \n  _" + meta.joined(separator: " · ") + "_"
            out.append(line)

            if !item.notes.isEmpty {
                out.append("")
                for l in item.notes.split(separator: "\n", omittingEmptySubsequences: false) {
                    out.append("  > " + l)
                }
            }

            if !item.checkpoints.isEmpty {
                out.append("")
                for c in item.checkpoints {
                    var cl = "  - [\(c.done ? "x" : " ")] \(c.title)"
                    if let d = c.due { cl += " — _\(DateFmt.dayMonth.string(from: d))_" }
                    out.append(cl)
                }
            }

            if !item.links.isEmpty {
                out.append("")
                out.append("  Links:")
                for r in item.links {
                    let mark = r.done ? "✓" : "○"
                    out.append("  - \(mark) [\(r.displayTitle)](\(r.normalizedURL))")
                }
            }

            // Custom field values belong to the project's own definitions.
            let filled = fields.compactMap { f -> String? in
                guard let v = item.values[f.id.uuidString], !v.isEmpty else { return nil }
                return "  - \(f.name): \(v)"
            }
            if !filled.isEmpty {
                out.append("")
                out.append("  Fields:")
                out.append(contentsOf: filled)
            }

            if !item.dependsOn.isEmpty {
                let names = item.dependsOn.compactMap { id in tasks.first { $0.id == id }?.title }
                if !names.isEmpty {
                    out.append("")
                    out.append("  Waits on: " + names.joined(separator: ", "))
                }
            }

            for p in item.pages {
                out.append("")
                out.append("  <details><summary>📄 \(p.title)</summary>")
                out.append("")
                for l in p.body.split(separator: "\n", omittingEmptySubsequences: false) {
                    out.append("  " + l)
                }
                out.append("")
                out.append("  </details>")
            }
            out.append("")
        }

        for project in projects {
            let mine = tasks.filter { $0.projectID == project.id }
            out.append("")
            out.append("## \(project.name)")
            let open = mine.filter { !$0.isDone }.count
            out.append("")
            out.append("_\(mine.count) task\(mine.count == 1 ? "" : "s"), \(open) open_")
            out.append("")
            if mine.isEmpty { out.append("_Nothing here._"); out.append("") }
            for item in mine { render(item, fields: project.fields) }
        }

        let loose = tasks.filter { $0.projectID == nil }
        if !loose.isEmpty {
            out.append("")
            out.append("## No project")
            out.append("")
            for item in loose { render(item, fields: []) }
        }

        if !tags.isEmpty {
            out.append("")
            out.append("## Tags")
            out.append("")
            for t in tags.sorted(by: { $0.name < $1.name }) {
                let n = tasks.filter { $0.tagIDs.contains(t.id) }.count
                out.append("- #\(t.name) — \(n) task\(n == 1 ? "" : "s")")
            }
            out.append("")
        }

        if !documents.isEmpty {
            out.append("")
            out.append("## Documents")
            for d in documents.sorted(by: { $0.updatedAt > $1.updatedAt }) {
                out.append("")
                out.append("### " + (d.title.isEmpty ? "Untitled" : d.title))
                out.append("")
                // A readable copy must not undo the PIN.
                if d.isProtected {
                    out.append("_Protected with a PIN, so its text is not included._")
                } else {
                    out.append(d.body ?? "")
                }
            }
            out.append("")
        }

        return out.joined(separator: "\n")
    }

    // MARK: - CSV

    private static func csv(projects: [Project], tasks: [Item], tags: [Tag]) -> String {
        let headers = ["Title", "Project", "Category", "Status", "Priority", "Start", "Due",
                       "Done", "Completed", "Tags", "Checkpoints", "Checkpoints done",
                       "Links", "Pages", "Estimate (h)", "Notes", "Created"]
        var rows = [headers.map(quote).joined(separator: ",")]

        let day = DateFormatter()
        day.dateFormat = "yyyy-MM-dd"
        let stamp = DateFormatter()
        stamp.dateFormat = "yyyy-MM-dd HH:mm"

        func dateCell(_ d: Date?) -> String {
            guard let d else { return "" }
            return DateFmt.hasTime(d) ? stamp.string(from: d) : day.string(from: d)
        }

        for item in tasks {
            let project = projects.first { $0.id == item.projectID }?.name ?? ""
            let names = item.tagIDs.compactMap { id in tags.first { $0.id == id }?.name }
            let cells = [
                item.title,
                project,
                item.category.rawValue,
                item.status.label,
                item.priority == .none ? "" : item.priority.label,
                dateCell(item.start),
                dateCell(item.due),
                item.isDone ? "yes" : "no",
                dateCell(item.completedAt),
                names.joined(separator: " "),
                String(item.checkpoints.count),
                String(item.checkpoints.filter(\.done).count),
                String(item.links.count),
                String(item.pages.count),
                item.estimateHours.map { String(format: "%.2f", $0) } ?? "",
                item.notes,
                dateCell(item.createdAt)
            ]
            rows.append(cells.map(quote).joined(separator: ","))
        }
        // Excel on macOS reads UTF-8 CSV correctly only with a BOM; Numbers and
        // Sheets ignore it. Added by the writer, not here, so the string stays clean.
        return rows.joined(separator: "\r\n") + "\r\n"
    }

    /// RFC 4180: wrap every field, and double any quote inside it. Always quoting
    /// means commas, newlines and leading zeros survive the trip to a spreadsheet.
    private static func quote(_ s: String) -> String {
        "\"" + s.replacingOccurrences(of: "\"", with: "\"\"") + "\""
    }
}

enum ExportError: LocalizedError {
    case encodingFailed
    var errorDescription: String? { "Momentum could not encode the export as text." }
}

// MARK: - Saving

enum ExportPanel {

    /// Asks where to put it, writes it, and reveals it in Finder.
    static func run(_ format: ExportFormat, store: AppStore) {
        let panel = NSSavePanel()
        panel.title = "Export Momentum"
        panel.nameFieldStringValue = Exporter.suggestedName(format)
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.message = "Everything in Momentum, as \(format.ext.uppercased())."

        guard panel.runModal() == .OK, let url = panel.url else { return }

        do {
            var data = try Exporter.data(format,
                                         projects: store.projects,
                                         tasks: store.tasks,
                                         tags: store.tags,
                                         documents: store.documents)
            if format == .csv {
                // UTF-8 BOM, so Excel does not mangle accented characters.
                data = Data([0xEF, 0xBB, 0xBF]) + data
            }
            try data.write(to: url, options: .atomic)
            NSWorkspace.shared.activateFileViewerSelecting([url])
        } catch {
            let alert = NSAlert()
            alert.messageText = "Could not save the export"
            alert.informativeText = error.localizedDescription
            alert.alertStyle = .warning
            alert.addButton(withTitle: "OK")
            alert.runModal()
        }
    }
}
