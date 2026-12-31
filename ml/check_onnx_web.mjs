// Runs an exported model with the browser's own runtime (onnxruntime-web, WASM) and
// compares it with reference outputs from Python.
//   node ml/check_onnx_web.mjs model.onnx reference.json
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web/wasm";

const [modelFile, referenceFile] = process.argv.slice(2);
const { shape, frames, logits, embedding, tolerance } = JSON.parse(readFileSync(referenceFile, "utf8"));
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(readFileSync(modelFile), { executionProviders: ["wasm"] });
const feeds = { frames: new ort.Tensor("float32", Float32Array.from(frames), shape) };
if (session.inputNames.includes("mask")) {
  feeds.mask = new ort.Tensor("float32", new Float32Array(shape[1]).fill(1), [1, shape[1]]);
}
const output = await session.run(feeds);
const difference = (a, b) => a.reduce((worst, value, i) => Math.max(worst, Math.abs(value - b[i])), 0);
const worst = Math.max(difference(logits, output.logits.data), difference(embedding, output.embedding.data));
if (output.logits.data.length !== logits.length || !(worst < tolerance)) {
  console.error(`FAIL: browser runtime differs by ${worst}`);
  process.exit(1);
}
console.log(`onnxruntime-web matches, max_abs_diff ${worst.toExponential(2)}`);
