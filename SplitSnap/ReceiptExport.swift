import SwiftUI
import Photos

enum ReceiptExport {
    @MainActor static func save(_ bill: Receipt) async throws {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else { throw Calculator.Failure.invalidData }
        let page = VStack(alignment: .leading, spacing: 14) {
            Label("SplitSnap", systemImage: "checkmark.circle.fill")
                .font(.title.bold()).foregroundStyle(Color.blue)
            Text(L("bill")).font(.title3.bold())
            Divider()
            ForEach(bill.items.indices, id: \.self) { i in
                row(bill.items[i].name + "  ×\(bill.items[i].quantity)", bill.money(bill.items[i].amount))
            }
            Divider()
            row(L("subtotal"), bill.money(bill.subtotal))
            if let all = bill.share(selecting: bill.items.map(\.quantity)) {
                row(bill.taxLabel, bill.money(all.tax))
                if all.service > 0 { row(bill.serviceLabel, bill.money(all.service)) }
            }
            if bill.discount > 0 { row(L("discount"), bill.money(-bill.discount)) }
            row(L("total"), bill.money(bill.total)).font(.title2.bold())
        }
        .padding(32).frame(width: 430, alignment: .leading).background(.white)
        .environment(\.colorScheme, .light).environment(\.dynamicTypeSize, .large)
        let renderer = ImageRenderer(content: page)
        renderer.scale = 2
        guard let image = renderer.uiImage else { throw Calculator.Failure.invalidData }
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetChangeRequest.creationRequestForAsset(from: image)
        }
    }

    private static func row(_ label: String, _ price: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).fixedSize(horizontal: false, vertical: true)
            Spacer()
            Text(price).monospacedDigit().fixedSize()
        }
    }
}
