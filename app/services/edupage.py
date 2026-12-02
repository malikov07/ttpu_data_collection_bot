"""Group names and lessons from the university's public EduPage timetable.

Only the public timetable is read (the same data https://ttpu.edupage.org/timetable/
shows to anyone); nothing about students is ever sent to EduPage.
"""

from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass, field
from datetime import date, timedelta

import aiohttp

from app.services.validators import is_group_name

log = logging.getLogger(__name__)

TIMEOUT = aiohttp.ClientTimeout(total=30)


class EdupageError(Exception):
    pass


async def _call(http: aiohttp.ClientSession, base_url: str, script: str, func: str, args: list) -> dict:
    url = f"{base_url.rstrip('/')}/timetable/server/{script}.js"
    try:
        async with http.post(url, params={"__func": func}, json={"__args": args, "__gsh": "00000000"}) as resp:
            resp.raise_for_status()
            data = await resp.json(content_type=None)
    except (aiohttp.ClientError, TimeoutError, ValueError) as e:
        raise EdupageError(f"{func}: {e}") from e
    if not isinstance(data, dict) or "r" not in data:
        raise EdupageError(f"{func}: unexpected response")
    return data["r"]


def _school_year(today: date) -> int:
    return today.year if today.month >= 8 else today.year - 1


async def fetch_group_names(base_url: str, today: date | None = None) -> list[str]:
    """Names of the groups ("classes") in the newest published timetable."""
    today = today or date.today()
    async with aiohttp.ClientSession(timeout=TIMEOUT) as http:
        viewer = await _call(http, base_url, "ttviewer", "getTTViewerData", [None, _school_year(today)])
        try:
            timetables = [t for t in viewer["regular"]["timetables"] if not t.get("hidden")]
        except (KeyError, TypeError) as e:
            raise EdupageError("no timetables in the response") from e
        if not timetables:
            raise EdupageError("no published timetable")
        # The newest timetable that has started; else the first upcoming one.
        started = [t for t in timetables if t["datefrom"] <= today.isoformat()]
        current = max(started, key=lambda t: t["datefrom"]) if started else min(timetables, key=lambda t: t["datefrom"])
        raw = await _call(http, base_url, "regulartt", "regularttGetData", [None, current["tt_num"]])
    try:
        tables = {t["id"]: t.get("data_rows", []) for t in raw["dbiAccessorRes"]["tables"]}
    except (KeyError, TypeError) as e:
        raise EdupageError("no tables in the timetable") from e
    names = {" ".join(str(c.get("name", "")).split()) for c in tables.get("classes", [])}
    valid = sorted(n for n in names if is_group_name(n))
    if skipped := sorted(n for n in names if n and not is_group_name(n)):
        log.info("Skipped EduPage classes with unusable names: %s", ", ".join(skipped))
    if not valid:
        raise EdupageError("the timetable has no groups")
    return valid


# ------------------------------------------------------------------ timetable (attendance)

MAX_LESSON_PERIODS = 3  # longer EduPage "lessons" are events or whole-day blocks, not pairs
FETCH_RETRIES = 3


@dataclass(frozen=True)
class Period:
    number: int
    starts: str
    ends: str


@dataclass
class ParsedTimetable:
    periods: list[Period]
    days: int  # 5 or 6 school days, Monday first
    # class name -> (day index, period number) -> lessons [{subject, teacher, room, sub}]
    classes: dict[str, dict[tuple[int, int], list[dict]]] = field(default_factory=dict)


@dataclass(frozen=True)
class Week:
    """One published timetable: it applies from ``start`` until ``end`` (inclusive)."""

    tt_num: str
    monday: date
    start: date
    end: date


def _title(s: str) -> str:
    return re.sub(r"(^|[\s\-'])(\w)", lambda m: m.group(1) + m.group(2).upper(), str(s or "").lower())


def _clean(s: object) -> str:
    return " ".join(str(s or "").split())


async def _call_retry(http: aiohttp.ClientSession, base_url: str, script: str, func: str, args: list) -> dict:
    for attempt in range(FETCH_RETRIES):
        try:
            return await _call(http, base_url, script, func, args)
        except EdupageError:
            if attempt == FETCH_RETRIES - 1:
                raise
            await asyncio.sleep(2 * (attempt + 1))
    raise AssertionError("unreachable")


def plan_weeks(timetables: list[dict]) -> list[Week]:
    """TTPU publishes one timetable per week. Each covers its Monday..Sunday, cut short where the next begins."""
    rows = []
    for t in timetables:
        try:
            rows.append((date.fromisoformat(str(t["datefrom"])[:10]), str(t["tt_num"])))
        except (KeyError, ValueError):
            continue
    rows.sort()
    weeks = []
    for i, (start, num) in enumerate(rows):
        # TTPU dates its weeks from Sunday ("29/11 - 6/12"): a Sunday belongs to the week after it.
        monday = start + timedelta(days=1) if start.weekday() == 6 else start - timedelta(days=start.weekday())
        end = monday + timedelta(days=6)
        if i + 1 < len(rows) and rows[i + 1][0] <= end:
            end = rows[i + 1][0] - timedelta(days=1)
        if end >= start:
            weeks.append(Week(num, monday, start, end))
    return weeks


def parse_timetable(raw: dict, wanted: set[str] | None = None) -> ParsedTimetable:
    """Raw ``regularttGetData`` result -> lessons per class, day and period."""
    try:
        tables = {t["id"]: t.get("data_rows") or [] for t in raw["dbiAccessorRes"]["tables"]}
    except (KeyError, TypeError) as e:
        raise EdupageError("no tables in the timetable") from e

    def by_id(name: str) -> dict:
        return {r.get("id"): r for r in tables.get(name, [])}

    subjects, teachers, rooms = by_id("subjects"), by_id("teachers"), by_id("classrooms")
    lessons, groups, classes = by_id("lessons"), by_id("groups"), by_id("classes")
    periods: list[Period] = []
    for i, p in enumerate(tables.get("periods", [])):
        raw_num = str(p.get("period", ""))
        periods.append(Period(int(raw_num) if raw_num.isdigit() else i + 1, str(p.get("starttime", "")), str(p.get("endtime", ""))))
    order = [str(p.get("period", "")) for p in tables.get("periods", [])]
    class_names = {cid: _clean(c.get("name")) for cid, c in classes.items()}
    out = ParsedTimetable(periods=periods, days=len(tables.get("days", [])) or 6)

    for card in tables.get("cards", []):
        days = str(card.get("days") or "")
        if not card.get("period") or "1" not in days:
            continue  # unscheduled
        lesson = lessons.get(card.get("lessonid"))
        if not lesson:
            continue
        duration = int(lesson.get("durationperiods") or 1)
        if duration > MAX_LESSON_PERIODS:
            continue
        try:
            first = order.index(str(card["period"]))
        except ValueError:
            continue
        subject = _clean((subjects.get(lesson.get("subjectid")) or {}).get("name")) or "?"
        teacher = ", ".join(
            _title(teachers[t].get("name", "")) for t in lesson.get("teacherids") or [] if t in teachers
        )
        room = ", ".join(str(rooms[r].get("short", "")) for r in card.get("classroomids") or [] if r in rooms)
        for cid in lesson.get("classids") or []:
            name = class_names.get(cid)
            if not name or (wanted is not None and name not in wanted):
                continue
            sub = ", ".join(
                str(groups[g].get("name", ""))
                for g in lesson.get("groupids") or []
                if g in groups and groups[g].get("classid") == cid and not groups[g].get("entireclass")
            )
            item = {"subject": subject, "teacher": teacher, "room": room, "sub": sub}
            slots = out.classes.setdefault(name, {})
            for d, flag in enumerate(days):
                if flag != "1":
                    continue
                for k in range(duration):
                    if first + k < len(periods):
                        slot = slots.setdefault((d, periods[first + k].number), [])
                        if item not in slot:
                            slot.append(item)
    return out


async def fetch_timetables(
    base_url: str, *, wanted: set[str], since: date, until: date | None, today: date | None = None
) -> tuple[list[Week], dict[str, ParsedTimetable]]:
    """Published weeks overlapping [since, until], and each one's parsed timetable (by tt_num)."""
    today = today or date.today()
    async with aiohttp.ClientSession(timeout=TIMEOUT) as http:
        years = sorted({_school_year(since), _school_year(today)})
        timetables: list[dict] = []
        for year in years:
            viewer = await _call_retry(http, base_url, "ttviewer", "getTTViewerData", [None, year])
            try:
                timetables += [t for t in viewer["regular"]["timetables"] if not t.get("hidden")]
            except (KeyError, TypeError) as e:
                raise EdupageError("no timetables in the response") from e
        weeks = [w for w in plan_weeks(timetables) if w.end >= since and (until is None or w.start <= until)]
        parsed: dict[str, ParsedTimetable] = {}
        for w in weeks:
            if w.tt_num not in parsed:
                raw = await _call_retry(http, base_url, "regulartt", "regularttGetData", [None, w.tt_num])
                parsed[w.tt_num] = parse_timetable(raw, wanted)
    return weeks, parsed
