import { useState } from 'react'
import './App.css'
import * as SpeechSDK from 'microsoft-cognitiveservices-speech-sdk'
import axios from 'axios'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'

// Types for PII results
interface PiiEntity {
  text: string
  category: string
  confidenceScore: number
}

interface Assessment {
  text: string
  sentiment: string
  confidenceScores: { positive: number; negative: number }
}
interface Opinion {
  target: string
  sentiment: string
  confidenceScores: { positive: number; negative: number }
  assessments: Assessment[]
}
interface SentimentSentence {
  text: string
  sentiment: string
  confidenceScores: { positive: number; neutral: number; negative: number }
}

function App() {
  const [file, setFile] = useState<File | null>(null)
  const [transcription, setTranscription] = useState('')
  const [piiEntities, setPiiEntities] = useState<PiiEntity[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recording, setRecording] = useState(false)
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null)
  const [redacted, setRedacted] = useState<{ [index: number]: boolean }>({})
  const [identifiedLanguage, setIdentifiedLanguage] = useState<string | null>(null)
  const [sentiment, setSentiment] = useState<null | {
    sentiment: string
    confidenceScores: { positive: number; neutral: number; negative: number }
    sentences?: SentimentSentence[]
    opinions?: Opinion[]
  }>(null)
  const [speechRequest, setSpeechRequest] = useState<string | null>(null)
  const [speechResponse, setSpeechResponse] = useState<null | { text: string; language: string | null }>(null)
  const [piiRequest, setPiiRequest] = useState<string | null>(null)
  const [piiResponseJson, setPiiResponseJson] = useState<unknown>(null)
  const [sentimentRequest, setSentimentRequest] = useState<string | null>(null)
  const [sentimentResponseJson, setSentimentResponseJson] = useState<unknown>(null)

  // TODO: Move these to environment variables or backend for production
  const SPEECH_KEY = import.meta.env.VITE_SPEECH_KEY
  const SPEECH_REGION = import.meta.env.VITE_SPEECH_REGION
  const LANGUAGE_KEY = import.meta.env.VITE_LANGUAGE_KEY
  const LANGUAGE_ENDPOINT = import.meta.env.VITE_LANGUAGE_ENDPOINT // e.g. https://<your-resource>.cognitiveservices.azure.com

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0])
      setTranscription('')
      setPiiEntities([])
      setError(null)
    }
  }

  const handleUpload = async (inputFile?: File | null) => {
    const uploadFile = inputFile ?? file
    if (!uploadFile) {
      console.warn('No file selected for upload.')
      return
    }
    setLoading(true)
    setError(null)
    setTranscription('')
    setPiiEntities([])
    console.log('Starting upload and analysis for file:', uploadFile.name)

    // File format check: Only allow PCM WAV files
    if (uploadFile.type !== 'audio/wav' && uploadFile.type !== 'audio/wave') {
      setLoading(false)
      setError('Only uncompressed PCM .wav files are supported for speech recognition.')
      console.error('Unsupported file type:', uploadFile.type)
      return
    }
    // Optional: Check file extension as a fallback
    if (!uploadFile.name.toLowerCase().endsWith('.wav')) {
      setLoading(false)
      setError('Only .wav files are supported for speech recognition.')
      console.error('Unsupported file extension:', uploadFile.name)
      return
    }

    try {
      // 1. Transcribe audio using Azure Speech SDK with language auto-detection
      setSpeechRequest(`POST https://${SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1\nContent-Type: audio/wav\nOcp-Apim-Subscription-Key: [REDACTED]\nAccept: application/json\nBody: [binary audio data]`)
      // Azure Speech SDK does not expose the raw HTTP response, so we log the result object
      console.log('Initializing Azure Speech SDK for transcription...')
      const audioConfig = SpeechSDK.AudioConfig.fromWavFileInput(uploadFile)
      const autoDetectConfig = SpeechSDK.AutoDetectSourceLanguageConfig.fromLanguages([
        "en-US", // English
        "es-ES"  // Spanish
      ]) // Add/adjust languages as needed
      const speechConfig = SpeechSDK.SpeechConfig.fromSubscription(SPEECH_KEY, SPEECH_REGION)
      // Do not set speechRecognitionLanguage for auto-detect
      const recognizer = SpeechSDK.SpeechRecognizer.FromConfig(speechConfig, autoDetectConfig, audioConfig)
      console.log('Beginning speech recognition with auto language detection...')
      // Add a timeout for speech recognition (e.g., 15 seconds)
      const recognitionPromise = new Promise<{ text: string, language: string | null }>((resolve, reject) => {
        recognizer.recognizeOnceAsync(result => {
          if (result.reason === SpeechSDK.ResultReason.RecognizedSpeech) {
            console.log('Speech recognized:', result.text)
            // Get the detected language from result.properties
            const language = result.language;
            resolve({ text: result.text, language })
          } else {
            console.error('Speech recognition failed:', result.errorDetails)
            reject(result.errorDetails || 'Speech not recognized')
          }
        })
      })
      const timeoutPromise = new Promise<{ text: string, language: string | null }>((_, reject) =>
        setTimeout(() => reject('Speech recognition timed out. Please try a shorter or different .wav file.'), 30000)
      )
      const { text, language } = await Promise.race([recognitionPromise, timeoutPromise])
      setTranscription(text)
      setIdentifiedLanguage(language)
      setSpeechResponse({ text, language })
      console.log('Transcription complete:', text)
      if (language) {
        console.log('Recognized language:', language)
      }

      // 2. Send transcription to Azure Language PII API
      setPiiRequest(
        `POST ${LANGUAGE_ENDPOINT}/language/:analyze-text?api-version=2023-04-01\nContent-Type: application/json\nOcp-Apim-Subscription-Key: [REDACTED]\n\n${JSON.stringify({
          kind: 'PiiEntityRecognition',
          parameters: { modelVersion: 'latest' },
          analysisInput: { documents: [{ id: '1', language: 'en', text }] }
        }, null, 2)}`
      )
      console.log('Sending transcription to Azure Language PII API...')
      const piiResponse = await axios.post(
        `${LANGUAGE_ENDPOINT}/language/:analyze-text?api-version=2023-04-01`,
        {
          kind: 'PiiEntityRecognition',
          parameters: { modelVersion: 'latest' },
          analysisInput: { documents: [{ id: '1', language: 'en', text }] }
        },
        {
          headers: {
            'Ocp-Apim-Subscription-Key': LANGUAGE_KEY,
            'Content-Type': 'application/json'
          }
        }
      )
      console.log('PII API response:', piiResponse.data)
      const entities =
        piiResponse.data?.results?.documents?.[0]?.entities?.map((e: PiiEntity) => ({
          text: e.text,
          category: e.category,
          confidenceScore: e.confidenceScore
        })) || []
      setPiiEntities(entities)
      setPiiResponseJson(piiResponse.data)
      if (entities.length > 0) {
        console.log('PII entities detected:', entities)
      } else {
        console.log('No PII entities detected.')
      }

      // 3. Sentiment analysis and opinion mining
      setSentimentRequest(
        `POST ${LANGUAGE_ENDPOINT}/language/:analyze-text?api-version=2023-04-01\nContent-Type: application/json\nOcp-Apim-Subscription-Key: [REDACTED]\n\n${JSON.stringify({
          kind: 'SentimentAnalysis',
          parameters: { modelVersion: 'latest', opinionMining: true },
          analysisInput: { documents: [{ id: '1', language: 'en', text }] }
        }, null, 2)}`
      )
      console.log('Sending transcription to Azure Language Sentiment API...')
      const sentimentResponse = await axios.post(
        `${LANGUAGE_ENDPOINT}/language/:analyze-text?api-version=2023-04-01`,
        {
          kind: 'SentimentAnalysis',
          parameters: { modelVersion: 'latest', opinionMining: true },
          analysisInput: { documents: [{ id: '1', language: 'en', text }] }
        },
        {
          headers: {
            'Ocp-Apim-Subscription-Key': LANGUAGE_KEY,
            'Content-Type': 'application/json'
          }
        }
      )
      console.log('Sentiment API response:', sentimentResponse.data)
      const doc = sentimentResponse.data?.results?.documents?.[0]
      setSentiment(doc ? {
        sentiment: doc.sentiment,
        confidenceScores: doc.confidenceScores,
        sentences: Array.isArray(doc.sentences)
          ? doc.sentences.map((s: { text: string; sentiment: string; confidenceScores: { positive: number; neutral: number; negative: number } }) => ({
              text: s.text,
              sentiment: s.sentiment,
              confidenceScores: s.confidenceScores
            })) : [],
        opinions: Array.isArray(doc.minedOpinions)
          ? doc.minedOpinions.map((op: {
              target: { text: string; sentiment: string; confidenceScores: { positive: number; negative: number } }
              assessments: Array<{ text: string; sentiment: string; confidenceScores: { positive: number; negative: number } }>
            }) => ({
              target: op.target.text,
              sentiment: op.target.sentiment,
              confidenceScores: op.target.confidenceScores,
              assessments: op.assessments?.map((a) => ({
                text: a.text,
                sentiment: a.sentiment,
                confidenceScores: a.confidenceScores
              })) ?? []
            })
          ) : []
      } : null)
      setSentimentResponseJson(sentimentResponse.data)

    } catch (err) {
      console.error('Error during upload or analysis:', err)
      setError((err as Error).message || 'An error occurred')
    } finally {
      setLoading(false)
      console.log('Upload and analysis process finished.')
    }
  }

  // Recording handlers
  const handleStartRecording = async () => {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const chunks: Blob[] = []
      const recorder = new MediaRecorder(stream)
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunks.push(e.data)
        }
      }
      recorder.onstop = async () => {
        // Stop all tracks to release the microphone
        stream.getTracks().forEach(track => track.stop())
        // Convert to compliant WAV before upload
        const wavBlob = await convertToWav(new Blob(chunks), 16000)
        const file = new File([wavBlob], 'recording.wav', { type: 'audio/wav' })
        handleUpload(file)
      }
      setMediaRecorder(recorder)
      recorder.start()
      setRecording(true)
    } catch (err) {
      setError('Microphone access denied or not available. ' + (err instanceof Error ? err.message : ''))
    }
  }

  const handleStopRecording = () => {
    if (mediaRecorder && recording) {
      mediaRecorder.stop()
      setRecording(false)
    }
  }

  // Utility: Convert audio Blob to mono, 16-bit PCM WAV at 16kHz
  async function convertToWav(blob: Blob, targetSampleRate = 16000): Promise<Blob> {
    const arrayBuffer = await blob.arrayBuffer()
    // Use 'any' only for webkitAudioContext, keep AudioContext typed
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    const audioCtx = new AudioContextClass({ sampleRate: targetSampleRate })
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer)
    // Downmix to mono if needed
    const channelData = audioBuffer.numberOfChannels > 1
      ? audioBuffer.getChannelData(0)
      : audioBuffer.getChannelData(0)
    // Resample if needed
    let samples = channelData
    if (audioBuffer.sampleRate !== targetSampleRate) {
      const offlineCtx = new OfflineAudioContext(1, Math.ceil(channelData.length * targetSampleRate / audioBuffer.sampleRate), targetSampleRate)
      const buffer = offlineCtx.createBuffer(1, channelData.length, audioBuffer.sampleRate)
      buffer.copyToChannel(channelData, 0)
      const src = offlineCtx.createBufferSource()
      src.buffer = buffer
      src.connect(offlineCtx.destination)
      src.start()
      const rendered = await offlineCtx.startRendering()
      samples = rendered.getChannelData(0)
    }
    // Convert to 16-bit PCM
    const pcm = new DataView(new ArrayBuffer(samples.length * 2))
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]))
      pcm.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true)
    }
    // WAV header
    const wavBuffer = new ArrayBuffer(44 + pcm.byteLength)
    const view = new DataView(wavBuffer)
    // RIFF identifier 'RIFF'
    view.setUint32(0, 0x52494646, false)
    // file length minus RIFF and size
    view.setUint32(4, 36 + pcm.byteLength, true)
    // 'WAVE'
    view.setUint32(8, 0x57415645, false)
    // 'fmt '
    view.setUint32(12, 0x666d7420, false)
    // fmt chunk size
    view.setUint32(16, 16, true)
    // audio format (1 = PCM)
    view.setUint16(20, 1, true)
    // num channels
    view.setUint16(22, 1, true)
    // sample rate
    view.setUint32(24, targetSampleRate, true)
    // byte rate
    view.setUint32(28, targetSampleRate * 2, true)
    // block align
    view.setUint16(32, 2, true)
    // bits per sample
    view.setUint16(34, 16, true)
    // data chunk identifier 'data'
    view.setUint32(36, 0x64617461, false)
    // data chunk length
    view.setUint32(40, pcm.byteLength, true)
    // PCM samples
    new Uint8Array(wavBuffer, 44).set(new Uint8Array(pcm.buffer))
    return new Blob([wavBuffer], { type: 'audio/wav' })
  }

  // Utility: Safely stringify unknown for display in JSX
  function stringifyForDisplay(value: unknown): string {
    try {
      return JSON.stringify(value, null, 2)
    } catch {
      return String(value)
    }
  }

  // Helper to map language codes to user-friendly names
  const getLanguageDisplayName = (code: string | null) => {
    if (!code) return ''
    switch (code) {
      case 'en-US':
        return 'English'
      case 'es-ES':
        return 'Spanish'
      default:
        return code
    }
  }

  // Helper to get redacted transcription
  const getRedactedTranscription = () => {
    if (!transcription || piiEntities.length === 0) return transcription
    let redactedText = transcription
    piiEntities.forEach((entity, idx) => {
      if (redacted[idx]) {
        // Replace all occurrences of the entity text with asterisks (case-insensitive, whole word)
        const pattern = new RegExp(entity.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
        redactedText = redactedText.replace(pattern, '*'.repeat(entity.text.length))
      }
    })
    return redactedText
  }

  return (
    <div id="root">
      <h1>Audio PII Detection Demo</h1>
      <div className="audio-upload-section">
        <label htmlFor="audio-upload" className="visually-hidden">Upload audio file</label>
        <input
          id="audio-upload"
          type="file"
          accept="audio/wav,audio/mp3"
          onChange={handleFileChange}
          className="visually-hidden"
        />
        <button
          onClick={async () => {
            const input = document.getElementById('audio-upload') as HTMLInputElement | null
            if (input) {
              input.value = '' // Always reset so selecting the same file again triggers change
              input.onchange = async (e: Event) => {
                const target = e.target as HTMLInputElement
                if (target.files && target.files[0]) {
                  setFile(target.files[0])
                  setTranscription('')
                  setPiiEntities([])
                  setError(null)
                  await handleUpload(target.files[0])
                  setFile(null) // Clear file after upload to ensure next click always prompts
                }
                // Remove the onchange handler after use to avoid duplicate uploads
                input.onchange = null
              }
              input.click()
            }
          }}
          disabled={loading}
          className="audio-upload-btn"
        >
          {loading ? 'Processing...' : 'Upload & Analyze'}
        </button>
        {/* Hide file name display, as workflow is now one-click */}
        <button
          onClick={recording ? handleStopRecording : handleStartRecording}
          disabled={loading}
          className={`recording-btn${recording ? ' active' : ''}`}
        >
          {recording ? 'Stop' : 'Record'}
        </button>
      </div>
      {/* Remove audio playback element */}
      {error && <div className="audio-error">{error}</div>}
      {transcription && (
        <div className="transcription-section">
          <strong>Transcription{identifiedLanguage ? ` (${getLanguageDisplayName(identifiedLanguage)})` : ''}:</strong>
          <div className="transcription-box">{getRedactedTranscription()}</div>
          {speechRequest && (
            <div className="api-section">
              <strong>Azure Speech API Request:</strong>
              <SyntaxHighlighter language="json" style={vscDarkPlus} className="json-block" customStyle={{padding: '1em', borderRadius: '6px', fontSize: '1em'}}>
                {speechRequest}
              </SyntaxHighlighter>
            </div>
          )}
          {speechResponse && (
            <div className="api-section">
              <strong>Azure Speech API Response:</strong>
              <SyntaxHighlighter language="json" style={vscDarkPlus} className="json-block" customStyle={{padding: '1em', borderRadius: '6px', fontSize: '1em'}}>
                {JSON.stringify(speechResponse, null, 2)}
              </SyntaxHighlighter>
            </div>
          )}
        </div>
      )}
      {piiEntities.length > 0 && (
        <div className="pii-table-section">
          <strong>Detected PII Entities:</strong>
          <table className="pii-table">
            <thead>
              <tr>
                <th>Text</th>
                <th>Category</th>
                <th>Confidence</th>
                <th>Redact</th>
              </tr>
            </thead>
            <tbody>
              {piiEntities.map((e, i) => (
                <tr key={i}>
                  <td>{e.text}</td>
                  <td>{e.category}</td>
                  <td>{e.confidenceScore.toFixed(2)}</td>
                  <td>
                    <input
                      type="checkbox"
                      className="redact-toggle"
                      checked={!!redacted[i]}
                      onChange={() => setRedacted(r => ({ ...r, [i]: !r[i] }))}
                      title={`Redact ${e.text}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {piiRequest && (
            <div className="api-section">
              <strong>PII API Request:</strong>
              <SyntaxHighlighter language="json" style={vscDarkPlus} className="json-block" customStyle={{padding: '1em', borderRadius: '6px', fontSize: '1em'}}>
                {piiRequest}
              </SyntaxHighlighter>
            </div>
          )}
          {piiResponseJson && (
            <div className="api-section">
              <strong>PII API Response:</strong>
              <SyntaxHighlighter language="json" style={vscDarkPlus} className="json-block" customStyle={{padding: '1em', borderRadius: '6px', fontSize: '1em'}}>
                {stringifyForDisplay(piiResponseJson)}
              </SyntaxHighlighter>
            </div>
          )}
        </div>
      )}
      {sentiment && (
        <div className="sentiment-section">
          <strong>Sentiment Analysis:</strong>
          <div>Sentiment: <b>{sentiment.sentiment}</b></div>
          <div>Confidence: Positive {sentiment.confidenceScores.positive.toFixed(2)}, Neutral {sentiment.confidenceScores.neutral.toFixed(2)}, Negative {sentiment.confidenceScores.negative.toFixed(2)}</div>
          {/* Show sentences/phrases with their sentiment in a table */}
          {sentiment.sentences && sentiment.sentences.length > 0 && (
            <div className="sentiment-sentences-table-section">
              <strong>Sentence-level Sentiment:</strong>
              <table className="pii-table">
                <thead>
                  <tr>
                    <th>Sentence</th>
                    <th>Positive</th>
                    <th>Neutral</th>
                    <th>Negative</th>
                  </tr>
                </thead>
                <tbody>
                  {sentiment.sentences.map((s, idx) => (
                    <tr key={idx}>
                      <td>{s.text}</td>
                      <td>{s.confidenceScores.positive.toFixed(2)}</td>
                      <td>{s.confidenceScores.neutral.toFixed(2)}</td>
                      <td>{s.confidenceScores.negative.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {sentiment.opinions && sentiment.opinions.length > 0 && (
            <div className="sentiment-opinions">
              <strong>Opinions:</strong>
              <ul>
                {sentiment.opinions.map((op, i) => (
                  <li key={i}>
                    Target: <b>{op.target}</b> ({op.sentiment})
                    {op.assessments && op.assessments.length > 0 && (
                      <ul>
                        {op.assessments.map((a, j) => (
                          <li key={j}>
                            Assessment: <b>{a.text}</b> ({a.sentiment})
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {sentimentRequest && (
            <div className="api-section">
              <strong>Sentiment API Request:</strong>
              <SyntaxHighlighter language="json" style={vscDarkPlus} className="json-block" customStyle={{padding: '1em', borderRadius: '6px', fontSize: '1em'}}>
                {sentimentRequest}
              </SyntaxHighlighter>
            </div>
          )}
          {sentimentResponseJson && (
            <div className="api-section">
              <strong>Sentiment API Response:</strong>
              <SyntaxHighlighter language="json" style={vscDarkPlus} className="json-block" customStyle={{padding: '1em', borderRadius: '6px', fontSize: '1em'}}>
                {stringifyForDisplay(sentimentResponseJson)}
              </SyntaxHighlighter>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default App
