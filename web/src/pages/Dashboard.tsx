import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Award, CalendarCheck, FileCheck2, GraduationCap, TrendingUp, UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Card, CardHeader, PageHeader, PageLoader } from "../components/ui";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { useUser } from "../lib/auth";
import type { AttendanceSummary, Stats } from "../lib/types";
import { pct } from "../components/AttendanceCharts";

const STAT_TONES = {
  indigo: "bg-indigo-50 text-indigo-600",
  sky: "bg-sky-50 text-sky-600",
  emerald: "bg-emerald-50 text-emerald-600",
  violet: "bg-violet-50 text-violet-600",
} as const;

function StatCard({
  label,
  value,
  icon,
  to,
  tone = "indigo",
}: {
  label: string;
  value: number;
  icon: ReactNode;
  to?: string;
  tone?: keyof typeof STAT_TONES;
}) {
  const body = (
    <Card className="flex h-full flex-col items-start gap-3 p-4 transition-shadow hover:shadow-md sm:flex-row sm:items-center sm:gap-4 sm:p-5">
      <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl sm:size-11 ${STAT_TONES[tone]}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-[13px] leading-snug font-medium text-slate-500 sm:truncate">{label}</p>
        <p className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900 tabular">{value.toLocaleString()}</p>
      </div>
    </Card>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

function RegistrationsChart({ data }: { data: Stats["per_day"] }) {
  const { locale, lang, t } = useI18n();
  const max = Math.max(1, ...data.map((d) => d.count));
  const total = data.reduce((s, d) => s + d.count, 0);
  if (total === 0) return <p className="py-16 text-center text-sm text-slate-400">{t("dashboard.no_data")}</p>;
  // Browsers lack Uzbek month names ("M11 4"), so Uzbek gets dd.mm.
  const label = (iso: string) =>
    lang === "uz"
      ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}`
      : new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" });
  return (
    <div>
      <div className="flex h-44 items-end gap-[3px]">
        {data.map((d) => (
          <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
            <div
              className="min-h-[2px] rounded-t-[3px] bg-brand-500/85 transition-colors group-hover:bg-brand-700"
              style={{ height: `${(d.count / max) * 100}%` }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-[11px] whitespace-nowrap text-white group-hover:block">
              {label(d.date)}: <b className="tabular">{d.count}</b>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-slate-400 tabular">
        <span>{label(data[0].date)}</span>
        <span>{label(data[Math.floor(data.length / 2)].date)}</span>
        <span>{label(data[data.length - 1].date)}</span>
      </div>
    </div>
  );
}

function DocumentsBreakdown({ docs }: { docs: Stats["documents"] }) {
  const { t } = useI18n();
  const rows = [
    { key: "complete", label: t("dashboard.docs_complete"), value: docs.complete, color: "bg-emerald-500", filter: "complete" },
    { key: "no_photo", label: t("dashboard.docs_no_photo"), value: docs.no_photo, color: "bg-amber-400", filter: "missing" },
    { key: "no_cv", label: t("dashboard.docs_no_cv"), value: docs.no_cv, color: "bg-orange-400", filter: "missing" },
    { key: "no_address", label: t("dashboard.docs_no_address"), value: docs.no_address, color: "bg-rose-400", filter: "missing" },
    { key: "no_school_cert", label: t("dashboard.docs_no_school_cert"), value: docs.no_school_cert, color: "bg-red-400", filter: "missing" },
  ];
  const total = Math.max(1, docs.complete + Math.max(docs.no_photo, docs.no_cv, docs.no_address, docs.no_school_cert));
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
        <div className="bg-emerald-500" style={{ width: `${(docs.complete / total) * 100}%` }} />
      </div>
      <ul className="mt-5 space-y-1">
        {rows.map((r) => (
          <li key={r.key}>
            <Link
              to={`/students?docs=${r.filter}`}
              className="-mx-2 flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5 text-slate-600">
                <span className={`size-2.5 rounded-full ${r.color}`} />
                {r.label}
              </span>
              <span className="font-medium text-slate-900 tabular">{r.value}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The sheet-style banner: attendance at a glance, linking to the full dashboard. */
function AttendanceStrip() {
  const { t } = useI18n();
  const { data } = useQuery({
    queryKey: ["attendance", "summary"],
    queryFn: () => api.get<AttendanceSummary>("/api/attendance/summary"),
  });
  if (!data || !data.groups.length) return null;
  const tot = data.totals;
  const items: [string, number, string][] = [
    [t("attendance.kpi_held"), tot.held, "bg-sky-300"],
    [t("attendance.kpi_missed"), tot.absent, "bg-red-400"],
    [t("attendance.status_warning"), tot.warning, "bg-amber-300"],
    [t("attendance.status_expel"), tot.expel, "bg-red-500"],
  ];
  return (
    <Link
      to="/attendance"
      className="group relative mb-6 block overflow-hidden rounded-2xl bg-gradient-to-br from-[#1E1B4B] via-[#312E81] to-[#4F46E5] p-6 text-white shadow-pop"
    >
      <div className="pointer-events-none absolute -top-20 -right-10 size-60 rounded-full bg-white/8 blur-2xl" />
      <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider text-indigo-200 uppercase">{t("attendance.hero_label")}</p>
          <p className="mt-1 text-5xl leading-none font-semibold tracking-tight">{pct(tot.rate, 1)}</p>
          <p className="mt-2 inline-flex items-center gap-1 text-sm text-indigo-200 group-hover:text-white">
            {t("attendance.open")} <ArrowRight className="size-3.5" />
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-3 text-sm">
          {items.map(([label, value, dot]) => (
            <div key={label} className="flex items-center gap-2">
              <span className={`size-2 rounded-full ${dot}`} />
              <dt className="text-indigo-200">{label}</dt>
              <dd className="ml-auto pl-3 font-semibold tabular">{value.toLocaleString()}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Link>
  );
}

export function DashboardPage() {
  const { t } = useI18n();
  const user = useUser();
  const { data, isLoading } = useQuery({ queryKey: ["stats"], queryFn: () => api.get<Stats>("/api/stats") });
  if (isLoading || !data) return <PageLoader />;

  const firstName = (user.name || user.username).split(/\s/)[0];
  const subtitle = user.sees_all
    ? t("dashboard.subtitle_all")
    : user.tutor_groups.length
      ? t("dashboard.subtitle_tutor", { groups: user.tutor_groups.map((g) => g.name).join(", ") })
      : t("dashboard.subtitle_groups", { groups: user.leader_groups.map((g) => g.name).join(", ") });
  const maxGroup = Math.max(1, ...data.by_group.map((g) => g.students));
  const genderTotal = data.gender.male + data.gender.female || 1;

  return (
    <>
      <PageHeader title={t("dashboard.welcome", { name: firstName })} subtitle={subtitle} />

      {data.certificates.pending > 0 && (
        <Link
          to="/certificates"
          className="mb-4 flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 transition-colors hover:bg-amber-100/70"
        >
          <Award className="size-5 shrink-0 text-amber-600" />
          <span className="flex-1">{t("dashboard.certs_pending", { n: data.certificates.pending })}</span>
          <span className="inline-flex items-center gap-1 font-medium">
            {t("dashboard.review")} <ArrowRight className="size-3.5" />
          </span>
        </Link>
      )}

      <AttendanceStrip />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard tone="indigo" label={t("dashboard.students")} value={data.students} icon={<GraduationCap className="size-5" />} to="/students" />
        <StatCard tone="sky" label={t("dashboard.groups")} value={data.groups} icon={<UsersRound className="size-5" />} to="/groups" />
        <StatCard tone="emerald" label={t("dashboard.today")} value={data.today} icon={<CalendarCheck className="size-5" />} />
        <StatCard tone="violet" label={t("dashboard.week")} value={data.last_7_days} icon={<TrendingUp className="size-5" />} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={t("dashboard.registrations")} />
          <div className="p-5">
            <RegistrationsChart data={data.per_day} />
          </div>
        </Card>
        <Card>
          <CardHeader title={t("dashboard.documents")} icon={<FileCheck2 className="size-[18px]" />} />
          <div className="p-5">
            <DocumentsBreakdown docs={data.documents} />
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title={t("dashboard.by_group")}
            actions={
              <Link to="/groups" className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-700 hover:text-brand-800">
                {t("dashboard.view_all")} <ArrowRight className="size-3.5" />
              </Link>
            }
          />
          <ul className="max-h-[22rem] divide-y divide-slate-100 overflow-y-auto">
            {data.by_group.map((g) => (
              <li key={g.id}>
                <Link to={`/students?group_id=${g.id}`} className="flex items-center gap-4 px-5 py-2.5 hover:bg-slate-50">
                  <span className="w-24 shrink-0 text-sm font-medium text-slate-800">{g.name}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-brand-500" style={{ width: `${(g.students / maxGroup) * 100}%` }} />
                  </div>
                  <span className="w-10 text-right text-sm text-slate-600 tabular">{g.students}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title={t("dashboard.gender")} />
          <div className="space-y-4 p-5">
            {(["male", "female"] as const).map((g) => (
              <div key={g}>
                <div className="mb-1.5 flex justify-between text-sm">
                  <span className="text-slate-600">{t(`gender.${g}`)}</span>
                  <span className="font-medium text-slate-900 tabular">
                    {data.gender[g]} <span className="font-normal text-slate-400">· {Math.round((data.gender[g] / genderTotal) * 100)}%</span>
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={g === "male" ? "h-full rounded-full bg-brand-500" : "h-full rounded-full bg-rose-400"}
                    style={{ width: `${(data.gender[g] / genderTotal) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
