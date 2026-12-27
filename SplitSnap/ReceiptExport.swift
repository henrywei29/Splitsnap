import SwiftUI
import Photos

enum ReceiptExport {
    @MainActor static func save(_ bill: Receipt, chosen: [Int]) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw Calculator.Failure.invalidData }
        let image = try render(bill, chosen: chosen)
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetChangeRequest.creationRequestForAsset(from: image)
        }
    }

    @MainActor static func render(_ bill: Receipt, chosen: [Int]) throws -> UIImage {
        guard let share = bill.share(selecting: chosen),
              let all = bill.share(selecting: bill.items.map(\.quantity)) else { throw Calculator.Failure.invalidData }
        let hasSelection = chosen.contains { $0 > 0 }
        let amounts = hasSelection ? share : all
        let blue = Color(red: 0.02, green: 0.32, blue: 0.74)
        let page = VStack(alignment: .leading, spacing: 16) {
            HStack {
                Label("SplitSnap", systemImage: "checkmark.circle.fill")
                    .font(.title2.bold()).foregroundStyle(blue)
                Spacer()
                if hasSelection {
                    VStack(alignment: .trailing, spacing: 3) {
                        Text(L("bill")).font(.caption).foregroundStyle(.secondary)
                        Text(bill.money(all.total)).font(.headline).monospacedDigit()
                    }
                }
            }
            Divider()
            VStack(spacing: 4) {
                ForEach(bill.items.indices, id: \.self) { i in
                    let item = bill.items[i]
                    let selected = chosen[i] > 0
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        if hasSelection {
                            Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                                .foregroundStyle(selected ? blue : Color.gray.opacity(0.5))
                        }
                        VStack(alignment: .leading, spacing: 5) {
                            HStack(alignment: .firstTextBaseline, spacing: 8) {
                                Text(item.name).fixedSize(horizontal: false, vertical: true)
                                Spacer(minLength: 0)
                                Text("×\(item.quantity)").font(.subheadline).monospacedDigit().fixedSize()
                                Text(bill.money(item.amount)).monospacedDigit().fixedSize()
                                    .frame(minWidth: 84, alignment: .trailing)
                            }.fontWeight(selected ? .semibold : .regular)
                            if selected && chosen[i] < item.quantity {
                                row(L("selectedPart") + "  ×\(chosen[i])", bill.money(share.lines[i]))
                                    .font(.subheadline.bold())
                            }
                        }
                    }
                    .foregroundStyle(selected ? blue : Color.primary)
                    .padding(.horizontal, 10).padding(.vertical, 9)
                    .background(selected ? blue.opacity(0.09) : Color.clear, in: RoundedRectangle(cornerRadius: 10))
                }
            }
            Divider()
            if hasSelection {
                Label(L("selectedPart"), systemImage: "checkmark.circle.fill")
                    .font(.headline).foregroundStyle(blue)
            }
            row(L("subtotal"), bill.money(amounts.subtotal))
            row(bill.taxLabel, bill.money(amounts.tax))
            if amounts.service > 0 { row(bill.serviceLabel, bill.money(amounts.service)) }
            if amounts.discount > 0 { row(L("discount"), bill.money(-amounts.discount)) }
            if let rounding = amounts.rounding { row(L("rounding"), bill.money(rounding)) }
            row(L(hasSelection ? "selectedDue" : "bill"), bill.money(amounts.total))
                .font(.title3.bold()).foregroundStyle(.white)
                .padding(16).background(blue, in: RoundedRectangle(cornerRadius: 14))
        }
        .padding(24).frame(width: 430, alignment: .leading).background(.white)
        .environment(\.colorScheme, .light).environment(\.dynamicTypeSize, .large)
        let renderer = ImageRenderer(content: page)
        renderer.scale = 2
        guard let image = renderer.uiImage else { throw Calculator.Failure.invalidData }
        return image
    }

    private static func row(_ label: String, _ price: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).fixedSize(horizontal: false, vertical: true)
            Spacer()
            Text(price).monospacedDigit().fixedSize()
        }
    }
}
