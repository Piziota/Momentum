import Foundation

/// Mac side of the cross-platform check, built from the app's own Sources
/// (everything but App.swift): a store and a locked document written by the
/// Windows code must load and open here, and one locked here goes back.
/// Usage: momentum-check <dir written by make-fixtures.mjs>
@main
struct MomentumCheck {
    struct WindowsDoc: Codable { var pin: String; var text: String; var plainText: String; var tasks: Int }
    struct MacDoc: Codable { var id: String; var pin: String; var text: String }

    static func main() throws {
        let dir = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let win = try JSONDecoder().decode(WindowsDoc.self,
                                           from: Data(contentsOf: dir.appendingPathComponent("windows-doc.json")))

        // A store saved by the Windows app loads, documents included.
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .momentum
        let snap = try dec.decode(Snapshot.self,
                                  from: Data(contentsOf: dir.appendingPathComponent("windows-store.json")))
        check(snap.tasks.count == win.tasks, "the Windows store loaded \(snap.tasks.count) tasks, expected \(win.tasks)")
        let docs = snap.documents ?? []
        check(docs.count == 2, "the Windows store loaded \(docs.count) documents, expected 2")
        guard let locked = docs.first(where: { $0.isProtected }), let cipher = locked.cipher,
              let plain = docs.first(where: { !$0.isProtected }) else { fail("documents missing") }
        check(plain.body == win.plainText, "the plain document's text changed")

        // ...and the document locked on Windows opens with its PIN, and only with it.
        check(Vault.unlock(pin: win.pin, cipher: cipher, docID: locked.id)?.text == win.text,
              "the Windows-locked document did not open with its PIN")
        check(Vault.unlock(pin: "0000", cipher: cipher, docID: locked.id) == nil, "a wrong PIN opened it")
        check(Vault.unlock(pin: win.pin, cipher: cipher, docID: locked.id.uppercased()) == nil,
              "it opened under another document's id")

        // One locked here: opens here, saves again under the same key, and goes back.
        let id = UUID().uuidString.lowercased()
        let text = "Locked on a Mac — ünïcödé ✓\nsecond line"
        guard let made = Vault.protect(pin: "2468", text: text, docID: id) else { fail("could not protect a document") }
        check(Vault.unlock(pin: "2468", cipher: made.cipher, docID: id)?.text == text, "a Mac-locked document did not reopen")
        guard let resealed = Vault.reseal(text + "!", key: made.key, like: made.cipher, docID: id) else { fail("could not re-save") }
        check(Vault.unlock(pin: "2468", cipher: resealed, docID: id)?.text == text + "!", "a re-saved document did not reopen")

        // Saved the way the app saves.
        var out = snap
        out.documents = docs + [DocItem(id: id, title: "From the Mac", body: nil, cipher: resealed,
                                        createdAt: Date(), updatedAt: Date())]
        let enc = JSONEncoder()
        enc.outputFormatting = [.prettyPrinted, .sortedKeys]
        enc.dateEncodingStrategy = .iso8601
        try enc.encode(out).write(to: dir.appendingPathComponent("mac-store.json"))
        try JSONEncoder().encode(MacDoc(id: id, pin: "2468", text: text + "!"))
            .write(to: dir.appendingPathComponent("mac-doc.json"))
        print("Mac side: the Windows store loads, its locked document opens, and a Mac-locked one is written")
    }

    static func check(_ ok: Bool, _ message: @autoclosure () -> String) {
        if !ok { fail(message()) }
    }

    static func fail(_ message: String) -> Never {
        FileHandle.standardError.write(("FAIL: " + message + "\n").data(using: .utf8)!)
        exit(1)
    }
}
