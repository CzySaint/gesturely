// Publishes recordings as the reference clips that English-to-Sign plays.
//
//   node scripts/build-lexicon.mjs --publish-consent recordings.json [more.json ...]
//
// The clips become public website files. --publish-consent states that every signer in
// these files agreed to that; agreeing to training alone is not enough. Have a fluent
// signer check each clip first. The last recording of a gloss wins.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
if (!args.includes("--publish-consent") || files.length === 0) {
  console.error("Usage: node scripts/build-lexicon.mjs --publish-consent recordings.json ...");
  process.exit(1);
}

const root = fileURLToPath(new URL("../public/lexicon/", import.meta.url));
const manifestFile = `${root}manifest.json`;
const { clips } = JSON.parse(readFileSync(manifestFile, "utf8"));
const byKey = new Map(clips.map((clip) => [`${clip.language}/${clip.gloss}`, clip]));
const round = (points) => points && points.map((point) => point.map((value) => Number(value.toFixed(4))));

for (const file of files) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  for (const take of data.takes ?? [data]) {
    if (take.source !== "mediapipe-live" || take.metadata?.consentGiven !== true) {
      console.error(`Skipped ${take.label}: not a consented real recording`);
      continue;
    }
    if (!/^[A-Z0-9][A-Z0-9-]*$/.test(take.label) || !/^(asl|ksl)$/.test(take.language)) {
      console.error(`Skipped a recording with an unusable label: ${take.label}`);
      continue;
    }
    const name = `${take.language}/${take.label}.json`;
    const frames = take.frames.map((frame) => ({
      timestampMs: Math.round(frame.timestampMs - take.frames[0].timestampMs),
      width: frame.width,
      height: frame.height,
      hands: frame.hands.map(({ handedness, landmarks }) => ({ handedness, landmarks: round(landmarks) })),
      pose: round(frame.pose),
      // The signer's face mesh is left out of public files.
      face: null,
    }));
    mkdirSync(`${root}${take.language}`, { recursive: true });
    writeFileSync(`${root}${name}`, JSON.stringify({ frames }));
    byKey.set(`${take.language}/${take.label}`, {
      gloss: take.label, language: take.language, dialect: take.dialect, file: name,
    });
    console.log(`Wrote ${name} (${frames.length} frames)`);
  }
}
const sorted = [...byKey.values()].sort((a, b) => a.file.localeCompare(b.file));
writeFileSync(manifestFile, JSON.stringify({ clips: sorted }, null, 2) + "\n");
