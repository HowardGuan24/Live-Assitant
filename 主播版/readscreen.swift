import Foundation
import Vision
import ImageIO

// One frame per file. Text stays local until the host selects and reviews it.
let boxes = CommandLine.arguments.dropFirst().first == "--boxes"
for path in CommandLine.arguments.dropFirst(boxes ? 2 : 1) {
    autoreleasepool {
        var lines = [Any]()
        defer {
            if let data = try? JSONSerialization.data(withJSONObject: lines) {
                print(String(data: data, encoding: .utf8) ?? "[]")
            }
        }
        let url = URL(fileURLWithPath: path)
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["zh-Hans", "en-US"]
        request.usesLanguageCorrection = false
        do {
            try VNImageRequestHandler(url: url, options: [:]).perform([request])
            for item in request.results ?? [] {
                if let top = item.topCandidates(1).first, top.confidence > 0.25 {
                    if boxes {
                        let b = item.boundingBox
                        let record: [String: Any] = ["s": top.string, "x": b.minX, "y": 1-b.maxY, "w": b.width, "h": b.height, "confidence": top.confidence]
                        lines.append(record)
                    } else { lines.append(top.string) }
                }
            }
        } catch { return }
    }
}
