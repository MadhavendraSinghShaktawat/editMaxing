import { existsSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudePath } from "./claude/accounts.ts";
import { DIRS, findBin, nativeBin } from "./config.ts";
import type { JobContext, Jobs } from "./jobs.ts";
import { run } from "./lib/proc.ts";
import { MIND_COMMIT, MIND_MARKER, MIND_REPO, mindInstalled } from "./mind.ts";

export type PackId = "mind";

const PACKS: { id: PackId; name: string; about: string; size: string }[] = [
  { id: "mind", name: "Editing brain", about: "How every editor here cuts, plans, checks and learns your style.", size: "About 3 GB" },
];

/** Python versions the editing brain runs on, newest first. */
const pythonBin = () => ["python3.13", "python3.12", "python3.11", "python3.10"].map(findBin).find(Boolean) ?? null;

export class Packs {
  private jobs: Jobs;
  /** The install already queued or running, if any, so it's never started twice. */
  private underway: () => string | null;

  constructor(jobs: Jobs, underway: () => string | null = () => null) {
    this.jobs = jobs;
    this.underway = underway;
    jobs.register<Record<string, never>>("pack.mind", (_, ctx) => this.installMind(ctx));
  }

  installed(_id: PackId) {
    return mindInstalled();
  }

  list() {
    return PACKS.map((p) => ({ ...p, installed: this.installed(p.id) }));
  }

  /** Starts the install, or returns the one already going. It belongs to the Owner, who sees its progress in Settings. */
  install(id: PackId, owner: string | null = null) {
    if (!PACKS.some((p) => p.id === id)) throw new Error("There is no such pack.");
    return this.underway() ?? this.jobs.add(`pack.${id}`, {}, { lane: "light", priority: 7, owner });
  }

  /**
   * The editing brain is a checkout of its public repo at one pinned commit, so only what that repo
   * shares is ever installed. Its models are fetched now, because a teammate's editor can't write here.
   */
  private async installMind(ctx: JobContext) {
    const python = pythonBin();
    if (!python) throw new Error("The editing brain needs Python 3.10 or newer. Run: brew install python@3.13");
    if (!findBin("ffmpeg")) throw new Error("The editing brain needs ffmpeg. Run: brew install ffmpeg");
    const dir = join(DIRS.packs, "mind");
    const py = join(dir, ".venv/bin/python");
    if (!existsSync(join(dir, ".git"))) {
      rmSync(dir, { recursive: true, force: true });
      ctx.progress(0.03, "Downloading the editing brain");
      await run("git", ["clone", MIND_REPO, dir], { signal: ctx.signal });
    }
    await run("git", ["fetch", "--quiet", "origin"], { cwd: dir, signal: ctx.signal }).catch(() => {});
    await run("git", ["checkout", "--quiet", MIND_COMMIT], { cwd: dir, signal: ctx.signal });
    if (!existsSync(py)) await run(python, ["-m", "venv", ".venv"], { cwd: dir, signal: ctx.signal });
    ctx.progress(0.15, "Installing its tools");
    await run(py, ["-m", "pip", "install", "-q", "-r", "requirements.txt"], { cwd: dir, signal: ctx.signal });
    ctx.progress(0.6, "Downloading speech and sound models");
    const fetch = [
      "import os, urllib.request",
      "from faster_whisper import WhisperModel",
      "WhisperModel('small', device='cpu', compute_type='int8', download_root=os.path.join('tools', 'models'))",
      "os.environ['TORCH_HOME'] = os.path.join(os.getcwd(), 'tools', 'models', 'torch')",
      "from demucs.pretrained import get_model",
      "get_model('htdemucs')",
      "face = os.path.join('tools', 'models', 'face_detection_yunet_2023mar.onnx')",
      "os.path.exists(face) or urllib.request.urlretrieve('https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx', face)",
    ].join("\n");
    await run(py, ["-c", fetch], { cwd: dir, signal: ctx.signal });
    ctx.progress(0.85, "Downloading hearing models");
    await run(py, ["-m", "earshot", "doctor", "--fetch"], { cwd: join(dir, "vendor/earshot"), signal: ctx.signal });
    // Last of all: only now does the brain count as installed.
    writeFileSync(join(dir, MIND_MARKER), `${MIND_COMMIT}\n`);
    return { installed: true };
  }

  /** One screen that says what works on this Mac and what to do about what doesn't. */
  async doctor() {
    const version = async (bin: string | null, args: string[]) => {
      if (!bin) return null;
      const { stdout, stderr } = await run(bin, args).catch(() => ({ stdout: "", stderr: "" }));
      return (stdout || stderr).split("\n")[0].trim() || "installed";
    };
    const claude = await version((() => { try { return claudePath(); } catch { return null; } })(), ["--version"]);
    const disk = statfsSync(DIRS.files);
    return {
      node: process.version,
      claude: { ok: !!claude, detail: claude ?? "Install Claude Code first." },
      ffmpeg: { ok: !!findBin("ffmpeg"), detail: (await version(findBin("ffmpeg"), ["-version"])) ?? "Run: brew install ffmpeg" },
      native: { ok: !!nativeBin(), detail: nativeBin() ?? "Run: swift build -c release --package-path mac --product dojo-native" },
      python: { ok: !!pythonBin(), detail: pythonBin() ?? "Run: brew install python@3.13" },
      git: { ok: !!findBin("git"), detail: findBin("git") ?? "Run: xcode-select --install" },
      freeDiskGB: Math.round((disk.bavail * disk.bsize) / 1e9),
      packs: this.list(),
    };
  }
}
