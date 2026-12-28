import React, { useEffect, useState } from 'react';
import { api } from '../../api';
import { haptic } from '../../hooks/useTelegram';
import type { AiMediaGenMode } from '../../types';

interface ExerciseMediaGeneratorProps {
  exerciseName: string;
  description?: string;
  details?: string;
  primaryMuscles: string[];
  onAccept: (file: File) => Promise<void> | void;
  disabled?: boolean;
}

export const ExerciseMediaGenerator: React.FC<ExerciseMediaGeneratorProps> = ({
  exerciseName,
  description,
  details,
  primaryMuscles,
  onAccept,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<AiMediaGenMode>('gif_2x2');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isAccepting, setIsAccepting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<AiMediaGenMode>('gif_2x2');

  const revokePreview = () => {
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
    setPreviewFile(null);
  };

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleGenerate = async () => {
    const cleanName = exerciseName.trim();
    if (cleanName.length < 2) {
      setErrorMsg('Спочатку вкажи назву вправи.');
      return;
    }
    setErrorMsg(null);
    revokePreview();
    setIsGenerating(true);
    haptic.light();
    try {
      const res = await api.aiGenerateExerciseMedia({
        name: cleanName,
        description: description?.trim() || null,
        details: details?.trim() || null,
        primary_muscles: primaryMuscles,
        mode,
        duration_sec: 4,
      });
      const file = new File([res.blob], res.filename, { type: res.mimeType });
      const url = URL.createObjectURL(file);
      setPreviewFile(file);
      setPreviewUrl(url);
      setPreviewMode(mode);
      haptic.success();
    } catch (err: any) {
      setErrorMsg(err.message || 'Помилка генерації медіа.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleAccept = async () => {
    if (!previewFile || isAccepting) return;
    setIsAccepting(true);
    try {
      await onAccept(previewFile);
      haptic.success();
      revokePreview();
      setIsOpen(false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Не вдалося додати медіа.');
    } finally {
      setIsAccepting(false);
    }
  };

  const handleClose = () => {
    if (isGenerating || isAccepting) return;
    revokePreview();
    setErrorMsg(null);
    setIsOpen(false);
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          haptic.selection();
          setErrorMsg(null);
          setIsOpen(true);
        }}
        className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 text-violet-200 text-xs font-semibold transition disabled:opacity-50"
      >
        <span>✨</span>
        <span>Згенерувати техніку (GIF / Відео)</span>
      </button>
    );
  }

  return (
    <div
      className="mt-2.5 p-3 rounded-2xl bg-slate-900/90 border border-violet-500/40 space-y-2.5"
      data-vaul-no-drag
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold text-violet-300 flex items-center gap-1.5">
          <span>✨</span>
          <span>Генерація техніки виконання</span>
        </span>
        <button
          type="button"
          onClick={handleClose}
          disabled={isGenerating || isAccepting}
          className="w-6 h-6 rounded-full bg-slate-800 text-gray-400 hover:text-white flex items-center justify-center text-xs transition"
        >
          ✕
        </button>
      </div>

      {/* Вибір підходу для тестування */}
      <div className="flex bg-slate-950 border border-slate-800 p-1 rounded-xl gap-1">
        <button
          type="button"
          disabled={isGenerating}
          onClick={() => setMode('gif_2x2')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition ${
            mode === 'gif_2x2'
              ? 'bg-violet-600 text-white'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          🎞 GIF (2×2 · Nano Banana)
        </button>
        <button
          type="button"
          disabled={isGenerating}
          onClick={() => setMode('video_omni')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition ${
            mode === 'video_omni'
              ? 'bg-fuchsia-600 text-white'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          🎬 Відео (4с · Omni Flash)
        </button>
      </div>

      {errorMsg && (
        <div className="px-2.5 py-2 rounded-xl bg-red-950/50 border border-red-800/60 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {isGenerating && (
        <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs text-violet-200">
          <span className="w-4 h-4 border-2 border-violet-400 border-t-transparent rounded-full animate-spin flex-shrink-0" />
          <span>
            {mode === 'gif_2x2'
              ? 'Генерую 2×2 сітку і склеюю GIF (~5–10 сек)...'
              : 'Генерую 4с відео у Omni Flash (~30–60 сек)...'}
          </span>
        </div>
      )}

      {previewUrl && !isGenerating && (
        <div className="space-y-2">
          <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center max-h-64">
            {previewMode === 'video_omni' ? (
              <video
                src={previewUrl}
                autoPlay
                loop
                muted
                playsInline
                controls
                className="w-full max-h-64 object-contain"
              />
            ) : (
              <img
                src={previewUrl}
                alt="Згенерована техніка виконання"
                className="w-full max-h-64 object-contain"
              />
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleAccept}
              disabled={isAccepting}
              className="flex-1 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition disabled:opacity-50"
            >
              {isAccepting ? '⏳ Додаю...' : '✓ Додати до вправи'}
            </button>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isAccepting}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-gray-200 border border-slate-700 transition"
            >
              ↻ Ще раз
            </button>
            <button
              type="button"
              onClick={handleClose}
              disabled={isAccepting}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-gray-400 border border-slate-700 transition"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {!previewUrl && !isGenerating && (
        <button
          type="button"
          onClick={handleGenerate}
          disabled={!exerciseName.trim()}
          className="w-full py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-500 hover:to-fuchsia-500 disabled:opacity-40 text-white transition"
        >
          {mode === 'gif_2x2' ? '✨ Згенерувати GIF' : '✨ Згенерувати відео 4с'}
        </button>
      )}
    </div>
  );
};
