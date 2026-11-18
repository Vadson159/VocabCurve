// @ts-expect-error — snowball-stemmers has no type declarations
import { newStemmer } from "snowball-stemmers";
import { execFileSync } from "node:child_process";
import { resolve, join } from "node:path";
import { platform, homedir } from "node:os";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";

export type StemFunction = (word: string) => string;

const SNOWBALL_LANG_MAP: Record<string, string> = {
  de: "german",
  german: "german",
  es: "spanish",
  spanish: "spanish",
  en: "english",
  english: "english",
  ru: "russian",
  russian: "russian",
};

export function createStemmer(
  type: "snowball" | "simplemma" | "none",
  language: string = "de",
): StemFunction {
  if (type === "none") {
    return (word: string) => word.toLowerCase();
  }

  if (type === "simplemma") {
    throw new Error("Use createBatchStemmer() for simplemma — call it after collecting all unique tokens");
  }

  const snowballLang = SNOWBALL_LANG_MAP[language.toLowerCase()] ?? "german";
  const stemmer = newStemmer(snowballLang);
  return (word: string) => stemmer.stem(word.toLowerCase()) as string;
}

export interface BatchStemResult {
  stem: StemFunction;
  lemmaDisplayForms: Map<string, string>;
}

let cachedPythonBase: { bin: string; args: string[] } | null = null;

function getPythonBase(): { bin: string; args: string[] } {
  if (cachedPythonBase) return cachedPythonBase;

  const errors: string[] = [];

  // 0. Prefer the project's own backend/.venv if present (zero PATH ambiguity)
  const venvPython =
    platform() === "win32"
      ? resolve("backend", ".venv", "Scripts", "python.exe")
      : resolve("backend", ".venv", "bin", "python");
  if (existsSync(venvPython)) {
    try {
      execFileSync(venvPython, ["-c", "import sys"], { stdio: "ignore" });
      cachedPythonBase = { bin: venvPython, args: [] };
      return cachedPythonBase;
    } catch (e: any) {
      errors.push(`Project venv '${venvPython}' failed: ${e.message}`);
    }
  }

  // 1. Manually search PATH to avoid spawn ENOENT and WindowsApps issues
  if (platform() === "win32") {
    const pathEnv = process.env.PATH || "";
    const pathDirs = pathEnv.split(";");
    const home = homedir();
    const extraDirs = [
      join(home, "AppData", "Local", "Python", "bin"),
      join(home, "AppData", "Local", "Programs", "Python", "Launcher"),
    ];

    try {
      const programsPython = join(home, "AppData", "Local", "Programs", "Python");
      if (existsSync(programsPython)) {
        for (const sub of readdirSync(programsPython)) {
          extraDirs.push(join(programsPython, sub));
          extraDirs.push(join(programsPython, sub, "Scripts"));
        }
      }
    } catch {}

    const allDirs = [...pathDirs, ...extraDirs];
    const exes = ["python.exe", "python3.exe", "py.exe"];

    for (const dir of allDirs) {
      if (!dir || dir.toLowerCase().includes("\\windowsapps")) continue;
      for (const exe of exes) {
        const fullPath = join(dir, exe);
        if (existsSync(fullPath)) {
          try {
            execFileSync(fullPath, ["-c", "import sys"], { stdio: "ignore" });
            cachedPythonBase = { bin: fullPath, args: [] };
            return cachedPythonBase;
          } catch (e: any) {
            errors.push(`Resolved '${fullPath}' failed: ${e.message}`);
          }
        }
      }
    }
  }

  // 2. Fallback to standard command names
  const commands = platform() === "win32" ? ["python", "py -3", "python3"] : ["python3", "python"];
  for (const cmd of commands) {
    try {
      const parts = cmd.split(" ");
      const bin = parts[0];
      const args = parts.slice(1);
      execFileSync(bin, [...args, "-c", "import sys"], { stdio: "ignore" });
      cachedPythonBase = { bin, args };
      return cachedPythonBase;
    } catch (e: any) {
      errors.push(`'${cmd}' failed: ${e.message}`);
    }
  }

  throw new Error(
    `Python 3 not found on system PATH.\nPATH details: ${(process.env.PATH || "").substring(0, 100)}...\nDetails:\n${errors.join("\n")}`,
  );
}

export function createBatchStemmer(
  uniqueTokens: string[],
  originalForms: Map<string, string>,
  language: string = "de",
): BatchStemResult {
  if (uniqueTokens.length === 0) {
    return {
      stem: (word: string) => word.toLowerCase(),
      lemmaDisplayForms: new Map(),
    };
  }

  // Persistent per-language lemma cache (mirrors cache/morphology-<lang>.json):
  // avoids spawning Python + reloading simplemma dictionaries for already-known words.
  const cacheDir = resolve("cache");
  const lemmaCachePath = resolve(cacheDir, `lemmas-${language.toLowerCase()}.json`);
  let lemmaDiskCache: Record<string, string> = {};
  if (existsSync(lemmaCachePath)) {
    try {
      lemmaDiskCache = JSON.parse(readFileSync(lemmaCachePath, "utf-8"));
    } catch {}
  }

  // Order capitalized tokens first so noun display forms take precedence, then
  // lowercase-only tokens.
  const orderedTokens: string[] = [];
  const inputWords: string[] = [];
  let capCount = 0;

  for (const t of uniqueTokens) {
    const orig = originalForms.get(t);
    if (orig && orig[0] !== orig[0].toLowerCase()) {
      orderedTokens.push(t);
      inputWords.push(orig);
      capCount++;
    }
  }
  for (const t of uniqueTokens) {
    const orig = originalForms.get(t);
    if (!orig || orig[0] === orig[0].toLowerCase()) {
      orderedTokens.push(t);
      inputWords.push(t);
    }
  }

  const missingInputs: string[] = [];
  const missingSet = new Set<string>();
  for (let i = 0; i < inputWords.length; i++) {
    const w = inputWords[i];
    if (lemmaDiskCache[w] === undefined && !missingSet.has(w)) {
      missingSet.add(w);
      missingInputs.push(w);
    }
  }

  if (missingInputs.length > 0) {
    const { bin: pyExecutable, args: pyArgs } = getPythonBase();
    const scriptPath = resolve("scripts/lemmatize.py");

    console.log(
      `  Lemmatizing ${missingInputs.length} new tokens via simplemma (${orderedTokens.length - missingInputs.length} cached)...`,
    );
    console.log(`    ${capCount} with capitalized original, ${orderedTokens.length - capCount} lowercase-only`);

    const combinedInput = missingInputs.join("\n") + "\n";

    const invokeLemmatizer = () =>
      execFileSync(pyExecutable, [...pyArgs, scriptPath, language], {
        input: combinedInput,
        encoding: "utf-8",
        maxBuffer: 50 * 1024 * 1024,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      })
        .trim()
        .split(/\r?\n/);

    let outputLines: string[];
    try {
      outputLines = invokeLemmatizer();
    } catch (e: any) {
      const msg = String(e?.stderr || e?.message || "");
      if (msg.includes("No module named 'simplemma'") || msg.includes("ModuleNotFoundError")) {
        console.log("  simplemma module not found. Installing via pip...");
        execFileSync(pyExecutable, [...pyArgs, "-m", "pip", "install", "simplemma"], { stdio: "inherit" });
        outputLines = invokeLemmatizer();
      } else {
        throw e;
      }
    }

    const outLen = Math.min(missingInputs.length, outputLines.length);
    for (let i = 0; i < outLen; i++) {
      lemmaDiskCache[missingInputs[i]] = outputLines[i];
    }

    try {
      mkdirSync(cacheDir, { recursive: true });
      const tmpPath = `${lemmaCachePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(lemmaDiskCache), "utf-8");
      renameSync(tmpPath, lemmaCachePath);
    } catch {}
  } else {
    console.log(`  Loaded all ${orderedTokens.length} lemmas from disk cache (0 Python spawns).`);
  }

  const lookupMap = new Map<string, string>();
  const lemmaDisplayForms = new Map<string, string>();

  for (let i = 0; i < orderedTokens.length; i++) {
    const line = lemmaDiskCache[inputWords[i]] ?? `${orderedTokens[i]}\t${orderedTokens[i]}`;
    const tabIdx = line.indexOf("\t");
    const stemKey = tabIdx >= 0 ? line.slice(0, tabIdx) : line;
    const display = tabIdx >= 0 ? line.slice(tabIdx + 1) || stemKey : stemKey;
    lookupMap.set(orderedTokens[i], stemKey);
    if (!lemmaDisplayForms.has(stemKey)) {
      lemmaDisplayForms.set(stemKey, display);
    }
  }

  console.log(`  Lemmatization complete: ${lookupMap.size} mappings`);

  const stem: StemFunction = (word: string) => {
    const lower = word.toLowerCase();
    return lookupMap.get(lower) ?? lower;
  };

  return { stem, lemmaDisplayForms };
}
