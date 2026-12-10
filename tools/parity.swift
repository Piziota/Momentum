import Foundation
let cases = try! String(contentsOfFile: CommandLine.arguments[1])
    .split(separator: "\n").map(String.init)
let iso = ISO8601DateFormatter()
var rows: [[String: String]] = []
for c in cases {
    let p = QuickParser.parse(c)
    rows.append([
        "in": c,
        "title": p.title,
        "due": p.due.map { iso.string(from: $0) } ?? "",
        "tags": p.tagNames.joined(separator: ","),
        "project": p.projectQuery ?? "",
        "priority": String(p.priority.rawValue),
        "estimate": p.estimateHours.map { String(format: "%.4f", $0) } ?? "",
    ])
}
let d = try! JSONSerialization.data(withJSONObject: rows, options: [.sortedKeys, .prettyPrinted])
print(String(data: d, encoding: .utf8)!)
