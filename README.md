# Audio PII Detection App

![alt text](image.png)

This is a React + TypeScript + Vite application that allows users to:
- Upload a WAV audio file or record audio using their microphone
- Transcribe the audio using Azure AI Speech
- Analyze the transcription for PII (Personally Identifiable Information) using Azure AI Language Services
- View detected PII entities in a table and toggle redaction for each entity, which updates the displayed transcription

## Features
- **Audio Upload:** Upload a PCM WAV file (mono, 16-bit, 16kHz) for transcription and PII analysis
- **Microphone Recording:** Record audio directly in the browser and analyze it
- **PII Table:** View detected PII entities, their categories, and confidence scores
- **Per-Entity Redaction:** Toggle redaction for each PII entity to mask it in the transcription
- **Modern UI:** Clean, accessible, and responsive interface

## Prerequisites
- Node.js (v18 or later recommended)
- An Azure account with:
  - Azure AI Speech resource (key and region)
  - Azure AI Language resource (key and endpoint)

## Setup
1. Clone this repository:
   ```sh
   git clone <your-repo-url>
   cd ffx-speech-app
   ```
2. Install dependencies:
   ```sh
   npm install
   ```
3. Configure your Azure keys and endpoints in a `.env` file in the project root:
   ```env
   VITE_SPEECH_KEY=your-speech-key
   VITE_SPEECH_REGION=your-speech-region
   VITE_LANGUAGE_KEY=your-language-key
   VITE_LANGUAGE_ENDPOINT=your-language-endpoint
   ```
   - **Never commit your .env file to source control.**

## Running the App
To start the development server:
```sh
npm run dev
```
Then open the URL shown in the terminal (usually http://localhost:5173) in your browser.

## Building for Production
To build the app for production:
```sh
npm run build
```
The output will be in the `dist/` directory.

## Notes
- Only uncompressed PCM WAV files (mono, 16-bit, 16kHz) are supported for upload and analysis.
- Microphone recordings are automatically converted to the correct format.
- All PII detection and transcription is performed using Azure Cognitive Services.

---

© 2025 Audio PII Detection App
