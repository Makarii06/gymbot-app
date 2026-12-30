import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Check, Loader2, Plus, Ruler, X } from 'lucide-react';
import { api } from '../api';
import { CalendarPickerModal } from '../components/modals/CalendarPickerModal';
import { PopupModal } from '../components/modals/PopupModal';
import { toast } from '../components/ui/ToastProvider';
import { BodyMeasurement } from '../types';
import { getLocalTodayStr, toLocalDateStr } from '../utils/dates';
import { formatNum } from '../utils/format';

export const ProfilePage: React.FC = () => {
  const queryClient = useQueryClient();
  const { data: user, isLoading: loadingUser } = useQuery({
    queryKey: ['me'],
    queryFn: api.getMe,
  });

  const { data: measurements = [], isLoading: loadingMeas } = useQuery({
    queryKey: ['measurements'],
    queryFn: api.getMeasurements,
  });

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isEditingExisting, setIsEditingExisting] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);
  const [mDate, setMDate] = useState(getLocalTodayStr);
  const [weightKg, setWeightKg] = useState('');
  const [bodyFat, setBodyFat] = useState('');
  const [chest, setChest] = useState('');
  const [waist, setWaist] = useState('');
  const [hips, setHips] = useState('');
  const [arm, setArm] = useState('');
  const [thigh, setThigh] = useState('');
  const [calf, setCalf] = useState('');
  const [saving, setSaving] = useState(false);

  const populateFormForDate = (targetDate: string) => {
    const existing = measurements.find((m) => m.measurement_date === targetDate);
    setIsEditingExisting(!!existing);
    setWeightKg(formatNum(existing?.weight_kg));
    setBodyFat(formatNum(existing?.body_fat_percent));
    setChest(formatNum(existing?.chest_cm));
    setWaist(formatNum(existing?.waist_cm));
    setHips(formatNum(existing?.hips_cm));
    setArm(formatNum(existing?.arm_cm));
    setThigh(formatNum(existing?.thigh_cm));
    setCalf(formatNum(existing?.calf_cm));
  };

  const openEditMeasurement = (m: BodyMeasurement) => {
    setMDate(m.measurement_date);
    setIsEditingExisting(true);
    setWeightKg(formatNum(m.weight_kg));
    setBodyFat(formatNum(m.body_fat_percent));
    setChest(formatNum(m.chest_cm));
    setWaist(formatNum(m.waist_cm));
    setHips(formatNum(m.hips_cm));
    setArm(formatNum(m.arm_cm));
    setThigh(formatNum(m.thigh_cm));
    setCalf(formatNum(m.calf_cm));
    setIsAddOpen(true);
  };

  const handleSaveMeasurement = async () => {
    if (!mDate || saving) return;
    setSaving(true);
    try {
      const payload: Record<string, string | number> = {
        measurement_date: mDate,
      };
      if (weightKg !== '') payload.weight_kg = parseFloat(weightKg);
      if (bodyFat !== '') payload.body_fat_percent = parseFloat(bodyFat);
      if (chest !== '') payload.chest_cm = parseFloat(chest);
      if (waist !== '') payload.waist_cm = parseFloat(waist);
      if (hips !== '') payload.hips_cm = parseFloat(hips);
      if (arm !== '') payload.arm_cm = parseFloat(arm);
      if (thigh !== '') payload.thigh_cm = parseFloat(thigh);
      if (calf !== '') payload.calf_cm = parseFloat(calf);

      await api.upsertMeasurement(payload);
      queryClient.invalidateQueries({ queryKey: ['measurements'] });
      toast.success(isEditingExisting ? 'Замір оновлено' : 'Замір збережено');
      setIsAddOpen(false);
    } catch (e: any) {
      toast.error(`Помилка: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMeasurement = async (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await api.deleteMeasurement(id);
      queryClient.invalidateQueries({ queryKey: ['measurements'] });
      toast.info('Замір видалено');
    } catch (err: any) {
      toast.error(`Помилка: ${err.message}`);
    }
  };

  if (loadingUser) {
    return (
      <div className="flex justify-center py-16">
        <div className="w-7 h-7 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const latest = measurements[0];
  const prev = measurements[1];
  const weightDelta =
    latest?.weight_kg != null && prev?.weight_kg != null
      ? Number(latest.weight_kg) - Number(prev.weight_kg)
      : null;

  return (
    <div className="p-4 text-on-surface space-y-5 pb-24">
      <h1 className="text-headline-lg-mobile font-semibold text-on-surface">Профіль</h1>

      <div className="p-4 bg-surface-card rounded-2xl text-sm border border-outline">
        <div className="flex items-center justify-between border-b border-outline pb-2.5">
          <span className="text-on-surface-muted">Telegram ID</span>
          <span className="font-mono text-on-surface tabular-nums">{user?.tg_id || '—'}</span>
        </div>
        <div className="flex items-center justify-between border-b border-outline py-2.5">
          <span className="text-on-surface-muted">Ім&apos;я</span>
          <span className="font-semibold text-on-surface">{user?.full_name || '—'}</span>
        </div>
        <div className="flex items-center justify-between border-b border-outline py-2.5">
          <span className="text-on-surface-muted">Username</span>
          <span className="text-on-surface">{user?.username ? `@${user.username}` : '—'}</span>
        </div>
        <div className="flex items-center justify-between border-b border-outline py-2.5">
          <span className="text-on-surface-muted">Роль</span>
          <span className="rounded-md border border-outline-strong bg-surface-elevated px-2 py-0.5 font-mono text-[11px] font-medium text-on-surface">
            {user?.is_trainer ? 'Тренер' : 'Атлет'}
            {user?.is_admin ? ' · Admin' : ''}
          </span>
        </div>
        <div className="flex items-center justify-between pt-2.5">
          <span className="text-on-surface-muted">Дата реєстрації</span>
          <span className="font-mono text-on-surface-muted tabular-nums">
            {user?.created_at ? new Date(user.created_at).toLocaleDateString('uk-UA') : '—'}
          </span>
        </div>
      </div>

      {/* Заміри тіла */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-title-sm text-on-surface inline-flex items-center gap-1.5">
            <Ruler className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
            <span>Заміри тіла</span>
          </h2>
          <button
            type="button"
            onClick={() => {
              const today = getLocalTodayStr();
              setMDate(today);
              populateFormForDate(today);
              setIsAddOpen(true);
            }}
            className="px-3 py-1.5 rounded-xl bg-primary hover:opacity-90 text-on-primary text-xs font-semibold transition inline-flex items-center gap-1"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            <span>Замір</span>
          </button>
        </div>

        {latest?.weight_kg != null && (
          <div className="p-4 bg-surface-card border border-outline rounded-2xl flex items-center justify-between">
            <div>
              <p className="text-xs text-on-surface-subtle">Актуальна вага</p>
              <p className="font-mono text-kpi-lg text-on-surface tabular-nums mt-0.5">
                {formatNum(latest.weight_kg)}{' '}
                <span className="text-sm font-sans font-medium text-on-surface-muted">кг</span>
              </p>
            </div>
            {weightDelta !== null && (
              <span
                className={`font-mono text-xs font-semibold tabular-nums px-2.5 py-1 rounded-full ${
                  weightDelta > 0
                    ? 'bg-warning/10 text-warning'
                    : weightDelta < 0
                    ? 'bg-success/10 text-success'
                    : 'bg-surface-elevated text-on-surface-muted'
                }`}
              >
                {weightDelta > 0 ? `+${weightDelta.toFixed(1)}` : weightDelta.toFixed(1)} кг
              </span>
            )}
          </div>
        )}

        {loadingMeas ? (
          <div className="flex justify-center py-6">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : measurements.length === 0 ? (
          <div className="p-6 bg-surface-card border border-outline rounded-2xl text-center text-xs text-on-surface-subtle">
            Ще немає записів антропометрії
          </div>
        ) : (
          <div className="space-y-2">
            {measurements.map((m) => (
              <div
                key={m.id}
                onClick={() => openEditMeasurement(m)}
                className="p-3.5 bg-surface-card border border-outline hover:border-outline-strong rounded-2xl flex items-start justify-between gap-2 text-xs cursor-pointer transition"
              >
                <div className="space-y-1.5 min-w-0">
                  <p className="font-mono font-semibold text-on-surface tabular-nums">
                    {new Date(m.measurement_date + 'T00:00:00').toLocaleDateString('uk-UA')}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-on-surface-muted">
                    {m.weight_kg != null && (
                      <span>
                        Вага:{' '}
                        <b className="font-mono text-on-surface tabular-nums">
                          {formatNum(m.weight_kg)} кг
                        </b>
                      </span>
                    )}
                    {m.body_fat_percent != null && (
                      <span>
                        Жир:{' '}
                        <b className="font-mono text-on-surface tabular-nums">
                          {formatNum(m.body_fat_percent)}%
                        </b>
                      </span>
                    )}
                    {m.chest_cm != null && (
                      <span>
                        Груди:{' '}
                        <span className="font-mono tabular-nums">{formatNum(m.chest_cm)} см</span>
                      </span>
                    )}
                    {m.waist_cm != null && (
                      <span>
                        Талія:{' '}
                        <span className="font-mono tabular-nums">{formatNum(m.waist_cm)} см</span>
                      </span>
                    )}
                    {m.hips_cm != null && (
                      <span>
                        Стегна:{' '}
                        <span className="font-mono tabular-nums">{formatNum(m.hips_cm)} см</span>
                      </span>
                    )}
                    {m.arm_cm != null && (
                      <span>
                        Рука:{' '}
                        <span className="font-mono tabular-nums">{formatNum(m.arm_cm)} см</span>
                      </span>
                    )}
                    {m.thigh_cm != null && (
                      <span>
                        Стегно:{' '}
                        <span className="font-mono tabular-nums">{formatNum(m.thigh_cm)} см</span>
                      </span>
                    )}
                    {m.calf_cm != null && (
                      <span>
                        Ікра:{' '}
                        <span className="font-mono tabular-nums">{formatNum(m.calf_cm)} см</span>
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteMeasurement(m.id, e)}
                  className="h-7 w-7 flex items-center justify-center rounded-lg text-on-surface-dim hover:text-danger transition flex-shrink-0"
                  title="Видалити"
                  aria-label="Видалити замір"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <PopupModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title={isEditingExisting ? 'Редагувати замір' : 'Новий замір'}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-on-surface-muted mb-1">Дата</label>
            <button
              type="button"
              onClick={() => setIsDatePickerOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2.5 bg-surface border border-outline hover:border-outline-strong rounded-xl text-sm text-on-surface transition"
            >
              <span>
                {new Date(mDate + 'T00:00:00').toLocaleDateString('uk-UA', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </span>
              <Calendar className="h-4 w-4 text-on-surface-muted" strokeWidth={1.5} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {[
              ['Вага (кг)', weightKg, setWeightKg],
              ['Жир (%)', bodyFat, setBodyFat],
              ['Груди (см)', chest, setChest],
              ['Талія (см)', waist, setWaist],
              ['Стегна (см)', hips, setHips],
              ['Рука (см)', arm, setArm],
              ['Стегно (см)', thigh, setThigh],
              ['Ікра (см)', calf, setCalf],
            ].map(([label, val, setter]: any) => (
              <div key={label}>
                <label className="block text-[11px] text-on-surface-subtle mb-1">{label}</label>
                <input
                  type="number"
                  step="0.1"
                  value={val}
                  onChange={(e) => setter(e.target.value)}
                  placeholder="—"
                  className="w-full px-3 py-2 bg-surface border border-outline focus:border-primary focus:outline-none rounded-xl font-mono text-sm text-on-surface tabular-nums placeholder:text-on-surface-dim transition"
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleSaveMeasurement}
            disabled={saving}
            className="w-full py-3 rounded-xl font-semibold text-sm bg-primary hover:opacity-90 text-on-primary disabled:opacity-50 transition inline-flex items-center justify-center gap-2"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
                <span>Збереження...</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4" strokeWidth={2} />
                <span>Зберегти замір</span>
              </>
            )}
          </button>
        </div>
      </PopupModal>

      <CalendarPickerModal
        isOpen={isDatePickerOpen}
        onClose={() => setIsDatePickerOpen(false)}
        selected={new Date(mDate + 'T00:00:00')}
        onSelect={(d) => {
          const iso = toLocalDateStr(d);
          setMDate(iso);
          populateFormForDate(iso);
        }}
        zIndex={520}
      />
    </div>
  );
};
