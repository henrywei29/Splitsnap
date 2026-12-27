import SwiftUI
import PhotosUI
import Photos

let languages = [
    ("zh-Hans", "简体中文"), ("zh-Hant", "繁體中文"), ("en", "English"),
    ("ms", "Bahasa Melayu"), ("ja", "日本語"), ("ko", "한국어"),
    ("es", "Español"), ("fr", "Français")
]

func L(_ key: String) -> String {
    let code = UserDefaults.standard.string(forKey: "language") ?? ""
    if code.isEmpty { return Bundle.main.localizedString(forKey: key, value: key, table: nil) }
    let bundle = Bundle.main.path(forResource: code, ofType: "lproj").flatMap(Bundle.init(path:)) ?? .main
    return bundle.localizedString(forKey: key, value: key, table: nil)
}

extension Color {
    static let page = Color(uiColor: .systemGroupedBackground)
    static let panel = Color(uiColor: .secondarySystemGroupedBackground)
    static let action = Color(uiColor: .systemBlue)
}

enum Appearance: String, CaseIterable {
    case system, light, dark

    var scheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

@main
struct SplitSnapApp: App {
    @AppStorage("appearance") private var appearance = Appearance.system

    var body: some Scene {
        WindowGroup { Scanner().preferredColorScheme(appearance.scheme).tint(.action) }
    }
}

struct Scanner: View {
    @StateObject private var camera = Camera()
    @Environment(\.scenePhase) private var phase
    @Environment(\.openURL) private var openURL
    @AppStorage("language") private var language = ""
    @State private var settings = false
    @State private var history = false
    @State private var selected: PhotosPickerItem?
    @State private var receipt: Receipt?
    @State private var image: Data?
    @State private var work: Task<Void, Never>?
    @State private var failed = false
    @State private var choosing = false

    private var scanning: Bool { work != nil }
    private var active: Bool {
        phase == .active && !scanning && !settings && !history && !choosing && receipt == nil
    }

    var body: some View {
        let surface = Color(uiColor: .systemBackground)
        ZStack {
            surface.ignoresSafeArea()
            Viewfinder(session: camera.session).ignoresSafeArea().opacity(camera.status == .ready ? 1 : 0)
            LinearGradient(colors: [surface.opacity(0.85), .clear, .clear, surface.opacity(0.94)],
                           startPoint: .top, endPoint: .bottom).ignoresSafeArea()
            Group {
                if #available(iOS 26.0, *) {
                    GlassEffectContainer(spacing: 12) { controls }
                } else {
                    controls
                }
            }.id(language).disabled(scanning || camera.shooting)
            if scanning {
                Color.black.opacity(0.76).ignoresSafeArea()
                VStack(spacing: 20) {
                    ProgressView().controlSize(.large).tint(.white)
                    Text(L("reading")).font(.headline).foregroundStyle(.white)
                    Button(L("cancel")) { work?.cancel(); work = nil; image = nil }
                }
            }
        }
        .onChange(of: active, initial: true) { _, value in camera.setActive(value) }
        .onChange(of: camera.photo) { _, data in
            guard let data else { return }
            camera.photo = nil
            scan(data: data)
        }
        .onChange(of: selected) { _, item in
            if let item { selected = nil; scan(item: item) }
        }
        .onChange(of: camera.captureFailed) { _, value in
            if value { failed = true; camera.captureFailed = false }
        }
        .photosPicker(isPresented: $choosing, selection: $selected, matching: .images)
        .alert(L("readError"), isPresented: $failed) {
            Button(L("ok"), role: .cancel) {}
        } message: { Text(L("retryHelp")) }
        .sheet(isPresented: $history) { HistoryView() }
        .sheet(isPresented: $settings) { AppSettings() }
        .sheet(isPresented: Binding(get: { receipt != nil }, set: { if !$0 { receipt = nil; image = nil } })) {
            if let receipt {
                SplitView(receipt: receipt, photo: image)
                    .presentationDragIndicator(.visible)
                    .interactiveDismissDisabled()
            }
        }
    }

    private var controls: some View {
        VStack(spacing: 0) {
            HStack {
                Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.action)
                Text("SplitSnap").font(.title3.bold())
                Spacer()
                Button { settings = true } label: {
                    Image(systemName: "gearshape").font(.title3).frame(width: 46, height: 46)
                        .cameraGlass(in: Circle())
                }.accessibilityLabel(L("settings"))
            }.padding(.horizontal, 22)
            Spacer()
            if camera.status == .ready {
                FramingCorners().stroke(.white.opacity(0.95), style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    .padding(.horizontal, 34).padding(.vertical, 24)
                Text(L("aim")).font(.subheadline.weight(.medium)).foregroundStyle(.white)
                    .padding(.horizontal, 16).padding(.vertical, 9)
                    .background(.black.opacity(0.52), in: Capsule())
            } else if camera.status == .starting {
                ProgressView().tint(.primary)
            } else {
                VStack(spacing: 16) {
                    Image(systemName: "camera.fill").font(.largeTitle)
                    Text(L(camera.status == .denied ? "denied" : "noCamera")).multilineTextAlignment(.center)
                    if camera.status == .denied {
                        Button(L("openSettings")) {
                            if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                        }.buttonStyle(.bordered)
                    } else if camera.status == .failed {
                        Button(L("retry")) { camera.setActive(true) }
                    }
                }.padding(30)
            }
            Spacer()
            if camera.status == .ready {
                HStack(spacing: 6) {
                    ForEach(camera.choices, id: \.self) { factor in
                        Button { camera.select(factor) } label: {
                            Text(factor == 0.5 ? "0.5×" : "\(Int(factor))×")
                                .font(.subheadline.bold()).monospacedDigit()
                                .foregroundStyle(camera.zoom == factor ? Color.white : Color.primary)
                                .frame(width: 45, height: 45)
                                .background(camera.zoom == factor ? Color.action : .clear, in: Circle())
                        }
                    }
                }.padding(5).cameraGlass(in: Capsule(), interactive: false).padding(.top, 22)
            }
            ZStack {
                Button { camera.capture() } label: {
                    Circle().fill(Color.primary).padding(6)
                        .overlay(Circle().strokeBorder(Color.primary, lineWidth: 3))
                        .frame(width: 80, height: 80)
                }.accessibilityLabel(L("capture")).disabled(camera.status != .ready)
                    .opacity(camera.status == .ready ? 1 : 0.32)
                HStack {
                    Button { choosing = true } label: {
                        VStack(spacing: 5) {
                            Image(systemName: "photo.on.rectangle").font(.title2)
                            Text(L("album")).font(.caption).lineLimit(1).minimumScaleFactor(0.65)
                        }.frame(width: 82, height: 62).cameraGlass(in: Capsule())
                    }
                    Spacer()
                    Button { history = true } label: {
                        VStack(spacing: 5) {
                            Image(systemName: "clock.arrow.circlepath").font(.title2)
                            Text(L("history")).font(.caption).lineLimit(1).minimumScaleFactor(0.65)
                        }.frame(width: 82, height: 62).cameraGlass(in: Capsule())
                    }
                }.padding(.horizontal, 22)
            }.padding(.top, 26).padding(.bottom, 22)
        }.foregroundStyle(Color.primary)
    }

    private func scan(data: Data? = nil, item: PhotosPickerItem? = nil) {
        guard work == nil else { return }
        work = Task {
            do {
                var source = data
                if let item { source = try await item.loadTransferable(type: Data.self) }
                guard let source else { throw Reader.Failure.unreadable }
                let result = try await Reader.scan(source)
                try Task.checkCancellation()
                image = source
                receipt = result
            } catch {
                guard !Task.isCancelled else { return }
                failed = true
            }
            work = nil
        }
    }
}

private extension View {
    @ViewBuilder
    func cameraGlass(in shape: some Shape, interactive: Bool = true) -> some View {
        if #available(iOS 26.0, *) {
            glassEffect(.regular.interactive(interactive), in: shape)
        } else {
            background(.ultraThinMaterial, in: shape)
        }
    }
}

private struct FramingCorners: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        for x in [rect.minX, rect.maxX] {
            for y in [rect.minY, rect.maxY] {
                let dx: CGFloat = x == rect.minX ? 1 : -1
                let dy: CGFloat = y == rect.minY ? 1 : -1
                path.move(to: CGPoint(x: x, y: y + dy * 30))
                path.addLine(to: CGPoint(x: x, y: y + dy * 14))
                path.addQuadCurve(to: CGPoint(x: x + dx * 14, y: y), control: CGPoint(x: x, y: y))
                path.addLine(to: CGPoint(x: x + dx * 30, y: y))
            }
        }
        return path
    }
}

private struct AppSettings: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage("language") private var language = ""
    @AppStorage("appearance") private var appearance = Appearance.system

    var body: some View {
        NavigationStack {
            List {
                Section(L("appearance")) {
                    Picker(L("appearance"), selection: $appearance) {
                        ForEach(Appearance.allCases, id: \.self) { option in
                            Text(L(option.rawValue)).tag(option)
                        }
                    }.pickerStyle(.segmented)
                }
                Section(L("language")) {
                    ForEach([""] + languages.map { $0.0 }, id: \.self) { code in
                        Button {
                            language = code
                        } label: {
                            HStack {
                                Text(languages.first { $0.0 == code }?.1 ?? L("system")).foregroundStyle(.primary)
                                Spacer()
                                if language == code { Image(systemName: "checkmark").bold() }
                            }
                        }
                    }
                }
            }
            .navigationTitle(L("settings"))
            .toolbar { Button(L("done")) { dismiss() } }
        }.id(language).preferredColorScheme(appearance.scheme)
    }
}
