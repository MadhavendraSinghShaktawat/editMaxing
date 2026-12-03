import { accessSync, constants, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const ROOT = process.env.DOJO_ROOT ?? resolve(here, "../..");
export const HOME = process.env.DOJO_HOME ?? join(homedir(), "Library/Application Support/Shifu Dojo");
export const PORT = Number(process.env.DOJO_PORT ?? 51791);

export const DIRS = {
  files: join(HOME, "files"),
  missions: join(HOME, "missions"),
  accounts: join(HOME, "accounts"),
  packs: join(HOME, "packs"),
  cache: join(HOME, "cache"),
  library: join(HOME, "library"),
  tmp: join(HOME, "tmp"),
  styles: join(HOME, "styles"),
  /** Downloads in progress. Kept across restarts, so they continue instead of starting over. */
  partial: join(HOME, "partial"),
  /** What the editing brain remembers: one folder per person and one per client. Never shared, never in the repo. */
  minds: join(HOME, "minds"),
  /** Turn-taking for heavy steps, so several edits can run at once without choking the Mac. */
  locks: join(HOME, "locks"),
};

export const PLUGIN_DIR = process.env.DOJO_PLUGIN ?? join(ROOT, "library/plugin");
export const WEB_DIR = process.env.DOJO_WEB ?? join(ROOT, "dist");

export function ensureDirs() {
  for (const d of Object.values(DIRS)) mkdirSync(d, { recursive: true });
}

/** GUI apps start with a minimal PATH, so common install folders are always searched. */
const SEARCH = [...(process.env.PATH ?? "").split(delimiter), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", join(homedir(), ".local/bin"), join(homedir(), ".claude/local")];

export const TOOL_PATH = [...new Set(SEARCH.filter(Boolean))].join(delimiter);

export function findBin(name: string) {
  for (const dir of new Set(SEARCH)) {
    const p = join(dir, name);
    try {
      accessSync(p, constants.X_OK);
      return p;
    } catch {
      // keep looking
    }
  }
  return null;
}

export function nativeBin() {
  const options = [process.env.DOJO_NATIVE, join(ROOT, "dojo-native"), join(ROOT, "mac/.build/release/dojo-native"), join(ROOT, "mac/.build/debug/dojo-native")];
  return options.find((p) => p && existsSync(p)) ?? null;
}

/** The launchd label the engine runs under as a background service on macOS. */
export const SERVICE_LABEL = "com.socialshifu.dojo.engine";
/** Which build of the engine this is. The Mac app restarts an older engine after an update. */
export const ENGINE_BUILD = (() => {
  try {
    return readFileSync(join(ROOT, "BUILD"), "utf8").trim() || "dev";
  } catch {
    return "dev";
  }
})();
/** True when launchd runs the engine as the background service, rather than a person running it by hand. */
export const AS_SERVICE = process.env.XPC_SERVICE_NAME === SERVICE_LABEL;

/** DaVinci Resolve Studio 21+ ships its own MCP server inside the app. */
const RESOLVE_MCP = ["/Applications/DaVinci Resolve/DaVinci Resolve.app/Contents/Applications/ResolveMCP", "/Applications/DaVinci Resolve.app/Contents/Applications/ResolveMCP"];
export const resolveMcp = () => RESOLVE_MCP.find((p) => existsSync(p)) ?? null;
