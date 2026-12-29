import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { NextProgramDayResponse, WorkoutDay, WorkoutProgram } from '../../types';
import { PopupModal } from './PopupModal';

interface TemplateSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (day: WorkoutDay) => void;
  studentId?: number;
  zIndex?: number;
}

export const TemplateSelectorModal: React.FC<TemplateSelectorModalProps> = ({
  isOpen,
  onClose,
  onSelect,
  studentId,
  zIndex = 310,
}) => {
  const [tab, setTab] = useState<'templates' | 'programs'>('templates');
  const [templates, setTemplates] = useState<WorkoutDay[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [search, setSearch] = useState('');

  const [programs, setPrograms] = useState<WorkoutProgram[]>([]);
  const [loadingPrograms, setLoadingPrograms] = useState(false);
  const [nextDayInfo, setNextDayInfo] = useState<NextProgramDayResponse | null>(null);
  const [expandedProgramId, setExpandedProgramId] = useState<number | null>(null);
  const [programDaysCache, setProgramDaysCache] = useState<Record<number, WorkoutDay[]>>({});
  const [loadingProgramDays, setLoadingProgramDays] = useState<Record<number, boolean>>({});
  const [expandedDayId, setExpandedDayId] = useState<number | null>(null);

  const loadProgramDays = async (programId: number) => {
    if (programDaysCache[programId]) return;
    setLoadingProgramDays((prev) => ({ ...prev, [programId]: true }));
    try {
      const days = await api.getProgramDays(programId);
      setProgramDaysCache((prev) => ({ ...prev, [programId]: days }));
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingProgramDays((prev) => ({ ...prev, [programId]: false }));
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setTab('templates');
    setSearch('');
    setExpandedProgramId(null);
    setExpandedDayId(null);
    setNextDayInfo(null);

    setLoadingTemplates(true);
    api
      .getWorkoutDays(false)
      .then(setTemplates)
      .catch(console.error)
      .finally(() => setLoadingTemplates(false));

    setLoadingPrograms(true);
    Promise.all([
      api.getPrograms(),
      studentId
        ? api.getNextProgramDay(studentId).catch(() => null)
        : api.getMyNextProgramDay().catch(() => null),
    ])
      .then(([progs, nextInfo]) => {
        setPrograms(progs);
        setNextDayInfo(nextInfo);
        if (studentId) {
          const assigned = progs.find((p) => p.assigned_student_id === studentId);
          if (assigned) {
            setTab('programs');
            setExpandedProgramId(assigned.id);
            loadProgramDays(assigned.id);
          }
        } else if (nextInfo?.program_id) {
          const ownProg = progs.find((p) => p.id === nextInfo.program_id);
          if (ownProg) {
            setExpandedProgramId(ownProg.id);
            loadProgramDays(ownProg.id);
          }
        }
      })
      .catch(console.error)
      .finally(() => setLoadingPrograms(false));
  }, [isOpen, studentId]);

  const sortedPrograms = useMemo(() => {
    if (!studentId) return programs;
    return [...programs].sort((a, b) => {
      const aMine = a.assigned_student_id === studentId ? 1 : 0;
      const bMine = b.assigned_student_id === studentId ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      const aGeneral = a.assigned_student_id == null ? 1 : 0;
      const bGeneral = b.assigned_student_id == null ? 1 : 0;
      return bGeneral - aGeneral;
    });
  }, [programs, studentId]);

  const toggleProgram = async (programId: number) => {
    if (expandedProgramId === programId) {
      setExpandedProgramId(null);
      return;
    }
    setExpandedProgramId(programId);
    await loadProgramDays(programId);
  };

  const toggleDayPreview = (dayId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedDayId((prev) => (prev === dayId ? null : dayId));
  };

  const filteredTemplates = templates.filter((t) =>
    t.title.toLowerCase().includes(search.toLowerCase())
  );

  const renderDayItem = (day: WorkoutDay, isStandalone: boolean) => {
    const isPreviewOpen = expandedDayId === day.id;
    const isNextRecommended =
      !isStandalone && nextDayInfo?.next_day_id != null && day.id === nextDayInfo.next_day_id;

    return (
      <div
        key={day.id}
        className={`rounded-xl overflow-hidden mb-2 border transition ${
          isNextRecommended
            ? 'border-teal-500/70 bg-teal-950/30 shadow-sm shadow-teal-900/40'
            : 'border-slate-700 bg-slate-800'
        }`}
      >
        <div
          className="p-3 flex items-center cursor-pointer hover:bg-slate-700/70 transition"
          onClick={() => onSelect(day)}
        >
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm mr-3 flex-shrink-0 ${
              isNextRecommended ? 'bg-teal-500/20 text-teal-300' : 'bg-slate-700'
            }`}
          >
            {isStandalone ? '📋' : isNextRecommended ? '✨' : '📅'}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-sm font-semibold text-white truncate">{day.title}</p>
              {isNextRecommended && (
                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 border border-teal-500/40 font-bold uppercase tracking-wide flex-shrink-0">
                  Наступне
                </span>
              )}
            </div>
            {day.description && (
              <p className="text-xs text-gray-500 truncate mt-0.5">{day.description}</p>
            )}
          </div>
          <button
            onClick={(e) => toggleDayPreview(day.id, e)}
            className="px-2 py-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-slate-600 transition text-xs ml-2 flex-shrink-0"
          >
            {isPreviewOpen ? '▲' : '▼'}
          </button>
        </div>

        {isPreviewOpen && (
          <div className="border-t border-slate-700 bg-slate-900/50 p-3">
            <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
              Вправи:
            </h4>
            {!day.exercises || day.exercises.length === 0 ? (
              <p className="text-xs text-gray-500">Немає вправ</p>
            ) : (
              <ul className="space-y-1.5">
                {day.exercises.map((ex, idx) => (
                  <li key={idx} className="flex items-center text-sm text-gray-300">
                    <span className="w-4 h-4 rounded-full bg-slate-700 flex items-center justify-center text-[10px] mr-2 flex-shrink-0">
                      {idx + 1}
                    </span>
                    <span className="truncate">{ex.exercise?.name || 'Невідома вправа'}</span>
                    <span className="ml-auto text-xs text-gray-500 flex-shrink-0">
                      {ex.sets?.length || 0} підх.
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              onClick={() => onSelect(day)}
              className={`mt-3 w-full py-2 text-white rounded-lg text-sm font-semibold transition ${
                isNextRecommended
                  ? 'bg-teal-600 hover:bg-teal-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              Вибрати цей шаблон
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <PopupModal isOpen={isOpen} onClose={onClose} title="Виберіть шаблон" zIndex={zIndex} expandable>
      <div className="flex flex-col flex-1 min-h-0">
        <div className="flex bg-slate-800 p-1 rounded-xl mb-4 flex-shrink-0">
          <button
            onClick={() => setTab('templates')}
            className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
              tab === 'templates' ? 'bg-slate-700 text-white' : 'text-gray-500'
            }`}
          >
            📋 Шаблони
          </button>
          <button
            onClick={() => setTab('programs')}
            className={`flex-1 py-2 rounded-lg text-xs font-bold transition ${
              tab === 'programs' ? 'bg-slate-700 text-white' : 'text-gray-500'
            }`}
          >
            📂 Програми
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {tab === 'templates' && (
            <div className="space-y-3">
              <input
                type="text"
                placeholder="Пошук..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition"
              />
              {loadingTemplates ? (
                <div className="flex justify-center py-4">
                  <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : filteredTemplates.length === 0 ? (
                <p className="text-center text-gray-500 text-sm py-4">Шаблонів не знайдено</p>
              ) : (
                <div>{filteredTemplates.map((day) => renderDayItem(day, true))}</div>
              )}
            </div>
          )}

          {tab === 'programs' && (
            <div className="space-y-3">
              {loadingPrograms ? (
                <div className="flex justify-center py-4">
                  <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                </div>
              ) : sortedPrograms.length === 0 ? (
                <p className="text-center text-gray-500 text-sm py-4">У вас ще немає програм</p>
              ) : (
                sortedPrograms.map((prog) => {
                  const isAssignedToCurrent =
                    studentId != null && prog.assigned_student_id === studentId;
                  return (
                    <div
                      key={prog.id}
                      className={`border rounded-xl overflow-hidden mb-2 ${
                        isAssignedToCurrent
                          ? 'border-teal-500/50 bg-slate-800'
                          : 'border-slate-700 bg-slate-800'
                      }`}
                    >
                      <div
                        className="p-3 flex items-center cursor-pointer hover:bg-slate-700 transition"
                        onClick={() => toggleProgram(prog.id)}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm mr-3 flex-shrink-0 ${
                            isAssignedToCurrent
                              ? 'bg-teal-500/20 text-teal-300'
                              : 'bg-blue-900/30 text-blue-400'
                          }`}
                        >
                          📂
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{prog.title}</p>
                          {isAssignedToCurrent ? (
                            <p className="text-[10px] text-teal-300 font-semibold mt-0.5">
                              Персональна програма учня
                            </p>
                          ) : prog.assigned_student_name ? (
                            <p className="text-[10px] text-gray-400 mt-0.5">
                              👤 {prog.assigned_student_name}
                            </p>
                          ) : null}
                        </div>
                        <div className="ml-2 text-gray-400 flex-shrink-0">
                          {expandedProgramId === prog.id ? '▲' : '▼'}
                        </div>
                      </div>

                      {expandedProgramId === prog.id && (
                        <div className="border-t border-slate-700 bg-slate-900/30 p-2">
                          {loadingProgramDays[prog.id] ? (
                            <div className="flex justify-center py-4">
                              <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                            </div>
                          ) : (programDaysCache[prog.id] || []).length === 0 ? (
                            <p className="text-center text-gray-500 text-sm py-3">
                              Немає тренувань у програмі
                            </p>
                          ) : (
                            <div className="pl-2 border-l border-slate-700 ml-2 mt-1 mb-1">
                              {(programDaysCache[prog.id] || []).map((day) =>
                                renderDayItem(day, false)
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </PopupModal>
  );
};
