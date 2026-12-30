import React, { useEffect, useState } from 'react';
import { Check, Film, Image, Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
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
        className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-elevated hover:border-outline-strong border border-outline text-on-surface text-xs font-semibold transition disabled:opacity-50"
      >
        <Sparkles className="h-3.5 w-3.5 text-on-surface-muted" strokeWidth={1.75} />
        <span>Згенерувати техніку (GIF / Відео)</span>
      </button>
    );
  }

  return (
    <div
      className="mt-2.5 p-3 rounded-2xl bg-surface-elevated border border-outline-strong space-y-2.5"
      data-vaul-no-drag
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-on-surface" strokeWidth={1.75} />
          <span>Генерація техніки виконання</span>
        </span>
        <button
          type="button"
          onClick={handleClose}
          disabled={isGenerating || isAccepting}
          aria-label="Закрити"
          className="w-6 h-6 rounded-full bg-surface border border-outline text-on-surface-muted hover:text-on-surface flex items-center justify-center transition disabled:opacity-50"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      {/* Вибір підходу для тестування */}
      <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1">
        <button
          type="button"
          disabled={isGenerating}
          onClick={() => setMode('gif_2x2')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] inline-flex items-center justify-center gap-1.5 transition ${
            mode === 'gif_2x2'
              ? 'bg-primary text-on-primary font-semibold'
              : 'text-on-surface-muted hover:text-on-surface font-medium'
          }`}
        >
          <Image className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>GIF · 2×2</span>
        </button>
        <button
          type="button"
          disabled={isGenerating}
          onClick={() => setMode('video_omni')}
          className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] inline-flex items-center justify-center gap-1.5 transition ${
            mode === 'video_omni'
              ? 'bg-primary text-on-primary font-semibold'
              : 'text-on-surface-muted hover:text-on-surface font-medium'
          }`}
        >
          <Film className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Відео · 4с</span>
        </button>
      </div>

      {errorMsg && (
        <div className="px-2.5 py-2 rounded-xl bg-danger/10 border border-danger/35 text-xs text-danger">
          {errorMsg}
        </div>
      )}

      {isGenerating && (
        <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-surface border border-outline text-xs text-on-surface-muted">
          <Loader2 className="h-4 w-4 animate-spin text-on-surface flex-shrink-0" strokeWidth={1.75} />
          <span>
            {mode === 'gif_2x2'
              ? 'Генерую 2×2 сітку і склеюю GIF (~5–10 сек)...'
              : 'Генерую 4с відео у Omni Flash (~30–60 сек)...'}
          </span>
        </div>
      )}

      {previewUrl && !isGenerating && (
        <div className="space-y-2">
          <div className="rounded-xl overflow-hidden bg-surface border border-outline flex items-center justify-center max-h-64">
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
              className="flex-1 py-2 rounded-xl text-xs font-semibold bg-primary text-on-primary active:opacity-85 transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
            >
              {isAccepting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                  <span>Додаю...</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Додати до вправи</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={isAccepting}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-surface border border-outline-strong text-on-surface hover:border-primary/40 transition inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Ще раз</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              disabled={isAccepting}
              aria-label="Закрити"
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-surface border border-outline text-on-surface-muted hover:text-on-surface transition inline-flex items-center justify-center disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {!previewUrl && !isGenerating && (
        <button
          type="button"
          onClick={handleGenerate}
          disabled={!exerciseName.trim()}
          className="w-full py-2.5 rounded-xl text-xs font-semibold bg-primary text-on-primary active:opacity-85 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 transition"
        >
          <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{mode === 'gif_2x2' ? 'Згенерувати GIF' : 'Згенерувати відео 4с'}</span>
        </button>
      )}
    </div>
  );
};
