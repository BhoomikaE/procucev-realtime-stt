import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import { config } from '../../config.js';

export interface GeminiLiveCallbacks {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onReady: () => void;
  onClose: () => void;
}

export class GeminiLiveSession {
  private session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
  private closed = false;
  private interimBuffer = '';

  async connect(apiKeyOverride: string | undefined, languageMode: string, callbacks: GeminiLiveCallbacks) {
    const apiKey = (apiKeyOverride || config.geminiApiKey || '').trim();
    if (!apiKey) {
      throw new Error(
        'GEMINI_API_KEY is not configured. Add it to .env or enter your Gemini API key in Studio Settings.'
      );
    }

    const client = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: 'v1beta' },
    });

    const languageInstruction =
      languageMode === 'hi'
        ? 'The speaker is speaking Hindi. Transcribe accurately in Hindi.'
        : languageMode === 'en'
          ? 'The speaker is speaking English. Transcribe accurately in English.'
          : 'The speaker may speak a mix of Hindi, English, and Hinglish (code-switched). Transcribe faithfully.';

    this.session = await client.live.connect({
      model: config.geminiLiveModel,
      config: {
        responseModalities: [Modality.TEXT],
        systemInstruction: `You are a passive real-time speech transcription listener. ${languageInstruction} Do not reply conversationally; keep outputs minimal.`,
        inputAudioTranscription: {},
      },
      callbacks: {
        onopen: () => {
          callbacks.onReady();
        },
        onmessage: (message: LiveServerMessage) => {
          const content = message.serverContent;
          if (!content) return;

          const inputTx = content.inputTranscription;
          if (inputTx?.text) {
            this.interimBuffer += inputTx.text;
            callbacks.onInterim(this.interimBuffer.trim());
          }

          if (content.turnComplete && this.interimBuffer.trim()) {
            callbacks.onFinal(this.interimBuffer.trim());
            this.interimBuffer = '';
          }
        },
        onerror: (err: ErrorEvent) => {
          callbacks.onError(err?.message || 'Gemini Live WebSocket error');
        },
        onclose: () => {
          if (!this.closed) {
            this.closed = true;
            if (this.interimBuffer.trim()) {
              callbacks.onFinal(this.interimBuffer.trim());
              this.interimBuffer = '';
            }
            callbacks.onClose();
          }
        },
      },
    });
  }

  sendPcm16(pcmBuffer: Buffer) {
    if (!this.session || this.closed) return;
    this.session.sendRealtimeInput({
      audio: {
        data: pcmBuffer.toString('base64'),
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  flush() {
    if (this.interimBuffer.trim()) {
      const text = this.interimBuffer.trim();
      this.interimBuffer = '';
      return text;
    }
    return '';
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.session?.close();
    } catch {
      // ignore close errors
    }
    this.session = null;
  }
}
