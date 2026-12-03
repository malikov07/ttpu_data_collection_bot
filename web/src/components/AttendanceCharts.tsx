/** Building blocks of the attendance dashboard: banner, KPI tiles, trend line, heatmap, group meters.
 *
 * Colours follow the Google Sheets journal: navy → indigo banner, green / amber / red for status
 * (always with a label or icon, never colour alone), red for A and blue for E.
 */
import clsx from "clsx";
import { ArrowDownWideNarrow, ArrowDownAZ, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "../i18n";
import type { AttendanceSummary } from "../lib/types";
import { Card, CardHeader, Input } from "./ui";

// ------------------------------------------------------------------ shared

/** Attendance thresholds for colour: ≥ 85% good, ≥ 70% watch, below that poor. */
export function rateLevel(rate: number | null): "none" | "good" | "watch" | "poor" {
  if (rate === null) return "none";
  return rate >= 0.85 ? "good" : rate >= 0.7 ? "watch" : "poor";
}

export const LEVEL = {
  none: { bar: "bg-slate-300", track: "bg-slate-100", text: "text-slate-400", pill: "bg-slate-100 text-slate-500" },
  good: { bar: "bg-emerald-500", track: "bg-emerald-100", text: "text-emerald-700", pill: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  watch: { bar: "bg-amber-400", track: "bg-amber-100", text: "text-amber-700", pill: "bg-amber-50 text-amber-800 ring-amber-600/25" },
  poor: { bar: "bg-red-500", track: "bg-red-100", text: "text-red-700", pill: "bg-red-50 text-red-700 ring-red-600/20" },
} as const;

export const pct = (rate: number | null, digits = 0) => (rate === null ? "—" : `${(rate * 100).toFixed(digits)}%`);

/** Width of an element, kept up to date (charts draw in real pixels so text and strokes stay crisp). */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

// ------------------------------------------------------------------ banner & tiles

export function HeroBanner({
  title,
  subtitle,
  rate,
  rateLabel,
  rateHint,
  actions,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  rate: number | null;
  rateLabel: string;
  rateHint?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="relative mb-6 overflow-hidden rounded-2xl bg-gradient-to-br from-[#1E1B4B] via-[#312E81] to-[#4F46E5] text-white shadow-pop">
      {/* soft light shapes */}
      <div className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full bg-white/8 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-28 left-1/3 size-72 rounded-full bg-indigo-400/20 blur-3xl" />
      <div className="relative flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          {subtitle && <div className="mt-2 text-sm text-indigo-100/90">{subtitle}</div>}
          {actions && <div className="mt-5 flex flex-wrap gap-2">{actions}</div>}
        </div>
        <div className="shrink-0 lg:text-right">
          <p className="text-xs font-semibold tracking-wider text-indigo-200 uppercase">{rateLabel}</p>
          <p className="mt-1 text-5xl leading-none font-semibold tracking-tight sm:text-6xl">{pct(rate, 1)}</p>
          {rateHint && <p className="mt-2 text-sm text-indigo-200">{rateHint}</p>}
        </div>
      </div>
      {children && <div className="relative border-t border-white/10 bg-black/10 px-6 py-4 sm:px-8">{children}</div>}
    </div>
  );
}

type TileTone = "indigo" | "sky" | "rose" | "amber" | "red" | "emerald";
const TILE: Record<TileTone, { chip: string; accent: string }> = {
  indigo: { chip: "bg-indigo-50 text-indigo-600", accent: "bg-indigo-500" },
  sky: { chip: "bg-sky-50 text-sky-600", accent: "bg-sky-500" },
  rose: { chip: "bg-rose-50 text-rose-600", accent: "bg-rose-500" },
  amber: { chip: "bg-amber-50 text-amber-600", accent: "bg-amber-400" },
  red: { chip: "bg-red-50 text-red-600", accent: "bg-red-500" },
  emerald: { chip: "bg-emerald-50 text-emerald-600", accent: "bg-emerald-500" },
};

export function KpiTile({
  label,
  value,
  hint,
  icon,
  tone,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon: ReactNode;
  tone: TileTone;
  className?: string;
}) {
  return (
    <Card className={clsx("relative overflow-hidden p-4 sm:p-5", className)}>
      <div className={clsx("absolute inset-x-0 top-0 h-1", TILE[tone].accent)} />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-slate-500">{label}</p>
        <span className={clsx("flex size-9 shrink-0 items-center justify-center rounded-lg", TILE[tone].chip)}>{icon}</span>
      </div>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  );
}

// ------------------------------------------------------------------ trend

export function TrendChart({ data }: { data: AttendanceSummary["daily"] }) {
  const { t } = useI18n();
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 290;
  const pad = { top: 12, right: 12, bottom: 26, left: 40 };

  const geo = useMemo(() => {
    if (!data.length || width < 50) return null;
    const lowest = Math.min(...data.map((d) => d.rate));
    const lo = Math.max(0, Math.floor((lowest - 0.05) * 10) / 10);
    const step = 1 - lo > 0.5 ? 0.2 : 0.1;
    const ticks: number[] = [];
    for (let v = 1; v >= lo - 1e-9; v -= step) ticks.push(Math.round(v * 100) / 100);
    const innerW = width - pad.left - pad.right;
    const innerH = H - pad.top - pad.bottom;
    const x = (i: number) => pad.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
    const y = (v: number) => pad.top + ((1 - v) / (1 - lo || 1)) * innerH;
    const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.rate).toFixed(1)}`).join(" ");
    const area = `${line} L${x(data.length - 1).toFixed(1)},${y(lo)} L${x(0).toFixed(1)},${y(lo)} Z`;
    return { lo, ticks, x, y, line, area, innerW };
  }, [data, width]);

  if (!data.length) return <p className="py-16 text-center text-sm text-slate-400">{t("attendance.trend_empty")}</p>;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!geo) return;
    const box = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - box.left;
    let best = 0;
    for (let i = 1; i < data.length; i++) if (Math.abs(geo.x(i) - px) < Math.abs(geo.x(best) - px)) best = i;
    setHover(best);
  };
  const h = hover !== null ? data[hover] : null;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(width / 70))));

  return (
    <div ref={ref} className="relative">
      {geo && (
        <svg
          width={width}
          height={H}
          className="block touch-none select-none"
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={t("attendance.trend")}
        >
          {geo.ticks.map((v) => (
            <g key={v}>
              <line x1={pad.left} x2={width - pad.right} y1={geo.y(v)} y2={geo.y(v)} stroke="#e7e7e7" strokeWidth={1} />
              <text x={pad.left - 8} y={geo.y(v)} dy="0.32em" textAnchor="end" className="fill-slate-500 text-[11px] tabular">
                {Math.round(v * 100)}%
              </text>
            </g>
          ))}
          <path d={geo.area} fill="#4F46E5" fillOpacity={0.1} />
          <path d={geo.line} fill="none" stroke="#4F46E5" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {data.map((d, i) =>
            // the last date is always shown; drop a regular one that would touch it
            (i % labelEvery === 0 && geo.x(data.length - 1) - geo.x(i) >= 64) || i === data.length - 1 ? (
              <text
                key={d.date}
                x={geo.x(i)}
                y={H - 6}
                textAnchor={i === data.length - 1 ? "end" : i === 0 ? "start" : "middle"}
                className="fill-slate-500 text-[11px] tabular"
              >
                {ddmm(d.date)}
              </text>
            ) : null,
          )}
          {/* the latest day, labelled */}
          {hover === null && (
            <circle cx={geo.x(data.length - 1)} cy={geo.y(data[data.length - 1].rate)} r={4} fill="#4F46E5" stroke="#fff" strokeWidth={2} />
          )}
          {h && hover !== null && (
            <g>
              <line x1={geo.x(hover)} x2={geo.x(hover)} y1={pad.top} y2={H - pad.bottom} stroke="#c2c2c2" strokeWidth={1} />
              <circle cx={geo.x(hover)} cy={geo.y(h.rate)} r={5} fill="#4F46E5" stroke="#fff" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {h && hover !== null && geo && (
        <div
          className="pointer-events-none absolute top-2 z-10 rounded-lg bg-slate-900 px-3 py-2 text-xs whitespace-nowrap text-white shadow-pop"
          style={{ left: Math.min(Math.max(geo.x(hover) - 70, 0), width - 160) }}
        >
          <p className="text-base font-semibold tabular">{pct(h.rate, 1)}</p>
          <p className="text-slate-300">
            {ddmm(h.date)} · {t("attendance.trend_tip", { pairs: h.pairs, absent: h.absent, excused: h.excused })}
          </p>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ heatmap

// One hue, light → dark (more missed = darker).
const HEAT = ["#eef2ff", "#e0e7ff", "#c7d2fe", "#a5b4fc", "#818cf8", "#6366f1", "#4f46e5", "#4338ca", "#3730a3"];

export function Heatmap({ cells }: { cells: AttendanceSummary["heatmap"] }) {
  const { t } = useI18n();
  const [hover, setHover] = useState<string | null>(null);
  if (!cells.length) return <p className="py-16 text-center text-sm text-slate-400">{t("attendance.trend_empty")}</p>;
  const days = [...new Set(cells.map((c) => c.weekday))].sort();
  const periods = [...new Set(cells.map((c) => c.period))].sort((a, b) => a - b);
  const byKey = new Map(cells.map((c) => [`${c.weekday}:${c.period}`, c]));
  const max = Math.max(0.0001, ...cells.map((c) => c.share));
  const weekdays = t("attendance.weekdays").split(",");
  const color = (share: number) => HEAT[Math.min(HEAT.length - 1, Math.round((share / max) * (HEAT.length - 1)))];

  return (
    <div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `2.25rem repeat(${periods.length}, minmax(0, 1fr))` }}>
        <span />
        {periods.map((p) => (
          <span key={p} className="pb-1 text-center text-[11px] font-medium text-slate-500">
            P{p}
          </span>
        ))}
        {days.map((d) => (
          <div key={d} className="contents">
            <span className="flex items-center text-[11px] font-medium text-slate-500">{weekdays[d]}</span>
            {periods.map((p) => {
              const c = byKey.get(`${d}:${p}`);
              const k = `${d}:${p}`;
              if (!c) return <span key={p} className="h-9 rounded-md bg-slate-50" />;
              return (
                <span
                  key={p}
                  tabIndex={0}
                  onPointerEnter={() => setHover(k)}
                  onPointerLeave={() => setHover(null)}
                  onFocus={() => setHover(k)}
                  onBlur={() => setHover(null)}
                  aria-label={`${weekdays[d]} P${p}: ${pct(c.share, 1)}`}
                  className={clsx("relative h-9 rounded-md transition-transform outline-none", hover === k && "z-10 scale-110 ring-2 ring-slate-900/70")}
                  style={{ background: color(c.share) }}
                >
                  {hover === k && (
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-pop">
                      <b className="text-sm tabular">{pct(c.share, 1)}</b>
                      <span className="ml-1.5 text-slate-300">
                        {weekdays[d]} · P{p} · {t("attendance.heatmap_tip", { missed: c.missed, seats: c.seats })}
                      </span>
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-2 text-[11px] text-slate-500">
        <span>{t("attendance.less")}</span>
        <span className="flex h-2 flex-1 overflow-hidden rounded-full">
          {HEAT.map((c) => (
            <span key={c} className="flex-1" style={{ background: c }} />
          ))}
        </span>
        <span className="tabular">
          {t("attendance.more")} ({pct(max, 0)})
        </span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ group meters

export function GroupMeters({ groups, limits }: { groups: AttendanceSummary["groups"]; limits: AttendanceSummary["limits"] }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"worst" | "name">("worst");
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = groups.filter((g) => !q || g.name.toLowerCase().includes(q));
    return sort === "name"
      ? [...list].sort((a, b) => a.name.localeCompare(b.name))
      : [...list].sort((a, b) => (a.rate ?? 2) - (b.rate ?? 2) || a.name.localeCompare(b.name));
  }, [groups, query, sort]);

  return (
    <Card>
      <CardHeader
        title={t("attendance.groups_title")}
        subtitle={t("attendance.limits", { warn: limits.warn, expel: limits.expel })}
        actions={
          <div className="flex rounded-lg bg-slate-100 p-0.5" role="group">
            {(
              [
                ["worst", t("attendance.sort_worst"), <ArrowDownWideNarrow key="w" className="size-3.5" />],
                ["name", t("attendance.sort_name"), <ArrowDownAZ key="n" className="size-3.5" />],
              ] as const
            ).map(([k, label, icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSort(k)}
                aria-pressed={sort === k}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  sort === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
                )}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
        }
      />
      {groups.length > 6 && (
        <div className="border-b border-slate-100 px-5 py-3">
          <div className="relative max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("attendance.groups_search")} className="pl-9" />
          </div>
        </div>
      )}
      {!rows.length ? (
        <p className="px-5 py-6 text-sm text-slate-500">{t("attendance.no_match")}</p>
      ) : (
        <ul className="grid max-h-[34rem] overflow-y-auto xl:grid-cols-2 xl:divide-x xl:divide-slate-100">
          {rows.map((g) => {
            const level = LEVEL[rateLevel(g.rate)];
            return (
              <li key={g.id} className="border-b border-slate-100">
                <Link to={`/attendance/${g.id}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-indigo-50/40 sm:gap-4 sm:px-5">
                  <div className="w-24 shrink-0 sm:w-28">
                    <p className="font-semibold text-slate-900 group-hover:text-indigo-700">{g.name}</p>
                    <p className="text-xs text-slate-500">{t("attendance.students_n", { n: g.students })}</p>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={clsx("h-2.5 overflow-hidden rounded-full", level.track)}>
                      <div className={clsx("h-full rounded-full", level.bar)} style={{ width: `${Math.round((g.rate ?? 0) * 100)}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {g.expel > 0 && (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-700">
                          {t("attendance.status_expel")} · {g.expel}
                        </span>
                      )}
                      {g.warning > 0 && (
                        <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                          {t("attendance.status_warning")} · {g.warning}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 tabular">
                        {g.absent} A · {g.excused} E · {g.held} {t("attendance.col_held").toLowerCase()}
                      </span>
                    </div>
                  </div>
                  <span className={clsx("w-14 shrink-0 text-right text-lg font-semibold tabular", level.text)}>{pct(g.rate)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
