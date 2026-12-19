import SwiftUI
import CryptoKit

/// The document on screen. A protected one's key lives here, in memory only,
/// and goes when the document closes.
struct OpenDoc {
    let id: String
    var key: SymmetricKey?
}

enum DocumentFmt {
    static func edited(_ d: Date) -> String {
        "Edited " + DateFmt.dayMonth.string(from: d) + ", " + DateFmt.time.string(from: d)
    }
}

// MARK: - Store

extension AppStore {

    var documentsByDate: [DocItem] {
        let all = documents.sorted { $0.updatedAt > $1.updatedAt }
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return all }
        // A protected document is found by its title only.
        return all.filter { $0.title.lowercased().contains(q) || ($0.body ?? "").lowercased().contains(q) }
    }

    func document(_ id: String) -> DocItem? { documents.first { $0.id == id } }

    func editDocument(_ id: String, _ change: (inout DocItem) -> Void) {
        guard let i = documents.firstIndex(where: { $0.id == id }) else { return }
        change(&documents[i])
    }

    /// Opens a document that is already readable: plain, or just unlocked.
    func show(_ id: String, key: SymmetricKey?, text: String) {
        if case .document = route { closeDoc() }
        docDraft = text
        docDirty = false
        openDoc = OpenDoc(id: id, key: key)
        route = .document(id)
    }

    /// Every keystroke lands here; the save follows after a short pause.
    func typed(_ text: String) {
        guard text != docDraft else { return }
        docDraft = text
        docDirty = true
        docSaveWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.saveOpenDoc() }
        docSaveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4, execute: work)
    }

    func saveOpenDoc() {
        docSaveWork?.cancel()
        docSaveWork = nil
        guard docDirty, let open = openDoc, let d = document(open.id) else { return }
        docDirty = false
        let text = docDraft
        if let key = open.key, let old = d.cipher {
            guard let sealed = Vault.reseal(text, key: key, like: old, docID: d.id) else { return }
            editDocument(d.id) { $0.cipher = sealed; $0.updatedAt = Date() }
        } else {
            editDocument(d.id) { $0.body = text; $0.updatedAt = Date() }
        }
    }

    func closeDoc() {
        saveOpenDoc()
        openDoc = nil
        docDraft = ""
    }

    func createDocument(title: String, pin: String?) {
        let d = DocItem(title: title)
        documents.insert(d, at: 0)
        guard let pin else { return show(d.id, key: nil, text: "") }
        DispatchQueue.global(qos: .userInitiated).async {
            let sealed = Vault.protect(pin: pin, text: "", docID: d.id)
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                guard let sealed else {
                    // Never leave unprotected what was asked to be protected.
                    self.documents.removeAll { $0.id == d.id }
                    return
                }
                self.editDocument(d.id) { $0.body = nil; $0.cipher = sealed.cipher }
                self.show(d.id, key: sealed.key, text: "")
            }
        }
    }

    /// Checks a PIN off the main thread. Calls back with nil on success (and then
    /// opens the document), or with what to tell the person.
    func tryUnlock(_ doc: DocItem, pin: String, done: @escaping (String?) -> Void) {
        guard let cipher = doc.cipher else { return done(nil) }
        let until = pinFailures[doc.id]?.until ?? .distantPast
        let wait = Int(until.timeIntervalSinceNow.rounded(.up))
        if wait > 0 { return done("Too many wrong PINs. Try again in \(wait) s.") }
        DispatchQueue.global(qos: .userInitiated).async {
            let opened = Vault.unlock(pin: pin, cipher: cipher, docID: doc.id)
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if let opened {
                    self.pinFailures[doc.id] = nil
                    done(nil)
                    // After the sheet has gone, so it is not left over the editor.
                    DispatchQueue.main.async { self.show(doc.id, key: opened.key, text: opened.text) }
                    return
                }
                let count = (self.pinFailures[doc.id]?.count ?? 0) + 1
                let lockout = count % 5 == 0
                let previous = self.pinFailures[doc.id]?.until ?? .distantPast
                self.pinFailures[doc.id] = (count, lockout ? Date().addingTimeInterval(30) : previous)
                done(lockout ? "Wrong PIN. Wait 30 seconds before trying again." : "Wrong PIN.")
            }
        }
    }

    func addPin(_ pin: String) {
        saveOpenDoc()
        guard let id = openDoc?.id else { return }
        let text = docDraft
        DispatchQueue.global(qos: .userInitiated).async {
            let sealed = Vault.protect(pin: pin, text: text, docID: id)
            DispatchQueue.main.async { [weak self] in
                guard let self, let sealed, self.openDoc?.id == id else { return }
                self.editDocument(id) { $0.body = nil; $0.cipher = sealed.cipher; $0.updatedAt = Date() }
                self.openDoc?.key = sealed.key
                // Anything typed while the key was being made is saved under it now.
                if self.docDraft != text { self.docDirty = true; self.saveOpenDoc() }
            }
        }
    }

    func removePin() {
        saveOpenDoc()
        guard let id = openDoc?.id else { return }
        let text = docDraft
        editDocument(id) { $0.cipher = nil; $0.body = text; $0.updatedAt = Date() }
        openDoc?.key = nil
    }

    func deleteDocument(_ id: String) {
        if openDoc?.id == id {
            docSaveWork?.cancel()
            docDirty = false
            openDoc = nil
        }
        documents.removeAll { $0.id == id }
        if route == .document(id) { route = .documents }
    }
}

// MARK: - Views

struct DocumentsArea: View {
    @EnvironmentObject var store: AppStore

    var body: some View {
        Group {
            if case .document(let id) = store.route {
                DocumentEditor(id: id).id(id)
            } else {
                DocumentList()
            }
        }
        .sheet(isPresented: $store.newDocumentOpen) {
            NewDocumentSheet().environmentObject(store)
        }
    }
}

struct DocumentList: View {
    @EnvironmentObject var store: AppStore
    @State private var unlocking: DocItem? = nil
    private let columns = [GridItem(.adaptive(minimum: 230), spacing: 12)]

    var body: some View {
        ScrollView {
            let docs = store.documentsByDate
            if docs.isEmpty {
                EmptyState(icon: "doc.text",
                           title: store.search.isEmpty ? "No documents yet" : "No matches",
                           message: store.search.isEmpty
                             ? "Notes to keep. Use New document, and lock any of them with a 4-digit PIN."
                             : "Protected documents are only found by their title.",
                           tint: Theme.teal)
            } else {
                LazyVGrid(columns: columns, alignment: .leading, spacing: 12) {
                    ForEach(docs) { d in
                        DocumentCard(doc: d) { open(d) }
                    }
                }
                .padding(.horizontal, 24)
                .padding(.top, 14)
                .padding(.bottom, 40)
            }
        }
        .scrollIndicators(.hidden)
        .sheet(item: $unlocking) { d in
            UnlockSheet(doc: d).environmentObject(store)
        }
    }

    private func open(_ d: DocItem) {
        if d.isProtected { unlocking = d } else { store.show(d.id, key: nil, text: d.body ?? "") }
    }
}

struct DocumentCard: View {
    var doc: DocItem
    var action: () -> Void
    @State private var hover = false

    private var snippet: String {
        if doc.isProtected { return "Protected with a PIN" }
        let t = (doc.body ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? "Empty" : String(t.prefix(180))
    }

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 7) {
                HStack(spacing: 6) {
                    if doc.isProtected {
                        Image(systemName: "lock.fill")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Theme.textDim)
                    }
                    Text(doc.title.isEmpty ? "Untitled" : doc.title)
                        .font(Theme.display(14, .semibold))
                        .foregroundStyle(Theme.text)
                        .lineLimit(2)
                }
                Text(snippet)
                    .font(Theme.ui(12))
                    .italic(doc.isProtected)
                    .foregroundStyle(doc.isProtected ? Theme.textFaint : Theme.textDim)
                    .lineLimit(4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Spacer(minLength: 0)
                Text(DocumentFmt.edited(doc.updatedAt))
                    .font(Theme.ui(10.5))
                    .foregroundStyle(Theme.textFaint)
            }
            .padding(14)
            .frame(maxWidth: .infinity, minHeight: 138, alignment: .topLeading)
            .card(hovering: hover)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHoverSpring { hover = $0 }
    }
}

struct DocumentEditor: View {
    @EnvironmentObject var store: AppStore
    let id: String
    @State private var text = ""
    @State private var choosingPin = false
    @State private var confirmRemove = false
    @State private var confirmDelete = false
    @State private var unlocking: DocItem? = nil

    var body: some View {
        if let d = store.document(id) {
            if store.openDoc?.id == id {
                editor(d)
            } else {
                VStack(spacing: 4) {
                    EmptyState(icon: "lock.fill", title: "This document is locked",
                               message: "Enter its PIN to read it.", tint: Theme.teal)
                    PrimaryButton(title: "Enter PIN", icon: "lock.open", tint: Theme.teal) { unlocking = d }
                }
                .sheet(item: $unlocking) { d in UnlockSheet(doc: d).environmentObject(store) }
            }
        } else {
            EmptyState(icon: "doc.text", title: "Deleted",
                       message: "This document has been deleted.", tint: Theme.teal)
        }
    }

    private var titleBinding: Binding<String> {
        Binding(get: { store.document(id)?.title ?? "" },
                set: { v in store.editDocument(id) { $0.title = v; $0.updatedAt = Date() } })
    }

    private func editor(_ d: DocItem) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                GhostButton(title: "Documents", icon: "chevron.left") { store.route = .documents }
                Text((d.isProtected ? "Encrypted with your PIN · " : "") + DocumentFmt.edited(d.updatedAt))
                    .font(Theme.ui(11))
                    .foregroundStyle(Theme.textFaint)
                Spacer()
                if d.isProtected {
                    GhostButton(title: "Remove PIN") { confirmRemove = true }
                    IconButton(icon: "lock.fill", help: "Lock now") { store.route = .documents }
                } else {
                    GhostButton(title: "Add PIN", icon: "lock") { choosingPin = true }
                }
                IconButton(icon: "trash", help: "Delete document") { confirmDelete = true }
            }

            VStack(alignment: .leading, spacing: 10) {
                TextField("Untitled", text: titleBinding)
                    .textFieldStyle(.plain)
                    .font(Theme.display(24, .bold))
                    .foregroundStyle(Theme.text)
                TextEditor(text: $text)
                    .font(Theme.ui(14))
                    .foregroundStyle(Theme.text)
                    .scrollContentBackground(.hidden)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .onChange(of: text) { new in store.typed(new) }
            }
            .padding(.horizontal, 28)
            .padding(.vertical, 24)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .card(radius: Theme.rLg)
        }
        .padding(.horizontal, 24)
        .padding(.top, 14)
        .padding(.bottom, 24)
        .onAppear { text = store.docDraft }
        .onDisappear { store.saveOpenDoc() }
        .sheet(isPresented: $choosingPin) {
            ChoosePinSheet { pin in store.addPin(pin) }
        }
        .alert("Remove the PIN?", isPresented: $confirmRemove) {
            Button("Remove PIN", role: .destructive) { store.removePin() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The text will be saved unencrypted, so anyone using this Mac can read it.")
        }
        .confirmationDialog("Delete “\(d.title.isEmpty ? "Untitled" : d.title)”?",
                            isPresented: $confirmDelete) {
            Button("Delete", role: .destructive) { store.deleteDocument(id) }
        } message: {
            Text("This can’t be undone.")
        }
    }
}

// MARK: - PIN sheets

/// Four digits, nothing else, shown as dots.
struct PinField: View {
    var placeholder: String
    @Binding var pin: String

    var body: some View {
        SecureField(placeholder, text: $pin)
            .textFieldStyle(.plain)
            .font(.system(size: 18, weight: .semibold, design: .monospaced))
            .multilineTextAlignment(.center)
            .padding(.vertical, 9)
            .padding(.horizontal, 12)
            .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(Theme.stroke.opacity(0.8)))
            .onChange(of: pin) { new in
                let digits = String(new.filter { ("0"..."9").contains($0) }.prefix(4))
                if digits != new { pin = digits }
            }
    }
}

struct UnlockSheet: View {
    @EnvironmentObject var store: AppStore
    @Environment(\.dismiss) private var dismiss
    let doc: DocItem
    @State private var pin = ""
    @State private var problem = ""
    @State private var checking = false

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "lock.fill")
                .font(.system(size: 22, weight: .medium))
                .foregroundStyle(Theme.teal)
            Text("Enter the PIN").font(Theme.display(16, .bold))
            Text("“\(doc.title.isEmpty ? "Untitled" : doc.title)” is protected.")
                .font(Theme.ui(12))
                .foregroundStyle(Theme.textDim)
            PinField(placeholder: "PIN", pin: $pin)
            Text(problem)
                .font(Theme.ui(11.5))
                .foregroundStyle(Theme.red)
                .frame(minHeight: 16)
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                Button(checking ? "Checking…" : "Unlock", action: attempt)
                    .keyboardShortcut(.defaultAction)
                    .disabled(checking || !Vault.isPin(pin))
            }
        }
        .padding(24)
        .frame(width: 320)
        .onChange(of: pin) { new in
            if !new.isEmpty { problem = "" }
            // Unlocking goes as soon as the fourth digit is in.
            if Vault.isPin(new) { attempt() }
        }
    }

    private func attempt() {
        guard !checking, Vault.isPin(pin) else { return }
        checking = true
        store.tryUnlock(doc, pin: pin) { message in
            checking = false
            if let message {
                problem = message
                pin = ""
            } else {
                dismiss()
            }
        }
    }
}

struct ChoosePinSheet: View {
    @Environment(\.dismiss) private var dismiss
    var onChoose: (String) -> Void
    @State private var pin = ""
    @State private var again = ""
    @State private var problem = ""

    var body: some View {
        VStack(spacing: 12) {
            Text("Choose a 4-digit PIN").font(Theme.display(16, .bold))
            Text("If you forget it, the document cannot be opened again.")
                .font(Theme.ui(12))
                .foregroundStyle(Theme.textDim)
                .multilineTextAlignment(.center)
            HStack(spacing: 8) {
                PinField(placeholder: "PIN", pin: $pin)
                PinField(placeholder: "Repeat PIN", pin: $again)
            }
            Text(problem)
                .font(Theme.ui(11.5))
                .foregroundStyle(Theme.red)
                .frame(minHeight: 16)
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                Button("Protect", action: choose).keyboardShortcut(.defaultAction)
            }
        }
        .padding(24)
        .frame(width: 340)
    }

    private func choose() {
        guard Vault.isPin(pin) else { problem = "The PIN is 4 digits."; return }
        guard again == pin else { problem = "The two PINs are different."; return }
        onChoose(pin)
        dismiss()
    }
}

struct NewDocumentSheet: View {
    @EnvironmentObject var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var protect = false
    @State private var pin = ""
    @State private var again = ""
    @State private var problem = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("New document")
                .font(Theme.display(16, .bold))
                .frame(maxWidth: .infinity)
            TextField("Title", text: $title)
                .textFieldStyle(.roundedBorder)
            VStack(alignment: .leading, spacing: 6) {
                Text("Protect it with a PIN?")
                    .font(Theme.ui(12))
                    .foregroundStyle(Theme.textDim)
                Picker("Protect it with a PIN?", selection: $protect) {
                    Text("No").tag(false)
                    Text("Yes, 4-digit PIN").tag(true)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
            }
            if protect {
                HStack(spacing: 8) {
                    PinField(placeholder: "PIN", pin: $pin)
                    PinField(placeholder: "Repeat PIN", pin: $again)
                }
                Text("If you forget this PIN, the document cannot be opened again. Nobody can reset it.")
                    .font(Theme.ui(11.5))
                    .foregroundStyle(Theme.amber)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !problem.isEmpty {
                Text(problem)
                    .font(Theme.ui(11.5))
                    .foregroundStyle(Theme.red)
            }
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                Button("Create", action: create).keyboardShortcut(.defaultAction)
            }
        }
        .padding(24)
        .frame(width: 380)
    }

    private func create() {
        if protect {
            guard Vault.isPin(pin) else { problem = "The PIN is 4 digits."; return }
            guard again == pin else { problem = "The two PINs are different."; return }
        }
        let name = title.trimmingCharacters(in: .whitespaces)
        let chosen = protect ? pin : nil
        dismiss()
        store.createDocument(title: name, pin: chosen)
    }
}
