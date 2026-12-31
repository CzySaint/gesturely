# Gesturely

ASL-first sign translation prototype. Do not claim KSL translation in the UI; the KSL pack and custom signs are planned.

## Landmark contract
- `config/landmark-config.json` is shared by `lib/normalizeLandmarks.ts` and `ml/normalize.py`. Change both normalizers together, then run `python3 ml/parity_test.py` (needs Node and numpy). If output changes on purpose, bump `normalizerVersion` and run `python3 ml/make_fixture.py`.
- Slots are `[Right, Left]` by the signer's own hand, never by detection order. Store landmarks unmirrored. `mirrorLeftToRight` is off by default and only for the single-hand alphabet or symmetric signs.
- Real and demo frames use separate paths (`processTrackedFrame`, `processDemoFrame`). Never simulate in live mode, and never fill `glove12` without glove hardware. Only `source: "mediapipe-live"` may be used for training.
- Every layout in the config starts with the two hand slots. Stage B appends to them.
- Predictors return no candidates for a language they were not trained on.
- Detect new camera frames with `requestVideoFrameCallback`, not `video.currentTime`.

## Checks
`npx tsc --noEmit`, `npm run lint`, `npm run build`, `python3 ml/parity_test.py`
