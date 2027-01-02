# Gesturely

An American Sign Language (ASL) translation prototype that runs in the browser, for eye-level
conversation between Deaf children, parents and friends. A Kenyan Sign Language (KSL) pack is
planned with fluent KSL signers. Today the app knows no KSL by itself; it can only match KSL signs
you teach it in your own browser.

**Status:** tracking, recording, Teach a Sign, sentence building, speech and replies work. Models for
single ASL signs and for letters have been trained. Their measured scores are in `config/metrics.json`,
and letters stay off by default because they make too many mistakes. The weights are not in this
repository: without them the app shows "Model weights not loaded" instead of guessing.

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. Nothing needs to be configured; `.env.example` lists the optional online services. How to open `/contribute` to volunteers, and what to settle first, is in [docs/STORAGE_SETUP.md](docs/STORAGE_SETUP.md).

## Pages

| Page | What it does |
| --- | --- |
| `/live` | Letters or whole signs to text and speech, and typed or spoken replies shown in sign |
| `/record` | Record consented signing as landmarks, or teach the app your own sign |
| `/contribute` | Volunteers record clips for training, after a notice and consent. `/contribute/withdraw` deletes them again |
| `/review` | Reviewers only: check clips, then export the approved ones for training |
| `/workspace` | The live data inspector, event log, parity check, device benchmark, and a viewer for training result files |
| `/system-flow` | What each step is doing now |
| `/simulate-glasses` | A concept view of captions in glasses, fed by the real translator. No hardware exists |
| `/demo-hub` | QR code for a phone, a test script for judges, and a check of the device |

The **Data** key on `/live` and `/record` opens the same inspector beside the camera: input, points, recognition, what leaves the device, and what is saved. The design system is in [docs/DESIGN.md](docs/DESIGN.md).

Demo mode plays a cartoon hand spelling HELLO. It is labelled as a simulation everywhere and never mixes with live results.

## How it works

1. **Track.** `workers/landmarker.worker.ts` runs MediaPipe off the main thread: hands only for letters, hands, body and face for signs. If the GPU fails, a new worker continues on the CPU.
2. **Normalize.** `lib/normalizeLandmarks.ts` and `ml/normalize.py` do the same math and are tested against each other. Settings live in `config/landmark-config.json`; run `node scripts/build-landmark-config.mjs` after changing a keypoint subset.
3. **Recognize.** `lib/onnxPredictor.ts` runs a trained model with ONNX Runtime Web. `lib/fewShot.ts` matches signs you taught, which are marked experimental.
4. **Commit.** `lib/commitStateMachine.ts` types a letter once it is held, including double letters. `lib/segmenter.ts` splits signs at pauses.
5. **Speak and reply.** `lib/translate.ts` builds the sentence, `lib/tts.ts` speaks it, and `components/SignReply.tsx` plays recorded signs, spelling anything it has no recording of.

## Privacy

- Video never leaves the browser and is never saved, except on `/contribute`, where volunteers choose to send clips after reading a notice and agreeing. Everywhere else, recordings are landmark points, kept in the browser until you export them. They still show how a person moves, so treat them as personal data.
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

`ml/search.py` answers one question at a time: which landmarks (83, 118 or 130 points, with or without depth), whether velocity and acceleration help, which model, how much augmentation, and for signs whether learning all 250 Kaggle signs first helps. Every option is scored on signers it was not trained on. A larger model wins only if its gain over the smaller one is above one point of top-1 accuracy and above the noise between signers. Letter models must stay under 2 MB and sign models under 15 MB as INT8. All trials are logged to `ml/experiments.jsonl`.

To check the pipeline without data, use an environment inside the repository (Git ignores it):

```bash
uv venv --python 3.11 ml/.venv
uv pip install --python ml/.venv/bin/python -r ml/requirements.txt
ml/.venv/bin/python ml/smoke_test.py
```

 Read `docs/VALIDATION_PROTOCOL.md` before quoting any result.

## Gemini speed

Checked on 1 January 2027 on the free tier with three demo sign lists, 12 requests in total and no retries:

| Model | Thinking | Answered | Time of the answers |
| --- | --- | --- | --- |
| `gemini-3.8-flash` (default) | low | 0 of 4, all 503 "high demand" | none |
| `gemini-helium` | low | 4 of 4 | 2.3, 2.7, 15.1 and 15.6 s |
| `gemini-helium` | minimal | 1 of 4, the rest over 25 s | 18.0 s |

This is too small a sample to change the default. `gemini-helium` was in the key's model list, but Google's documentation did not mention it, so its price and lifetime are unknown. Set `GEMINI_MODEL` to try another model. The app gives up after 12 seconds and uses its own sentence, so a slow answer never blocks anyone.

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

## Team & Acknowledgements

Gesturely was made by **Alexander, Cia, Glen and Millicent** for the **CMI Hackathon**. Enquiries:
[alexanderwilliam6970@gmail.com](mailto:alexanderwilliam6970@gmail.com)

It builds on the datasets and open-source tools listed below. Thank you to the people who signed for them.

## Data and licenses

| Source | License | Use |
| --- | --- | --- |
| Kaggle [asl-signs](https://www.kaggle.com/competitions/asl-signs) (PopSign ASL) | CC BY 4.0 | Training signs. Credit Georgia Tech and the Deaf Professional Arts Network |
| Kaggle [asl-fingerspelling](https://www.kaggle.com/competitions/asl-fingerspelling) | CC BY 4.0 (in its rules) | Training letters. Credit Google and the Deaf Professional Arts Network |
| Google [FSboard](https://www.kaggle.com/datasets/googleai/fsboard) (arXiv:2407.15806) | CC BY 4.0 | Possible later upgrade for letters: 147 signers, about 1.45 TB |
| KSL Word Based Pose Dataset, Maina et al. ([Zenodo](https://doi.org/10.5281/zenodo.14974973)) | CC BY 4.0, restricted files | Not used. The paper lists 33 points per frame, and hand landmarks are unconfirmed. To look inside, sign in to Zenodo and request access |
| [Open Sign Bibles](https://huggingface.co/datasets/bible-nlp/sign-bibles) | CC BY-SA 4.0 | Not used. Continuous religious signing in ASL (`ase`) and KSL (`xki`, 243 GB). A research idea for pretraining; stream it, never download all 2.39 TB |
| [Task Mate KSL images](https://zindi.world/competitions/kenyan-sign-language-classification-challenge) (Zindi) | CC BY-SA 4.0 | Not used: still pictures of ten signs. The MIT note in `Briankim254/Kenyan-signLangiage-Classification` is about that code, not the images |
| [e-kitabu KSL fingerspelling](https://huggingface.co/e-kitabu/kenyan-sign-language-fingerspelling) (a model) | CC BY-NC-SA 4.0, gated | Research only, never in a product |
| joanwachuka/ksl-hand-landmarks (Kaggle) | Apache 2.0 tag | Not used: four words, unknown signers, and `dataset3/` repeats all 124 test files |
| MediaPipe, ONNX Runtime Web, Kokoro | Apache-2.0, MIT, Apache-2.0 | Run in the browser |

ShareAlike (BY-SA) may mean that a model trained on the data has to be shared under the same license. That is legally unsettled, so get advice before training on those sets.

WLASL and ASL Citizen are not used, because their terms do not allow commercial claims. Vercel's Hobby plan is for non-commercial use.
