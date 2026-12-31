// Runs the real lib/normalizeLandmarks.ts on a /record export (JSON on stdin) and
// prints its output per frame, so ml/parity_test.py always tests the current TS code.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const Module = require("node:module");
const ts = require("typescript");

const file = resolve(dirname(fileURLToPath(import.meta.url)), "../lib/normalizeLandmarks.ts");
const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});
const mod = new Module(file);
mod.filename = file;
mod.paths = Module._nodeModulePaths(dirname(file));
mod._compile(outputText, file);

const data = JSON.parse(readFileSync(0, "utf8"));
const output = data.frames.map((frame) => {
  const hands = frame.hands.map((hand) => ({
    ...hand,
    landmarks: hand.landmarks.map(([x, y, z]) => ({ x, y, z })),
  }));
  return mod.exports.normalizeHandsFrame(hands, frame, {
    primaryHand: data.primaryHand,
    mirrorLeftToRight: data.mirrorLeftToRight,
  });
});
process.stdout.write(JSON.stringify(output));
