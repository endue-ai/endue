#!/usr/bin/env python3
"""What PyTorch makes of the small model of `mod.rs`: the numbers `tests/reads.rs` expects.

    pip install torch transformers numpy
    python3 reference.py
"""

import numpy as np
import torch
from transformers import ModernBertConfig, ModernBertModel

WORDS, WIDTH, INNER, LAYERS = 40, 64, 96, 4
state = 7


def draw(*shape):
    global state
    numbers = np.empty(int(np.prod(shape)), dtype=np.float32)
    for at in range(len(numbers)):
        state = (state * 1664525 + 1013904223) % 2**32
        numbers[at] = ((state >> 24) % 255 - 127) / 256.0
    return torch.from_numpy(numbers.reshape(shape))


weights = {
    "embeddings.tok_embeddings.weight": draw(WORDS, WIDTH),
    "embeddings.norm.weight": 1 + draw(WIDTH),
}
for layer in range(LAYERS):
    if layer:
        weights[f"layers.{layer}.attn_norm.weight"] = 1 + draw(WIDTH)
    weights[f"layers.{layer}.attn.Wqkv.weight"] = draw(3 * WIDTH, WIDTH)
    weights[f"layers.{layer}.attn.Wo.weight"] = draw(WIDTH, WIDTH)
    weights[f"layers.{layer}.mlp_norm.weight"] = 1 + draw(WIDTH)
    weights[f"layers.{layer}.mlp.Wi.weight"] = draw(2 * INNER, WIDTH)
    weights[f"layers.{layer}.mlp.Wo.weight"] = draw(WIDTH, INNER)
weights["final_norm.weight"] = 1 + draw(WIDTH)
model = ModernBertModel(
    ModernBertConfig(
        vocab_size=WORDS, hidden_size=WIDTH, intermediate_size=INNER, num_hidden_layers=LAYERS,
        num_attention_heads=2, local_attention=8, global_attn_every_n_layers=3, norm_eps=1e-5,
        global_rope_theta=160000.0, local_rope_theta=160000.0, pad_token_id=0, bos_token_id=2,
        eos_token_id=1, cls_token_id=2, sep_token_id=1, attn_implementation="eager",
        reference_compile=False,
    )
).eval()
model.load_state_dict(weights)
for words in ([2, *[(at * 7) % 35 + 5 for at in range(22)], 1], [2, 9, 1]):
    with torch.no_grad():
        text = model(input_ids=torch.tensor([words]), attention_mask=torch.ones(1, len(words)))
    vector = text.last_hidden_state[0].mean(0)
    print(words, [round(float(n), 6) for n in (vector / vector.norm())[:16]])
