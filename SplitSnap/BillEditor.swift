import SwiftUI

struct BillEditor: View {
    @Environment(\.dismiss) private var dismiss
    @State private var draft: Receipt
    @State private var invalid: Set<String> = []
    let photo: Data?
    let apply: (Receipt) -> Void

    init(receipt: Receipt, photo: Data?, apply: @escaping (Receipt) -> Void) {
        _draft = State(initialValue: receipt)
        self.photo = photo
        self.apply = apply
    }

    private var valid: Bool {
        invalid.isEmpty && draft.subtotal > 0
            && (draft.discountRate.map { $0 <= 1_000_000 } ?? (draft.discount <= draft.netSubtotal))
            && !draft.items.contains { $0.name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                || $0.saving > $0.amount || ($0.discountRate ?? 0) > 1_000_000 }
    }

    var body: some View {
        NavigationStack {
            Form {
                if let photo, let image = UIImage(data: photo) {
                    Image(uiImage: image).resizable().scaledToFit()
                        .accessibilityLabel(L("original"))
                        .listRowInsets(EdgeInsets())
                }
                Section(L("items")) {
                    ForEach($draft.items) { $item in
                        VStack(spacing: 10) {
                            HStack {
                                TextField(L("name"), text: $item.name)
                                if item.discount == nil && item.discountRate == nil {
                                    Button { item.discount = 0 } label: { Image(systemName: "tag") }
                                        .accessibilityLabel(L("itemDiscount")).buttonStyle(.borderless)
                                }
                            }
                            HStack {
                                Stepper("×\(item.quantity)", value: $item.quantity, in: 1...999)
                                    .fixedSize()
                                Spacer()
                                field(item.id.uuidString, value: $item.amount)
                            }
                            if item.discount != nil || item.discountRate != nil {
                                discountField("itemDiscount", key: item.id.uuidString + "-discount",
                                              amount: Binding(get: { item.discount ?? 0 }, set: { item.discount = $0 }),
                                              rate: $item.discountRate, base: item.amount)
                            }
                        }.padding(.vertical, 4)
                    }
                    .onDelete { offsets in
                        for index in offsets {
                            let key = draft.items[index].id.uuidString
                            invalid.remove(key)
                            invalid.remove(key + "-discount")
                        }
                        draft.items.remove(atOffsets: offsets)
                    }
                    Button { draft.items.append(Dish(name: "", quantity: 1, amount: 0)) } label: {
                        Label(L("add"), systemImage: "plus.circle.fill")
                    }
                }
                Section {
                    LabeledContent(L("currency")) {
                        TextField("¥ / RM / $", text: $draft.symbol).multilineTextAlignment(.trailing)
                    }
                    rateField("tax", rates: $draft.taxRates, printed: draft.tax)
                    discountField("discount", key: "discount", amount: $draft.discount,
                                  rate: $draft.discountRate, base: draft.netSubtotal)
                    Toggle(L("includedTax"), isOn: $draft.included)
                    rateField("service", rates: $draft.serviceRates, printed: draft.service)
                    if let rounding = draft.rounding, rounding != 0 {
                        LabeledContent(L("rounding"), value: draft.money(rounding))
                    }
                }
                Section {
                    if let price = draft.printed {
                        LabeledContent(L("printed"), value: draft.money(price))
                    }
                    LabeledContent(L("bill"), value: draft.money(draft.total)).bold()
                        .foregroundStyle(draft.mismatch ? Color.orange : Color.primary)
                    if !valid { Text(L("invalid")).foregroundStyle(.orange) }
                    Text(L("editHint")).font(.footnote).foregroundStyle(.secondary)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(L("edit")).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(L("cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(L("done")) { apply(draft); dismiss() }.disabled(!valid)
                }
            }
        }
    }

    private func discountField(_ title: String, key: String, amount: Binding<Int>, rate: Binding<Int?>, base: Int) -> some View {
        let percent = rate.wrappedValue != nil
        let mode = Binding(get: { rate.wrappedValue != nil }, set: { useRate in
            invalid.remove(key)
            if useRate {
                rate.wrappedValue = base > 0 && amount.wrappedValue <= base
                    ? (amount.wrappedValue * 1_000_000 + base / 2) / base : 0
            } else {
                amount.wrappedValue = (max(0, base) * (rate.wrappedValue ?? 0) + 500_000) / 1_000_000
                rate.wrappedValue = nil
            }
        })
        let value = percent ? Binding(get: { rate.wrappedValue ?? 0 }, set: { rate.wrappedValue = $0 }) : amount
        return HStack {
            Text(L(title))
            Spacer(minLength: 4)
            Picker(L(title), selection: mode) {
                Text(draft.symbol.isEmpty ? "0.00" : draft.symbol).tag(false)
                Text("%").tag(true)
            }.labelsHidden().pickerStyle(.segmented).frame(width: 104)
            PriceField(amount: value, percent: percent) { ok in
                if ok { invalid.remove(key) } else { invalid.insert(key) }
            }.id(percent).frame(minWidth: 64, maxWidth: 100)
        }
    }

    private func rateField(_ key: String, rates: Binding<[Int]>, printed: Int) -> some View {
        LabeledContent {
            HStack(spacing: 2) {
                PriceField(amount: Binding(get: { rates.wrappedValue.reduce(0,+) },
                                           set: { rates.wrappedValue = [$0] }), percent: true) { ok in
                    if ok {
                        invalid.remove(key)
                        if key == "tax" { draft.taxInferred = false } else { draft.serviceInferred = false }
                    } else { invalid.insert(key) }
                }
                Text("%").fixedSize()
            }
        } label: {
            Text(L(key))
            if printed > 0 { Text(draft.money(printed)) }
        }
    }

    private func field(_ key: String, value: Binding<Int>) -> some View {
        PriceField(amount: value) { ok in
            if ok { invalid.remove(key) } else { invalid.insert(key) }
        }
    }
}

private struct PriceField: View {
    @Binding var amount: Int
    var percent = false
    let validate: (Bool) -> Void
    @State private var text: String?
    @State private var valid = true

    var body: some View {
        TextField(L("total"), text: Binding(get: {
            text ?? (percent ? Receipt.percentage(amount) : Receipt.number(amount))
        }, set: { input in
            text = input
            let value = input.replacingOccurrences(of: ",", with: ".")
            let pattern = percent ? #"^[0-9]{1,3}(\.[0-9]{0,4})?$"# : #"^[0-9]{1,7}(\.[0-9]{0,2})?$"#
            if value.range(of: pattern, options: .regularExpression) != nil,
               let number = Double(value) {
                amount = Int((number * (percent ? 10000 : 100)).rounded())
                valid = true
            } else {
                valid = false
            }
            validate(valid)
        }))
        .keyboardType(.decimalPad).multilineTextAlignment(.trailing)
        .foregroundStyle(valid ? Color.primary : Color.red)
    }
}
