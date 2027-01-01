// Rebuilds the Stage B index maps in config/landmark-config.json from MediaPipe's own
// landmark constants. Run after changing a subset: node scripts/build-landmark-config.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const { HolisticLandmarker: H } = createRequire(import.meta.url)("@mediapipe/tasks-vision");
const FILE = new URL("../config/landmark-config.json", import.meta.url);

const range = (start, count) => Array.from({ length: count }, (_, i) => start + i);
const points = (connections) =>
  [...new Set(connections.flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);

// Offsets of each group in the flat source layouts.
// legacy543: Kaggle Parquet from MediaPipe 0.9.0.1 (468 face points, no iris).
// browser553: HolisticLandmarker output, concatenated face, pose, left hand, right hand.
const SOURCES = {
  legacy543: { face: 0, leftHand: 468, pose: 489, rightHand: 522, total: 543 },
  browser553: { face: 0, pose: 478, leftHand: 511, rightHand: 532, total: 553 },
};

const NOSE = [1, 2, 98, 327];
const SUBSETS = {
  // 42 hands + all 33 pose + 8 face anchors (forehead, brow gap, nose, chin, cheeks, sides)
  holistic83: { pose: range(0, 33), face: [10, 9, 1, 152, 50, 280, 234, 454] },
  // 42 hands + 12 arm points + 64 mouth, nose and eyebrow points
  holistic118: {
    pose: range(11, 12),
    face: [
      ...points(H.FACE_LANDMARKS_LIPS),
      ...NOSE,
      ...points(H.FACE_LANDMARKS_LEFT_EYEBROW),
      ...points(H.FACE_LANDMARKS_RIGHT_EYEBROW),
    ],
  },
  // 42 hands + 12 arm points + 76 mouth, nose and eye points
  holistic130: {
    pose: range(11, 12),
    face: [
      ...points(H.FACE_LANDMARKS_LIPS),
      ...NOSE,
      ...points(H.FACE_LANDMARKS_LEFT_EYE),
      ...points(H.FACE_LANDMARKS_RIGHT_EYE),
    ],
  },
};

const subsets = {};
for (const [name, { pose, face }] of Object.entries(SUBSETS)) {
  const segments = [
    { name: "leftHand", indices: range(0, 21) },
    { name: "rightHand", indices: range(0, 21) },
    { name: "pose", indices: pose },
    { name: "face", indices: face },
  ];
  let start = 0;
  const layout = segments.map(({ name: segment, indices }) => {
    const entry = { name: segment, start, count: indices.length };
    start += indices.length;
    return entry;
  });
  const map = (source) =>
    segments.flatMap(({ name: segment, indices }) => indices.map((i) => source[segment] + i));
  subsets[name] = {
    keypoints: start,
    segments: layout,
    legacy543_to_subset: map(SOURCES.legacy543),
    browser553_to_subset: map(SOURCES.browser553),
  };
}

const config = JSON.parse(readFileSync(FILE, "utf8"));
config.stageB = { ...config.stageB, sourceLayouts: SOURCES, subsets };
const text = JSON.stringify(config, null, 2).replace(/\[\s+([-\d,\s]+?)\s+\]/g, (_, body) =>
  `[${body.split(/,\s*/).join(", ")}]`
);
writeFileSync(FILE, text + "\n");
console.log(Object.entries(subsets).map(([k, v]) => `${k}: ${v.keypoints}`).join(", "));
