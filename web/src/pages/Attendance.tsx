import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import {
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  GraduationCap,
  Grid3x3,
  Info,
  OctagonX,
  RefreshCw,
  TrendingUp,
  TriangleAlert,
  UserX,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { GroupMeters, Heatmap, HeroBanner, KpiTile, LEVEL, rateLevel, TrendChart } from "../components/AttendanceCharts";
import { useToast } from "../components/overlay";
import { Badge, Button, Card, CardHeader, EmptyState, PageLoader } from "../components/ui";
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

function SyncButton({ onDark }: { onDark?: boolean }) {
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
    <Button
      variant="secondary"
      icon={<RefreshCw className="size-4" />}
      loading={sync.isPending}
      onClick={() => sync.mutate()}
      className={onDark ? "bg-white/10! text-white! ring-white/25! hover:bg-white/20!" : undefined}
    >
      {t("attendance.sync")}
    </Button>
  );
}

// ------------------------------------------------------------------ dashboard

export function AttendancePage() {
  const { t, locale, lang } = useI18n();
  const user = useUser();
  const { data, isLoading } = useQuery({
    queryKey: ["attendance", "summary"],
    queryFn: () => api.get<AttendanceSummary>("/api/attendance/summary"),
  });
  if (isLoading || !data) return <PageLoader />;
  const tot = data.totals;
  // Browsers lack Uzbek month names ("2026 M12 3"), so Uzbek gets a numeric date.
  const todayLabel =
    lang === "uz"
      ? data.today.split("-").reverse().join(".")
      : new Date(`${data.today}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <HeroBanner
        title={t("attendance.title")}
        subtitle={
          <>
            <p>{t("attendance.today_is", { date: todayLabel })}</p>
            <p className="mt-0.5 text-indigo-200/80">
              {data.last_sync ? t("attendance.last_sync", { when: relativeTime(data.last_sync, t, locale) }) : t("attendance.never_synced")}
            </p>
          </>
        }
        rate={tot.rate}
        rateLabel={t("attendance.hero_label")}
        rateHint={t("attendance.hero_hint")}
        actions={user.is_admin && <SyncButton onDark />}
      />

      {!data.groups.length ? (
        <Card>
          <EmptyState icon={<CalendarCheck className="size-6" />} title={t("attendance.empty_groups")} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-5">
            <KpiTile
              tone="indigo"
              icon={<GraduationCap className="size-[18px]" />}
              label={t("attendance.kpi_students")}
              value={tot.students.toLocaleString()}
              hint={t("attendance.kpi_students_hint", { n: tot.groups })}
            />
            <KpiTile
              tone="sky"
              icon={<CalendarDays className="size-[18px]" />}
              label={t("attendance.kpi_held")}
              value={tot.held.toLocaleString()}
              hint={t("attendance.kpi_held_hint", { n: tot.pairs_today })}
            />
            <KpiTile
              tone="rose"
              icon={<UserX className="size-[18px]" />}
              label={t("attendance.kpi_missed")}
              value={tot.absent.toLocaleString()}
              hint={t("attendance.kpi_missed_hint", { n: tot.students ? (tot.absent / tot.students).toFixed(1) : "0", e: tot.excused })}
            />
            <KpiTile
              tone="amber"
              icon={<TriangleAlert className="size-[18px]" />}
              label={t("attendance.kpi_warning")}
              value={tot.warning}
              hint={t("attendance.kpi_warning_hint", { n: data.limits.warn })}
            />
            <KpiTile
              className="col-span-2 xl:col-span-1"
              tone="red"
              icon={<OctagonX className="size-[18px]" />}
              label={t("attendance.kpi_expel")}
              value={tot.expel}
              hint={t("attendance.kpi_expel_hint", { n: data.limits.expel })}
            />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader title={t("attendance.trend")} subtitle={t("attendance.trend_hint")} icon={<TrendingUp className="size-[18px]" />} />
              <div className="px-4 py-4">
                <TrendChart data={data.daily} />
              </div>
            </Card>
            <Card className="lg:col-span-2">
              <CardHeader title={t("attendance.heatmap")} subtitle={t("attendance.heatmap_hint")} icon={<Grid3x3 className="size-[18px]" />} />
              <div className="px-5 py-4">
                <Heatmap cells={data.heatmap} />
              </div>
            </Card>
          </div>

          <div className="mt-6">
            <GroupMeters groups={data.groups} limits={data.limits} />
          </div>

          <Card className="mt-6">
            <CardHeader title={t("attendance.at_risk")} icon={<TriangleAlert className="size-[18px]" />} />
            {!data.at_risk.length ? (
              <p className="px-5 py-6 text-sm text-slate-500">{t("attendance.at_risk_none")}</p>
            ) : (
              <>
              <ul className="divide-y divide-slate-100 md:hidden">
                {data.at_risk.map((s) => (
                  <li
                    key={s.id}
                    className={clsx("border-l-4 px-4 py-3", s.status === "expel" ? "border-l-red-500" : s.status === "warning" ? "border-l-amber-400" : "border-l-transparent")}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={`/students/${s.id}`} className="block truncate font-medium text-slate-900">
                          {s.full_name}
                        </Link>
                        <Link to={`/attendance/${s.group.id}`} className="text-xs text-slate-500">
                          {s.group.name}
                        </Link>
                      </div>
                      <StatusBadge status={s.status} />
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-sm tabular">
                      <span className="font-medium text-slate-900">
                        {s.absent} <span className="text-slate-400">/ {data.limits.expel}</span>
                      </span>
                      <div className="flex-1">
                        <LimitBar figures={s} full />
                      </div>
                      <span className={rateTone(s.rate)}>{percent(s.rate)}</span>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto md:block">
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
                      <tr
                        key={s.id}
                        className={clsx(
                          "border-l-4 hover:bg-slate-50/60",
                          s.status === "expel" ? "border-l-red-500" : s.status === "warning" ? "border-l-amber-400" : "border-l-transparent",
                        )}
                      >
                        <td className="py-3 pr-4 pl-4 font-medium text-slate-900">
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
              </>
            )}
          </Card>
        </>
      )}
    </>
  );
}

export function LimitBar({ figures, full }: { figures: Pick<AttendanceFigures, "limit_used" | "status">; full?: boolean }) {
  return (
    <div className={clsx("h-1.5 overflow-hidden rounded-full bg-slate-100", full ? "w-full" : "w-28")}>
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

  const setMark = (lessonId: number, studentId: number, status: MarkStatus | null) => {
    if (!data.can_edit) return;
    const k = key(lessonId, studentId);
    const before = marks.get(k) ?? null;
    if (before === status) return;
    setMarks((prev) => {
      const next = new Map(prev);
      if (status) next.set(k, status);
      else next.delete(k);
      return next;
    });
    save.mutate({ lesson_id: lessonId, student_id: studentId, status, before });
  };
  const cycle = (lessonId: number, studentId: number) => setMark(lessonId, studentId, NEXT[marks.get(key(lessonId, studentId)) ?? ""]);

  const rates = data.students.map((s) => (figures.get(s.id) ?? s).rate).filter((r): r is number => r !== null);
  const groupRate = rates.length ? rates.reduce((x, y) => x + y, 0) / rates.length : null;
  const all = data.students.map((s) => figures.get(s.id) ?? s);
  const totalA = all.reduce((n, f) => n + f.absent, 0);
  const totalE = all.reduce((n, f) => n + f.excused, 0);
  const countWarn = all.filter((f) => f.status === "warning").length;
  const countExpel = all.filter((f) => f.status === "expel").length;

  const weekCount = (studentId: number, status: MarkStatus) =>
    data.lessons.reduce((n, l) => n + (marks.get(key(l.id, studentId)) === status ? 1 : 0), 0);
  const sinceIso = data.semester.start ?? data.range.first;
  const since = sinceIso ? `${dayMonth(sinceIso)}.${sinceIso.slice(0, 4)}` : "—";
  const weekLabel = isCurrentWeek ? t("attendance.week_total") : t("attendance.week_head", { range: `${dayMonth(data.week.start)}–${dayMonth(data.week.end)}` });
  // Semester figures stay pinned to the right on wide screens while the days scroll.
  const pinned = "xl:sticky xl:right-0 xl:shadow-[-10px_0_12px_-10px_rgba(15,23,42,0.25)]";
  const semGrid = "grid grid-cols-[5.25rem_4rem_3.5rem_minmax(5.5rem,auto)] items-center gap-x-3";

  return (
    <>
      <Link to="/attendance" className="mb-3 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" />
        {t("attendance.back")}
      </Link>
      <HeroBanner
        title={data.group.name}
        subtitle={t("attendance.limits", { warn: data.limits.warn, expel: data.limits.expel })}
        rate={groupRate}
        rateLabel={t("attendance.avg_rate")}
        rateHint={t("attendance.hero_hint")}
      >
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:flex sm:flex-wrap sm:items-center sm:gap-x-8 sm:gap-y-3">
          <p className="col-span-2 text-xs font-semibold tracking-wider text-indigo-200 uppercase">
            {t("attendance.total")} · {t("attendance.since", { date: since })}
          </p>
          {[
            [t("attendance.kpi_students"), data.students.length, "bg-indigo-300"],
            [t("attendance.col_held"), data.held, "bg-sky-300"],
            [t("attendance.col_absent"), totalA, "bg-red-400"],
            [t("attendance.col_excused"), totalE, "bg-blue-300"],
            [t("attendance.status_warning"), countWarn, "bg-amber-300"],
            [t("attendance.status_expel"), countExpel, "bg-red-500"],
          ].map(([label, value, dot]) => (
            <div key={String(label)} className="flex items-center gap-2">
              <span className={clsx("size-2 rounded-full", dot)} />
              <dt className="text-indigo-200">{label}</dt>
              <dd className="font-semibold tabular">{value}</dd>
            </div>
          ))}
        </dl>
      </HeroBanner>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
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
            <p className="ml-3 text-sm font-semibold text-slate-800 tabular">
              {dayMonth(data.week.start)} – {dayMonth(data.week.end)}
            </p>
          </div>
          {data.can_edit ? (
            <div className="hidden items-center gap-3 text-[13px] text-slate-500 md:flex">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-6 items-center justify-center rounded bg-red-100 text-xs font-semibold text-red-700">A</span>
                {t("attendance.col_absent")}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-flex size-6 items-center justify-center rounded bg-blue-100 text-xs font-semibold text-blue-800">E</span>
                {t("attendance.col_excused")}
              </span>
              <span className="hidden md:inline">{t("attendance.legend")}</span>
            </div>
          ) : (
            <Badge tone="gray">
              <Eye className="size-3.5" />
              {t("attendance.read_only")}
            </Badge>
          )}
        </div>
        <p className="flex items-start gap-2 border-b border-slate-100 bg-indigo-50/50 px-5 py-2 text-[13px] text-slate-600">
          <Info className="mt-0.5 size-4 shrink-0 text-indigo-500" />
          {t("attendance.cols_note", { week: weekLabel, date: since, n: data.held })}
        </p>

        {!data.students.length ? (
          <EmptyState icon={<CalendarCheck className="size-6" />} title={t("attendance.no_students")} />
        ) : (
          <>
          <MobileJournal
            key={`${groupId}:${data.week.start}`}
            data={data}
            days={days}
            marks={marks}
            figures={figures}
            onSet={setMark}
            weekday={weekday}
            dayMonth={dayMonth}
          />
          <div className="hidden overflow-x-auto md:block">
            <table className="text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="bg-[#1E1B4B] text-indigo-100">
                  <th rowSpan={2} className="sticky left-0 z-10 min-w-56 bg-[#1E1B4B] py-2 pr-4 pl-5 text-left font-semibold text-white">
                    {t("attendance.col_student")}
                  </th>
                  {days.map((d) => (
                    <th
                      key={d.date}
                      colSpan={d.lessons.length}
                      className={clsx(
                        "border-l border-white/10 px-2 py-2 text-center font-medium whitespace-nowrap",
                        d.date === data.today && "bg-indigo-500 text-white",
                      )}
                    >
                      {weekday(d.date)} <span className="tabular">{dayMonth(d.date)}</span>
                      {d.date === data.today && <span className="ml-1 font-semibold">· {t("attendance.today")}</span>}
                    </th>
                  ))}
                  <th colSpan={2} className="border-l border-white/10 bg-[#312E81] px-2 py-2 text-center font-semibold whitespace-nowrap text-white">
                    {weekLabel}
                  </th>
                  <th className={clsx(pinned, "z-10 border-l border-white/10 bg-[#1E1B4B] px-4 py-2 text-left whitespace-nowrap")}>
                    <span className="font-semibold text-white">{t("attendance.total")}</span>
                    <span className="ml-1.5 font-normal text-indigo-200">
                      · {t("attendance.since", { date: since })} · {t("attendance.semester_held", { n: data.held })}
                    </span>
                  </th>
                </tr>
                <tr className="bg-indigo-50">
                  {days.flatMap((d) =>
                    d.lessons.map((l, i) => (
                      <th
                        key={l.id}
                        title={lessonTitle(l, t)}
                        className={clsx(
                          "w-14 cursor-help px-1 py-1.5 text-center align-top font-normal",
                          i === 0 && "border-l border-indigo-100",
                          d.date === data.today && "bg-indigo-100",
                        )}
                      >
                        <span className="block font-semibold text-indigo-900">P{l.period}</span>
                        <span className="block text-[10px] text-slate-400 tabular">{l.starts}</span>
                        <span className="block max-w-14 truncate text-[10px] text-slate-500">{shortSubject(l.subject)}</span>
                      </th>
                    )),
                  )}
                  <th title={t("attendance.col_absent")} className="w-11 border-l border-indigo-100 bg-indigo-100/60 px-1 py-1.5 text-center">
                    <span className="inline-flex size-6 items-center justify-center rounded bg-red-100 text-xs font-semibold text-red-700">A</span>
                  </th>
                  <th title={t("attendance.col_excused")} className="w-11 bg-indigo-100/60 px-1 py-1.5 text-center">
                    <span className="inline-flex size-6 items-center justify-center rounded bg-blue-100 text-xs font-semibold text-blue-800">E</span>
                  </th>
                  <th className={clsx(pinned, "z-10 border-l border-indigo-100 bg-indigo-50 px-4 py-1.5 font-medium text-indigo-900")}>
                    <div className={clsx(semGrid, "text-left text-[11px] leading-tight")}>
                      <span>{t("attendance.col_absent")} <span className="font-normal text-slate-400">/ {data.limits.expel}</span></span>
                      <span className="text-right">{t("attendance.col_excused")}</span>
                      <span className="text-center">{t("attendance.col_rate")}</span>
                      <span>{t("attendance.col_status")}</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular">
                {data.students.map((s, idx) => {
                  const f = figures.get(s.id) ?? s;
                  return (
                    <tr key={s.id} className="group">
                      <td
                        className={clsx(
                          "sticky left-0 z-10 border-l-4 bg-white py-1.5 pr-4 pl-4 group-hover:bg-slate-50",
                          f.status === "expel" ? "border-l-red-500" : f.status === "warning" ? "border-l-amber-400" : "border-l-transparent",
                        )}
                      >
                        <Link to={`/students/${s.id}`} className="flex items-center gap-2 hover:text-brand-700">
                          <span className="w-5 text-right text-xs text-slate-400">{idx + 1}</span>
                          <span className={clsx("truncate font-medium", f.status === "expel" ? "text-red-700" : f.status === "warning" ? "text-amber-700" : "text-slate-900")}>
                            {s.full_name}
                          </span>
                        </Link>
                      </td>
                      {days.flatMap((d, di) =>
                        d.lessons.map((l, i) => {
                          const m = marks.get(key(l.id, s.id));
                          return (
                            <td
                              key={l.id}
                              className={clsx(
                                "p-0.5 text-center",
                                i === 0 && "border-l border-slate-200",
                                d.date === data.today ? "bg-indigo-50/70" : di % 2 === 1 && "bg-slate-50/70",
                              )}
                            >
                              <button
                                type="button"
                                disabled={!data.can_edit}
                                onClick={() => cycle(l.id, s.id)}
                                aria-label={`${s.full_name} · ${dayMonth(d.date)} P${l.period}: ${m ?? "—"}`}
                                className={clsx(
                                  "h-8 w-12 rounded-md text-sm font-semibold transition-colors",
                                  m === "absent" && "bg-red-100 text-red-700 hover:bg-red-200",
                                  m === "excused" && "bg-blue-100 text-blue-800 hover:bg-blue-200",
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
                      {(["absent", "excused"] as const).map((st, i) => {
                        const n = weekCount(s.id, st);
                        return (
                          <td
                            key={st}
                            className={clsx(
                              "bg-indigo-50/40 px-1 text-center",
                              i === 0 && "border-l border-slate-200",
                              !n ? "text-slate-300" : st === "absent" ? "font-semibold text-red-700" : "font-semibold text-blue-800",
                            )}
                          >
                            {n || "·"}
                          </td>
                        );
                      })}
                      <td className={clsx(pinned, "z-10 border-l border-slate-200 bg-white px-4 py-1.5 group-hover:bg-slate-50")}>
                        <div className={semGrid}>
                          <div title={t("attendance.limits", { warn: data.limits.warn, expel: data.limits.expel })}>
                            <span className={clsx("font-semibold", f.status === "expel" ? "text-red-700" : f.status === "warning" ? "text-amber-700" : "text-slate-900")}>
                              {f.absent}
                            </span>
                            <span className="text-xs text-slate-400"> / {data.limits.expel}</span>
                            <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={clsx("h-full rounded-full", f.status === "expel" ? "bg-red-500" : f.status === "warning" ? "bg-amber-500" : "bg-emerald-500")}
                                style={{ width: `${Math.round(f.limit_used * 100)}%` }}
                              />
                            </div>
                          </div>
                          <span className={clsx("text-right", f.excused ? "text-blue-800" : "text-slate-400")}>{f.excused}</span>
                          <span className={clsx("justify-self-center rounded-md px-1.5 py-0.5 text-center text-xs font-semibold", LEVEL[rateLevel(f.rate)].pill)}>
                            {percent(f.rate)}
                          </span>
                          {f.status === "ok" ? (
                            <span className="text-xs text-slate-400">{t("attendance.status_ok")}</span>
                          ) : (
                            <span>
                              <StatusBadge status={f.status} />
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!data.lessons.length && <p className="px-5 py-6 text-sm text-slate-500">{t("attendance.no_lessons")}</p>}
          </div>
          </>
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ phone view

type Day = { date: string; lessons: Lesson[] };

/** Today: the pair that has started most recently; other days: the first pair. */
function defaultLesson(day: Day | undefined, today: string): number | undefined {
  if (!day) return undefined;
  if (day.date !== today) return day.lessons[0]?.id;
  const now = new Date().toTimeString().slice(0, 5);
  const started = day.lessons.filter((l) => l.starts && l.starts <= now);
  return (started[started.length - 1] ?? day.lessons[0])?.id;
}

const PICK: { status: MarkStatus | null; on: string }[] = [
  { status: null, on: "bg-emerald-50 text-emerald-700" },
  { status: "absent", on: "bg-red-500 text-white" },
  { status: "excused", on: "bg-blue-500 text-white" },
];

/** Phones: one pair at a time, with big present / A / E buttons per student. */
function MobileJournal({
  data,
  days,
  marks,
  figures,
  onSet,
  weekday,
  dayMonth,
}: {
  data: AttendanceWeek;
  days: Day[];
  marks: Map<string, MarkStatus>;
  figures: Map<number, AttendanceFigures>;
  onSet: (lessonId: number, studentId: number, status: MarkStatus | null) => void;
  weekday: (iso: string) => string;
  dayMonth: (iso: string) => string;
}) {
  const { t } = useI18n();
  const [date, setDate] = useState(() => (days.some((d) => d.date === data.today) ? data.today : days[0]?.date));
  const day = days.find((d) => d.date === date) ?? days[0];
  const [lessonId, setLessonId] = useState(() => defaultLesson(day, data.today));
  const lesson = day?.lessons.find((l) => l.id === lessonId) ?? day?.lessons[0];

  if (!day || !lesson) return <p className="px-4 py-6 text-sm text-slate-500 md:hidden">{t("attendance.no_lessons")}</p>;

  const statusOf = (studentId: number) => marks.get(key(lesson.id, studentId)) ?? null;
  const countA = data.students.filter((s) => statusOf(s.id) === "absent").length;
  const countE = data.students.filter((s) => statusOf(s.id) === "excused").length;
  const chip = "flex shrink-0 flex-col items-center rounded-xl px-3 py-2 ring-1 ring-inset transition-colors";

  return (
    <div className="md:hidden">
      <div className="flex gap-2 overflow-x-auto px-4 pt-3 pb-2 [scrollbar-width:none]">
        {days.map((d) => {
          const active = d.date === day.date;
          const isToday = d.date === data.today;
          const missed = d.lessons.reduce((n, l) => n + data.students.filter((s) => marks.get(key(l.id, s.id)) === "absent").length, 0);
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => {
                setDate(d.date);
                setLessonId(defaultLesson(d, data.today));
              }}
              className={clsx(
                chip,
                "min-w-[3.75rem]",
                active ? "bg-[#1E1B4B] text-white ring-transparent" : isToday ? "bg-indigo-50 text-indigo-800 ring-indigo-200" : "bg-white text-slate-600 ring-slate-200",
              )}
            >
              <span className="text-[11px] font-medium opacity-80">{isToday ? t("attendance.today") : weekday(d.date)}</span>
              <span className="text-sm font-semibold tabular">{dayMonth(d.date)}</span>
              <span className={clsx("mt-0.5 h-1.5 w-1.5 rounded-full", missed ? (active ? "bg-red-300" : "bg-red-500") : "bg-transparent")} />
            </button>
          );
        })}
      </div>

      <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
        {day.lessons.map((l) => {
          const active = l.id === lesson.id;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => setLessonId(l.id)}
              className={clsx(chip, "min-w-[4.5rem]", active ? "bg-indigo-600 text-white ring-transparent" : "bg-white text-slate-700 ring-slate-200")}
            >
              <span className="text-sm font-semibold">P{l.period}</span>
              <span className={clsx("text-[11px] tabular", active ? "text-indigo-100" : "text-slate-400")}>{l.starts}</span>
              <span className={clsx("max-w-[5.5rem] truncate text-[11px]", active ? "text-indigo-100" : "text-slate-500")}>{shortSubject(l.subject)}</span>
            </button>
          );
        })}
      </div>

      <div className="mx-4 mb-3 rounded-xl bg-indigo-50 px-4 py-3">
        <p className="text-sm font-semibold text-indigo-950">
          {t("attendance.pair", { n: lesson.period })} · <span className="tabular">{lesson.starts}–{lesson.ends}</span>
        </p>
        {lesson.details.map((d, i) => (
          <p key={i} className="mt-0.5 text-[13px] text-slate-600">
            {d.subject}
            {d.sub && ` [${d.sub}]`}
            {(d.teacher || d.room) && <span className="text-slate-400"> · {[d.teacher, d.room].filter(Boolean).join(" · ")}</span>}
          </p>
        ))}
        <div className="mt-2 flex gap-4 text-[13px] tabular">
          <span className="text-emerald-700">
            <Check className="mr-1 inline size-3.5" />
            {data.students.length - countA - countE}
          </span>
          <span className="font-medium text-red-700">A {countA}</span>
          <span className="font-medium text-blue-800">E {countE}</span>
        </div>
      </div>

      <ul className="divide-y divide-slate-100 border-t border-slate-100">
        {data.students.map((s, idx) => {
          const f = figures.get(s.id) ?? s;
          const m = statusOf(s.id);
          return (
            <li
              key={s.id}
              className={clsx(
                "flex items-center gap-3 border-l-4 py-2.5 pr-3 pl-3",
                f.status === "expel" ? "border-l-red-500" : f.status === "warning" ? "border-l-amber-400" : "border-l-transparent",
              )}
            >
              <div className="min-w-0 flex-1">
                <Link
                  to={`/students/${s.id}`}
                  className={clsx(
                    "block truncate text-sm font-medium",
                    f.status === "expel" ? "text-red-700" : f.status === "warning" ? "text-amber-700" : "text-slate-900",
                  )}
                >
                  <span className="mr-1 text-xs font-normal text-slate-400">{idx + 1}</span>
                  {s.full_name}
                </Link>
                <p className="mt-0.5 text-xs text-slate-500 tabular">
                  {t("attendance.col_absent")} {f.absent}/{data.limits.expel} · <span className={LEVEL[rateLevel(f.rate)].text}>{percent(f.rate)}</span>
                </p>
              </div>
              <div role="group" aria-label={s.full_name} className="flex shrink-0 overflow-hidden rounded-lg ring-1 ring-slate-200">
                {PICK.map(({ status, on }) => (
                  <button
                    key={status ?? "present"}
                    type="button"
                    disabled={!data.can_edit}
                    aria-pressed={m === status}
                    aria-label={status === null ? t("attendance.present") : status === "absent" ? t("attendance.col_absent") : t("attendance.col_excused")}
                    onClick={() => onSet(lesson.id, s.id, status)}
                    className={clsx(
                      "flex h-10 w-11 items-center justify-center border-l border-slate-200 text-sm font-semibold transition-colors first:border-l-0",
                      m === status ? on : "bg-white text-slate-400 active:bg-slate-100",
                      !data.can_edit && m !== status && "opacity-50",
                    )}
                  >
                    {status === null ? <Check className="size-4" /> : status === "absent" ? t("attendance.absent_short") : t("attendance.excused_short")}
                  </button>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
