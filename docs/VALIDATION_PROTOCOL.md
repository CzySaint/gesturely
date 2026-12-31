# Validation protocol

How to measure Gesturely, and what a result has to include before anyone quotes it. A number that was not measured this way stays out of the app.

## 1. Signer-independent split

Test signers are chosen before training and used once, by `ml/evaluate.py`. No signer appears in both training and test. Accuracy on people the model has already seen is not worth reporting. Always state how many unseen signers there were.

## 2. What to measure

| Measure | How | Where it comes from |
| --- | --- | --- |
| Gloss accuracy | Top-1 and top-3 on isolated signs or letters. Lead with macro-F1, which counts every sign equally, and give the worst class and the spread between signers | `ml/evaluate.py` |
| Gain over a simple model | Macro-F1 minus the linear baseline. Below 0.03 the model is not exported | `ml/export_onnx.py` |
| Coverage F1 | For continuous signing. Match the typed signs to the reference list in order, then precision = matched / typed, recall = matched / reference, and take F1 | By hand, section 3 |
| Human plausibility | 0 to 5, section 4 | Fluent signers |
| Speed | Start time, tracking FPS, median and 95th percentile per frame, on a laptop **and** a phone | The device benchmark on `/workspace` or `/demo-hub` |

Save a device result with `node scripts/benchmark_report.mjs add result.json`. Run the script alone to print a report. A run marked "blank frames" had no camera and must not be quoted as signing speed.

## 3. Coverage F1 on short phrases

1. Write 20 phrases of 2 to 5 signs from the prompt list, and have a fluent signer check them.
2. Each test signer signs every phrase once, without practice on the app.
3. Write down exactly what the app typed. Do not repeat a phrase because it went badly.
4. Score each phrase, then average. Report how often the app typed nothing separately.

## 4. Human plausibility, 0 to 5

Three fluent signers watch the signing and read the app's sentence, without seeing each other's scores.

| Score | Meaning |
| --- | --- |
| 0 | Wrong or harmful: it says something the signer did not |
| 1 | One word is related, the meaning is lost |
| 2 | Part of the meaning, with a serious error |
| 3 | Main meaning is clear, details are wrong or missing |
| 4 | Correct meaning, awkward wording |
| 5 | Correct and natural |

Report the median, how many scored 0, and where the raters disagreed by 2 or more.

## 5. Who and what to cover

Test with people who agreed to it. Record failures too.

| Check | Cover at least |
| --- | --- |
| Signers | 5, none used in training |
| Skin tone | Light, medium and dark, as the signers describe themselves |
| Handedness | Left- and right-handed; rings, sleeves and nail polish |
| Lighting | Bright, dim, and a window behind the signer |
| Background | Plain, busy, and other people in view |
| Distance | Arm's length and across a table |
| Age | Children too, only with a parent's consent and the child's agreement |
| Devices | One older Android phone, one iPhone, one laptop |

Use one row per combination and leave untested ones marked "not tested":

| Skin tone | Lighting | Hand | Signers | Macro-F1 | Notes |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Skin tone is an optional answer the signer gives. Never guess it, or any other personal trait, from a recording. Compare groups only when each has enough signers. If one group does clearly worse, say so and collect more data before release.

## 6. Letters to watch

- ASL fists look alike: M, N, S, T and A. `evaluation.json` lists these separately.
- **KSL T, X and S.** Record at least 20 of each per signer. Report T read as X, X read as T, and every error on S. eKitabu's Kenyan fingerspelling data (`e-kitabu/kenyan-sign-language-fingerspelling`, CC BY-NC-SA 4.0, research only) is the stated source for this pattern. Its page could not be opened through the public Hugging Face API, so confirm the claim there before citing it.
- J and Z are drawn in the air. The letter model sees single frames and leaves them out.
- The Kaggle letter data labels whole phrases, and `ml/align_letters.py` works out where each letter is. Scores on it partly measure agreement with that program. Confirm them on letters recorded in `/record` by people who were not in training.
- Kaggle landmarks come without the video's shape. `ml/data_prep.py` estimates it from hand proportions and prints it for each signer. Look for outliers.

## 7. Before any KSL claim

Fluent KSL signers must review the prompts, record and check the data, and name the dialect. The manual alphabet is largely shared with ASL, but each letter still needs checking, and the words and grammar are different.

Teach a Sign is separate from all of this and has no accuracy figure.
