import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceLanguage } from '@/types/bhaiai';

interface SpeechAlternativeLike {
  transcript: string;
}

interface SpeechResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechAlternativeLike;
}

interface SpeechEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechResultLike;
  };
}

interface SpeechErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: ((event: SpeechErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export const VOICE_LANGUAGES: Array<{
  code: VoiceLanguage;
  shortLabel: string;
  label: string;
}> = [
  { code: 'en-IN', shortLabel: 'EN', label: 'English (India)' },
  { code: 'hi-IN', shortLabel: 'HI', label: 'हिन्दी' },
  { code: 'mr-IN', shortLabel: 'MR', label: 'मराठी' },
  { code: 'en-US', shortLabel: 'US', label: 'English (US)' },
];

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function formatVoiceError(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow mic access in browser settings and try again.';
    case 'audio-capture':
      return 'No working microphone found. Check your audio input device.';
    case 'no-speech':
      return 'No speech detected. Speak closer to the microphone and retry.';
    case 'network':
      return 'Live speech recognition service is unreachable; you can record a voice clip instead.';
    default:
      return `Voice input stopped (${code}).`;
  }
}

interface UseVoiceInputOptions {
  language: VoiceLanguage;
  onTranscriptChange: (nextText: string) => void;
  onAudioRecorded?: (blob: Blob, mimeType: string) => void | Promise<void>;
}

export function useVoiceInput({
  language,
  onTranscriptChange,
  onAudioRecorded,
}: UseVoiceInputOptions) {
  const [mode, setMode] = useState<'idle' | 'speech' | 'audio'>('idle');
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const prefixRef = useRef('');
  const committedRef = useRef('');
  const languageRef = useRef(language);
  const onTranscriptChangeRef = useRef(onTranscriptChange);
  const onAudioRecordedRef = useRef(onAudioRecorded);

  languageRef.current = language;
  onTranscriptChangeRef.current = onTranscriptChange;
  onAudioRecordedRef.current = onAudioRecorded;

  const speechSupported = Boolean(getSpeechRecognitionCtor());
  const audioSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  const cleanupMediaTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        /* ignore */
      }
      recognitionRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    setInterimText('');
    setMode('idle');
  }, []);

  const startAudioRecording = useCallback(async () => {
    if (!audioSupported) {
      setError('Voice recording is not supported in this browser.');
      return;
    }
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const resolvedMime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: resolvedMime });
        chunksRef.current = [];
        recorderRef.current = null;
        cleanupMediaTracks();
        setMode('idle');
        if (blob.size > 0) {
          void onAudioRecordedRef.current?.(blob, resolvedMime);
        }
      };

      recorder.onerror = () => {
        recorderRef.current = null;
        cleanupMediaTracks();
        setMode('idle');
        setError('Could not record audio from your microphone.');
      };

      recorderRef.current = recorder;
      recorder.start();
      setMode('audio');
    } catch (err) {
      cleanupMediaTracks();
      setMode('idle');
      const denied =
        err instanceof DOMException &&
        (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      setError(
        denied
          ? 'Microphone permission denied. Allow mic access in browser settings and retry.'
          : 'Unable to access microphone for voice recording.',
      );
    }
  }, [audioSupported, cleanupMediaTracks]);

  const startSpeechListening = useCallback(
    (existingText = '') => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        if (onAudioRecordedRef.current && audioSupported) {
          void startAudioRecording();
        } else {
          setError('Voice recognition is unavailable in this browser.');
        }
        return;
      }

      setError(null);
      prefixRef.current = existingText.trim();
      committedRef.current = '';
      setInterimText('');

      const recognition = new Ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = languageRef.current;

      recognition.onresult = (event) => {
        let finalChunk = '';
        let liveInterim = '';

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript ?? '';
          if (result.isFinal) {
            finalChunk += `${text.trim()} `;
          } else {
            liveInterim += text;
          }
        }

        if (finalChunk.trim()) {
          committedRef.current = [committedRef.current, finalChunk.trim()]
            .filter(Boolean)
            .join(' ');
        }

        const trimmedInterim = liveInterim.trim();
        setInterimText(trimmedInterim);

        const spoken = [committedRef.current, trimmedInterim].filter(Boolean).join(' ');
        const combined = [prefixRef.current, spoken].filter(Boolean).join(' ');
        onTranscriptChangeRef.current(combined);
      };

      recognition.onerror = (event) => {
        if (event.error === 'aborted') {
          setMode('idle');
          return;
        }
        recognitionRef.current = null;
        setInterimText('');
        setMode('idle');
        setError(formatVoiceError(event.error));
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setInterimText('');
        setMode('idle');
      };

      try {
        recognitionRef.current = recognition;
        recognition.start();
        setMode('speech');
      } catch {
        recognitionRef.current = null;
        setMode('idle');
        setError('Could not start voice recognition.');
      }
    },
    [audioSupported, startAudioRecording],
  );

  const toggleListening = useCallback(
    (existingText = '') => {
      if (mode !== 'idle') {
        stopListening();
      } else {
        startSpeechListening(existingText);
      }
    },
    [mode, startSpeechListening, stopListening],
  );

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        /* ignore */
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          /* ignore */
        }
      }
      cleanupMediaTracks();
    };
  }, [cleanupMediaTracks]);

  return {
    mode,
    isListening: mode !== 'idle',
    interimText,
    error,
    clearError: () => setError(null),
    speechSupported,
    audioSupported,
    voiceSupported: speechSupported || audioSupported,
    startListening: startSpeechListening,
    startAudioRecording,
    stopListening,
    toggleListening,
  };
}
