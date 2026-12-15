import ExpoModulesCore
import PhotosUI
import UIKit
import UniformTypeIdentifiers

public final class MimoPhotoPickerModule: Module {
  private var pickerDelegate: PhotoPickerDelegate?

  public func definition() -> ModuleDefinition {
    Name("MimoPhotoPicker")
    AsyncFunction("pick") { (promise: Promise) in
      guard self.pickerDelegate == nil,
            let presenter = self.appContext?.utilities?.currentViewController() else {
        promise.reject("PHOTO_PICK", "앨범을 열 수 없어요. 다시 시도해 주세요.")
        return
      }
      var config = PHPickerConfiguration()
      config.filter = .images
      config.selectionLimit = 1
      config.preferredAssetRepresentationMode = .current
      let controller = PHPickerViewController(configuration: config)
      let delegate = PhotoPickerDelegate(promise: promise) { [weak self] in self?.pickerDelegate = nil }
      self.pickerDelegate = delegate
      controller.delegate = delegate
      presenter.present(controller, animated: true)
    }.runOnQueue(.main)
  }
}

private final class PhotoPickerDelegate: NSObject, PHPickerViewControllerDelegate {
  private let promise: Promise
  private let finish: () -> Void

  init(promise: Promise, finish: @escaping () -> Void) {
    self.promise = promise
    self.finish = finish
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    guard let provider = results.first?.itemProvider else {
      promise.resolve(nil)
      finish()
      return
    }
    let type = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .image) == true } ?? UTType.image.identifier
    provider.loadFileRepresentation(forTypeIdentifier: type) { [self] url, _ in
      do {
        guard let url, let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              size > 0 && size <= 15 * 1024 * 1024 else { throw CocoaError(.fileReadUnknown) }
        let target = FileManager.default.temporaryDirectory.appendingPathComponent("mimo-photo-" + UUID().uuidString)
          .appendingPathExtension(url.pathExtension)
        try FileManager.default.copyItem(at: url, to: target)
        promise.resolve(target.absoluteString)
      } catch {
        promise.reject("PHOTO_READ", "사진을 읽지 못했어요. 15MB 이하의 사진을 다시 선택해 주세요.")
      }
      DispatchQueue.main.async { self.finish() }
    }
  }
}
