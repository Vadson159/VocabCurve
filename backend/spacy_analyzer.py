import threading
import spacy

# spaCy refuses very long docs, and a single huge doc also means a huge peak in
# RAM. Texts are processed in paragraph-aligned chunks below this size.
MAX_CHUNK_CHARS = 200_000


class SpacyAnalyzer:
    def __init__(self):
        self.models = {}
        self._lock = threading.Lock()

        # Only _sm models — lightweight, for POS/morphology only
        self.lang_map = {
            "en": "en_core_web_sm",
            "es": "es_core_news_sm",
            "de": "de_core_news_sm",
            "ru": "ru_core_news_sm",
            "pl": "pl_core_news_sm",
        }

    def _get_model(self, lang_code: str):
        if lang_code not in self.lang_map:
            raise ValueError(f"Language {lang_code} is not supported.")

        model = self.models.get(lang_code)
        if model is not None:
            return model

        with self._lock:
            model = self.models.get(lang_code)
            if model is not None:
                return model

            sm_name = self.lang_map[lang_code]
            try:
                print(f"Loading spaCy model: {sm_name}...")
                model = spacy.load(sm_name, disable=["parser"])
                print(f"  [OK] Loaded {sm_name}")
            except OSError:
                print(f"  Downloading {sm_name}...")
                spacy.cli.download(sm_name)
                model = spacy.load(sm_name, disable=["parser"])

            self.models[lang_code] = model
            return model

    def lookup_words(self, words: list, lang: str) -> dict:
        nlp = self._get_model(lang)
        results = {}

        unique_words = list(dict.fromkeys(w.lower() for w in words if w))
        if not unique_words:
            return results

        disabled = ["ner"] if nlp.has_pipe("ner") else []

        with nlp.select_pipes(disable=disabled):
            for word, doc in zip(unique_words, nlp.pipe(unique_words, batch_size=256)):
                if len(doc) > 0:
                    token = doc[0]
                    morph_dict = token.morph.to_dict()
                    results[word] = {
                        "pos": token.pos_,
                        "gender": morph_dict.get("Gender", ""),
                        "number": morph_dict.get("Number", ""),
                    }
        return results

    def find_synonyms(self, word: str, lang: str, top_n: int = 5, translate_to: str = None) -> list:
        """
        [DEPRECATED] Synonyms are handled by Yandex Dictionary API on the frontend.
        """
        return []

    @staticmethod
    def _chunk_text(text: str):
        """Split on paragraph boundaries so no chunk exceeds MAX_CHUNK_CHARS."""
        if len(text) <= MAX_CHUNK_CHARS:
            return [text]

        chunks = []
        current = []
        size = 0
        for para in text.split("\n\n"):
            para_len = len(para) + 2
            if size and size + para_len > MAX_CHUNK_CHARS:
                chunks.append("\n\n".join(current))
                current = []
                size = 0
            current.append(para)
            size += para_len
        if current:
            chunks.append("\n\n".join(current))
        return chunks

    def analyze(self, text: str, lang: str) -> dict:
        nlp = self._get_model(lang)

        excluded_entity_types = {"PERSON", "LOC", "ORG"}
        lemma_freqs = {}

        chunks = self._chunk_text(text)
        for doc in nlp.pipe(chunks, batch_size=1):
            excluded_tokens = set()
            for ent in doc.ents:
                if ent.label_ in excluded_entity_types:
                    for token in ent:
                        excluded_tokens.add(token.i)

            for token in doc:
                if token.is_punct or token.is_space or token.i in excluded_tokens:
                    continue

                if not token.is_alpha:
                    continue

                lemma = token.lemma_.lower()
                entry = lemma_freqs.get(lemma)

                if entry is None:
                    morph_dict = token.morph.to_dict()
                    morphology = {
                        k: v
                        for k, v in (
                            ("Gender", morph_dict.get("Gender", "")),
                            ("Tense", morph_dict.get("Tense", "")),
                            ("Person", morph_dict.get("Person", "")),
                            ("Number", morph_dict.get("Number", "")),
                        )
                        if v
                    }

                    entry = {
                        "lemma": lemma,
                        "pos": token.pos_,
                        "morphology": morphology,
                        "frequency": 0,
                        "forms": set(),
                    }
                    lemma_freqs[lemma] = entry

                entry["frequency"] += 1
                entry["forms"].add(token.text)

        for data in lemma_freqs.values():
            data["forms"] = list(data["forms"])

        return {
            "total_extracted": len(lemma_freqs),
            "lemmas": list(lemma_freqs.values()),
        }
