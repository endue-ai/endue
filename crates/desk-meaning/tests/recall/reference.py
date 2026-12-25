#!/usr/bin/env python3
"""The numbers tests/model.rs holds desk-meaning to: how the model's own files read some texts.

    python3 reference.py <model folder> > ../reference.jsonl      (as compare.py takes it)

Prints a line of JSON for each text: the tokens Hugging Face's tokenizer makes of it, and the first
eight numbers of the vector ONNX Runtime answers, at unit length.
"""

import json
import sys
from pathlib import Path

from compare import HERE, Model, read

KOREAN = list(read(HERE / "ko.tsv")["facts"].values())
TEXTS = [
    "땅콩 알레르기가 있음",
    "점심 먹을 식당 골라 줘",
    "Prefers pnpm over npm",
    "add a dependency",
    "午後2時以降はコーヒーを飲まない",
    "四点了,想提提神",
    "Où dormir à Lisbonne ?",
    "Nach 23 Uhr keine Töne",
    "집 와이파이 이름은 bori-home 😀",
    "https://example.com/a?b=1&c=2",
    "A",
    "Snake_case, camelCase & 3.14%",
    # Past the 64 tokens on either side that two layers of three look at, and past what is read.
    ". ".join(KOREAN[:30]),
]

model = Model(Path(sys.argv[1]))
for text in TEXTS:
    ids = model.tokenizer.encode(model.how.get("passage", "") + text).ids
    vector = model.vectors([text], "passage")[0]
    print(json.dumps({"text": text, "ids": ids, "vector": [round(float(v), 5) for v in vector[:8]]}, ensure_ascii=False))
