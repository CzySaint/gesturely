# Fingerspelling v2

Plan and status on 2 January 2027. **No GPU time has been used and v2 has no scores.** The code ran only on made-up
files in `ml/smoke_test.py`.

## What changes

Version 1 cut phrases into single frames and labelled them by machine. That loses movement, so J and Z cannot work, and
it teaches the model its own labelling mistakes. Version 2 learns from whole clips:

1. **Phrases.** `train_fingerspelling_v2.py ctc` trains an encoder on whole phrases with CTC loss, so nobody has to say
   which frame shows which letter.
2. **Letters.** `train_fingerspelling_v2.py letters` puts a small head on the same encoder and trains it on single letters,
   and on ordinary movement as "not a letter", from approved `/contribute` clips. It sees the whole clip, so J and Z count.

| Part | Choice |
| --- | --- |
| Input | 118 points: both hands, arms, and mouth, nose and eyebrow points (`holistic118`) |
| Encoder | Conv1D stem, half the frame rate, 4 attention and convolution blocks, 192 wide |
| Against overfitting | CutMix on phrases, finger, face and body dropout, small rotations, faster and slower signing |
| People | Three groups that share nobody: to learn, to tune, and to test once |
| Measure | Character error rate for phrases, macro-F1 for letters, each with the weakest signer or class |

CutMix cuts the text at the same share as the frames, because the true position is unknown. The letter beside the cut can
be wrong, so only a quarter of the clips are mixed.

## Data, checked on 2 January 2027

**Kaggle `asl-fingerspelling`** (CC BY 4.0), counted from its two tables:

| File | Phrases | People | Different phrases | Letters Q, X, Z, J |
| --- | --- | --- | --- | --- |
| `train.csv` | 67,208 | 94 | 46,478 | 1,114, 2,315, 3,746, 4,403 |
| `supplemental_metadata.csv` | 52,958 | 72 | 508 | 2,760, 3,670, 1,351, 3,691 |

- 49 people are in both files, 117 in total. People are therefore split by ID over both files together.
- The supplemental file repeats the same 508 sentences of plain words. They help the encoder see more hands, but a model could
  learn the sentences by heart, so the score on `train.csv` phrases is the one to trust.

**Kaggle `googleai/fsboard`** (CC BY 4.0), checked with `kaggle datasets files`, the license file, the conversion script
and one metadata file. **Not used by the script:**

- It is readable with our account. Folders `daun_v3` and `dmk_v3` hold landmarks, metadata and full-face video clips.
- Landmarks are Arrow files of TensorFlow `SequenceExample` records, not the competition's Parquet. The training part of
  `daun_v3` alone is 100 files, 61.5 GB. The supplied converter needs TensorFlow.
- Google's page says the competition used FSboard data. People have different IDs in the two (`signerId` such as `001e`),
  with no table that links them. Mixing them could put a test signer in training without anyone noticing.
- So it may be used only on its own, with its own test split, or after Google publishes the link between IDs.

## Before spending GPU hours

1. `python3 ml/kaggle/train_fingerspelling_v2.py check --kaggle-dir <folder>` stops if the files are not as expected.
2. A cheap run: `ctc --limit 8000 --epochs 8`. Continue only if the error rate on tuning signers keeps falling.
3. The full run. All phrases are read twice, in order to fit in Kaggle's memory. Time it on step 2 first: nobody has
   measured how long it takes.
4. `letters --exports approved_export.jsonl --encoder .../ctc.pt`, once at least 4 people contributed. For each letter,
   aim for several clips each from as many different people as possible: more people help more than more clips.

Not done: packing v2 into a Kaggle notebook, exporting it to ONNX, and a reader in the app that works while someone signs.
Results stay in `ml/runs`. Nothing writes to `config/metrics.json`.
