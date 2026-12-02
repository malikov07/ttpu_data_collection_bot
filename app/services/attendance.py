"""Attendance: pairs come from the EduPage timetable; staff mark A (absent) or E (excused).

Rules (the same as the Google Sheets journal):
- a pair that has marks is never changed or removed by a sync;
- past days are final: once a past day has pairs, a sync no longer adds or changes them;
- holidays and days outside the semester get no pairs;
- empty = present. A student gets a warning above ``warn_limit`` missed pairs and is
  up for expulsion at ``expel_limit``. Only unexcused absences count towards the limits.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import Settings
from app.db import repo
from app.db.models import Attendance, AttendanceStatus, Group, Lesson, Student
from app.services import edupage
from app.services.prefs import Prefs, load_prefs

log = logging.getLogger(__name__)

SYNC_EVERY = 3600
KV_LAST_SYNC = "attendance_last_sync"

FetchTimetables = Callable[..., Awaitable[tuple[list[edupage.Week], dict[str, edupage.ParsedTimetable]]]]


def local_today(settings: Settings) -> date:
    try:
        return datetime.now(ZoneInfo(settings.timezone)).date()
    except Exception:  # unknown zone name
        return date.today()


def utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def in_semester(day: date, prefs: Prefs) -> bool:
    if prefs.semester_start and day < prefs.semester_start:
        return False
    if prefs.semester_end and day > prefs.semester_end:
        return False
    return day not in set(prefs.holidays)


# ------------------------------------------------------------------ sync


@dataclass
class SyncReport:
    created: int = 0
    updated: int = 0
    removed: int = 0
    groups: dict[str, str] = field(default_factory=dict)  # group name -> "ok" | "not_in_edupage"
    error: str | None = None

    def as_dict(self) -> dict:
        return {
            "created": self.created, "updated": self.updated, "removed": self.removed,
            "groups": self.groups, "error": self.error,
        }


def _subject(items: list[dict]) -> str:
    names = sorted({i["subject"] for i in items})
    return (names[0] + (" +" if len(names) > 1 else ""))[:200]


async def _marked_ids(session: AsyncSession, lesson_ids: list[int]) -> set[int]:
    if not lesson_ids:
        return set()
    rows = await session.scalars(select(Attendance.lesson_id).where(Attendance.lesson_id.in_(lesson_ids)).distinct())
    return set(rows.all())


async def sync_lessons(
    session: AsyncSession,
    settings: Settings,
    *,
    today: date | None = None,
    fetch: FetchTimetables | None = None,
) -> SyncReport:
    """Bring the pairs of every active group in line with the published timetable."""
    today = today or local_today(settings)
    prefs = await load_prefs(session, settings)
    report = SyncReport()
    groups = list((await session.scalars(select(Group).where(Group.is_active.is_(True)).order_by(Group.name))).all())
    if not groups:
        return report

    # Days outside the semester or on a holiday lose their unmarked pairs, wherever they are.
    outside = [Lesson.date.in_(prefs.holidays)] if prefs.holidays else []
    if prefs.semester_start:
        outside.append(Lesson.date < prefs.semester_start)
    if prefs.semester_end:
        outside.append(Lesson.date > prefs.semester_end)
    if outside:
        stale = (await session.scalars(select(Lesson.id).where(or_(*outside)))).all()
        marked = await _marked_ids(session, list(stale))
        if doomed := [i for i in stale if i not in marked]:
            await session.execute(delete(Lesson).where(Lesson.id.in_(doomed)))
            report.removed += len(doomed)

    since = prefs.semester_start or today - timedelta(days=today.weekday())
    fetch = fetch or edupage.fetch_timetables
    weeks, parsed = await fetch(
        settings.edupage_url, wanted={g.name for g in groups}, since=since, until=prefs.semester_end, today=today
    )
    found = set().union(*(p.classes.keys() for p in parsed.values())) if parsed else set()

    for group in groups:
        if group.name not in found:
            report.groups[group.name] = "not_in_edupage"
            continue
        report.groups[group.name] = "ok"
        # What the timetable says, day by day.
        desired: dict[tuple[date, int], tuple[edupage.Period, list[dict]]] = {}
        covered: set[date] = set()
        for w in weeks:
            tt = parsed.get(w.tt_num)
            slots = tt.classes.get(group.name) if tt else None
            for d in range(tt.days if tt else 0):
                day = w.monday + timedelta(days=d)
                if day < w.start or day > w.end or day < since:
                    continue
                covered.add(day)
                if slots is None or not in_semester(day, prefs):
                    continue
                for p in tt.periods:
                    if items := slots.get((d, p.number)):
                        desired[(day, p.number)] = (p, items)
        if not covered:
            continue

        existing = list(
            (await session.scalars(
                select(Lesson).where(Lesson.group_id == group.id, Lesson.date >= min(covered), Lesson.date <= max(covered))
            )).all()
        )
        existing = [x for x in existing if x.date in covered]
        marked = await _marked_ids(session, [x.id for x in existing])
        past_days = {x.date for x in existing if x.date < today}  # final

        have: set[tuple[date, int]] = set()
        for lesson in existing:
            key = (lesson.date, lesson.period)
            have.add(key)
            if lesson.id in marked or lesson.date < today:
                continue
            if key not in desired:
                await session.delete(lesson)
                report.removed += 1
                continue
            p, items = desired[key]
            if (lesson.starts, lesson.ends, lesson.subject, lesson.details) != (p.starts, p.ends, _subject(items), items):
                lesson.starts, lesson.ends, lesson.subject, lesson.details = p.starts, p.ends, _subject(items), items
                report.updated += 1
        for (day, number), (p, items) in sorted(desired.items(), key=lambda kv: kv[0]):
            if (day, number) in have or day in past_days:
                continue
            session.add(Lesson(
                group_id=group.id, date=day, period=number, starts=p.starts, ends=p.ends,
                subject=_subject(items), details=items,
            ))
            report.created += 1
    return report


async def run_sync(session_factory: async_sessionmaker, settings: Settings, *, actor: str | None = None) -> SyncReport:
    async with session_factory() as session:
        try:
            report = await sync_lessons(session, settings)
        except edupage.EdupageError as e:
            await session.rollback()
            report = SyncReport(error=str(e))
        await repo.kv_set(session, KV_LAST_SYNC, utc_now_iso())
        if actor:
            await repo.audit(session, actor, "attendance.sync", details=report.as_dict())
        await session.commit()
    return report


async def attendance_sync_loop(session_factory: async_sessionmaker, settings: Settings) -> None:
    """Hourly: pull new and changed pairs from EduPage."""
    while True:
        try:
            report = await run_sync(session_factory, settings)
            if report.error:
                log.warning("Attendance sync: %s", report.error)
            elif report.created or report.updated or report.removed:
                log.info("Attendance sync: +%d ~%d -%d pairs", report.created, report.updated, report.removed)
        except Exception:
            log.exception("Attendance sync failed")
        await asyncio.sleep(SYNC_EVERY)


# ------------------------------------------------------------------ figures


@dataclass
class StudentFigures:
    absent: int = 0
    excused: int = 0
    held: int = 0

    def as_dict(self, prefs: Prefs) -> dict:
        missed = self.absent + self.excused
        rate = max(0.0, 1 - missed / self.held) if self.held else None
        status = (
            "expel" if self.absent >= prefs.expel_limit else "warning" if self.absent > prefs.warn_limit else "ok"
        )
        return {
            "absent": self.absent,
            "excused": self.excused,
            "held": self.held,
            "rate": round(rate, 4) if rate is not None else None,
            "limit_used": round(min(1.0, self.absent / prefs.expel_limit), 4),
            "status": status,
        }


async def held_by_group(session: AsyncSession, group_ids: list[int] | None, today: date) -> dict[int, int]:
    q = select(Lesson.group_id, func.count()).where(Lesson.date <= today).group_by(Lesson.group_id)
    if group_ids is not None:
        q = q.where(Lesson.group_id.in_(group_ids))
    return {gid: n for gid, n in (await session.execute(q)).all()}


async def figures_for(
    session: AsyncSession, students: list[Student], today: date
) -> dict[int, StudentFigures]:
    """Missed / excused / held pairs for each student (marks in their current group)."""
    if not students:
        return {}
    held = await held_by_group(session, sorted({s.group_id for s in students}), today)
    out = {s.id: StudentFigures(held=held.get(s.group_id, 0)) for s in students}
    rows = await session.execute(
        select(Attendance.student_id, Attendance.status, func.count())
        .join(Lesson, Lesson.id == Attendance.lesson_id)
        .join(Student, and_(Student.id == Attendance.student_id, Student.group_id == Lesson.group_id))
        .where(Attendance.student_id.in_(list(out)))
        .group_by(Attendance.student_id, Attendance.status)
    )
    for sid, status, n in rows.all():
        if status == AttendanceStatus.ABSENT:
            out[sid].absent = n
        else:
            out[sid].excused = n
    return out


async def activity(
    session: AsyncSession, students_per_group: dict[int, int], today: date, *, days: int = 42
) -> tuple[list[dict], list[dict]]:
    """Attendance by day (last ``days`` days) and missed share by weekday × pair (whole semester).

    A "seat" is one student in one held pair; the rates are 1 - marks / seats.
    """
    group_ids = [g for g, n in students_per_group.items() if n]
    if not group_ids:
        return [], []
    lessons = (
        await session.execute(
            select(Lesson.id, Lesson.group_id, Lesson.date, Lesson.period).where(
                Lesson.group_id.in_(group_ids), Lesson.date <= today
            )
        )
    ).all()
    marks: dict[int, list[int]] = {}  # lesson id -> [absent, excused]
    rows = await session.execute(
        select(Attendance.lesson_id, Attendance.status, func.count())
        .join(Lesson, Lesson.id == Attendance.lesson_id)
        .join(Student, and_(Student.id == Attendance.student_id, Student.group_id == Lesson.group_id))
        .where(Lesson.group_id.in_(group_ids), Lesson.date <= today)
        .group_by(Attendance.lesson_id, Attendance.status)
    )
    for lesson_id, status, n in rows.all():
        marks.setdefault(lesson_id, [0, 0])[0 if status == AttendanceStatus.ABSENT else 1] += n

    since = today - timedelta(days=days - 1)
    by_day: dict[date, list[int]] = {}  # date -> [pairs, seats, absent, excused]
    by_slot: dict[tuple[int, int], list[int]] = {}  # (weekday, period) -> [seats, missed]
    for lesson_id, group_id, day, period in lessons:
        seats = students_per_group[group_id]
        a, e = marks.get(lesson_id, (0, 0))
        if day >= since:
            d = by_day.setdefault(day, [0, 0, 0, 0])
            d[0] += 1
            d[1] += seats
            d[2] += a
            d[3] += e
        s = by_slot.setdefault((day.weekday(), period), [0, 0])
        s[0] += seats
        s[1] += a + e

    daily = [
        {"date": d.isoformat(), "pairs": p, "absent": a, "excused": e, "rate": round(max(0.0, 1 - (a + e) / seats), 4)}
        for d, (p, seats, a, e) in sorted(by_day.items())
        if seats
    ]
    heatmap = [
        {"weekday": wd, "period": p, "seats": seats, "missed": missed, "share": round(missed / seats, 4)}
        for (wd, p), (seats, missed) in sorted(by_slot.items())
        if seats
    ]
    return daily, heatmap
