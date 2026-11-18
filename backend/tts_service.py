import asyncio
import os

import edge_tts


class TTSService:
    def __init__(self, output_dir: str):
        self.output_dir = output_dir

        # Mapping our internal language names to Edge-TTS ShortNames
        self.voice_map = {
            'en': 'en-US-GuyNeural',
            'ru': 'ru-RU-DmitryNeural',
            'de': 'de-DE-KillianNeural',
            'es': 'es-ES-AlvaroNeural',
            'pl': 'pl-PL-MarekNeural',
            'english': 'en-US-GuyNeural',
            'russian': 'ru-RU-DmitryNeural',
            'german': 'de-DE-KillianNeural',
            'spanish': 'es-ES-AlvaroNeural',
            'polish': 'pl-PL-MarekNeural'
        }

        # Two clicks on the same word used to start two Edge-TTS streams writing
        # to the same path. One lock per file serialises them; the second caller
        # then finds the finished file and returns immediately.
        self._locks = {}
        self._locks_guard = asyncio.Lock()

        # Ensure output dir exists
        os.makedirs(output_dir, exist_ok=True)

    def map_language_code(self, lang: str) -> str:
        lang_map = {
            'english': 'en',
            'german': 'de',
            'spanish': 'es',
            'polish': 'pl',
            'russian': 'ru',
            'en': 'en',
            'de': 'de',
            'es': 'es',
            'pl': 'pl',
            'ru': 'ru'
        }
        return lang_map.get(lang.lower(), 'en')

    def _get_voice(self, lang: str) -> str:
        return self.voice_map.get(lang.lower(), 'en-US-GuyNeural')

    def generate_audio(self, text: str, lang: str, filename: str, voice_override: str = None) -> str:
        """
        Synchronous wrapper, kept for callers outside the async request path.

        Prefer generate_audio_async(): this one has to spin up and tear down a
        private event loop for every call.
        """
        return asyncio.run(self._generate_audio_async(text, lang, filename, voice_override))

    async def generate_audio_async(self, text: str, lang: str, filename: str, voice_override: str = None) -> str:
        """Run on the server's existing event loop — no loop churn per request."""
        lang_code = self.map_language_code(lang)
        lang_dir = os.path.join(self.output_dir, lang_code)
        filepath = os.path.join(lang_dir, filename)

        # Cheap path first: an already-generated clip needs no lock at all.
        if os.path.exists(filepath):
            return filename

        async with self._locks_guard:
            entry = self._locks.get(filepath)
            if entry is None:
                entry = [asyncio.Lock(), 0]
                self._locks[filepath] = entry
            entry[1] += 1
        lock = entry[0]

        try:
            async with lock:
                return await self._generate_audio_async(text, lang, filename, voice_override)
        finally:
            async with self._locks_guard:
                entry[1] -= 1
                # Drop the entry only once nobody else is queued behind it,
                # otherwise the dict grows by one entry per generated clip.
                if entry[1] <= 0 and self._locks.get(filepath) is entry:
                    self._locks.pop(filepath, None)

    async def _generate_audio_async(self, text: str, lang: str, filename: str, voice_override: str = None) -> str:
        lang_code = self.map_language_code(lang)
        voice = voice_override if voice_override else self._get_voice(lang)

        # Subdirectory for language
        lang_dir = os.path.join(self.output_dir, lang_code)
        os.makedirs(lang_dir, exist_ok=True)

        filepath = os.path.join(lang_dir, filename)

        # If file already exists, just return it
        if os.path.exists(filepath):
            return filename

        print(f"Generating Edge-TTS audio: '{text[:30]}...' using {voice}")

        # Write to a temporary file and rename, so an interrupted download never
        # leaves a truncated clip that later requests would happily serve.
        tmp_path = filepath + ".part"
        try:
            communicate = edge_tts.Communicate(text, voice)
            await communicate.save(tmp_path)
            os.replace(tmp_path, filepath)
            return filename
        except Exception as e:
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except OSError:
                pass
            print(f"Error generating Edge-TTS audio: {e}")
            raise e
