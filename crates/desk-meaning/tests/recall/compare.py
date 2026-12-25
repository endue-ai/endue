#!/usr/bin/env python3
"""How well a search model finds a person's memory from lines that say it in other words (ADR 0994).

    pip install onnxruntime "tokenizers<1" numpy
    python3 compare.py <folder of models> [name ...]

A model is a folder with `model.onnx`, `tokenizer.json` and `how.json`:
{"pool": "mean" | "cls", "query": "<prefix>", "passage": "<prefix>"}. The sets are the *.tsv files
beside this script. Printed for each model and language: in how many lines one of the facts that bear
on it is among the eight a turn carries, by words and concepts as before the model, by meaning, and by
ways to use both; how far apart the scores of right and wrong facts are; the lines missed; and the
same for earlier turns among the first three.
"""

import json
import re
import sqlite3
import sys
import time
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
FACTS, TURNS = 8, 3
# The words of a text the desk reads (src/model.rs).
MOST = 128


def read(path):
    memory = {"facts": {}, "turns": {}, "line": [], "ask": [], "none": []}
    for row in path.read_text(encoding="utf-8").splitlines():
        if not row or row.startswith("#"):
            continue
        kind, *rest = row.split("\t")
        if kind == "fact":
            memory["facts"][rest[0]] = rest[1]
        elif kind == "turn":
            memory["turns"][rest[0]] = (rest[1], rest[2])
        else:
            memory[kind].append((rest[0], rest[1].split() if len(rest) > 1 else []))
    return memory


def concepts():
    """The concept table of crates/desk-memory/src/concepts.rs, read from its source."""
    source = (HERE / "../../../desk-memory/src/concepts.rs").read_text(encoding="utf-8")
    table = source.split("const CONCEPTS", 1)[1].split("\n];", 1)[0].split("= &[", 1)[1]
    return [re.findall(r'"([^"]*)"', group) for group in re.findall(r"&\[(.*?)\]", table, re.S)]


CONCEPTS = concepts()
latin = lambda word: re.search("[A-Za-z]", word) is not None
split = lambda text: [w for w in re.split(r"[\W_]+", text) if w]


class Words:
    """desk-memory's search of words, then of concepts, over the same FTS5 table."""

    def __init__(self, texts):
        self.db = sqlite3.connect(":memory:")
        self.db.execute(
            "CREATE VIRTUAL TABLE e USING fts5(id UNINDEXED, text, "
            "tokenize = 'unicode61 remove_diacritics 2')"
        )
        self.db.executemany("INSERT INTO e VALUES (?, ?)", texts.items())

    def match(self, expression, limit):
        if not expression:
            return []
        query = "SELECT id FROM e WHERE e MATCH ? ORDER BY bm25(e) LIMIT ?"
        return [row[0] for row in self.db.execute(query, (expression, limit))]

    def find(self, line, limit):
        words = sorted({w.lower() for w in split(line)})
        if any(len(w) > 1 for w in words):
            words = [w for w in words if len(w) > 1]
        hits = self.match(" OR ".join(f'"{w}"*' for w in words), limit)
        folded, joined = line.lower(), "".join(line.lower().split())
        said = split(folded)

        def named(word):
            if latin(word):
                want = split(word)
                return any(said[i : i + len(want)] == want for i in range(len(said)))
            return word in folded or "".join(word.split()) in joined

        terms = set()
        for group in CONCEPTS:
            if any(named(w) for w in group):
                for w in group:
                    if latin(w):
                        terms.add(f'"{" ".join(split(w))}"')
                    else:
                        terms.add(f'"{w}"*')
                        terms.add(f'"{"".join(w.split())}"*')
        for hit in self.match(" OR ".join(sorted(terms)), limit + len(hits)):
            if hit not in hits and len(hits) < limit:
                hits.append(hit)
        return hits


class Model:
    def __init__(self, folder):
        import onnxruntime
        from tokenizers import Tokenizer

        self.how = json.loads((folder / "how.json").read_text())
        self.tokenizer = Tokenizer.from_file(str(folder / "tokenizer.json"))
        self.tokenizer.no_padding()
        self.tokenizer.enable_truncation(MOST)
        options = onnxruntime.SessionOptions()
        options.intra_op_num_threads = 1
        self.run = onnxruntime.InferenceSession(str(folder / "model.onnx"), options)
        self.inputs = {i.name for i in self.run.get_inputs()}
        self.took = []

    def vectors(self, texts, kind):
        out = []
        for text in texts:
            ids = self.tokenizer.encode(self.how.get(kind, "") + text).ids
            feed = {
                "input_ids": np.array([ids], dtype=np.int64),
                "attention_mask": np.ones((1, len(ids)), dtype=np.int64),
                "token_type_ids": np.zeros((1, len(ids)), dtype=np.int64),
            }
            at = time.perf_counter()
            hidden = self.run.run(None, {k: v for k, v in feed.items() if k in self.inputs})[0]
            self.took.append((time.perf_counter() - at) * 1000)
            if hidden.ndim == 3:
                hidden = hidden[:, 0] if self.how["pool"] == "cls" else hidden.mean(axis=1)
            out.append(hidden[0] / np.linalg.norm(hidden[0]))
        return np.array(out)


def fuse(words, meaning, k):
    """Reciprocal rank fusion: high in either list is high."""
    score = {}
    for ranking in (words, meaning):
        for rank, key in enumerate(ranking):
            score[key] = score.get(key, 0) + 1 / (k + rank)
    return sorted(score, key=score.get, reverse=True)


def after(words, meaning):
    return words + [key for key in meaning if key not in words]


def share(found, wanted, limit):
    return [any(w in f[:limit] for w in ws) for f, ws in zip(found, wanted)]


def cover(found, wanted, limit):
    return np.mean([np.mean([w in f[:limit] for w in ws]) for f, ws in zip(found, wanted)])


def found_in(found, wanted, limit):
    return 100 * np.mean(share(found, wanted, limit))


def facts(memory, model, sums):
    keys, texts = zip(*memory["facts"].items())
    index = Words(memory["facts"])
    lines, wanted = zip(*memory["line"])
    words = [index.find(line, FACTS) for line in lines]
    if not model:
        print(f"    words {found_in(words, wanted, FACTS):.1f}% (cover {cover(words, wanted, FACTS):.2f})")
        return
    kept = model.vectors(texts, "passage")
    scores = model.vectors(lines, "query") @ kept.T
    none = model.vectors([line for line, _ in memory["none"]], "query") @ kept.T
    ranked = [[keys[i] for i in np.argsort(-row)] for row in scores]
    ways = {
        "words": words,
        "meaning": ranked,
        "words then meaning": [after(w, m) for w, m in zip(words, ranked)],
        "2 words then meaning": [after(w[:2], m) for w, m in zip(words, ranked)],
        "fused k=60": [fuse(w, m, 60) for w, m in zip(words, ranked)],
        "fused k=5": [fuse(w, m, 5) for w, m in zip(words, ranked)],
    }
    for name, found in ways.items():
        near = [found_in(found, wanted, n) for n in (FACTS, 3, 1)]
        print(
            f"    {name:<21} {near[0]:5.1f}% (cover {cover(found, wanted, FACTS):.2f}), "
            f"in the first 3 {near[1]:.0f}%, first {near[2]:.0f}%"
        )
    right = [max(row[keys.index(w)] for w in ws) for row, ws in zip(scores, wanted)]
    at = lambda values: " ".join(f"{np.percentile(values, q):.2f}" for q in (5, 25, 50, 75, 95))
    print(f"    scores at 5 25 50 75 95%: a right fact {at(right)}, best on a line with none {at(none.max(axis=1))}")
    sums.append((words, ranked, scores, wanted, none))
    missed = [
        f"{line} [{' '.join(ws)}]"
        for line, ws, found in zip(lines, wanted, ways["2 words then meaning"])
        if not any(w in found[:FACTS] for w in ws)
    ]
    print("    missed: " + " | ".join(missed))


def floors(sums):
    """What a least score would keep: right facts found, and facts carried by a line with none."""
    for floor in np.arange(0.1, 0.9, 0.05):
        hits, idle = [], []
        for words, ranked, scores, wanted, none in sums:
            for w, m, row, ws in zip(words, ranked, scores, wanted):
                close = m[: min(FACTS, int((row >= floor).sum()))]
                hits.append(any(k in after(w[:2], close)[:FACTS] for k in ws))
            idle += [min(FACTS, int((row >= floor).sum())) for row in none]
        print(f"  least score {floor:.2f}: {100 * np.mean(hits):.1f}% found, {np.mean(idle):.1f} facts on a line with none")


def turns(memory, model):
    if not memory["turns"]:
        return
    keys = list(memory["turns"])
    lines, wanted = zip(*memory["ask"])
    whole = {k: f"{a}\n{b}" for k, (a, b) in memory["turns"].items()}
    index = Words(whole)
    words = [index.find(line, TURNS) for line in lines]
    print(f"    earlier turns, in the first {TURNS}: words {found_in(words, wanted, TURNS):.1f}%")
    if not model:
        return
    asked = model.vectors(lines, "query")
    none = model.vectors([line for line, _ in memory["none"]], "query")
    texts = {
        "their asking": [a for a, _ in memory["turns"].values()],
        "asking and answer": list(whole.values()),
    }
    for name, kept in texts.items():
        kept = model.vectors(kept, "passage")
        scores = asked @ kept.T
        ranked = [[keys[i] for i in np.argsort(-row)] for row in scores]
        right = [row[keys.index(ws[0])] for row, ws in zip(scores, wanted)]
        at = lambda v: " ".join(f"{np.percentile(v, q):.2f}" for q in (5, 50, 95))
        print(
            f"    {name:<21} {found_in(ranked, wanted, TURNS):5.1f}%, first {found_in(ranked, wanted, 1):.0f}%; "
            f"right {at(right)}, best on a line with none {at((none @ kept.T).max(axis=1))}"
        )


def main():
    folder, *names = sys.argv[1:] or [None]
    sets = {path.stem: read(path) for path in sorted(HERE.glob("*.tsv"))}
    found = [None] if folder is None else sorted(p for p in Path(folder).iterdir() if (p / "how.json").exists())
    for path in found:
        if names and path.name not in names:
            continue
        at = time.perf_counter()
        model = path and Model(path)
        print(f"== {path.name if path else 'no model'} (loaded in {time.perf_counter() - at:.2f} s)")
        sums = []
        for language, memory in sets.items():
            print(f"  {language}: {len(memory['facts'])} facts, {len(memory['line'])} lines")
            facts(memory, model, sums)
            turns(memory, model)
        if model:
            floors(sums)
            took = np.percentile(model.took, (50, 95))
            print(f"  ms per text on one core: median {took[0]:.1f}, p95 {took[1]:.1f}")


if __name__ == "__main__":
    main()
