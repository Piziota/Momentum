import Foundation
import CryptoKit
import CommonCrypto

/// PIN protection for documents, byte-for-byte the same as web/vault.js, so a
/// document locked on Windows opens on the Mac with the same PIN, and back.
///
///   cipher = { v: 1, kdf: "PBKDF2-SHA256", iter, salt, iv, data }   (base64 strings)
///   key    = PBKDF2-HMAC-SHA256(PIN as UTF-8, salt [16 bytes], iter) -> 32 bytes
///   data   = AES-256-GCM(key, iv [12 bytes], text as UTF-8, additional data =
///            the document id as UTF-8), ciphertext followed by the 16-byte tag
///
/// A 4-digit PIN has 10,000 values. The slow derivation makes guessing take
/// hours instead of moments for someone with the file: it keeps out a curious
/// person, not a determined one.
struct DocCipher: Codable, Hashable {
    var v: Int
    var kdf: String
    var iter: Int
    var salt: String
    var iv: String
    var data: String
}

enum Vault {
    static let iterations = 600_000

    static func isPin(_ s: String) -> Bool {
        s.count == 4 && s.allSatisfy { ("0"..."9").contains($0) }
    }

    static func deriveKey(pin: String, salt: Data, iterations: Int) -> SymmetricKey? {
        let password = Array(pin.utf8)
        var out = [UInt8](repeating: 0, count: 32)
        let status = password.withUnsafeBufferPointer { pw in
            salt.withUnsafeBytes { s in
                pw.baseAddress!.withMemoryRebound(to: CChar.self, capacity: password.count) { pwChars in
                    CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2),
                                         pwChars, password.count,
                                         s.bindMemory(to: UInt8.self).baseAddress, salt.count,
                                         CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                                         UInt32(iterations), &out, out.count)
                }
            }
        }
        guard status == Int32(kCCSuccess) else { return nil }
        return SymmetricKey(data: out)
    }

    private static func encrypt(_ text: String, key: SymmetricKey, salt: Data,
                                iterations: Int, docID: String) throws -> DocCipher {
        let box = try AES.GCM.seal(Data(text.utf8), using: key, nonce: AES.GCM.Nonce(),
                                   authenticating: Data(docID.utf8))
        let iv = box.nonce.withUnsafeBytes { Data($0) }
        return DocCipher(v: 1, kdf: "PBKDF2-SHA256", iter: iterations,
                         salt: salt.base64EncodedString(), iv: iv.base64EncodedString(),
                         data: (box.ciphertext + box.tag).base64EncodedString())
    }

    /// Protects a document for the first time, with a fresh salt. Slow: call it off the main thread.
    static func protect(pin: String, text: String, docID: String) -> (key: SymmetricKey, cipher: DocCipher)? {
        let salt = SymmetricKey(size: .init(bitCount: 128)).withUnsafeBytes { Data($0) }
        guard let key = deriveKey(pin: pin, salt: salt, iterations: iterations),
              let cipher = try? encrypt(text, key: key, salt: salt, iterations: iterations, docID: docID)
        else { return nil }
        return (key, cipher)
    }

    /// Saves new text under a key already unlocked. Same salt, new IV every time.
    static func reseal(_ text: String, key: SymmetricKey, like old: DocCipher, docID: String) -> DocCipher? {
        guard let salt = Data(base64Encoded: old.salt) else { return nil }
        return try? encrypt(text, key: key, salt: salt, iterations: old.iter, docID: docID)
    }

    /// The key and the text, or nil when the PIN is wrong. Slow: call it off the main thread.
    static func unlock(pin: String, cipher c: DocCipher, docID: String) -> (key: SymmetricKey, text: String)? {
        guard c.kdf == "PBKDF2-SHA256",
              let salt = Data(base64Encoded: c.salt),
              let iv = Data(base64Encoded: c.iv),
              let all = Data(base64Encoded: c.data), all.count >= 16,
              let key = deriveKey(pin: pin, salt: salt, iterations: c.iter),
              let nonce = try? AES.GCM.Nonce(data: iv),
              let box = try? AES.GCM.SealedBox(nonce: nonce, ciphertext: all.dropLast(16), tag: all.suffix(16)),
              let plain = try? AES.GCM.open(box, using: key, authenticating: Data(docID.utf8))
        else { return nil }
        return (key, String(decoding: plain, as: UTF8.self))
    }
}
