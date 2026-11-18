# VocabCurve

<div align="center">
  <img src="https://i.imgur.com/mwOjvVY.png" alt="Screenshot 1" width="800"/>
  <img src="https://i.imgur.com/18xXJYV.png" alt="Screenshot 2" width="800"/>
  <img src="https://i.imgur.com/131f90u.png" alt="Screenshot 3" width="800"/>
  <img src="https://i.imgur.com/pXcqDoW.png" alt="Screenshot 4" width="800"/>
  <img src="https://i.imgur.com/IoaKcYr.png" alt="Screenshot 5" width="800"/>
  <img src="https://i.imgur.com/G26RtaE.png" alt="Screenshot 6" width="800"/>
  <img src="https://i.imgur.com/nTOpJro.png" alt="Screenshot 7" width="800"/>
  <img src="https://i.imgur.com/9Bc4VXF.png" alt="Screenshot 8" width="800"/>
</div>

VocabCurve is an advanced tool for interactive text reading, vocabulary analysis, and language learning. It acts as your personal reading assistant that tracks your known vocabulary, provides instant translations, generates audio pronunciations, and finds contextual images. NLP runs locally; translation, images and speech use fast free-tier cloud services (Groq, Bing Image Search, Edge TTS).

## 🌟 Key Features

* **Advanced NLP & Lemmatization:** Uses `spaCy` to accurately lemmatize words (grouping variations like *went* and *go*) and analyze sentence structure.
* **Translation (Groq API):** Uses a hosted LLM on [Groq](https://groq.com) (`openai/gpt-oss-120b` by default) for high-quality, sub-second translations of sentences and single words. Word lookups get dictionary-style lemma translations rather than literal word-for-word output. Results are cached in memory to avoid repeat calls.
* **Interactive Reader:** Click any word while reading to see its lemma, frequency, and translation. Add it to your learning list or mark it as known.
* **Text-to-Speech (Edge-TTS):** Instantly generate high-quality voice pronunciation for words or full sentences.
* **Image Association:** Automatically search and download images via Bing Image Search to associate visual memory with new vocabulary.
* **Vocabulary Tracking:** Keep track of Known, Ignored, and Tracked (learning) words. Your vocabulary grows visually as you read.
* **Text Analysis & Difficulty Estimation:** Analyze texts before reading to see how many new words they contain, readability scores (CEFR estimation), and vocabulary distribution.

## 🛠 Tech Stack

* **Backend:** Python + FastAPI
  * `spaCy` for NLP pipelines
  * Groq API for translation (no local model, no GPU needed)
  * `edge-tts` for voice synthesis
* **Frontend:** React + Vite + Tailwind CSS v4 + TypeScript

## 🚀 Getting Started

### Prerequisites
* **Node.js** (for the frontend)
* **Python 3.10+** (for the backend)

### 1. Start the Backend
The backend runs all the heavy NLP and translation models.

```bash
cd backend
python -m venv .venv
# On Windows
.venv\Scripts\activate
# On macOS/Linux
source .venv/bin/activate

pip install -r requirements.txt
# Run the FastAPI server
uvicorn main:app --reload --port 8000
```
Translation needs a free Groq API key:

```bash
# from the repo root
cp backend/.env.example backend/.env
# then edit backend/.env and set GROQ_API_KEY=gsk_...
```

Get a key at [console.groq.com/keys](https://console.groq.com/keys). `backend/.env` is gitignored, so your key stays out of version control.

You can also paste the key into **Settings → Groq API Key** in the web app once the backend is
running — it writes `backend/.env` for you and applies immediately, no restart needed. The
browser extension has the same field under *VocabCurve Integration* in its settings page.

*Note: the first time you analyze a text, spaCy downloads the language-specific model it needs.*

### 2. Start the Frontend
In a new terminal window:

```bash
cd web
npm install
npm run dev
```

Open your browser at `http://localhost:5173`.

## 📂 Project Structure

* `/backend` - The Python FastAPI server handling NLP, TTS, image search, and translation.
* `/web` - The React application, interactive reader, and dashboard.
* `/src` & `/scripts` - CLI tools and scripts for preprocessing and analysis.
* `/userimages` - Locally saved images fetched from Bing.
* `user-data.json` - Your local database of tracked, known, and ignored words.

## 🙏 Acknowledgements
This project is an advanced fork and expansion of the original [vocab-curve](https://github.com/acheronex/vocab-curve) created by acheronex.

## 📜 License
MIT

---
## Support
If you find this project helpful, consider supporting its development:

[![Buy Me A Coffee](https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png)](https://buymeacoffee.com/vadson)
