import Foundation
import JavaScriptCore

struct Dish: Codable, Identifiable {
    let id = UUID()
    private enum CodingKeys: String, CodingKey { case name, quantity, amount, discount, discountRate }
    var name: String
    var quantity: Int
    var amount: Int
    var discount: Int?
    var discountRate: Int?

    var saving: Int {
        discountRate.map { (amount * $0 + 500_000) / 1_000_000 } ?? discount ?? 0
    }
}

struct Receipt: Codable {
    var items: [Dish]
    var symbol: String
    var tax: Int
    var service: Int
    var taxRates: [Int]
    var serviceRates: [Int]
    var taxInferred: Bool
    var serviceInferred: Bool
    var discount: Int
    var discountRate: Int?
    var taxOnNet: Bool?
    var rounding: Int?
    var printed: Int?
    var included: Bool
    var usedAI: Bool

    var subtotal: Int { items.reduce(0) { $0 + $1.amount } }
    var netSubtotal: Int { items.reduce(0) { $0 + $1.amount - $1.saving } }
    var total: Int { share(selecting: items.map(\.quantity))?.total ?? 0 }
    var emptySelection: [Int] { Array(repeating: 0, count: items.count) }
    var mismatch: Bool { printed.map { $0 != total } ?? false }

    static func percentage(_ rate: Int) -> String {
        (Double(rate) / 10000).formatted(.number.precision(.fractionLength(0...4)))
    }

    var taxLabel: String { label(included ? "includedTax" : "tax", taxRates, taxInferred) }
    var discountLabel: String {
        if let rate = discountRate, rate > 0, netSubtotal == subtotal {
            return label("discount", [rate], false)
        }
        return L("discount")
    }
    var serviceLabel: String { label("service", serviceRates, serviceInferred) }

    private func label(_ key: String, _ rates: [Int], _ inferred: Bool) -> String {
        guard !rates.isEmpty else { return L(key) }
        return L(key) + (inferred ? " ≈ " : "  ") + rates.map { Self.percentage($0) + "%" }.joined(separator: " + ")
    }

    func money(_ amount: Int) -> String {
        let sign = amount < 0 ? "−" : ""
        let prefix = symbol.last?.isLetter == true ? symbol + " " : symbol
        return sign + prefix + Self.number(abs(amount))
    }

    static func number(_ amount: Int) -> String {
        String(format: "%.2f", Double(amount) / 100)
    }

    func share(selecting counts: [Int], people: Int = 1) -> Amounts? {
        try? Calculator.call("split", [Calculator.object(self), counts, people])
    }
}

struct Amounts: Codable {
    let lines: [Int]
    let subtotal: Int
    let tax: Int
    let service: Int
    let discount: Int
    let rounding: Int?
    let total: Int
    let shares: [Int]?
    let itemDiscounts: [Int]?

    var sharePrices: [Int] {
        guard let first = shares?.first, let last = shares?.last else { return [] }
        return first == last ? [first] : [first, last]
    }

    func shareLabel(_ price: Int) -> String {
        let count = shares?.filter { $0 == price }.count ?? 0
        return L("perPerson") + " ×\(count)"
    }
}

struct SavedSelection: Codable, Identifiable {
    let id: UUID
    let date: Date
    let bill: Receipt
    let amounts: Amounts

    private static var file: URL {
        URL.applicationSupportDirectory.appending(path: "selections.json")
    }

    static func load() throws -> [SavedSelection] {
        guard FileManager.default.fileExists(atPath: file.path) else { return [] }
        return try JSONDecoder().decode([SavedSelection].self, from: Data(contentsOf: file))
    }

    static func save(_ bill: Receipt, counts: [Int], amounts: Amounts) throws {
        var snapshot = bill
        snapshot.rounding = amounts.rounding
        snapshot.discount = amounts.discount - (amounts.itemDiscounts?.reduce(0,+) ?? 0)
        let selected = amounts.shares != nil && counts.allSatisfy { $0 == 0 } ? bill.items.map(\.quantity) : counts
        snapshot.items = bill.items.indices.compactMap { i in
            guard selected[i] > 0 else { return nil }
            return Dish(name: bill.items[i].name, quantity: selected[i], amount: amounts.lines[i],
                        discount: amounts.itemDiscounts?[i])
        }
        var entries = try load()
        entries.append(SavedSelection(id: UUID(), date: Date(), bill: snapshot, amounts: amounts))
        try FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        try JSONEncoder().encode(entries).write(to: file, options: .atomic)
    }
}

enum Calculator {
    enum Failure: Error { case invalidData }

    static func object<T: Encodable>(_ value: T) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value))
    }

    // Only evaluate the bundled source. OCR and generated text are data arguments.
    private static let context: JSContext? = {
        guard let url = Bundle.main.url(forResource: "Receipt", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8),
              let context = JSContext() else { return nil }
        context.evaluateScript(source)
        return context
    }()

    static func call<T: Decodable>(_ function: String, _ arguments: [Any]) throws -> T {
        guard let value = context?.objectForKeyedSubscript(function)?.call(withArguments: arguments)?.toObject(),
              JSONSerialization.isValidJSONObject(value) else { throw Failure.invalidData }
        return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: value))
    }
}
