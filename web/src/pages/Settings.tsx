import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CalendarCheck, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "../components/overlay";
import { Button, Card, CardHeader, Field, Input, PageHeader, PageLoader, Switch } from "../components/ui";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { errorMessage } from "../lib/auth";
import type { Prefs, SettingsPayload, SyncReport } from "../lib/types";
import { syncMessage } from "./Attendance";

function ToggleRow({ title, hint, checked, onChange }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-6 px-5 py-4">
      <div>
        <p className="text-sm font-medium text-slate-900">{title}</p>
        <p className="mt-0.5 text-[13px] text-slate-500">{hint}</p>
      </div>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

function PrefsCard({ initial }: { initial: Prefs }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const [prefs, setPrefs] = useState(initial);
  useEffect(() => setPrefs(initial), [initial]);
  const dirty = JSON.stringify(prefs) !== JSON.stringify(initial);

  const save = useMutation({
    mutationFn: (next: Prefs) => api.put<SettingsPayload>("/api/settings", next),
    onSuccess: (data) => {
      qc.setQueryData(["settings"], data);
      toast.success(t("settings.saved"));
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });
  const set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => setPrefs((p) => ({ ...p, [key]: value }));
  const num = (key: "max_document_pages" | "min_student_age" | "max_student_age") => (id: string) => (
    <Input id={id} type="number" inputMode="numeric" value={prefs[key]} onChange={(e) => set(key, Number(e.target.value))} />
  );

  return (
    <Card>
      <CardHeader title={t("settings.bot")} icon={<Bot className="size-[18px]" />} />
      <div className="divide-y divide-slate-100">
        <ToggleRow
          title={t("settings.registration_open")}
          hint={t("settings.registration_open_hint")}
          checked={prefs.registration_open}
          onChange={(v) => set("registration_open", v)}
        />
        <ToggleRow
          title={t("settings.notify_leaders")}
          hint={t("settings.notify_leaders_hint")}
          checked={prefs.notify_leaders}
          onChange={(v) => set("notify_leaders", v)}
        />
        <div className="grid gap-5 px-5 py-5 sm:grid-cols-3">
          <Field label={t("settings.min_age")}>{num("min_student_age")}</Field>
          <Field label={t("settings.max_age")}>{num("max_student_age")}</Field>
          <Field label={t("settings.max_pages")}>{num("max_document_pages")}</Field>
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
        <Button variant="secondary" disabled={!dirty} onClick={() => setPrefs(initial)}>
          {t("action.cancel")}
        </Button>
        <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(prefs)}>
          {t("action.save")}
        </Button>
      </div>
    </Card>
  );
}

type AttendancePrefs = Pick<Prefs, "warn_limit" | "expel_limit" | "semester_start" | "semester_end" | "holidays">;
const pickAttendance = (p: Prefs): AttendancePrefs => ({
  warn_limit: p.warn_limit,
  expel_limit: p.expel_limit,
  semester_start: p.semester_start,
  semester_end: p.semester_end,
  holidays: p.holidays,
});

function AttendanceCard({ initial }: { initial: Prefs }) {
  const { t } = useI18n();
  const toast = useToast();
  const qc = useQueryClient();
  const base = pickAttendance(initial);
  const [form, setForm] = useState(base);
  const [holiday, setHoliday] = useState("");
  useEffect(() => setForm(pickAttendance(initial)), [initial]);
  const dirty = JSON.stringify(form) !== JSON.stringify(base);
  const set = <K extends keyof AttendancePrefs>(key: K, value: AttendancePrefs[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = useMutation({
    mutationFn: (next: AttendancePrefs) => api.put<SettingsPayload>("/api/settings", next),
    onSuccess: (data) => {
      qc.setQueryData(["settings"], data);
      qc.invalidateQueries({ queryKey: ["attendance"] });
      toast.success(t("settings.saved"));
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });
  const sync = useMutation({
    mutationFn: () => api.post<SyncReport>("/api/attendance/sync"),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["attendance"] });
      toast.success(syncMessage(r, t));
    },
    onError: (err) => toast.error(errorMessage(err, t)),
  });
  const addHoliday = () => {
    if (holiday && !form.holidays.includes(holiday)) set("holidays", [...form.holidays, holiday].sort());
    setHoliday("");
  };

  return (
    <Card>
      <CardHeader
        title={t("settings.attendance")}
        subtitle={t("settings.attendance_hint")}
        icon={<CalendarCheck className="size-[18px]" />}
        actions={
          <Button variant="secondary" icon={<RefreshCw className="size-4" />} loading={sync.isPending} onClick={() => sync.mutate()}>
            {t("attendance.sync")}
          </Button>
        }
      />
      <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
        <Field label={t("settings.warn_limit")}>
          {(id) => <Input id={id} type="number" inputMode="numeric" min={1} value={form.warn_limit} onChange={(e) => set("warn_limit", Number(e.target.value))} />}
        </Field>
        <Field label={t("settings.expel_limit")}>
          {(id) => <Input id={id} type="number" inputMode="numeric" min={1} value={form.expel_limit} onChange={(e) => set("expel_limit", Number(e.target.value))} />}
        </Field>
        <Field label={t("settings.semester_start")}>
          {(id) => <Input id={id} type="date" value={form.semester_start ?? ""} onChange={(e) => set("semester_start", e.target.value || null)} />}
        </Field>
        <Field label={t("settings.semester_end")}>
          {(id) => <Input id={id} type="date" value={form.semester_end ?? ""} onChange={(e) => set("semester_end", e.target.value || null)} />}
        </Field>
      </div>
      <div className="border-t border-slate-100 px-5 py-5">
        <p className="text-sm font-medium text-slate-700">{t("settings.holidays")}</p>
        <p className="mt-0.5 mb-3 text-[13px] text-slate-500">{t("settings.holidays_hint")}</p>
        <div className="flex max-w-sm gap-2">
          <Input type="date" aria-label={t("settings.holidays")} value={holiday} onChange={(e) => setHoliday(e.target.value)} />
          <Button variant="secondary" icon={<Plus className="size-4" />} disabled={!holiday} onClick={addHoliday}>
            {t("action.add")}
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {form.holidays.length === 0 && <p className="text-sm text-slate-400">{t("settings.holidays_none")}</p>}
          {form.holidays.map((d) => (
            <span key={d} className="inline-flex items-center gap-1 rounded-md bg-slate-100 py-1 pr-1 pl-2.5 text-sm text-slate-700">
              {`${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`}
              <button
                type="button"
                aria-label={t("action.remove")}
                onClick={() => set("holidays", form.holidays.filter((x) => x !== d))}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
        <Button variant="secondary" disabled={!dirty} onClick={() => setForm(base)}>
          {t("action.cancel")}
        </Button>
        <Button disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(form)}>
          {t("action.save")}
        </Button>
      </div>
    </Card>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const { data } = useQuery({ queryKey: ["settings"], queryFn: () => api.get<SettingsPayload>("/api/settings") });
  if (!data) return <PageLoader />;
  return (
    <>
      <PageHeader title={t("settings.title")} />
      <div className="grid gap-6 xl:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <PrefsCard initial={data.prefs} />
          <AttendanceCard initial={data.prefs} />
        </div>
        <Card className="h-fit">
          <CardHeader title={t("settings.privacy")} icon={<ShieldCheck className="size-[18px]" />} />
          <p className="px-5 py-4 text-sm leading-relaxed text-slate-600">{t("settings.privacy_body")}</p>
        </Card>
      </div>
    </>
  );
}
