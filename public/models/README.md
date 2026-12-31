Trained models go here. `python3 ml/export_onnx.py` writes them; Git ignores them.

- `letters.onnx` and `letters.card.json`: Stage A, fingerspelled letters
- `words.onnx` and `words.card.json`: Stage B, whole signs

Without them the app shows "Model weights not loaded" and guesses nothing.
