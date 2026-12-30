import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Cpu, Loader2, Mic, Send, Sparkles, Square, X, Zap } from 'lucide-react';
import { api } from '../../api';
import { haptic, useTelegramBackButton } from '../../hooks/useTelegram';
import type { AiModelName, AiWorkspaceDraftItem } from '../../types';
import { toDateStr } from '../modals/CalendarPickerModal';
import { SessionDetailModal } from '../sessions/SessionDetailModal';
import { AiWorkspaceModal } from './AiWorkspaceModal';

const STORAGE_MODEL_KEY = 'gymbot_ai_model';

const PICK_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function getSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const mime of PICK_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      /* ignore */
    }
  }
  return '';
}

function extFromMime(mime: string): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (base.includes('mp4') || base.includes('m4a')) return 'm4a';
  if (base.includes('ogg')) return 'ogg';
  if (base.includes('wav')) return 'wav';
  if (base.includes('mpeg') || base.includes('mp3')) return 'mp3';
  return 'webm';
}

function loadSavedModel(): AiModelName {
  try {
    const val = localStorage.getItem(STORAGE_MODEL_KEY);
    if (val === 'gemini-helium' || val === 'gemini-3.5-flash-lite') return val;
  } catch {
    /* ignore */
  }
  return 'gemini-3.5-flash-lite';
}

export const AiAssistantLauncher: React.FC = () => {
  const queryClient = useQueryClient();

  const [hasModalOpen, setHasModalOpen] = useState(false);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [inputText, setInputText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedModel, setSelectedModel] = useState<AiModelName>(loadSavedModel);

  // Запис голосу
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Стан ШІ-середовища
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);
  const [wsAnswer, setWsAnswer] = useState('');
  const [wsItems, setWsItems] = useState<AiWorkspaceDraftItem[]>([]);
  const [openedSessionId, setOpenedSessionId] = useState<number | null>(null);

  const handleModelChange = (next: AiModelName) => {
    setSelectedModel(next);
    try {
      localStorage.setItem(STORAGE_MODEL_KEY, next);
    } catch {
      /* ignore */
    }
  };

  // Стежимо за наявністю будь-якої модалки/шторки у DOM — якщо відкрита, FAB зникає
  useEffect(() => {
    const checkModals = () => {
      const openLayer = document.querySelector('[data-modal-layer]');
      setHasModalOpen(openLayer !== null);
    };
    checkModals();
    const observer = new MutationObserver(checkModals);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-modal-layer'],
    });
    return () => observer.disconnect();
  }, []);

  const stopStreamAndTimer = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
    setRecordSeconds(0);
  }, []);

  const closeOverlay = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        /* ignore */
      }
    }
    stopStreamAndTimer();
    setIsOverlayOpen(false);
    setErrorMsg(null);
  }, [stopStreamAndTimer]);

  useTelegramBackButton(isOverlayOpen, closeOverlay);

  useEffect(() => {
    if (!isOverlayOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeOverlay();
    };
    window.addEventListener('keydown', onKeyDown);
    const focusTimer = setTimeout(() => textareaRef.current?.focus(), 80);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      clearTimeout(focusTimer);
    };
  }, [isOverlayOpen, closeOverlay]);

  useEffect(() => () => stopStreamAndTimer(), [stopStreamAndTimer]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [inputText, isOverlayOpen]);

  const handleToggleRecording = async () => {
    if (isTranscribing || isSubmitting) return;
    if (isRecording) {
      const rec = mediaRecorderRef.current;
      if (rec && rec.state !== 'inactive') rec.stop();
      return;
    }

    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('Запис голосу не підтримується в цьому браузері.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = getSupportedAudioMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const recordedMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: recordedMime });
        chunksRef.current = [];
        stopStreamAndTimer();

        if (blob.size < 200) {
          setErrorMsg('Запис занадто короткий. Спробуй ще раз.');
          return;
        }

        setIsTranscribing(true);
        try {
          const res = await api.aiTranscribe(blob, `voice.${extFromMime(recordedMime)}`);
          const text = (res.text || '').trim();
          if (text) {
            haptic.success();
            setInputText((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text));
          } else {
            setErrorMsg('Не вдалося розпізнати мову. Спробуй голосніше.');
          }
        } catch (err: any) {
          setErrorMsg(err.message || 'Помилка розпізнавання голосу.');
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start();
      haptic.medium();
      setIsRecording(true);
      setRecordSeconds(0);
      timerRef.current = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    } catch {
      stopStreamAndTimer();
      setErrorMsg('Немає доступу до мікрофона. Перевір дозволи.');
    }
  };

  const handleSubmit = async () => {
    const trimmed = inputText.trim();
    if (!trimmed || isSubmitting || isRecording || isTranscribing) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    haptic.light();

    try {
      const todayIso = toDateStr(new Date());
      const res = await api.aiWorkspace({
        text: trimmed,
        model: selectedModel,
        today: todayIso,
      });
      haptic.success();
      setInputText('');
      closeOverlay();
      setWsAnswer(res.answer_text);
      setWsItems(res.items || []);
      setIsWorkspaceOpen(true);
    } catch (err: any) {
      setErrorMsg(err.message || 'Помилка звернення до ШІ-помічника.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const showFab = !hasModalOpen && !isOverlayOpen && !isWorkspaceOpen && openedSessionId === null;

  return (
    <>
      {showFab && (
        <div
          className="fixed left-0 right-0 bottom-24 mx-auto w-full max-w-md px-4 flex justify-start pointer-events-none z-[85] tg-safe-bottom"
        >
          <button
            type="button"
            onClick={() => {
              haptic.light();
              setErrorMsg(null);
              setIsOverlayOpen(true);
            }}
            aria-label="Відкрити ШІ-помічник"
            className="pointer-events-auto w-14 h-14 rounded-full bg-primary text-on-primary border border-outline-strong shadow-lg active:scale-95 flex items-center justify-center transition"
          >
            <Sparkles className="h-6 w-6" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {isOverlayOpen &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm flex flex-col justify-end pointer-events-auto"
            style={{ zIndex: 120 }}
            data-modal-layer=""
            data-modal-z={120}
            onClick={closeOverlay}
          >
            <div
              className="w-full max-w-md mx-auto px-4 pt-3"
              style={{
                paddingBottom:
                  'calc(1.25rem + var(--kb-inset, 0px) + var(--tg-safe-area-inset-bottom, 0px))',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-surface-card/95 backdrop-blur-md border border-outline-strong rounded-3xl p-3.5 shadow-2xl space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-on-surface" strokeWidth={1.75} />
                    <span>ШІ-помічник</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <div className="flex bg-surface border border-outline rounded-full p-0.5 text-[11px] font-medium">
                      <button
                        type="button"
                        onClick={() => handleModelChange('gemini-3.5-flash-lite')}
                        className={`px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 transition ${
                          selectedModel === 'gemini-3.5-flash-lite'
                            ? 'bg-primary text-on-primary font-semibold'
                            : 'text-on-surface-muted hover:text-on-surface'
                        }`}
                      >
                        <Zap className="h-3 w-3" strokeWidth={1.75} />
                        <span>Lite</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModelChange('gemini-helium')}
                        className={`px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 transition ${
                          selectedModel === 'gemini-helium'
                            ? 'bg-primary text-on-primary font-semibold'
                            : 'text-on-surface-muted hover:text-on-surface'
                        }`}
                      >
                        <Cpu className="h-3 w-3" strokeWidth={1.75} />
                        <span>Helium</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={closeOverlay}
                      className="w-7 h-7 rounded-full bg-surface-elevated border border-outline text-on-surface-muted hover:text-on-surface flex items-center justify-center transition"
                      aria-label="Закрити"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="px-3 py-2 rounded-2xl bg-danger/10 border border-danger/35 text-xs text-danger leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                {!errorMsg && (
                  <p className="text-[11px] text-on-surface-subtle px-1 leading-snug">
                    Можна одним запитом створити вправу + програму + запланувати учню, відредагувати шаблон або спитати статистику.
                  </p>
                )}

                {isRecording && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-danger/10 border border-danger/35 text-xs text-danger">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-danger animate-pulse" />
                      Запис голосу...
                    </span>
                    <span className="font-mono tabular-nums">{formatTimer(recordSeconds)}</span>
                  </div>
                )}

                {isTranscribing && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface-elevated border border-outline text-xs text-on-surface-muted">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-on-surface" strokeWidth={1.75} />
                    <span>Розпізнаю голос...</span>
                  </div>
                )}

                {isSubmitting && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-surface-elevated border border-outline text-xs text-on-surface-muted">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-on-surface" strokeWidth={1.75} />
                    <span>Готую чернетки у ШІ-середовищі...</span>
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <textarea
                    ref={textareaRef}
                    rows={1}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                    disabled={isSubmitting || isTranscribing}
                    placeholder="Що потрібно створити, змінити або запитати?"
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-surface border border-outline rounded-2xl text-sm text-on-surface placeholder:text-on-surface-dim resize-none scrollbar-none focus:outline-none focus:border-primary transition max-h-[140px]"
                  />

                  <button
                    type="button"
                    onClick={handleToggleRecording}
                    disabled={isSubmitting || isTranscribing}
                    aria-label={isRecording ? 'Зупинити запис' : 'Записати голос'}
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0 transition disabled:opacity-40 ${
                      isRecording
                        ? 'bg-danger/15 border border-danger/50 text-danger animate-pulse'
                        : 'bg-surface-elevated border border-outline text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    {isRecording ? (
                      <Square className="h-4 w-4 fill-current" strokeWidth={1.75} />
                    ) : (
                      <Mic className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={!inputText.trim() || isSubmitting || isRecording || isTranscribing}
                    aria-label="Відправити"
                    className="w-10 h-10 rounded-2xl bg-primary text-on-primary active:opacity-85 disabled:bg-surface-elevated disabled:text-on-surface-dim disabled:border disabled:border-outline flex items-center justify-center flex-shrink-0 transition"
                  >
                    <Send className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      <AiWorkspaceModal
        isOpen={isWorkspaceOpen}
        onClose={() => {
          setIsWorkspaceOpen(false);
          setWsItems([]);
          setWsAnswer('');
        }}
        initialAnswer={wsAnswer}
        initialItems={wsItems}
        model={selectedModel}
        onModelChange={handleModelChange}
        onOpenSession={(sid) => setOpenedSessionId(sid)}
        zIndex={160}
      />

      <SessionDetailModal
        isOpen={openedSessionId !== null}
        onClose={() => setOpenedSessionId(null)}
        sessionId={openedSessionId}
        onUpdate={() => {
          queryClient.invalidateQueries({ queryKey: ['sessions'] });
          queryClient.invalidateQueries({ queryKey: ['coaching'] });
        }}
        onSwitchSession={(nextId) => setOpenedSessionId(nextId)}
        zIndex={150}
      />
    </>
  );
};
