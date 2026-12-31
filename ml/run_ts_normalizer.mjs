// Runs the real lib/normalizeLandmarks.ts on a take (JSON on stdin) and prints its
// output per frame, so ml/parity_test.py always tests the current TypeScript code.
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
const { normalizeFrame, stageAVector, resampleIndices } = mod.exports;

const { frames, options } = JSON.parse(readFileSync(0, "utf8"));
// JSON has no NaN or undefined: null stands for a broken number or a missing point.
const point = (p) => (p ? { x: p[0] ?? NaN, y: p[1] ?? NaN, z: p[2] ?? NaN } : undefined);
const output = frames.map((frame) => {
  const normalized = normalizeFrame(
    {
      ...frame,
      hands: frame.hands.map((hand) => ({ ...hand, landmarks: hand.landmarks.map(point) })),
      pose: frame.pose?.map(point),
      face: frame.face?.map(point),
    },
    options
  );
  return { ...normalized, stageA63: stageAVector(normalized) };
});
const resampled = [[1, 32], [7, 32], [32, 32], [50, 32], [133, 32]].map((a) => resampleIndices(...a));
process.stdout.write(JSON.stringify({ frames: output, resampled }));
