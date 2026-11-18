#!/usr/bin/env python3
"""
Batch lemmatizer using simplemma.
Input: one word per line.
Output: "stem\tdisplay" per line (tab-separated).
"""
import sys
import simplemma


def main():
    lang = sys.argv[1] if len(sys.argv) > 1 else "de"
    # Bind the underlying lemmatizer method directly to avoid per-word wrapper dispatch
    if hasattr(simplemma, "_legacy_lemmatizer_for"):
        lemmatize_fn = simplemma._legacy_lemmatizer_for(True, False).lemmatize
        call_lemmatize = lambda w: lemmatize_fn(w, lang)
    else:
        call_lemmatize = lambda w: simplemma.lemmatize(w, lang=lang, greedy=True)

    data = sys.stdin.read()
    if not data:
        return

    lines = data.splitlines()
    out = []
    append = out.append

    for raw in lines:
        word = raw.strip()
        if not word:
            append("\t")
            continue

        lemma = call_lemmatize(word)
        append(f"{lemma.lower()}\t{lemma}")

    sys.stdout.write("\n".join(out) + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    main()
