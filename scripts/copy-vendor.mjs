// Copies the MediaPipe and ONNX Runtime WASM files out of node_modules so the app
// serves them itself (needed offline). public/vendor is git-ignored. Runs before
// `npm run dev` and `npm run build`.
import { cpSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const FILES = {
  "node_modules/@mediapipe/tasks-vision/wasm": [
    "public/vendor/mediapipe",
    ["vision_wasm_internal.js", "vision_wasm_internal.wasm"],
  ],
  "node_modules/onnxruntime-web/dist": [
    "public/vendor/ort",
    ["ort-wasm-simd-threaded.mjs", "ort-wasm-simd-threaded.wasm"],
  ],
};
for (const [from, [to, names]] of Object.entries(FILES)) {
  mkdirSync(root(to), { recursive: true });
  for (const name of names) cpSync(root(`${from}/${name}`), root(`${to}/${name}`));
}
