import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Folder,
  Search,
  Sparkles,
  User,
} from 'lucide-react';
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
            ? 'border-primary/55 bg-surface-elevated'
            : 'border-outline bg-surface'
        }`}
      >
        <div
          className="p-3 flex items-center cursor-pointer hover:bg-surface-elevated/70 transition"
          onClick={() => onSelect(day)}
        >
          <div
            className={`w-8 h-8 rounded-lg border flex items-center justify-center mr-3 flex-shrink-0 ${
              isNextRecommended
                ? 'bg-primary border-primary text-on-primary'
                : 'bg-surface-elevated border-outline text-on-surface-muted'
            }`}
          >
            {isStandalone ? (
              <ClipboardList className="h-4 w-4" strokeWidth={1.5} />
            ) : isNextRecommended ? (
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Calendar className="h-4 w-4" strokeWidth={1.5} />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <p className="text-sm font-semibold text-on-surface truncate">{day.title}</p>
              {isNextRecommended && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary text-on-primary font-semibold flex-shrink-0">
                  Наступне
                </span>
              )}
            </div>
            {day.description && (
              <p className="text-xs text-on-surface-subtle truncate mt-0.5">{day.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => toggleDayPreview(day.id, e)}
            className="h-8 w-8 rounded-lg text-on-surface-muted hover:text-primary hover:bg-surface-card transition flex items-center justify-center ml-2 flex-shrink-0"
            aria-label={isPreviewOpen ? 'Згорнути превʼю' : 'Показати превʼю'}
          >
            {isPreviewOpen ? (
              <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {isPreviewOpen && (
          <div className="border-t border-outline bg-surface-card/70 p-3">
            <h4 className="text-[11px] font-medium text-on-surface-subtle mb-2">
              Вправи
            </h4>
            {!day.exercises || day.exercises.length === 0 ? (
              <p className="text-xs text-on-surface-subtle">Немає вправ</p>
            ) : (
              <ul className="space-y-1.5">
                {day.exercises.map((ex, idx) => (
                  <li key={idx} className="flex items-center text-sm text-on-surface">
                    <span className="w-5 h-5 rounded-md bg-surface-elevated border border-outline flex items-center justify-center font-mono text-[10px] text-on-surface-muted tabular-nums mr-2 flex-shrink-0">
                      {idx + 1}
                    </span>
                    <span className="truncate">{ex.exercise?.name || 'Невідома вправа'}</span>
                    <span className="ml-auto font-mono text-xs text-on-surface-subtle tabular-nums flex-shrink-0 pl-2">
                      {ex.sets?.length || 0} підх.
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => onSelect(day)}
              className="mt-3 w-full py-2.5 bg-primary hover:opacity-90 text-on-primary rounded-xl text-xs font-semibold transition"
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
        <div className="flex bg-surface border border-outline p-1 rounded-xl gap-1 mb-4 flex-shrink-0">
          <button
            type="button"
            onClick={() => setTab('templates')}
            className={`flex-1 py-2 rounded-lg text-label-sm transition inline-flex items-center justify-center gap-1.5 ${
              tab === 'templates'
                ? 'bg-primary text-on-primary font-semibold'
                : 'text-on-surface-subtle hover:text-on-surface'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" strokeWidth={tab === 'templates' ? 1.75 : 1.5} />
            <span>Шаблони</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('programs')}
            className={`flex-1 py-2 rounded-lg text-label-sm transition inline-flex items-center justify-center gap-1.5 ${
              tab === 'programs'
                ? 'bg-primary text-on-primary font-semibold'
                : 'text-on-surface-subtle hover:text-on-surface'
            }`}
          >
            <Folder className="h-3.5 w-3.5" strokeWidth={tab === 'programs' ? 1.75 : 1.5} />
            <span>Програми</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {tab === 'templates' && (
            <div className="space-y-3">
              <div className="relative">
                <Search
                  className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-subtle pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  placeholder="Пошук..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 bg-surface border border-outline rounded-xl text-sm text-on-surface placeholder:text-on-surface-dim focus:outline-none focus:border-outline-strong transition"
                />
              </div>
              {loadingTemplates ? (
                <div className="flex justify-center py-4">
                  <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              ) : filteredTemplates.length === 0 ? (
                <p className="text-center text-on-surface-subtle text-sm py-4">Шаблонів не знайдено</p>
              ) : (
                <div>{filteredTemplates.map((day) => renderDayItem(day, true))}</div>
              )}
            </div>
          )}

          {tab === 'programs' && (
            <div className="space-y-3">
              {loadingPrograms ? (
                <div className="flex justify-center py-4">
                  <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              ) : sortedPrograms.length === 0 ? (
                <p className="text-center text-on-surface-subtle text-sm py-4">У вас ще немає програм</p>
              ) : (
                sortedPrograms.map((prog) => {
                  const isAssignedToCurrent =
                    studentId != null && prog.assigned_student_id === studentId;
                  return (
                    <div
                      key={prog.id}
                      className={`border rounded-xl overflow-hidden mb-2 ${
                        isAssignedToCurrent
                          ? 'border-primary/45 bg-surface'
                          : 'border-outline bg-surface'
                      }`}
                    >
                      <div
                        className="p-3 flex items-center cursor-pointer hover:bg-surface-elevated/60 transition"
                        onClick={() => toggleProgram(prog.id)}
                      >
                        <div
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center mr-3 flex-shrink-0 ${
                            isAssignedToCurrent
                              ? 'bg-primary border-primary text-on-primary'
                              : 'bg-surface-elevated border-outline text-on-surface-muted'
                          }`}
                        >
                          <Folder className="h-4 w-4" strokeWidth={1.5} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-on-surface truncate">{prog.title}</p>
                          {isAssignedToCurrent ? (
                            <p className="text-[10px] text-on-surface-muted font-medium mt-0.5">
                              Персональна програма учня
                            </p>
                          ) : prog.assigned_student_name ? (
                            <p className="text-[10px] text-on-surface-subtle mt-0.5 inline-flex items-center gap-1">
                              <User className="h-3 w-3" strokeWidth={1.5} />
                              {prog.assigned_student_name}
                            </p>
                          ) : null}
                        </div>
                        <div className="ml-2 text-on-surface-muted flex-shrink-0">
                          {expandedProgramId === prog.id ? (
                            <ChevronUp className="h-4 w-4" strokeWidth={1.75} />
                          ) : (
                            <ChevronDown className="h-4 w-4" strokeWidth={1.75} />
                          )}
                        </div>
                      </div>

                      {expandedProgramId === prog.id && (
                        <div className="border-t border-outline bg-surface-card/50 p-2">
                          {loadingProgramDays[prog.id] ? (
                            <div className="flex justify-center py-4">
                              <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                            </div>
                          ) : (programDaysCache[prog.id] || []).length === 0 ? (
                            <p className="text-center text-on-surface-subtle text-sm py-3">
                              Немає тренувань у програмі
                            </p>
                          ) : (
                            <div className="pl-2 border-l border-outline ml-2 mt-1 mb-1">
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
