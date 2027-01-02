# Letters

State on 2 January 2027. Scores come from `config/metrics.json`, and every other number says which command made it.

## Why letters are switched off by default

The first trained model (`asl-letters-mlp-128x128-b813a6a6`) reads one still hand. On 11,933 frames from 15 people
it never saw, it is right 78.9% of the time. The export looks for a confidence at which answers are 95% precise
and found none (`thresholdReachedTarget: false`), so the app will not load the model unless someone turns on
**Experimental letters** in Live. The switch is off again on every visit.

Its labels are machine-made: `ml/align_letters.py` guessed which frame of a phrase shows which letter.

## What the starting threshold does

Measured on the 81,314 frames of the tuning signers (`ml/runs/kaggle/.../letters/unseen.npz`). These people were not
in the fold that scored them, but they did help choose the settings, so the numbers are a little optimistic.

| Confidence needed | Letter frames it answers | Right when it answers | In-between frames it wrongly answers |
| --- | --- | --- | --- |
| 0.70 | 83.2% | 86.1% | 27.0% |
| 0.75 | 78.0% | 87.0% | 23.7% |
| **0.82** (start) | 61.3% | 88.8% | 17.2% |
| 0.90 | 29.2% | 90.6% | 8.8% |

These are single frames. Nobody has measured what voting over several frames does on live signing. At 0.82 the letters
answered least often are O (35%), Q (45%, from 38 frames), E (48%), I and T (49%).

## Voting, double letters, J and Z

- `lib/letterVote.ts` types a letter when 5 of the last 7 frames agree. Both numbers and the confidence are sliders.
- A held letter is typed once. Moving the hand and settling, or letting go for 150 ms, allows it again.
- `lib/motionLetters.ts` recognizes J and Z by hand-written rules about one fingertip's path. They are labelled
  **Rule-based preview**, give no confidence, and were never tested on a real signer.

## The 39 of 40 parity result

The Kaggle check fed 40 inputs to the PyTorch model and the exported files. One input got a different top letter.

Input 38 is fixture frame 6 with added random noise of 0.06, so it is not a clear handshape. Raw scores:

| Where | Top | Q | G | Y | X |
| --- | --- | --- | --- | --- | --- |
| PyTorch, 32-bit | Q | 2.015246 | 1.924081 | 1.919174 | 1.879349 |
| ONNX 32-bit, Python | Q | 2.015246 | 1.924080 | 1.919175 | 1.879349 |
| ONNX 32-bit, browser | Q | 2.015246 | 1.924081 | 1.919175 | 1.879349 |
| ONNX 8-bit, Python | **G** | 1.987925 | 2.014292 | 1.897977 | 1.866465 |
| ONNX 8-bit, browser | Q | 1.995417 | 1.955776 | 1.932445 | 1.904921 |

- It is not a preprocessing bug: all five got the same 63 input values, and the 32-bit versions agree to 0.0000048.
- It is not a 32-bit rounding tie either. It comes from storing the weights in 8 bits, which moved scores by up to
  0.25 over the 40 inputs. Here the best two letters were only 0.09 apart.
- Python and the browser use different 8-bit arithmetic, so their scores differ by up to 0.18. The browser, which is
  what people use, agreed with PyTorch on 40 of 40.
- The answer had 13% confidence, far below anything the app can type. The 8-bit file stays, because the published
  scores were measured on it.
