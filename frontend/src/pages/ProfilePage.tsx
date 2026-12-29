import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
        <div className="w-8 h-8 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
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
    <div className="p-4 text-white space-y-5 pb-24">
      <h1 className="text-xl font-bold text-rose-400">👤 Профіль</h1>

      <div className="p-4 bg-slate-900 rounded-2xl space-y-3 text-sm border border-slate-800 shadow-xl">
        <div className="flex justify-between border-b border-slate-800 pb-2">
          <span className="text-gray-400">Telegram ID</span>
          <span className="font-mono text-gray-200">{user?.tg_id || '—'}</span>
        </div>
        <div className="flex justify-between border-b border-slate-800 pb-2">
          <span className="text-gray-400">Ім&apos;я</span>
          <span className="font-semibold text-gray-100">{user?.full_name || '—'}</span>
        </div>
        <div className="flex justify-between border-b border-slate-800 pb-2">
          <span className="text-gray-400">Username</span>
          <span className="text-blue-400">{user?.username ? `@${user.username}` : '—'}</span>
        </div>
        <div className="flex justify-between border-b border-slate-800 pb-2">
          <span className="text-gray-400">Роль</span>
          <span className={user?.is_trainer ? 'text-fuchsia-400 font-bold' : 'text-amber-400 font-bold'}>
            {user?.is_trainer ? 'Тренер' : 'Атлет'}
            {user?.is_admin ? ' · Admin' : ''}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-gray-400">Дата реєстрації</span>
          <span className="text-gray-300">
            {user?.created_at ? new Date(user.created_at).toLocaleDateString('uk-UA') : '—'}
          </span>
        </div>
      </div>

      {/* Заміри тіла */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-gray-300 uppercase tracking-wider">📏 Заміри тіла</h2>
          <button
            onClick={() => {
              const today = getLocalTodayStr();
              setMDate(today);
              populateFormForDate(today);
              setIsAddOpen(true);
            }}
            className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold transition"
          >
            + Замір
          </button>
        </div>

        {latest?.weight_kg != null && (
          <div className="p-4 bg-slate-900 border border-slate-800 rounded-2xl flex items-center justify-between">
            <div>
              <p className="text-xs text-gray-500">Актуальна вага</p>
              <p className="text-2xl font-bold text-white">{formatNum(latest.weight_kg)} кг</p>
            </div>
            {weightDelta !== null && (
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  weightDelta > 0
                    ? 'bg-amber-500/15 text-amber-400'
                    : weightDelta < 0
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-slate-800 text-gray-400'
                }`}
              >
                {weightDelta > 0 ? `+${weightDelta.toFixed(1)}` : weightDelta.toFixed(1)} кг
              </span>
            )}
          </div>
        )}

        {loadingMeas ? (
          <div className="flex justify-center py-6">
            <div className="w-6 h-6 border-2 border-rose-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : measurements.length === 0 ? (
          <div className="p-6 bg-slate-900 border border-slate-800 rounded-2xl text-center text-xs text-gray-500">
            Ще немає записів антропометрії
          </div>
        ) : (
          <div className="space-y-2">
            {measurements.map((m) => (
              <div
                key={m.id}
                onClick={() => openEditMeasurement(m)}
                className="p-3 bg-slate-900 border border-slate-800 hover:border-rose-500/40 rounded-2xl flex items-start justify-between gap-2 text-xs cursor-pointer transition"
              >
                <div className="space-y-1">
                  <p className="font-bold text-white">
                    {new Date(m.measurement_date + 'T00:00:00').toLocaleDateString('uk-UA')}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-gray-400">
                    {m.weight_kg != null && <span>Вага: <b className="text-gray-200">{formatNum(m.weight_kg)} кг</b></span>}
                    {m.body_fat_percent != null && <span>Жир: <b className="text-gray-200">{formatNum(m.body_fat_percent)}%</b></span>}
                    {m.chest_cm != null && <span>Груди: {formatNum(m.chest_cm)} см</span>}
                    {m.waist_cm != null && <span>Талія: {formatNum(m.waist_cm)} см</span>}
                    {m.hips_cm != null && <span>Стегна: {formatNum(m.hips_cm)} см</span>}
                    {m.arm_cm != null && <span>Рука: {formatNum(m.arm_cm)} см</span>}
                    {m.thigh_cm != null && <span>Стегно: {formatNum(m.thigh_cm)} см</span>}
                    {m.calf_cm != null && <span>Ікра: {formatNum(m.calf_cm)} см</span>}
                  </div>
                </div>
                <button
                  onClick={(e) => handleDeleteMeasurement(m.id, e)}
                  className="text-gray-600 hover:text-red-400 px-2 py-1"
                  title="Видалити"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <PopupModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        title={isEditingExisting ? '📏 Редагувати замір' : '📏 Новий замір'}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Дата</label>
            <button
              type="button"
              onClick={() => setIsDatePickerOpen(true)}
              className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-900 border border-slate-800 hover:border-rose-500/50 rounded-xl text-sm text-white transition"
            >
              <span>
                {new Date(mDate + 'T00:00:00').toLocaleDateString('uk-UA', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </span>
              <span className="text-gray-400">📅</span>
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
                <label className="block text-[11px] text-gray-500 mb-1">{label}</label>
                <input
                  type="number"
                  step="0.1"
                  value={val}
                  onChange={(e) => setter(e.target.value)}
                  placeholder="—"
                  className="w-full px-3 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white"
                />
              </div>
            ))}
          </div>
          <button
            onClick={handleSaveMeasurement}
            disabled={saving}
            className="w-full py-3 rounded-2xl font-bold text-sm bg-rose-600 hover:bg-rose-500 disabled:opacity-50 transition"
          >
            {saving ? '⏳ Збереження...' : '✓ Зберегти замір'}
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
