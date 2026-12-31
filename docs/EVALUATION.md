# Evaluating Gesturely

## What a result means

- **Unseen signers.** The test signers are chosen before training and used once, by `ml/evaluate.py`. Accuracy on people the model has already seen is not worth reporting.
- **Main number.** Macro-F1 counts every sign equally. Report it with the worst class, the spread between signers, and the number of signers.
- **Letters from Kaggle.** That dataset labels whole phrases, so `ml/align_letters.py` works out where each letter is. Scores on those labels partly measure agreement with the aligner. Confirm them on letters recorded in `/record` by people who were not in training.
- **J and Z** are drawn in the air. The letter model sees single frames and leaves them out.
- **Frame shape.** Kaggle landmarks come without the video's width and height. `ml/data_prep.py` estimates the ratio from hand proportions and prints it for every signer. Look for outliers.
- **Teach a Sign** is separate from all of this and has no accuracy figure.

## Before showing it to people

Test on a real phone and laptop, with people who agreed to it. Record what happened, including failures.

| Check | Cover at least |
| --- | --- |
| Signers | 5, with none used in training |
| Skin tone | Light, medium and dark, as the signers describe themselves |
| Hands | Left- and right-handed; rings, sleeves and nail polish |
| Light | Bright, dim, and a window behind the signer |
| Background | Plain, busy, and other people in view |
| Distance | Arm's length and across a table |
| Age | Children too, only with a parent's consent and the child's agreement |
| Devices | One older Android phone, one iPhone, one laptop |

Skin tone is an optional answer the signer gives. Never guess it, or any other personal trait, from a recording.
Compare groups only when each has enough signers. If one group does clearly worse, say so and collect more data before release.

## Letters to watch

ASL fists look alike: M, N, S, T and A. In KSL fingerspelling, T, X and S are reported as confusable.
`evaluation.json` lists these separately. A fluent signer should judge whether the mistakes matter.

## Before any KSL claim

Fluent KSL signers must review the prompts, record and check the data, and name the dialect. The manual
alphabet is largely shared with ASL, but each letter still needs checking, and the words and grammar are different.
