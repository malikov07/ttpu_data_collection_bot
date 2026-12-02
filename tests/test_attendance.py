"""Attendance journal and per-group tutors: EduPage parsing, sync rules, marks, summary,
and what tutors / leaders may see and change."""

from __future__ import annotations

from datetime import date

import pytest

from app.db.models import StaffRole
from app.services import attendance as svc
from app.services import edupage
from app.services.edupage import ParsedTimetable, Period, Week
from tests.test_web import login_as, seed


TODAY = date(2026, 12, 2)  # a Wednesday
PERIODS = [Period(1, "09:00", "10:20"), Period(2, "10:30", "11:50")]
MATH = {"subject": "Mathematics (lec)", "teacher": "A. Karimov", "room": "B201", "sub": ""}
PHYS = {"subject": "Physics (prac)", "teacher": "B. Aliyev", "room": "Lab 3", "sub": "1"}


def fake_edupage(monkeypatch, timetable: dict[str, dict]):
    """Two published weeks (30 Nov and 7 Dec) using the same timetable."""
    weeks = [Week("1", date(2026, 11, 30), date(2026, 11, 30), date(2026, 12, 6)),
             Week("2", date(2026, 12, 7), date(2026, 12, 7), date(2026, 12, 13))]
    parsed = {"1": ParsedTimetable(PERIODS, 6, timetable), "2": ParsedTimetable(PERIODS, 6, timetable)}
    calls = []

    async def fetch(base_url, *, wanted, since, until, today=None):
        calls.append({"wanted": wanted, "since": since, "until": until})
        return weeks, parsed

    monkeypatch.setattr(edupage, "fetch_timetables", fetch)
    return calls


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch):
    monkeypatch.setattr(svc, "local_today", lambda settings: TODAY)


# ------------------------------------------------------------------ EduPage parsing


def test_plan_weeks_cuts_at_next_timetable():
    weeks = edupage.plan_weeks([
        {"tt_num": "7", "datefrom": "2026-11-30"},
        {"tt_num": "8", "datefrom": "2026-12-03"},  # mid-week change
        {"tt_num": "9", "datefrom": "2026-12-07"},
    ])
    assert [(w.tt_num, w.start, w.end) for w in weeks] == [
        ("7", date(2026, 11, 30), date(2026, 12, 2)),
        ("8", date(2026, 12, 3), date(2026, 12, 6)),
        ("9", date(2026, 12, 7), date(2026, 12, 13)),
    ]
    assert weeks[1].monday == date(2026, 11, 30)


def test_plan_weeks_sunday_start():
    # TTPU publishes "week 16 (29/11 - 6/12/2026)" with datefrom on the Sunday.
    weeks = edupage.plan_weeks([
        {"tt_num": "472", "datefrom": "2026-11-29"},
        {"tt_num": "473", "datefrom": "2026-12-06"},
    ])
    assert [(w.tt_num, w.monday, w.start, w.end) for w in weeks] == [
        ("472", date(2026, 11, 30), date(2026, 11, 29), date(2026, 12, 5)),
        ("473", date(2026, 12, 7), date(2026, 12, 6), date(2026, 12, 13)),
    ]


def test_parse_timetable():
    def table(name, rows):
        return {"id": name, "data_rows": rows}

    raw = {"dbiAccessorRes": {"tables": [
        table("periods", [{"period": "1", "starttime": "09:00", "endtime": "10:20"},
                          {"period": "2", "starttime": "10:30", "endtime": "11:50"},
                          {"period": "3", "starttime": "12:00", "endtime": "13:20"}]),
        table("days", [{"id": str(i)} for i in range(6)]),
        table("subjects", [{"id": "s1", "name": "Mathematics (lec)"}, {"id": "s2", "name": "Open day"}]),
        table("teachers", [{"id": "t1", "name": "KARIMOV A."}]),
        table("classrooms", [{"id": "r1", "short": "B201"}]),
        table("classes", [{"id": "c1", "name": "SE-24-01"}, {"id": "c2", "name": "SE-24-02"}]),
        table("groups", [{"id": "g1", "classid": "c1", "name": "1", "entireclass": False}]),
        table("lessons", [
            {"id": "l1", "subjectid": "s1", "teacherids": ["t1"], "classids": ["c1", "c2"], "groupids": ["g1"], "durationperiods": 2},
            {"id": "l2", "subjectid": "s2", "classids": ["c1"], "durationperiods": 4},  # an event, not a pair
        ]),
        table("cards", [
            {"lessonid": "l1", "period": "1", "days": "100000", "classroomids": ["r1"]},
            {"lessonid": "l2", "period": "1", "days": "010000"},
            {"lessonid": "l1", "period": "", "days": "001000"},  # unscheduled
        ]),
    ]}}
    tt = edupage.parse_timetable(raw, {"SE-24-01"})
    assert [p.number for p in tt.periods] == [1, 2, 3] and tt.days == 6
    assert set(tt.classes) == {"SE-24-01"}
    slots = tt.classes["SE-24-01"]
    assert set(slots) == {(0, 1), (0, 2)}  # a double pair fills two periods
    assert slots[(0, 1)] == [{"subject": "Mathematics (lec)", "teacher": "Karimov A.", "room": "B201", "sub": "1"}]


# ------------------------------------------------------------------ sync rules


@pytest.mark.asyncio
async def test_sync_marks_and_rules(web, h, monkeypatch):
    g1, g2, s1, s2 = await seed(h)
    calls = fake_edupage(monkeypatch, {
        "SE-24-01": {(0, 1): [MATH], (2, 2): [PHYS, MATH]},
        "SE-24-02": {(1, 1): [PHYS]},
    })
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    leader = await login_as(web, h, "leader1", StaffRole.LEADER, "SE-24-01")
    assert (await leader.post("/api/attendance/sync")).status_code == 403  # admins only

    r = await admin.post("/api/attendance/sync")
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 6 and r.json()["groups"] == {"SE-24-01": "ok", "SE-24-02": "ok"}
    assert calls[-1]["since"] == date(2026, 11, 30)  # no semester start: from this Monday
    assert (await admin.post("/api/attendance/sync")).json()["created"] == 0  # idempotent

    week = (await leader.get(f"/api/attendance/groups/{g1.id}?week=2026-12-01")).json()
    assert week["week"] == {"start": "2026-11-30", "end": "2026-12-06"}
    assert [(x["date"], x["period"]) for x in week["lessons"]] == [("2026-11-30", 1), ("2026-12-02", 2)]
    assert week["lessons"][1]["subject"] == "Mathematics (lec) +" and len(week["lessons"][1]["details"]) == 2
    assert [s["full_name"] for s in week["students"]] == [s1.full_name] and week["can_edit"] and week["held"] == 2
    mon, wed = (x["id"] for x in week["lessons"])

    # The leader marks their own group only.
    r = await leader.put("/api/attendance/marks", json={"marks": [
        {"lesson_id": mon, "student_id": s1.id, "status": "absent"},
        {"lesson_id": wed, "student_id": s1.id, "status": "excused"},
    ]})
    assert r.status_code == 200, r.text
    assert r.json()["changed"] == 2
    fig = r.json()["students"][0]
    assert (fig["absent"], fig["excused"], fig["held"], fig["rate"], fig["status"]) == (1, 1, 2, 0.0, "ok")
    r = await leader.put("/api/attendance/marks", json={"marks": [{"lesson_id": mon, "student_id": s2.id, "status": "absent"}]})
    assert r.status_code == 422  # not a student of that group
    g2_week = (await admin.get(f"/api/attendance/groups/{g2.id}?week=2026-12-07")).json()
    g2_lesson = g2_week["lessons"][0]["id"]
    assert (await leader.get(f"/api/attendance/groups/{g2.id}")).status_code == 404
    r = await leader.put("/api/attendance/marks", json={"marks": [{"lesson_id": g2_lesson, "student_id": s2.id, "status": "absent"}]})
    assert r.status_code == 404

    # Clearing a mark = present again.
    r = await leader.put("/api/attendance/marks", json={"marks": [{"lesson_id": wed, "student_id": s1.id, "status": None}]})
    assert r.json()["students"][0]["excused"] == 0
    # A future pair with marks survives a timetable change; unmarked ones follow the timetable.
    await admin.put("/api/attendance/marks", json={"marks": [{"lesson_id": g2_lesson, "student_id": s2.id, "status": "excused"}]})
    fake_edupage(monkeypatch, {"SE-24-01": {(2, 1): [MATH]}, "SE-24-02": {}})
    await admin.put("/api/settings", json={"holidays": ["2026-12-09"]})
    r = (await admin.post("/api/attendance/sync")).json()
    week1 = (await admin.get(f"/api/attendance/groups/{g1.id}?week=2026-11-30")).json()
    # Past days are final; today (Wed) had no marks, so it follows the new timetable.
    assert [(x["date"], x["period"]) for x in week1["lessons"]] == [("2026-11-30", 1), ("2026-12-02", 1)]
    week2 = (await admin.get(f"/api/attendance/groups/{g1.id}?week=2026-12-07")).json()
    assert week2["lessons"] == []  # Wed 9 Dec is a holiday; Mon 7 Dec is no longer in the timetable
    assert [x["id"] for x in (await admin.get(f"/api/attendance/groups/{g2.id}?week=2026-12-07")).json()["lessons"]] == [g2_lesson]

    summary = (await admin.get("/api/attendance/summary")).json()
    row = {g["name"]: g for g in summary["groups"]}["SE-24-01"]
    assert (row["students"], row["held"], row["absent"]) == (1, 2, 1)
    assert summary["last_sync"] and summary["limits"] == {"warn": 25, "expel": 37}
    totals = summary["totals"]
    assert (totals["students"], totals["groups"], totals["absent"], totals["excused"], totals["pairs_today"]) == (2, 2, 1, 1, 1)
    # One seat per pair here (one student per group): Monday's pair was missed, the others attended.
    assert [(d["date"], d["pairs"], d["rate"]) for d in summary["daily"]] == [
        ("2026-11-30", 1, 0.0), ("2026-12-01", 1, 1.0), ("2026-12-02", 1, 1.0),
    ]
    heat = {(c["weekday"], c["period"]): c for c in summary["heatmap"]}
    assert heat[(0, 1)]["share"] == 1.0 and heat[(1, 1)]["share"] == 0.0
    leader_summary = (await leader.get("/api/attendance/summary")).json()
    assert [g["name"] for g in leader_summary["groups"]] == ["SE-24-01"]

    detail = (await admin.get(f"/api/students/{s1.id}")).json()
    assert detail["attendance"]["absent"] == 1 and detail["attendance"]["limits"]["expel"] == 37


@pytest.mark.asyncio
async def test_limits_and_status(web, h, monkeypatch):
    g1, g2, s1, s2 = await seed(h)
    fake_edupage(monkeypatch, {"SE-24-01": {(d, p): [MATH] for d in range(5) for p in (1, 2)}})
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    assert (await admin.put("/api/settings", json={"warn_limit": 9, "expel_limit": 3})).status_code == 422
    assert (await admin.put("/api/settings", json={"warn_limit": 2, "expel_limit": 4})).status_code == 200
    await admin.post("/api/attendance/sync")
    lessons = []
    for wk in ("2026-11-30", "2026-12-07"):
        lessons += (await admin.get(f"/api/attendance/groups/{g1.id}?week={wk}")).json()["lessons"]

    async def absent(n):
        r = await admin.put("/api/attendance/marks", json={"marks": [
            {"lesson_id": x["id"], "student_id": s1.id, "status": "absent"} for x in lessons[:n]
        ]})
        return r.json()["students"][0]

    assert (await absent(2))["status"] == "ok"  # warning only *above* the limit
    assert (await absent(3))["status"] == "warning"
    f = await absent(4)
    assert f["status"] == "expel" and f["limit_used"] == 1.0
    at_risk = (await admin.get("/api/attendance/summary")).json()["at_risk"]
    assert [r["id"] for r in at_risk] == [s1.id]


@pytest.mark.asyncio
async def test_semester_window(web, h, monkeypatch):
    g1, *_ = await seed(h)
    calls = fake_edupage(monkeypatch, {"SE-24-01": {(d, 1): [MATH] for d in range(6)}})
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    r = await admin.put("/api/settings", json={"semester_start": "2026-11-25", "semester_end": "2026-12-08"})
    assert r.status_code == 200
    assert r.json()["prefs"]["semester_end"] == "2026-12-08"
    await admin.post("/api/attendance/sync")
    assert calls[-1]["since"] == date(2026, 11, 25) and calls[-1]["until"] == date(2026, 12, 8)
    w2 = (await admin.get(f"/api/attendance/groups/{g1.id}?week=2026-12-07")).json()
    assert [x["date"] for x in w2["lessons"]] == ["2026-12-07", "2026-12-08"]
    # Shortening the semester removes the unmarked pairs that now fall outside it.
    await admin.put("/api/settings", json={"semester_end": "2026-12-07"})
    await admin.post("/api/attendance/sync")
    w2 = (await admin.get(f"/api/attendance/groups/{g1.id}?week=2026-12-07")).json()
    assert [x["date"] for x in w2["lessons"]] == ["2026-12-07"]


@pytest.mark.asyncio
async def test_group_not_in_edupage(web, h, monkeypatch):
    await seed(h)
    fake_edupage(monkeypatch, {"SE-24-01": {(0, 1): [MATH]}})
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    r = (await admin.post("/api/attendance/sync")).json()
    assert r["groups"] == {"SE-24-01": "ok", "SE-24-02": "not_in_edupage"}


@pytest.mark.asyncio
async def test_edupage_down(web, h, monkeypatch):
    await seed(h)

    async def broken(*a, **kw):
        raise edupage.EdupageError("timeout")

    monkeypatch.setattr(edupage, "fetch_timetables", broken)
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    r = await admin.post("/api/attendance/sync")
    assert r.status_code == 502 and r.json()["detail"]["error"] == "edupage_unavailable"
    report = await svc.run_sync(h.sessions, web.app.state.settings)
    assert report.error == "timeout"


# ------------------------------------------------------------------ per-group tutors


@pytest.mark.asyncio
async def test_group_tutor_scope(web, h, monkeypatch):
    g1, g2, s1, s2 = await seed(h)
    fake_edupage(monkeypatch, {"SE-24-01": {(0, 1): [MATH]}, "SE-24-02": {(0, 1): [PHYS]}})
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    await admin.post("/api/attendance/sync")
    tutor = await login_as(web, h, "tutor1", StaffRole.TUTOR, "SE-24-01")

    me = (await tutor.get("/api/me")).json()
    assert me["role"] == "tutor" and me["is_tutor"] and not me["sees_all"] and me["can_manage_accounts"]
    assert me["tutor_groups"] == [{"id": g1.id, "name": "SE-24-01"}] and not me["is_admin"]

    # Sees and edits only their own groups.
    assert [g["name"] for g in (await tutor.get("/api/groups")).json()] == ["SE-24-01"]
    assert (await tutor.get("/api/students")).json()["total"] == 1
    assert (await tutor.get(f"/api/students/{s2.id}")).status_code == 404
    assert (await tutor.get(f"/api/attendance/groups/{g2.id}")).status_code == 404
    week = (await tutor.get(f"/api/attendance/groups/{g1.id}?week=2026-11-30")).json()
    r = await tutor.put("/api/attendance/marks", json={"marks": [{"lesson_id": week["lessons"][0]["id"], "student_id": s1.id, "status": "absent"}]})
    assert r.status_code == 200
    assert [g["name"] for g in (await tutor.get("/api/attendance/summary")).json()["groups"]] == ["SE-24-01"]

    # Admin-only areas stay closed.
    for path in ("/api/settings", "/api/audit"):
        assert (await tutor.get(path)).status_code == 403
    assert (await tutor.post("/api/attendance/sync")).status_code == 403
    assert (await tutor.post("/api/groups", json={"names": "SE-24-09"})).status_code == 403

    # Deletes students of their group only.
    assert (await tutor.get(f"/api/students/{s1.id}")).json()["can_delete"]
    assert (await tutor.delete(f"/api/students/{s2.id}")).status_code == 404
    assert (await tutor.delete(f"/api/students/{s1.id}")).status_code == 204

    # A leader cannot delete, even in their own group.
    leader2 = await login_as(web, h, "leader2", StaffRole.LEADER, "SE-24-02")
    assert (await leader2.get(f"/api/students/{s2.id}")).json()["can_delete"] is False
    assert (await leader2.delete(f"/api/students/{s2.id}")).status_code == 403
    assert (await leader2.get("/api/accounts")).status_code == 403


@pytest.mark.asyncio
async def test_tutor_manages_only_their_leaders(web, h):
    g1, g2, *_ = await seed(h)
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    tutor = await login_as(web, h, "tutor1", StaffRole.TUTOR, "SE-24-01")
    await h.create_account("leader1", StaffRole.LEADER, "SE-24-01")
    await h.create_account("leader2", StaffRole.LEADER, "SE-24-02")
    await h.create_account("tutor2", StaffRole.TUTOR, "SE-24-02")

    listed = {a["username"]: a for a in (await tutor.get("/api/accounts")).json()}
    assert set(listed) == {"leader1"}  # not admins, other tutors, or other groups' leaders
    ids = {a["username"]: a["id"] for a in (await admin.get("/api/accounts")).json()}

    r = await tutor.post("/api/accounts", json={"username": "leader1b", "roles": [{"role": "leader", "group_id": g1.id}]})
    assert r.status_code == 201 and r.json()["temporary_password"]
    for roles in ([{"role": "leader", "group_id": g2.id}], [{"role": "tutor", "group_id": g1.id}], [{"role": "admin"}]):
        r = await tutor.post("/api/accounts", json={"username": "nope", "roles": roles})
        assert r.status_code == 403 and r.json()["detail"]["error"] == "role_not_allowed"

    # Their own leaders: rename, reset, disable, delete. Anyone else looks missing.
    assert (await tutor.patch(f"/api/accounts/{ids['leader1']}", json={"display_name": "Head"})).json()["display_name"] == "Head"
    r = await tutor.patch(f"/api/accounts/{ids['leader1']}", json={"roles": [{"role": "leader", "group_id": g2.id}]})
    assert r.status_code == 403  # cannot move a leader to a group they don't look after
    assert (await tutor.post(f"/api/accounts/{ids['leader1']}/reset-password")).status_code == 200
    for victim in ("leader2", "tutor2", "admin1"):
        assert (await tutor.patch(f"/api/accounts/{ids[victim]}", json={"is_active": False})).status_code == 404
        assert (await tutor.delete(f"/api/accounts/{ids[victim]}")).status_code == 404
        assert (await tutor.post(f"/api/accounts/{ids[victim]}/reset-password")).status_code == 404
    assert (await tutor.delete(f"/api/accounts/{ids['leader1']}")).status_code == 204


@pytest.mark.asyncio
async def test_admin_gives_tutor_several_groups(web, h):
    g1, g2, *_ = await seed(h)
    admin = await login_as(web, h, "admin1", StaffRole.ADMIN)
    r = await admin.post("/api/accounts", json={"username": "tutor9", "roles": [
        {"role": "tutor", "group_id": g1.id}, {"role": "tutor", "group_id": g2.id},
    ]})
    assert r.status_code == 201
    assert sorted(x["group"]["name"] for x in r.json()["roles"]) == ["SE-24-01", "SE-24-02"]
    # "All groups" replaces the per-group rows.
    r = await admin.patch(f"/api/accounts/{r.json()['id']}", json={"roles": [
        {"role": "tutor", "group_id": g1.id}, {"role": "tutor"},
    ]})
    assert [(x["role"], x["group"]) for x in r.json()["roles"]] == [("tutor", None)]
    r = await admin.post("/api/accounts", json={"username": "tutor8", "roles": [{"role": "tutor", "group_id": 9999}]})
    assert r.status_code == 422
