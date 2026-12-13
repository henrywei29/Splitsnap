import SwiftUI
import AVFoundation

final class Camera: NSObject, ObservableObject, AVCapturePhotoCaptureDelegate {
    enum Status { case starting, ready, denied, missing, failed }
    @Published private(set) var status: Status = .starting
    @Published private(set) var choices: [CGFloat] = []
    @Published private(set) var zoom: CGFloat = 1
    @Published private(set) var shooting = false
    @Published var photo: Data?
    @Published var captureFailed = false

    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "SplitSnap.camera")
    private let output = AVCapturePhotoOutput()
    private var device: AVCaptureDevice?
    private var wanted = false

    func setActive(_ active: Bool) {
        wanted = active
        guard active else {
            queue.async { if self.session.isRunning { self.session.stopRunning() } }
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { _ in
                DispatchQueue.main.async { if self.wanted { self.setActive(true) } }
            }
        case .authorized:
            queue.async { self.start() }
        default: status = .denied
        }
    }

    private func start() {
        if device == nil {
            let types: [AVCaptureDevice.DeviceType] = [.builtInTripleCamera, .builtInDualWideCamera,
                                                         .builtInDualCamera, .builtInWideAngleCamera]
            guard let rear = types.compactMap({ AVCaptureDevice.default($0, for: .video, position: .back) }).first,
                  let input = try? AVCaptureDeviceInput(device: rear) else {
                DispatchQueue.main.async { self.status = .missing }
                return
            }
            session.beginConfiguration()
            session.sessionPreset = .photo
            guard session.canAddInput(input), session.canAddOutput(output) else {
                session.commitConfiguration()
                DispatchQueue.main.async { self.status = .failed }
                return
            }
            session.addInput(input)
            session.addOutput(output)
            session.commitConfiguration()
            device = rear
            let options = [CGFloat(0.5), 1, 4].filter { Self.factor($0, on: rear) != nil }
            DispatchQueue.main.async { self.choices = options }
            applyZoom(1)
        }
        if !session.isRunning { session.startRunning() }
        let ready = session.isRunning
        DispatchQueue.main.async { self.status = ready ? .ready : .failed }
    }

    private static func factor(_ display: CGFloat, on device: AVCaptureDevice) -> CGFloat? {
        let multiplier = device.displayVideoZoomFactorMultiplier
        guard multiplier > 0 else { return nil }
        let native = display / multiplier
        guard native >= device.minAvailableVideoZoomFactor - 0.001,
              native <= device.maxAvailableVideoZoomFactor + 0.001 else { return nil }
        return min(max(native, device.minAvailableVideoZoomFactor), device.maxAvailableVideoZoomFactor)
    }

    func select(_ display: CGFloat) {
        queue.async { self.applyZoom(display) }
    }

    private func applyZoom(_ display: CGFloat) {
        guard let device, let factor = Self.factor(display, on: device) else { return }
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            device.videoZoomFactor = factor
            DispatchQueue.main.async { self.zoom = display }
        } catch {
            DispatchQueue.main.async { self.captureFailed = true }
        }
    }

    func capture() {
        guard !shooting, status == .ready else { return }
        shooting = true
        queue.async {
            guard self.session.isRunning, let connection = self.output.connection(with: .video),
                  connection.isActive else {
                self.finish(nil)
                return
            }
            if connection.isVideoRotationAngleSupported(90) { connection.videoRotationAngle = 90 }
            self.output.capturePhoto(with: AVCapturePhotoSettings(), delegate: self)
        }
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        finish(error == nil ? photo.fileDataRepresentation() : nil)
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings,
                     error: Error?) {
        if error != nil { finish(nil) }
    }

    private func finish(_ data: Data?) {
        DispatchQueue.main.async {
            guard self.shooting else { return }
            self.shooting = false
            self.photo = data
            self.captureFailed = data == nil
        }
    }
}

struct Viewfinder: UIViewRepresentable {
    let session: AVCaptureSession

    final class Preview: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var preview: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
    }

    func makeUIView(context: Context) -> Preview {
        let view = Preview()
        view.preview.videoGravity = .resizeAspectFill
        view.preview.session = session
        if let connection = view.preview.connection, connection.isVideoRotationAngleSupported(90) {
            connection.videoRotationAngle = 90
        }
        return view
    }

    func updateUIView(_ uiView: Preview, context: Context) {}
}
