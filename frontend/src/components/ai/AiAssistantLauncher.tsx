import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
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
            className="pointer-events-auto w-14 h-14 rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 active:scale-95 text-white shadow-lg shadow-violet-900/50 border border-white/15 flex items-center justify-center text-2xl transition"
          >
            ✨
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
              className="w-full max-w-md mx-auto px-4 pt-3 transition-all"
              style={{
                paddingBottom:
                  'calc(1.25rem + var(--kb-inset, 0px) + var(--tg-safe-area-inset-bottom, 0px))',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-slate-900/95 border border-slate-700/80 rounded-3xl p-3.5 shadow-2xl space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-xs font-bold text-violet-300 flex items-center gap-1.5">
                    <span>✨</span>
                    <span>ШІ-помічник</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <div className="flex bg-slate-950 border border-slate-800 rounded-full p-0.5 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => handleModelChange('gemini-3.5-flash-lite')}
                        className={`px-2 py-0.5 rounded-full transition ${
                          selectedModel === 'gemini-3.5-flash-lite'
                            ? 'bg-violet-600 text-white'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        ⚡ Lite
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModelChange('gemini-helium')}
                        className={`px-2 py-0.5 rounded-full transition ${
                          selectedModel === 'gemini-helium'
                            ? 'bg-fuchsia-600 text-white'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        🚀 Helium
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={closeOverlay}
                      className="w-7 h-7 rounded-full bg-slate-800 text-gray-400 hover:text-white flex items-center justify-center text-xs transition"
                      aria-label="Закрити"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="px-3 py-2 rounded-2xl bg-red-950/60 border border-red-800/60 text-xs text-red-200 leading-relaxed">
                    {errorMsg}
                  </div>
                )}

                {!errorMsg && (
                  <p className="text-[11px] text-gray-400 px-1 leading-snug">
                    Можна одним запитом створити вправу + програму + запланувати учню, відредагувати шаблон або спитати статистику.
                  </p>
                )}

                {isRecording && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-red-950/50 border border-red-800/50 text-xs text-red-200">
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                      Запис голосу...
                    </span>
                    <span className="font-mono">{formatTimer(recordSeconds)}</span>
                  </div>
                )}

                {isTranscribing && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-gray-200">
                    <span className="w-3.5 h-3.5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
                    <span>Розпізнаю голос...</span>
                  </div>
                )}

                {isSubmitting && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-violet-950/50 border border-violet-700/50 text-xs text-violet-200">
                    <span className="w-3.5 h-3.5 border-2 border-violet-400 border-t-transparent rounded-full animate-spin" />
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
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSubmit();
                      }
                    }}
                    disabled={isSubmitting || isTranscribing}
                    placeholder="Що потрібно створити, змінити або запитати?"
                    className="flex-1 min-w-0 px-3.5 py-2.5 bg-slate-950 border border-slate-700 rounded-2xl text-sm text-white placeholder-gray-500 resize-none focus:outline-none focus:border-violet-500 transition max-h-[140px]"
                  />

                  <button
                    type="button"
                    onClick={handleToggleRecording}
                    disabled={isSubmitting || isTranscribing}
                    aria-label={isRecording ? 'Зупинити запис' : 'Записати голос'}
                    className={`w-10 h-10 rounded-2xl flex items-center justify-center text-lg flex-shrink-0 transition disabled:opacity-40 ${
                      isRecording
                        ? 'bg-red-600 hover:bg-red-500 text-white animate-pulse'
                        : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-gray-200'
                    }`}
                  >
                    {isRecording ? '⏹' : '🎙'}
                  </button>

                  <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={!inputText.trim() || isSubmitting || isRecording || isTranscribing}
                    aria-label="Відправити"
                    className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:bg-slate-800 disabled:from-slate-800 disabled:to-slate-800 disabled:text-gray-500 text-white flex items-center justify-center text-base font-bold flex-shrink-0 transition"
                  >
                    ➤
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
