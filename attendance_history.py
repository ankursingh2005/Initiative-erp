"""Keep attendance scheduling changes effective from their change date."""
import json
from datetime import datetime, timedelta, timezone


def weekoff_history(user):
    return json.loads(getattr(user, 'weekoff_history', None) or '[]')


def weekoff_on(user, day):
    value = user.weekoff_day
    for entry in weekoff_history(user):
        if entry['from'] > day.isoformat():
            break
        value = entry['day']
    return value


def weekoff_days_on(user, day):
    value = weekoff_on(user, day)
    if isinstance(value, list):
        return value
    return [value] if value else []


def change_weekoff(user, day, effective_date=None):
    if isinstance(day, list):
        day = list(dict.fromkeys(day))
    current = weekoff_on(user, effective_date or datetime.now(timezone(timedelta(hours=5, minutes=30))).date())
    unchanged = set(current) == set(day) if isinstance(current, list) and isinstance(day, list) else current == day
    if unchanged:
        return
    effective_date = effective_date or datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
    history = weekoff_history(user)
    if not history:
        history = [{'from': '0001-01-01', 'day': user.weekoff_day}]
    key = effective_date.isoformat()
    history = [entry for entry in history if entry['from'] != key]
    history.append({'from': key, 'day': day})
    user.weekoff_history = json.dumps(sorted(history, key=lambda entry: entry['from']))
    user.weekoff_day = (day[0] if day else None) if isinstance(day, list) else day


ATTENDANCE_OPTIONAL_ROLES = frozenset({'CEO', 'Director'})


def attendance_optional(user):
    return getattr(user, 'role', None) in ATTENDANCE_OPTIONAL_ROLES


def daily_attendance_status(user, day, today, present=False, leave=False):
    """Shared daily status priority for live attendance and salary summaries."""
    if day > today:
        return 'upcoming'
    if present:
        return 'present'
    if attendance_optional(user):
        return 'not_required'
    if leave:
        return 'leave'
    return 'weekoff' if is_weekoff(user, day) else 'absent'


def is_weekoff(user, day):
    return day.strftime('%A') in weekoff_days_on(user, day)
