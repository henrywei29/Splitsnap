import SwiftUI

struct SplitView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var bill: Receipt
    @State private var chosen: [Int]
    @State private var people = 1
    @State private var savedCounts: [Int]?
    @State private var editing = false
    @State private var history = false
    @State private var closing = false
    @State private var saving = false
    @State private var notice: String?
    let photo: Data?

    init(receipt: Receipt, photo: Data?) {
        _bill = State(initialValue: receipt)
        _chosen = State(initialValue: receipt.emptySelection)
        self.photo = photo
    }

    var body: some View {
        let amounts = bill.share(selecting: chosen, people: people)
        let noItems = !chosen.contains { $0 > 0 }
        let empty = noItems && people == 1
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if let amounts {
                        HStack {
                            Button { editing = true } label: {
                                Label(L("edit"), systemImage: bill.mismatch ? "exclamationmark.triangle.fill" : "receipt")
                                    .foregroundStyle(bill.mismatch ? Color.orange : Color.secondary)
                            }
                            Spacer()
                            Button { history = true } label: {
                                Label(L("history"), systemImage: "clock.arrow.circlepath")
                            }
                        }.font(.subheadline).selectionTools()
                        HStack {
                            Text(L("choose")).font(.headline).foregroundStyle(.secondary)
                            Spacer()
                            Button(L("reset")) { chosen = bill.emptySelection; people = 1 }.disabled(empty)
                        }.padding(.horizontal, 4).padding(.top, 6)
                        VStack(spacing: 0) {
                            ForEach(bill.items.indices, id: \.self) { i in
                                if i > 0 { Divider().padding(.leading, 46) }
                                dish(i, share: amounts.lines[i])
                            }
                        }.padding(.horizontal, 13).card()
                        Breakdown(bill: bill, amounts: amounts, people: $people, fullBill: noItems && people > 1)
                    } else {
                        Text(L("calcError")).foregroundStyle(.orange)
                    }
                }.padding(16)
            }
            .background(Color.page)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { closing.toggle() } label: { Image(systemName: "xmark") }.accessibilityLabel(L("close"))
                }
                ToolbarItem(placement: .principal) {
                    if let amounts {
                        Text(L(noItems && people > 1 ? "bill" : "total") + "  " + bill.money(amounts.total)).font(.headline).monospacedDigit()
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { save() } label: {
                        if saving { ProgressView() } else { Image(systemName: "square.and.arrow.down") }
                    }.accessibilityLabel(L("save")).disabled(saving)
                }
            }
            .safeAreaInset(edge: .bottom) {
                if let amounts {
                    let saved = savedCounts == chosen
                    actionButton(L(saved ? "stored" : "confirm")) {
                        do {
                            try SavedSelection.save(bill, counts: chosen, amounts: amounts)
                            savedCounts = chosen
                        } catch {
                            notice = "historyError"
                        }
                    }.disabled(saved || empty || bill.subtotal == 0 || amounts.total < 0)
                        .opacity(empty ? 0.48 : 1)
                }
            }
            .overlay(alignment: .topLeading) {
                // Keep the source below the navigation bar so compact popovers leave × visible.
                Color.clear.frame(width: 44, height: 1)
                    .popover(isPresented: $closing, attachmentAnchor: .rect(.bounds), arrowEdge: .top) {
                        VStack(spacing: 16) {
                            Text(L("leave")).fixedSize(horizontal: false, vertical: true)
                            Button(role: .destructive) {
                                closing = false
                                dismiss()
                            } label: {
                                Text(L("new")).frame(maxWidth: .infinity)
                            }.buttonStyle(.bordered).controlSize(.large).tint(.red)
                        }
                        .padding(18).frame(width: 276)
                        .presentationCompactAdaptation(.popover)
                    }
                    .padding(.leading, 16)
            }
        }
        .onChange(of: chosen) { _, _ in savedCounts = nil }
        .onChange(of: people) { _, _ in savedCounts = nil }
        .sheet(isPresented: $editing) {
            BillEditor(receipt: bill, photo: photo) { updated in
                bill = updated
                chosen = updated.emptySelection
                people = 1
                savedCounts = nil
            }
        }
        .sheet(isPresented: $history) { HistoryView() }
        .alert(notice.map(L) ?? "", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button(L("ok"), role: .cancel) {}
        }
    }

    private func dish(_ i: Int, share: Int) -> some View {
        let item = bill.items[i]
        let selected = chosen[i] > 0
        return VStack(spacing: 2) {
            Button {
                chosen[i] = selected ? 0 : 1
            } label: {
                HStack(spacing: 10) {
                    Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                        .font(.title3).foregroundStyle(selected ? Color.action : Color.secondary)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.name).multilineTextAlignment(.leading)
                        if item.saving > 0 {
                            Label(bill.money(-item.saving), systemImage: "tag.fill").font(.caption).foregroundStyle(Color.action)
                        }
                    }
                    Spacer(minLength: 0)
                    Text("×\(item.quantity)").font(.subheadline)
                        .padding(.horizontal, 10).frame(minHeight: 32).background(Color.page, in: Capsule())
                    Text(bill.money(item.amount)).monospacedDigit().fontWeight(selected ? .semibold : .regular)
                        .foregroundStyle(selected ? .primary : .secondary).lineLimit(1).minimumScaleFactor(0.7)
                }.contentShape(Rectangle()).frame(minHeight: 44)
            }.buttonStyle(.plain)
            if selected && item.quantity > 1 {
                HStack {
                    Text(bill.money(share)).font(.subheadline.bold()).foregroundStyle(Color.action)
                    Spacer()
                    Button { chosen[i] -= 1 } label: { Image(systemName: "minus.circle.fill").frame(width: 44,height: 42) }
                    Text("\(chosen[i])").monospacedDigit().bold()
                    Button { chosen[i] += 1 } label: { Image(systemName: "plus.circle.fill").frame(width: 44,height: 42) }
                        .disabled(chosen[i] >= item.quantity)
                }.font(.title3).padding(.leading, 32)
            }
        }.padding(.vertical, 6)
    }

    private func actionButton(_ text: String, perform: @escaping () -> Void) -> some View {
        Group {
            if #available(iOS 26.0, *) {
                Button(action: perform) {
                    Text(text).font(.headline).frame(maxWidth: .infinity)
                }
                .buttonStyle(.glassProminent)
                .buttonBorderShape(.capsule)
                .controlSize(.extraLarge)
                .tint(.action)
            } else {
                Button(action: perform) {
                    Text(text).font(.headline).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 54)
                        .background(Color.action, in: Capsule())
                }
            }
        }.padding(.horizontal, 26).padding(.vertical, 12)
    }

    private func save() {
        let snapshot = bill
        let selection = chosen
        let count = people
        saving = true
        Task {
            do {
                try await ReceiptExport.save(snapshot, chosen: selection, people: count)
                notice = "saved"
            } catch { notice = "saveError" }
            saving = false
        }
    }
}

struct HistoryView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var entries: [SavedSelection] = []
    @State private var failed = false

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 12) {
                    if entries.isEmpty {
                        Text(L(failed ? "historyError" : "emptyHistory")).foregroundStyle(.secondary)
                    }
                    ForEach(entries) { entry in
                        DisclosureGroup {
                            VStack(spacing: 10) {
                                ForEach(entry.bill.items) { item in
                                    LabeledContent(item.name + " ×\(item.quantity)", value: entry.bill.money(item.amount))
                                    if item.saving > 0 {
                                        LabeledContent(L("itemDiscount"), value: entry.bill.money(-item.saving)).font(.caption)
                                    }
                                }
                                Breakdown(bill: entry.bill, amounts: entry.amounts)
                            }.padding(.top, 12)
                        } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack {
                                    Text(entry.date.formatted(date: .abbreviated, time: .standard))
                                        .font(.caption).foregroundStyle(.secondary)
                                    Spacer()
                                    if let shares = entry.amounts.shares {
                                        Label("\(shares.count)", systemImage: "person.2").font(.subheadline)
                                    }
                                    Text(entry.bill.money(entry.amounts.total)).bold()
                                }
                                Text(entry.bill.items.map(\.name).joined(separator: " · ")).lineLimit(1)
                            }
                        }.padding(16).card()
                    }
                }.padding()
            }
            .background(Color.page)
            .navigationTitle(L("history")).navigationBarTitleDisplayMode(.inline)
            .toolbar { Button(L("done")) { dismiss() } }
            .task {
                do { entries = Array(try SavedSelection.load().reversed()) }
                catch { failed = true }
            }
        }
    }
}

private extension View {
    @ViewBuilder
    func selectionTools() -> some View {
        if #available(iOS 26.0, *) {
            GlassEffectContainer(spacing: 10) {
                self.buttonStyle(.glass).buttonBorderShape(.capsule)
            }
        } else {
            self
        }
    }

    func card() -> some View { background(Color.panel, in: RoundedRectangle(cornerRadius: 23)) }
}

private struct Breakdown: View {
    let bill: Receipt
    let amounts: Amounts
    var people: Binding<Int>? = nil
    var fullBill = false

    var body: some View {
        VStack(spacing: 12) {
            VStack(spacing: 0) {
                line(L("subtotal"), amounts.subtotal)
                Divider()
                line(bill.taxLabel, amounts.tax)
                Divider()
                line(bill.discountLabel, -amounts.discount)
                if !bill.serviceRates.isEmpty { Divider(); line(bill.serviceLabel, amounts.service) }
                if let rounding = amounts.rounding { Divider(); line(L("rounding"), rounding) }
            }.padding(.horizontal, 16).card()
            VStack(spacing: 0) {
                line(L(fullBill ? "bill" : "total"), amounts.total).font(.headline)
                if let people {
                    Divider()
                    Stepper(value: people, in: 1...99) {
                        HStack {
                            Text(L("people"))
                            Spacer()
                            Text("\(people.wrappedValue)").monospacedDigit()
                        }
                    }.frame(minHeight: 52)
                }
                ForEach(amounts.sharePrices, id: \.self) { price in
                    Divider()
                    line(amounts.shareLabel(price), price).font(.headline).foregroundStyle(Color.action)
                }
            }.padding(.horizontal, 16).card()
        }
    }

    private func line(_ label: String, _ amount: Int) -> some View {
        HStack {
            Text(label)
            Spacer()
            Text(bill.money(amount)).monospacedDigit()
        }.frame(minHeight: 48)
    }
}
