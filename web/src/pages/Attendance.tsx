import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowLeft, CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Eye, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useToast } from "../components/overlay";
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, PageLoader } from "../components/ui";
import { useI18n, type Translate } from "../i18n";
import { api } from "../lib/api";
import { errorMessage, useUser } from "../lib/auth";
import { relativeTime } from "../lib/format";
import type {
  AttendanceFigures,
  AttendanceStatus,
  AttendanceSummary,
  AttendanceWeek,
  Lesson,
  MarkStatus,
  SyncReport,
} from "../lib/types";

/** Sync result as one line for a toast. */
export function syncMessage(r: SyncReport, t: Translate): string {
  const missing = Object.entries(r.groups)
    .filter(([, v]) => v === "not_in_edupage")
    .map(([k]) => k);
  const line = t("attendance.synced", { created: r.created, updated: r.updated, removed: r.removed });
  return missing.length ? `${line}. ${t("attendance.not_in_edupage", { groups: missing.join(", ") })}` : line;
}

const STATUS_TONE: Record<AttendanceStatus, "green" | "amber" | "red"> = { ok: "green", warning: "amber", expel: "red" };

export function StatusBadge({ status }: { status: AttendanceStatus }) {
  const { t } = useI18n();
  return <Badge tone={STATUS_TONE[status]}>{t(`attendance.status_${status}`)}</Badge>;
}

export function percent(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

function rateTone(rate: number | null): string {
  if (rate === null) return "text-slate-400";
  if (rate >= 0.85) return "text-emerald-700";
  if (rate >= 0.7) return "text-amber-700";
  return "text-red-700";
}

function SyncButton() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const sync = useMutation({
    mutationFn: () => api.post<SyncReport>("/api/attendance/sync"),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["attendance"] });
      toast.success(syncMessage(r, t));
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });
  return (
    <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>
      {t("attendance.sync")}
    </Button>
  );
}

// ------------------------------------------------------------------ summary

export function AttendancePage() {
  const { t, locale } = useI18n();
  const user = useUser();
  const { data, isLoading } = useQuery({
    queryKey: ["attendance", "summary"],
    queryFn: () => api.get<AttendanceSummary>("/api/attendance/summary"),
  });
  if (isLoading || !data) return <PageLoader />;

  const subtitle = (
    <>
      {t("attendance.limits", { warn: data.limits.warn, expel: data.limits.expel })}
      <span className="mx-1.5 text-slate-300">·</span>
      {data.last_sync ? t("attendance.last_sync", { when: relativeTime(data.last_sync, t, locale) }) : t("attendance.never_synced")}
    </>
  );

  return (
    <>
      <PageHeader title={t("attendance.title")} subtitle={subtitle} actions={user.is_admin && <SyncButton />} />

      <Card>
        {!data.groups.length ? (
          <EmptyState icon={<CalendarCheck className="size-6" />} title={t("attendance.empty_groups")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-slate-50/80 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-3 pr-4 pl-5">{t("attendance.col_group")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_students")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_held")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_absent")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_excused")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_rate")}</th>
                  <th className="px-4 py-3">{t("attendance.col_status")}</th>
                  <th className="py-3 pr-5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular">
                {data.groups.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/60">
                    <td className="py-3 pr-4 pl-5 font-medium text-slate-900">
                      <Link to={`/attendance/${g.id}`} className="hover:text-brand-700 hover:underline">
                        {g.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-600">{g.students}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{g.held}</td>
                    <td className="px-4 py-3 text-right text-slate-900">{g.absent}</td>
                    <td className="px-4 py-3 text-right text-slate-600">{g.excused}</td>
                    <td className={clsx("px-4 py-3 text-right font-medium", rateTone(g.rate))}>{percent(g.rate)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {g.expel > 0 && <Badge tone="red">{t("attendance.status_expel")} · {g.expel}</Badge>}
                        {g.warning > 0 && <Badge tone="amber">{t("attendance.status_warning")} · {g.warning}</Badge>}
                        {!g.expel && !g.warning && <Badge tone="green">{t("attendance.status_ok")}</Badge>}
                      </div>
                    </td>
                    <td className="py-3 pr-5 text-right">
                      <Link to={`/attendance/${g.id}`}>
                        <Button variant="secondary" size="sm">
                          {t("attendance.open")}
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="mt-6">
        <CardHeader title={t("attendance.at_risk")} icon={<TriangleAlert className="size-[18px]" />} />
        {!data.at_risk.length ? (
          <p className="px-5 py-6 text-sm text-slate-500">{t("attendance.at_risk_none")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50/80 text-left text-xs font-medium text-slate-500">
                <tr>
                  <th className="py-3 pr-4 pl-5">{t("attendance.col_student")}</th>
                  <th className="px-4 py-3">{t("attendance.col_group")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_absent")}</th>
                  <th className="px-4 py-3">{t("attendance.limit_used")}</th>
                  <th className="px-4 py-3 text-right">{t("attendance.col_rate")}</th>
                  <th className="py-3 pr-5">{t("attendance.col_status")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular">
                {data.at_risk.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60">
                    <td className="py-3 pr-4 pl-5 font-medium text-slate-900">
                      <Link to={`/students/${s.id}`} className="hover:text-brand-700 hover:underline">
                        {s.full_name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <Link to={`/attendance/${s.group.id}`} className="hover:underline">
                        {s.group.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-900">
                      {s.absent} <span className="text-slate-400">/ {data.limits.expel}</span>
                    </td>
                    <td className="px-4 py-3">
                      <LimitBar figures={s} />
                    </td>
                    <td className={clsx("px-4 py-3 text-right", rateTone(s.rate))}>{percent(s.rate)}</td>
                    <td className="py-3 pr-5">
                      <StatusBadge status={s.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

export function LimitBar({ figures }: { figures: Pick<AttendanceFigures, "limit_used" | "status"> }) {
  return (
    <div className="h-1.5 w-28 overflow-hidden rounded-full bg-slate-100">
      <div
        className={clsx(
          "h-full rounded-full",
          figures.status === "expel" ? "bg-red-500" : figures.status === "warning" ? "bg-amber-500" : "bg-emerald-500",
        )}
        style={{ width: `${Math.round(figures.limit_used * 100)}%` }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ weekly grid

const NEXT: Record<string, MarkStatus | null> = { "": "absent", absent: "excused", excused: null };
const key = (lessonId: number, studentId: number) => `${lessonId}:${studentId}`;

function shiftWeek(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function lessonTitle(l: Lesson, t: Translate): string {
  const head = `${t("attendance.pair", { n: l.period })} · ${l.starts}–${l.ends}`;
  const lines = l.details.map((d) =>
    [d.subject + (d.sub ? ` [${d.sub}]` : ""), [d.teacher, d.room].filter(Boolean).join(" · ")].filter(Boolean).join("\n"),
  );
  return [head, ...lines].join("\n\n");
}

/** "Building Planning and Design III (prac)" -> "BPD III" — short enough for a column. */
function shortSubject(subject: string): string {
  const base = subject.replace(/\s*\([^)]*\)\s*\+?$/, "").replace(/\s*\+$/, "").trim();
  if (base.length <= 10) return base;
  const stop = new Set(["and", "of", "the", "in", "to", "for", "on", "a", "an", "with", "&"]);
  let letters = "";
  let tail = "";
  for (const w of base.split(/[\s\-–/,]+/).filter(Boolean)) {
    if (/^(I|II|III|IV|V|VI|VII|VIII|IX|X|\d+)$/i.test(w)) tail += ` ${w.toUpperCase()}`;
    else if (!stop.has(w.toLowerCase())) letters += w[0].toUpperCase();
  }
  return letters.length >= 2 ? letters + tail : `${base.slice(0, 8)}…`;
}

export function AttendanceGroupPage() {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const { groupId } = useParams();
  const [params, setParams] = useSearchParams();
  const week = params.get("week") ?? undefined;

  const queryKey = ["attendance", "group", groupId, week ?? "current"];
  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => api.get<AttendanceWeek>(`/api/attendance/groups/${groupId}`, { week }),
    placeholderData: keepPreviousData,
  });

  // Local marks for instant feedback; the server answer replaces them.
  const [marks, setMarks] = useState<Map<string, MarkStatus>>(new Map());
  const [figures, setFigures] = useState<Map<number, AttendanceFigures>>(new Map());
  useEffect(() => {
    if (!data) return;
    setMarks(new Map(data.marks.map((m) => [key(m.lesson_id, m.student_id), m.status])));
    setFigures(new Map(data.students.map((s) => [s.id, s])));
  }, [data]);

  const save = useMutation({
    mutationFn: (m: { lesson_id: number; student_id: number; status: MarkStatus | null; before: MarkStatus | null }) =>
      api.put<{ students: ({ id: number } & AttendanceFigures)[] }>("/api/attendance/marks", {
        marks: [{ lesson_id: m.lesson_id, student_id: m.student_id, status: m.status }],
      }),
    onSuccess: (r) => {
      setFigures((prev) => {
        const next = new Map(prev);
        for (const s of r.students) next.set(s.id, s);
        return next;
      });
      qc.invalidateQueries({ queryKey: ["attendance", "summary"] });
      qc.invalidateQueries({ queryKey: ["student"] });
    },
    onError: (err, m) => {
      setMarks((prev) => {
        const next = new Map(prev);
        if (m.before) next.set(key(m.lesson_id, m.student_id), m.before);
        else next.delete(key(m.lesson_id, m.student_id));
        return next;
      });
      toast.error(errorMessage(err, t));
    },
  });

  const days = useMemo(() => {
    const out: { date: string; lessons: Lesson[] }[] = [];
    for (const l of data?.lessons ?? []) {
      const last = out[out.length - 1];
      if (last && last.date === l.date) last.lessons.push(l);
      else out.push({ date: l.date, lessons: [l] });
    }
    return out;
  }, [data?.lessons]);

  if (isLoading) return <PageLoader />;
  if (error || !data)
    return (
      <Card>
        <EmptyState icon={<CalendarCheck className="size-6" />} title={errorMessage(error, t)} />
      </Card>
    );

  const go = (to: string | null) => setParams(to ? { week: to } : {}, { replace: true });
  // Own names and numeric dates: browsers lack Uzbek month and weekday names.
  const weekdays = t("attendance.weekdays").split(",");
  const weekday = (iso: string) => weekdays[(new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7];
  const dayMonth = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
  const isCurrentWeek = data.today >= data.week.start && data.today <= data.week.end;

  const cycle = (lessonId: number, studentId: number) => {
    if (!data.can_edit) return;
    const k = key(lessonId, studentId);
    const before = marks.get(k) ?? null;
    const status = NEXT[before ?? ""];
    setMarks((prev) => {
      const next = new Map(prev);
      if (status) next.set(k, status);
      else next.delete(k);
      return next;
    });
    save.mutate({ lesson_id: lessonId, student_id: studentId, status, before });
  };

  const weekAbsent = (studentId: number) =>
    data.lessons.reduce((n, l) => n + (marks.get(key(l.id, studentId)) === "absent" ? 1 : 0), 0);

  return (
    <>
      <Link to="/attendance" className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" />
        {t("attendance.back")}
      </Link>
      <PageHeader
        title={data.group.name}
        subtitle={
          <>
            {t("attendance.limits", { warn: data.limits.warn, expel: data.limits.expel })}
            <span className="mx-1.5 text-slate-300">·</span>
            {t("attendance.col_held")}: <span className="tabular">{data.held}</span>
          </>
        }
        actions={
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" icon={<ChevronLeft className="size-4" />} onClick={() => go(shiftWeek(data.week.start, -7))}>
              <span className="sr-only">{t("attendance.prev_week")}</span>
            </Button>
            <Button variant="secondary" size="sm" icon={<CalendarDays className="size-4" />} disabled={isCurrentWeek} onClick={() => go(null)}>
              {t("attendance.this_week")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => go(shiftWeek(data.week.start, 7))}>
              <span className="sr-only">{t("attendance.next_week")}</span>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <p className="text-sm font-medium text-slate-800 tabular">
            {dayMonth(data.week.start)} – {dayMonth(data.week.end)}
          </p>
          {data.can_edit ? (
            <p className="text-[13px] text-slate-500">{t("attendance.legend")}</p>
          ) : (
            <Badge tone="gray">
              <Eye className="size-3.5" />
              {t("attendance.read_only")}
            </Badge>
          )}
        </div>

        {!data.students.length ? (
          <EmptyState icon={<CalendarCheck className="size-6" />} title={t("attendance.no_students")} />
        ) : (
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="bg-slate-50/80">
                  <th rowSpan={2} className="sticky left-0 z-10 min-w-56 bg-slate-50 py-2 pr-4 pl-5 text-left font-medium">
                    {t("attendance.col_student")}
                  </th>
                  {days.map((d) => (
                    <th
                      key={d.date}
                      colSpan={d.lessons.length}
                      className={clsx(
                        "border-l border-slate-200 px-2 py-1.5 text-center font-medium whitespace-nowrap",
                        d.date === data.today && "bg-brand-50 text-brand-800",
                      )}
                    >
                      {weekday(d.date)} <span className="tabular">{dayMonth(d.date)}</span>
                      {d.date === data.today && <span className="ml-1 font-semibold">· {t("attendance.today")}</span>}
                    </th>
                  ))}
                  <th colSpan={4} className="border-l border-slate-200 px-2 py-1.5 text-center font-medium">
                    {t("attendance.total")}
                  </th>
                </tr>
                <tr className="bg-slate-50/80">
                  {days.flatMap((d) =>
                    d.lessons.map((l, i) => (
                      <th
                        key={l.id}
                        title={lessonTitle(l, t)}
                        className={clsx(
                          "w-14 cursor-help px-1 py-1.5 text-center align-top font-normal",
                          i === 0 && "border-l border-slate-200",
                          d.date === data.today && "bg-brand-50",
                        )}
                      >
                        <span className="block font-semibold text-slate-700">P{l.period}</span>
                        <span className="block text-[10px] text-slate-400 tabular">{l.starts}</span>
                        <span className="block max-w-14 truncate text-[10px] text-slate-500">{shortSubject(l.subject)}</span>
                      </th>
                    )),
                  )}
                  <th className="border-l border-slate-200 px-2 py-1.5 text-right font-medium whitespace-nowrap">
                    {t("attendance.week_total")}
                  </th>
                  <th className="px-2 py-1.5 text-right font-medium">{t("attendance.col_absent")}</th>
                  <th className="px-2 py-1.5 text-right font-medium">{t("attendance.col_excused")}</th>
                  <th className="px-3 py-1.5 text-left font-medium">{t("attendance.col_rate")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular">
                {data.students.map((s, idx) => {
                  const f = figures.get(s.id) ?? s;
                  return (
                    <tr key={s.id} className="group">
                      <td className="sticky left-0 z-10 bg-white py-1.5 pr-4 pl-5 group-hover:bg-slate-50">
                        <Link to={`/students/${s.id}`} className="flex items-center gap-2 hover:text-brand-700">
                          <span className="w-5 text-right text-xs text-slate-400">{idx + 1}</span>
                          <span className={clsx("truncate font-medium", f.status === "expel" ? "text-red-700" : f.status === "warning" ? "text-amber-700" : "text-slate-900")}>
                            {s.full_name}
                          </span>
                        </Link>
                      </td>
                      {days.flatMap((d) =>
                        d.lessons.map((l, i) => {
                          const m = marks.get(key(l.id, s.id));
                          return (
                            <td
                              key={l.id}
                              className={clsx("p-0.5 text-center", i === 0 && "border-l border-slate-200", d.date === data.today && "bg-brand-50/50")}
                            >
                              <button
                                type="button"
                                disabled={!data.can_edit}
                                onClick={() => cycle(l.id, s.id)}
                                aria-label={`${s.full_name} · ${dayMonth(d.date)} P${l.period}: ${m ?? "—"}`}
                                className={clsx(
                                  "h-8 w-12 rounded-md text-sm font-semibold transition-colors",
                                  m === "absent" && "bg-red-100 text-red-700 hover:bg-red-200",
                                  m === "excused" && "bg-amber-100 text-amber-800 hover:bg-amber-200",
                                  !m && "text-slate-300 hover:bg-slate-100",
                                  !data.can_edit && "cursor-default hover:bg-transparent",
                                )}
                              >
                                {m === "absent" ? t("attendance.absent_short") : m === "excused" ? t("attendance.excused_short") : "·"}
                              </button>
                            </td>
                          );
                        }),
                      )}
                      <td className="border-l border-slate-200 px-2 text-right text-slate-600">{weekAbsent(s.id)}</td>
                      <td className="px-2 text-right font-semibold text-slate-900">{f.absent}</td>
                      <td className="px-2 text-right text-slate-600">{f.excused}</td>
                      <td className="px-3">
                        <div className="flex items-center gap-2">
                          <span className={clsx("w-10 text-right text-xs font-medium", rateTone(f.rate))}>{percent(f.rate)}</span>
                          <StatusBadge status={f.status} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!data.lessons.length && <p className="px-5 py-6 text-sm text-slate-500">{t("attendance.no_lessons")}</p>}
          </div>
        )}
      </Card>
    </>
  );
}
