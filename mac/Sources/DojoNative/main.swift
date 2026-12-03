import Foundation

let raw = Array(CommandLine.arguments.dropFirst())
guard let command = raw.first else { Out.fail("Usage: dojo-native analyze <frame.jpg>...") }
let args = Args(Array(raw.dropFirst()))

let task = Task {
    do {
        switch command {
        case "analyze":
            guard #available(macOS 15.0, *) else { Out.fail("Frame analysis needs macOS 15 or later.") }
            try await analyze(args)
        default: Out.fail("Unknown command \(command).")
        }
        exit(0)
    } catch {
        Out.fail(error.localizedDescription)
    }
}
_ = task
dispatchMain()
