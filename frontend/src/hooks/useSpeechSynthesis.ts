import { useCallback, useEffect, useState } from 'react';
import type { VoiceLanguage } from '@/types/bhaiai';

export function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>*-]\s+/gm, '')
    .replace(/[*_~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function useSpeechSynthesis(language: VoiceLanguage) {
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const [speakingNodeId, setSpeakingNodeId] = useState<string | null>(null);

  const stop = useCallback(() => {
    if (!supported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore browser speech teardown */
    }
    setSpeakingNodeId(null);
  }, [supported]);

  useEffect(() => () => stop(), [stop]);

  const toggleSpeak = useCallback(
    (nodeId: string, markdownContent: string) => {
      if (!supported) return;
      if (speakingNodeId === nodeId) {
        stop();
        return;
      }

      const cleanText = stripMarkdownForSpeech(markdownContent);
      if (!cleanText) return;

      stop();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = language;
      const voices = window.speechSynthesis.getVoices?.() ?? [];
      const exactVoice =
        voices.find((v) => v.lang.toLowerCase() === language.toLowerCase()) ??
        voices.find((v) =>
          v.lang.toLowerCase().startsWith(language.split('-')[0].toLowerCase()),
        );
      if (exactVoice) utterance.voice = exactVoice;

      utterance.onend = () =>
        setSpeakingNodeId((current) => (current === nodeId ? null : current));
      utterance.onerror = () =>
        setSpeakingNodeId((current) => (current === nodeId ? null : current));

      setSpeakingNodeId(nodeId);
      window.speechSynthesis.speak(utterance);
    },
    [language, speakingNodeId, stop, supported],
  );

  return {
    supported,
    speakingNodeId,
    toggleSpeak,
    stop,
  };
}
