"""Attendance journal: weekly grid per group, marks, summary, EduPage sync.

Who may do what:
- admins: everything, in every group; only they can start a sync by hand;
- tutors: view and mark the groups they look after;
- group leaders: view and mark their own group only.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.db import repo
from app.db.models import Attendance, AttendanceStatus, Group, Lesson, Student
from app.services import attendance as svc
from app.services.prefs import load_prefs
from app.web.deps import DB, AdminUser, SettingsDep, StaffUser

router = APIRouter(prefix="/api/attendance", tags=["attendance"])

MAX_MARKS_PER_REQUEST = 1000


def _lesson_json(x: Lesson) -> dict:
    return {
        "id": x.id, "date": x.date.isoformat(), "period": x.period, "starts": x.starts, "ends": x.ends,
        "subject": x.subject, "details": x.details or [],
    }


def _limits(prefs) -> dict:
    return {"warn": prefs.warn_limit, "expel": prefs.expel_limit}


async def _group_students(session: DB, group_id: int) -> list[Student]:
    return list((await session.scalars(select(Student).where(Student.group_id == group_id).order_by(Student.full_name))).all())


@router.get("/groups/{group_id}")
async def group_week(group_id: int, user: StaffUser, session: DB, settings: SettingsDep, week: date | None = None) -> dict:
    group = await session.get(Group, group_id)
    if group is None or not user.access.can_view_group(group_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "group_not_found")
    today = svc.local_today(settings)
    prefs = await load_prefs(session, settings)
    anchor = week or today
    monday = anchor - timedelta(days=anchor.weekday())
    sunday = monday + timedelta(days=6)

    lessons = list(
        (await session.scalars(
            select(Lesson).where(Lesson.group_id == group_id, Lesson.date >= monday, Lesson.date <= sunday)
            .order_by(Lesson.date, Lesson.period)
        )).all()
    )
    students = await _group_students(session, group_id)
    marks = []
    if lessons and students:
        rows = await session.scalars(
            select(Attendance).where(
                Attendance.lesson_id.in_([x.id for x in lessons]),
                Attendance.student_id.in_([s.id for s in students]),
            )
        )
        marks = [{"lesson_id": m.lesson_id, "student_id": m.student_id, "status": m.status.value} for m in rows.all()]
    figures = await svc.figures_for(session, students, today)
    span = select(Lesson.date).where(Lesson.group_id == group_id)
    first = await session.scalar(span.order_by(Lesson.date).limit(1))
    last = await session.scalar(span.order_by(Lesson.date.desc()).limit(1))
    held = (await svc.held_by_group(session, [group_id], today)).get(group_id, 0)
    return {
        "group": {"id": group.id, "name": group.name},
        "today": today.isoformat(),
        "week": {"start": monday.isoformat(), "end": sunday.isoformat()},
        "range": {"first": first.isoformat() if first else None, "last": last.isoformat() if last else None},
        "lessons": [_lesson_json(x) for x in lessons],
        "students": [
            {"id": s.id, "full_name": s.full_name, **figures[s.id].as_dict(prefs)} for s in students
        ],
        "marks": marks,
        "held": held,
        "semester": {
            "start": prefs.semester_start.isoformat() if prefs.semester_start else None,
            "end": prefs.semester_end.isoformat() if prefs.semester_end else None,
        },
        "limits": _limits(prefs),
        "can_edit": user.access.can_edit_group(group_id),
    }


class MarkIn(BaseModel):
    lesson_id: int
    student_id: int
    status: Literal["absent", "excused"] | None  # None = present (clears the mark)


class MarksIn(BaseModel):
    marks: list[MarkIn] = Field(min_length=1, max_length=MAX_MARKS_PER_REQUEST)


@router.put("/marks")
async def put_marks(body: MarksIn, user: StaffUser, session: DB, settings: SettingsDep) -> dict:
    lesson_ids = {m.lesson_id for m in body.marks}
    student_ids = {m.student_id for m in body.marks}
    lessons = {x.id: x for x in (await session.scalars(select(Lesson).where(Lesson.id.in_(lesson_ids)))).all()}
    students = {s.id: s for s in (await session.scalars(select(Student).where(Student.id.in_(student_ids)))).all()}
    for m in body.marks:
        lesson, student = lessons.get(m.lesson_id), students.get(m.student_id)
        # Same answer for "missing" and "not yours".
        if lesson is None or not user.access.can_view_group(lesson.group_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "lesson_not_found")
        if not user.access.can_edit_group(lesson.group_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "access_denied")
        if student is None or student.group_id != lesson.group_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, {"error": "student_not_in_group"})

    existing = {
        (a.lesson_id, a.student_id): a
        for a in (
            await session.scalars(
                select(Attendance).where(Attendance.lesson_id.in_(lesson_ids), Attendance.student_id.in_(student_ids))
            )
        ).all()
    }
    changes: dict[int, list[str]] = {}  # group id -> lines for the activity log
    for m in body.marks:
        key = (m.lesson_id, m.student_id)
        row = existing.get(key)
        before = row.status.value if row else None
        if before == m.status:
            continue
        if m.status is None:
            await session.delete(row)
            existing.pop(key)
        elif row is None:
            existing[key] = row = Attendance(
                lesson_id=m.lesson_id, student_id=m.student_id, status=AttendanceStatus(m.status), marked_by=user.username
            )
            session.add(row)
        else:
            row.status, row.marked_by = AttendanceStatus(m.status), user.username
        lesson, student = lessons[m.lesson_id], students[m.student_id]
        changes.setdefault(lesson.group_id, []).append(
            f"{student.full_name} · {lesson.date.isoformat()} P{lesson.period}: {before or '—'} → {m.status or '—'}"
        )
    groups = {g.id: g.name for g in (await session.scalars(select(Group).where(Group.id.in_(list(changes))))).all()}
    for gid, lines in changes.items():
        await repo.audit(
            session, user.username, "attendance.mark", entity="group", entity_id=gid,
            summary=f"{groups.get(gid, '?')} · {len(lines)}", details={"changes": lines[:200]},
        )
    await session.commit()

    today = svc.local_today(settings)
    prefs = await load_prefs(session, settings)
    figures = await svc.figures_for(session, list(students.values()), today)
    return {
        "changed": sum(len(v) for v in changes.values()),
        "students": [{"id": sid, **f.as_dict(prefs)} for sid, f in figures.items()],
    }


@router.get("/summary")
async def summary(user: StaffUser, session: DB, settings: SettingsDep) -> dict:
    """Per-group totals, and the students closest to (or over) the limits."""
    today = svc.local_today(settings)
    prefs = await load_prefs(session, settings)
    visible = user.access.visible_group_ids()
    stmt = select(Group).order_by(Group.name)
    stmt = stmt.where(Group.id.in_(visible)) if visible is not None else stmt.where(Group.is_active.is_(True))
    groups = list((await session.scalars(stmt)).all())
    students = list(
        (await session.scalars(select(Student).where(Student.group_id.in_([g.id for g in groups])))).all()
    ) if groups else []
    figures = await svc.figures_for(session, students, today)
    held = await svc.held_by_group(session, [g.id for g in groups], today)
    by_group: dict[int, list[dict]] = {}
    at_risk = []
    names = {g.id: g.name for g in groups}
    for s in students:
        f = figures[s.id].as_dict(prefs)
        by_group.setdefault(s.group_id, []).append(f)
        if f["status"] != "ok" or f["absent"] >= max(1, prefs.warn_limit * 0.8):
            at_risk.append({"id": s.id, "full_name": s.full_name, "group": {"id": s.group_id, "name": names[s.group_id]}, **f})
    at_risk.sort(key=lambda r: (-r["absent"], r["full_name"]))

    def group_row(g: Group) -> dict:
        rows = by_group.get(g.id, [])
        rates = [r["rate"] for r in rows if r["rate"] is not None]
        return {
            "id": g.id, "name": g.name, "students": len(rows), "held": held.get(g.id, 0),
            "absent": sum(r["absent"] for r in rows), "excused": sum(r["excused"] for r in rows),
            "rate": round(sum(rates) / len(rates), 4) if rates else None,
            "warning": sum(r["status"] == "warning" for r in rows), "expel": sum(r["status"] == "expel" for r in rows),
        }

    group_rows = [group_row(g) for g in groups]
    daily, heatmap = await svc.activity(session, {g["id"]: g["students"] for g in group_rows}, today)
    all_rates = [f.as_dict(prefs)["rate"] for f in figures.values()]
    all_rates = [r for r in all_rates if r is not None]
    lessons_today = (
        await session.scalar(
            select(func.count()).select_from(Lesson).where(Lesson.group_id.in_([g.id for g in groups]), Lesson.date == today)
        )
        if groups else 0
    )
    return {
        "today": today.isoformat(),
        "limits": _limits(prefs),
        "totals": {
            "students": len(students),
            "groups": sum(1 for g in group_rows if g["students"]),
            "held": sum(g["held"] for g in group_rows),
            "pairs_today": lessons_today or 0,
            "absent": sum(g["absent"] for g in group_rows),
            "excused": sum(g["excused"] for g in group_rows),
            "rate": round(sum(all_rates) / len(all_rates), 4) if all_rates else None,
            "warning": sum(g["warning"] for g in group_rows),
            "expel": sum(g["expel"] for g in group_rows),
        },
        "daily": daily,
        "heatmap": heatmap,
        "groups": group_rows,
        "at_risk": at_risk[:200],
        "last_sync": await repo.kv_get(session, svc.KV_LAST_SYNC),
    }


@router.post("/sync")
async def sync_now(user: AdminUser, session: DB, settings: SettingsDep) -> dict:
    try:
        report = await svc.sync_lessons(session, settings)
    except svc.edupage.EdupageError as e:
        await session.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, {"error": "edupage_unavailable", "detail": str(e)}) from None
    await repo.kv_set(session, svc.KV_LAST_SYNC, svc.utc_now_iso())
    await repo.audit(session, user.username, "attendance.sync", details=report.as_dict())
    await session.commit()
    return report.as_dict()
