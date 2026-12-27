import SwiftUI

struct SimulatorCheck: View {
    private let mode = ["-history", "-closing", "-settings", "-review", "-rates", "-system", "-discount"].first {
        ProcessInfo.processInfo.arguments.contains($0)
    } ?? "-selection"
    @AppStorage("appearance") private var appearance = Appearance.system
    @State private var bill: Receipt?
    @State private var history = false
    @State private var showSettings = false
    @State private var result = "Checking receipt…"

    var body: some View {
        Group {
            if mode == "-settings" {
                Color.page.ignoresSafeArea()
                    .sheet(isPresented: $showSettings) { AppSettings() }
            } else if mode == "-system" {
                AppSettings()
            } else if history {
                HistoryView()
            } else if let bill, mode == "-review" || mode == "-rates" {
                BillEditor(receipt: bill, photo: mode == "-review" ? sushiImage() : nil) { _ in }
            } else if let bill {
                SplitView(receipt: bill, photo: nil)
            } else {
                Text(result)
            }
        }.task { await check() }
    }

    // A synthetic three-column ticket. Prices slope upward at the top and
    // downward at the bottom, and the last item wraps onto three lines.
    @MainActor private func tableImage() -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: 1000, height: 2090), format: format).pngData { context in
            UIColor.white.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 1000, height: 2090))
            func printLine(_ text: String, _ x: Int, _ y: Int) {
                (text as NSString).draw(at: CGPoint(x: x, y: y), withAttributes: [
                    .font: UIFont.systemFont(ofSize: 36), .foregroundColor: UIColor.black
                ])
            }
            printLine("Invoice : #4-00031415", 46, 45)
            printLine("Item", 46, 142)
            printLine("U.P (RM)", 565, 145)
            printLine("Price (RM)", 760, 114)
            let names = [
                "4x Fragrant Rice\n香米饭", "Signature Stir-fried\nPork 农家小炒肉",
                "1x Stir-Fried Broccoli\n清炒西兰花", "1x Tomato Scrambled Eggs\n番茄炒鸡蛋",
                "1x Pineapple Sweet &\nSour Chicken", "1x ChongQing Spicy\nChicken",
                "1x Shredded Cabbage\n手撕包菜", "1x Tea-Smoked Goose with\nChili",
                "1x Boiled Fish with\nGreen Sichuan\nPeppercorns"
            ]
            let prices = ["8.80","9.80","6.10","5.80","10.30","9.80","6.80","9.50","16.80"]
            for i in names.indices {
                let y = 264 + i * 144
                printLine(names[i], 46, y)
                printLine(i == 0 ? "2.20" : prices[i], 622, y - 9)
                printLine(prices[i], 835, y - 54 + i * 10)
            }
            for (i, label) in ["Subtotal","Rounding","Total","QR","Change"].enumerated() {
                let y = 1610 + i * 65
                printLine(label, 560, y)
                printLine(i == 1 || i == 4 ? "0.00" : "83.70", 835, y + 28)
            }
            printLine("Thank You and Please Come Again!", 156, 1990)
        }
    }

    @MainActor private func checkTable(_ folder: URL) async throws {
        let table = try await Reader.scan(tableImage())
        result = "Table: \(table.items.map(\.name)) \(table.items.map(\.amount)) total \(table.total)"
        let selected = [0,0,0,1,1,0,1,1,0]
        guard table.items.map(\.amount) == [880,980,610,580,1030,980,680,950,1680],
              table.items.first?.quantity == 4, table.items[1].name.contains("Pork"),
              table.items[1].name.replacingOccurrences(of: " ", with: "").contains("农家小炒肉"),
              table.total == 8370, table.discount == 0,
              table.share(selecting: selected)?.total == 3240 else { throw Calculator.Failure.invalidData }
        var partial = table.emptySelection
        partial[0] = 1
        guard table.share(selecting: partial)?.total == 220 else { throw Calculator.Failure.invalidData }
        for (name, counts) in [("chosen",selected), ("one-rice",partial), ("entire",table.emptySelection)] {
            let image = try ReceiptExport.render(table, chosen: counts)
            try image.pngData()?.write(to: folder.appending(path: name + ".png"))
        }
    }

    @MainActor private func sushiImage() -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: 920, height: 870), format: format).pngData { context in
            UIColor.white.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 920, height: 870))
            func line(_ text: String, _ x: Int, _ y: Int) {
                (text as NSString).draw(at: CGPoint(x: x, y: y), withAttributes: [
                    .font: UIFont.monospacedSystemFont(ofSize: 38, weight: .regular), .foregroundColor: UIColor.black
                ])
            }
            let names = ["Chawanmushi", "Tempura (S)", "Yakiniku Don", "Jo Unagi Sushi", "Ocha",
                         "Sub-Total", "6% Gov Service Tax", "Total", "Rounding", "Total after Rounding"]
            let prices = ["6.42","15.85","15.85","10.19","3.02","51.33","3.08","54.41","0.01","54.40"]
            for i in names.indices {
                let y = 55 + i * 74 + (i < 5 ? 0 : 40)
                line(names[i], 50, y)
                if i < 5 { line(i == 4 ? "2" : "1", 590, y - 9) }
                line((i == 8 ? "-RM" : "RM") + prices[i], 690, y - (i < 5 ? 12 : 0))
            }
        }
    }

    @MainActor private func check() async {
        UserDefaults.standard.set("zh-Hans", forKey: "language")
        let folder = URL.documentsDirectory
        let sushi = folder.appending(path: "sushi.json")
        do {
            if mode == "-closing" {
                let receipt = try await Reader.scan(sushiImage())
                result = "Sushi: \(receipt.items) tax \(receipt.taxRates) total \(receipt.total) printed \(String(describing: receipt.printed))"
                guard receipt.items.map(\.amount) == [642,1585,1585,1019,302],
                      receipt.items.map(\.quantity) == [1,1,1,1,2],
                      receipt.taxRates == [60000], receipt.serviceRates.isEmpty, receipt.tax == 308,
                      receipt.total == 5440, receipt.printed == 5440, receipt.rounding == -1,
                      receipt.share(selecting: [1,1,1,1,2])?.total == 5440,
                      receipt.share(selecting: [0,0,0,0,1])?.total == 160 else { throw Calculator.Failure.invalidData }
                try JSONEncoder().encode(receipt).write(to: sushi)
                bill = receipt
                result = "PASS Vision 5 rows, 2 teas, 6% tax, rounded 54.40, single tea 1.60"
            } else if mode == "-settings" || mode == "-system" {
                if mode == "-settings" {
                    showSettings = true
                    try await Task.sleep(for: .seconds(4))
                }
                appearance = mode == "-settings" ? .light : .system
                result = "PASS set appearance \(appearance.rawValue)"
            } else if mode == "-review" || mode == "-rates" {
                guard appearance == .light else { throw Calculator.Failure.invalidData }
                if mode == "-rates" { appearance = .dark }
                bill = try JSONDecoder().decode(Receipt.self, from: Data(contentsOf: sushi))
                result = "PASS persisted light preference, editor appearance \(appearance.rawValue)"
            } else if mode == "-discount" {
                let text = "Name Quantity Price Amount\nSpicy Pot\n0.435 58.00 RM25.23\nSubtotal RM25.2\n3\n优惠Voucher 5% -RM1.26\nTotal Accounts RM23.97\nReceivable\nQR code payment RM23.97"
                let pot: Receipt = try Calculator.call("parseReceipt", [text])
                let counts = pot.emptySelection
                guard pot.items.count == 1, pot.discountRate == 50000, pot.total == 2397,
                      let third = pot.share(selecting: counts, people: 3), third.discount == 126,
                      third.shares == [799,799,799],
                      pot.share(selecting: [1], people: 2)?.shares == [1199,1198] else {
                    throw Calculator.Failure.invalidData
                }
                try SavedSelection.save(pot, counts: counts, amounts: third)
                let saved = try SavedSelection.load().last
                guard saved?.amounts.shares == third.shares, saved?.bill.items.count == 1,
                      saved?.bill.total == 2397 else { throw Calculator.Failure.invalidData }
                let combo: Receipt = try Calculator.call("parseReceipt", ["Tea 10.00\nItem Discount 10%\nRice 20.00\nSubtotal 29.00\nVoucher 5%"])
                guard combo.share(selecting: [1,0], people: 2)?.shares == [428,427] else {
                    throw Calculator.Failure.invalidData
                }
                let image = try ReceiptExport.render(pot, chosen: counts, people: 2)
                try image.pngData()?.write(to: folder.appending(path: "split-two.png"))
                bill = pot
                result = "PASS voucher 1.26, net 23.97, 3-way, 2-way, item and bill discounts, history and export"
            } else if mode == "-history" {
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
                try await checkTable(folder)
                try SavedSelection.save(receipt, counts: counts, amounts: amounts)
                bill = receipt
                result = "PASS Vision OCR, JSCore, 19.24, nine dishes 83.70, selected 32.40, one rice 2.20, exports and local save"
            }
        } catch {
            result = "FAIL \(error) \(result)"
        }
        try? (result + "\n").write(to: folder.appending(path: String(mode.dropFirst()) + ".txt"),
                                   atomically: true, encoding: .utf8)
    }
}
