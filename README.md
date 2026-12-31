# Gesturely

An American Sign Language (ASL) translation prototype that runs in the browser, for eye-level
conversation between Deaf children, parents and friends. A Kenyan Sign Language (KSL) pack is
planned with fluent KSL signers. Today the app knows no KSL by itself; it can only match KSL signs
you teach it in your own browser.

**Status:** tracking, recording, Teach a Sign, sentence building, speech and replies work. No
recognition model has been trained yet, so the app shows "Model weights not loaded" instead of
guessing letters. Accuracy figures appear only once `ml/` has produced real ones.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. Nothing needs to be configured; `.env.example` lists the optional online services.

## Pages

| Page | What it does |
| --- | --- |
| `/live` | Letters or whole signs to text and speech, and typed or spoken replies shown in sign |
| `/record` | Record consented signing as landmarks, or teach the app your own sign |
| `/workspace` | Live measurements, a device benchmark, the parity check, errors and fallbacks, and training runs |
| `/system-flow` | What each step is doing now |
| `/simulate-glasses` | A concept view of captions in glasses, fed by the real translator. No hardware exists |
| `/demo-hub` | QR code for a phone, a test script for judges, and a check of the device |

Demo mode plays a cartoon hand spelling HELLO. It is labelled as a simulation everywhere and never mixes with live results.

## How it works

1. **Track.** `workers/landmarker.worker.ts` runs MediaPipe off the main thread: hands only for letters, hands, body and face for signs. If the GPU fails, a new worker continues on the CPU.
2. **Normalize.** `lib/normalizeLandmarks.ts` and `ml/normalize.py` do the same math and are tested against each other. Settings live in `config/landmark-config.json`; run `node scripts/build-landmark-config.mjs` after changing a keypoint subset.
3. **Recognize.** `lib/onnxPredictor.ts` runs a trained model with ONNX Runtime Web. `lib/fewShot.ts` matches signs you taught, which are marked experimental.
4. **Commit.** `lib/commitStateMachine.ts` types a letter once it is held, including double letters. `lib/segmenter.ts` splits signs at pauses.
5. **Speak and reply.** `lib/translate.ts` builds the sentence, `lib/tts.ts` speaks it, and `components/SignReply.tsx` plays recorded signs, spelling anything it has no recording of.

## Privacy

- Video never leaves the browser and is never saved. Recordings are landmark points, kept in the browser until you export them. They still show how a person moves, so treat them as personal data.
- **Polish online** is optional and off until pressed. It sends only common sign names to Gemini's free tier, which Google may use to improve its products. Spelled words, taught signs and health words are replaced with placeholders first, and the server refuses anything else.
- The optional cloud voice speaks only sentences made of common signs. Anything else, such as a spelled word, taught sign or health word, uses the device voice. The allowed words are in `config/public-words.json` and `config/prompts`.
- Browser voice input may send audio to a cloud service. Typing does not.

## Train a model

Training runs on Kaggle's free GPU. You need a Kaggle account with a verified phone number, its API key set up, and the rules of [asl-signs](https://www.kaggle.com/competitions/asl-signs) and [asl-fingerspelling](https://www.kaggle.com/competitions/asl-fingerspelling) accepted. The commands use [uv](https://docs.astral.sh/uv/) because the Kaggle CLI needs Python 3.11 or newer.

```bash
python3 ml/kaggle/build_notebook.py --user YOUR_KAGGLE_USERNAME
uvx kaggle kernels push -p ml/kaggle
# when it has finished:
uvx kaggle kernels output YOUR_KAGGLE_USERNAME/gesturely-train -p ml/runs/kaggle && unzip -o ml/runs/kaggle/gesturely-models.zip
```

This fills `public/models/` and `config/metrics.json`. Git ignores the models, so upload them with `scripts/upload_assets_r2.md` before deploying. A letter model is under 2 MB and may instead be added on purpose with `git add -f`.

To check the pipeline without data: `pip install -r ml/requirements.txt`, then `python3 ml/smoke_test.py`. Read `docs/VALIDATION_PROTOCOL.md` before quoting any result.

## Add reference signs

Replies play only real recordings. Record signs in `/record`, export them, have a fluent signer check them, then publish the ones whose signers agreed to that:

```bash
node scripts/build-lexicon.mjs --publish-consent recordings.json
```

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run parity
npm run build
```

Measure a phone or laptop with the benchmark on `/workspace`, then save the copied result with `node scripts/benchmark_report.mjs add result.json`.

## Data and licenses

| Source | License | Use |
| --- | --- | --- |
| Kaggle asl-signs, asl-fingerspelling | CC BY 4.0 | Training. Credit Google and the Deaf Professional Arts Network |
| e-kitabu Kenyan fingerspelling | CC BY-NC-SA 4.0 | Research only, never in a product |
| KSL Word Based Pose Dataset, Maina et al. ([Zenodo](https://doi.org/10.5281/zenodo.14974973)) | CC BY 4.0 | Not used: 33 body points and no hands |
| Task Mate Kenyan Sign Language challenge | Not confirmed | Not used |
| MediaPipe, ONNX Runtime Web, Kokoro | Apache-2.0, MIT, Apache-2.0 | Run in the browser |

WLASL and ASL Citizen are not used, because their terms do not allow commercial claims. Vercel's Hobby plan is for non-commercial use.
