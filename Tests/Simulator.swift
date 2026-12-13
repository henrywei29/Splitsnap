import SwiftUI

struct SimulatorCheck: View {
    @State private var bill: Receipt?
    @State private var history = false
    @State private var result = "Checking receipt…"

    var body: some View {
        Group {
            if history {
                HistoryView()
            } else if let bill {
                SplitView(receipt: bill, photo: nil)
            } else {
                Text(result)
            }
        }.task { await check() }
    }

    @MainActor private func check() async {
        UserDefaults.standard.set("zh-Hans", forKey: "language")
        let reload = ProcessInfo.processInfo.arguments.contains("-history")
        let folder = URL.documentsDirectory
        do {
            if reload {
                let entries = try SavedSelection.load()
                guard entries.count == 1, entries.first?.amounts.total == 1924,
                      entries.first?.bill.items.count == 2 else { throw Calculator.Failure.invalidData }
                history = true
                result = "PASS reloaded saved selection after restart"
            } else {
                let image = try Data(contentsOf: folder.appending(path: "SampleReceipt.png"))
                let receipt = try await Reader.scan(image)
                result = "Rows: \(receipt.items.map(\.name)), rates: \(receipt.taxRates), \(receipt.serviceRates)"
                let counts = [0,1,1,0]
                guard receipt.items.count == 4, receipt.items.first?.quantity == 2,
                      let amounts = receipt.share(selecting: counts),
                      amounts.total == 1924 else { throw Calculator.Failure.invalidData }
                try SavedSelection.save(receipt, counts: counts, amounts: amounts)
                bill = receipt
                result = "PASS Vision OCR, JSCore, 19.24 total and local save"
            }
        } catch {
            result = "FAIL \(error) \(result)"
        }
        try? (result + "\n").write(to: folder.appending(path: reload ? "history.txt" : "selection.txt"),
                                   atomically: true, encoding: .utf8)
    }
}
