"""Authenticated, outlet-scoped daily operations and complaint reporting."""
import base64
import binascii
import json
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from PIL import Image, UnidentifiedImageError
from sqlalchemy.orm import Session

import auth
import models
import ems_models
from database import get_db
from attendance_history import is_weekoff, attendance_optional

router = APIRouter(prefix="/api/outlet360", tags=["Outlet360"])
IST = timezone(timedelta(hours=5, minutes=30))
GLOBAL_ROLES = {"Admin", "Owner", "HR", "CEO", "Director", "MISExecutive"}
MANAGERS = GLOBAL_ROLES | {"CategoryManager", "AsstSalesManager", "Supervisor", "AccountsManager"}


def now():
    return datetime.now(IST).replace(tzinfo=None)


def stores_for(db, user):
    query = db.query(models.Store).filter(models.Store.status == "Active")
    if user.role not in GLOBAL_ROLES:
        query = query.filter(models.Store.id == user.store_id)
    return [store for store in query.order_by(models.Store.name).all()
            if (store.code or '').strip().upper() != 'HO'
            and ' '.join((store.name or '').split()).casefold() != 'head office']


def check_store(db, user, store_id):
    if store_id not in {s.id for s in stores_for(db, user)}:
        raise HTTPException(403, "You can only access your assigned active outlet.")


class ReportInput(BaseModel):
    store_id: int
    kind: Literal["Opening", "Display", "Cleanliness", "Closing"]
    event_time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    photo_captured_at: datetime | None = None
    cleanliness: Literal["Good", "Needs attention", "Poor"]
    led_working: bool
    products_arranged: bool
    price_tags: bool
    entrance_clean: bool
    counters_clean: bool
    floor_clean: bool
    successful_reviews: int = Field(default=0, ge=0, strict=True)
    total_customer_visits: int = Field(default=0, ge=0, strict=True)
    power_off: bool = False
    locked: bool = False
    notes: str = Field(default="", max_length=2000)
    photos: list[str] = Field(min_length=1, max_length=4)


    @model_validator(mode='after')
    def validate_review_counts(self):
        if self.kind == 'Opening' and self.successful_reviews > self.total_customer_visits:
            raise ValueError('Successful reviews cannot exceed total customer visits.')
        return self


class ReportEditInput(ReportInput):
    # Editing details retains the original photos and capture timestamp.
    photos: list[str] = Field(default_factory=list, max_length=0)


def can_edit_report(db, user, report):
    return (user.role in MANAGERS or report.user_id == user.id or
            db.query(models.OutletResponsibility).filter_by(
                store_id=report.store_id, user_id=user.id, kind=report.kind).first() is not None)


class ComplaintInput(BaseModel):
    store_id: int
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(min_length=3, max_length=2000)
    priority: Literal["Normal", "High", "Urgent"] = "Normal"


class ResponsibilityInput(BaseModel):
    opening: list[int] = Field(max_length=200)
    closing: list[int] = Field(max_length=200)


@router.put('/responsibilities/{store_id}')
def assign_responsibilities(store_id: int, data: ResponsibilityInput,
                            db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    check_store(db, user, store_id)
    if user.role not in MANAGERS:
        raise HTTPException(403, 'Only managers can assign responsibilities.')
    # Serialize replacement assignments for this outlet.
    db.query(models.Store).filter_by(id=store_id).with_for_update().first()
    ids = set(data.opening + data.closing)
    eligible = {e.id for e in db.query(models.User).filter(
        models.User.store_id == store_id, models.User.status == 'Active',
        models.User.erp_deleted == False).all()}
    if not ids <= eligible:
        raise HTTPException(422, 'Choose active employees from this outlet only.')
    db.query(models.OutletResponsibility).filter_by(store_id=store_id).delete(synchronize_session=False)
    for kind, selected in [('Opening', data.opening), ('Closing', data.closing)]:
        for uid in set(selected):
            db.add(models.OutletResponsibility(store_id=store_id, user_id=uid,
                kind=kind, assigned_by=user.id, assigned_at=now()))
    db.commit()
    return {'message': 'Responsibilities saved'}


class ComplaintUpdate(BaseModel):
    status: Literal["Open", "In progress", "Resolved"]
    resolution: str = Field(default="", max_length=2000)


def decode_photo(value):
    if len(value) > 2_800_000 or not value.startswith("data:image/jpeg;base64,"):
        raise HTTPException(422, "Capture a JPEG photo smaller than 2 MB.")
    try:
        raw = base64.b64decode(value.split(",", 1)[1], validate=True)
        with Image.open(BytesIO(raw)) as image:
            if image.format != "JPEG" or image.width * image.height > 16_000_000:
                raise ValueError("Invalid image")
            image.verify()
        with Image.open(BytesIO(raw)) as image:
            image.thumbnail((1600, 1600))
            output = BytesIO()
            image.convert("RGB").save(output, "JPEG", quality=82)
            return output.getvalue()
    except (ValueError, binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Invalid photo. Please capture it again.")


@router.get("/bootstrap")
def bootstrap(db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    return {"stores": [{"id": s.id, "name": s.name} for s in stores_for(db, user)],
            "can_manage": user.role in MANAGERS, "is_leadership": user.role in GLOBAL_ROLES,
            "role": user.role, "name": user.username, "today": now().date().isoformat()}


@router.get("/overview")
def overview(day: date, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    if user.role not in GLOBAL_ROLES:
        raise HTTPException(403, "Leadership access required.")
    outlets = []
    for store in stores_for(db, user):
        data = dashboard(store.id, day, db, user)
        managers = db.query(models.User).filter(models.User.store_id == store.id,
            models.User.status == "Active", models.User.erp_deleted == False,
            models.User.role.in_(MANAGERS - GLOBAL_ROLES)).all()
        outlets.append({"id": store.id, "name": store.name,
            "managers": [{"id": m.id, "name": m.username, "role": m.role} for m in managers],
            **data})
    return {"day": day.isoformat(), "outlets": outlets}


@router.get("/dashboard")
def dashboard(store_id: int, day: date, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    check_store(db, user, store_id)
    employees = db.query(models.User).filter(models.User.store_id == store_id,
        models.User.status == "Active", models.User.erp_deleted == False).all()
    # Executives join the outlet's daily staff only when they punch in there.
    marked_executives = db.query(models.User).join(models.AttendanceRecord,
        models.AttendanceRecord.user_id == models.User.id).filter(
        models.User.role.in_(['CEO', 'Director']), models.User.status == 'Active',
        models.User.erp_deleted == False, models.AttendanceRecord.store_id == store_id,
        models.AttendanceRecord.attendance_date == day,
        models.AttendanceRecord.checkin_at.isnot(None)).all()
    executive_ids = {e.id for e in marked_executives}
    employees = [e for e in employees if not attendance_optional(e) or e.id in executive_ids]
    existing_ids = {e.id for e in employees}
    employees.extend(e for e in marked_executives if e.id not in existing_ids)
    ids = [e.id for e in employees]
    present = {r.user_id for r in db.query(models.AttendanceRecord).filter(
        models.AttendanceRecord.user_id.in_(ids), models.AttendanceRecord.attendance_date == day,
        models.AttendanceRecord.checkin_at.isnot(None)).all()}
    leave = {r.user_id for r in db.query(models.AttendanceLeave).filter(
        models.AttendanceLeave.user_id.in_(ids), models.AttendanceLeave.leave_date == day).all()} - present
    manual = {r.user_id: r.status for r in db.query(ems_models.EMSManualAttendance).filter(
        ems_models.EMSManualAttendance.user_id.in_(ids), ems_models.EMSManualAttendance.day == day).all()}
    employees = [e for e in employees if not attendance_optional(e) or e.id in present
                 or manual.get(e.id) in {'present', 'half_day'}]
    ids = [e.id for e in employees]
    present.intersection_update(ids)
    leave.intersection_update(ids)
    manual = {uid: status for uid, status in manual.items() if uid in ids}
    optional_ids = {e.id for e in employees if attendance_optional(e)}
    manual = {uid: status for uid, status in manual.items()
              if uid not in optional_ids or status in {'present', 'half_day'}}
    optional_half_days = sum(uid in optional_ids and status == 'half_day' for uid, status in manual.items())
    for uid, status in manual.items():
        present.discard(uid)
        leave.discard(uid)
        if status == 'present':
            present.add(uid)
        elif status == 'leave':
            leave.add(uid)
    half_days = sum(status == 'half_day' for status in manual.values())
    manual_weekoff = {uid for uid, status in manual.items() if status == 'weekoff'}
    weekly_off = sum(1 for e in employees if e.id not in present and e.id not in leave and
        (e.id in manual_weekoff or (e.id not in manual and is_weekoff(e, day))))
    reports = db.query(models.OutletReport).filter(models.OutletReport.store_id == store_id,
        models.OutletReport.report_date == day).order_by(models.OutletReport.id.desc()).all()
    names = dict(db.query(models.User.id, models.User.username).all())
    photos = db.query(models.OutletPhoto.id, models.OutletPhoto.report_id).filter(
        models.OutletPhoto.report_id.in_([r.id for r in reports])).all()
    complaints = db.query(models.OutletComplaint).filter(models.OutletComplaint.store_id == store_id).order_by(
        models.OutletComplaint.id.desc()).all()
    assignments = db.query(models.OutletResponsibility).filter_by(store_id=store_id).all()
    return {"employees": [{"id": e.id, "name": e.username} for e in employees],
        "responsibilities": {kind: [a.user_id for a in assignments if a.kind == kind and a.user_id in ids]
                             for kind in ['Opening', 'Closing']},
        "my_responsibilities": [a.kind for a in assignments if a.user_id == user.id],
        "attendance": {"total": len(ids), "present": len(present) + half_days * 0.5, "weekly_off": weekly_off,
                "leave": len(leave), "not_checked_in": len(ids) - len(present) - half_days * 0.5 - optional_half_days * 0.5 - weekly_off - len(leave)},
        "reports": [{"id": r.id, "kind": r.kind, "submitted_at": r.submitted_at.isoformat(),
            "submitted_by": names.get(r.user_id, "Employee"), "details": json.loads(r.details),
            "can_edit": can_edit_report(db, user, r),
            "photos": [p.id for p in photos if p.report_id == r.id]} for r in reports],
        "complaints": [{"id": c.id, "title": c.title, "description": c.description,
            "priority": c.priority, "status": c.status, "resolution": c.resolution,
            "created_at": c.created_at.isoformat(), "updated_at": c.updated_at.isoformat(),
            "submitted_by": names.get(c.user_id, "Employee")} for c in complaints]}


@router.post("/reports", status_code=201)
def create_report(data: ReportInput, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    check_store(db, user, data.store_id)
    if user.role == 'AccountsManager' and data.kind not in {'Opening', 'Closing'}:
        raise HTTPException(403, 'Accounts Manager can submit only Opening and Closing.')
    if data.kind in {'Opening', 'Closing'} and len(data.photos) != 1:
        raise HTTPException(422, 'Opening and Closing require exactly one photo each.')
    if data.kind in {'Opening', 'Closing'} and user.role not in MANAGERS:
        assigned = db.query(models.OutletResponsibility).filter_by(
            store_id=data.store_id, kind=data.kind).all()
        if assigned and user.id not in {a.user_id for a in assigned}:
            raise HTTPException(403, 'This duty is assigned to another employee. Ask your manager to assign you.')
    # Serialize daily checks across managers and team members for this outlet.
    db.query(models.Store).filter_by(id=data.store_id).with_for_update().first()
    stamp = now()
    if data.kind in {'Opening', 'Closing'}:
        existing = db.query(models.OutletReport).filter_by(
            store_id=data.store_id, report_date=stamp.date(), kind=data.kind).first()
        if existing:
            raise HTTPException(409, f'{data.kind} has already been submitted for this outlet today.')
    daily = {r.kind for r in db.query(models.OutletReport).filter_by(
        store_id=data.store_id, report_date=stamp.date()).all()}
    if 'Closing' in daily:
        raise HTTPException(409, 'Closing is completed. No more daily photos can be submitted today.')
    prerequisite = ({'Closing': 'Opening'} if user.role == 'AccountsManager' else
                    {'Display': 'Opening', 'Closing': 'Display'}).get(data.kind)
    if prerequisite and prerequisite not in daily:
        raise HTTPException(409, f'Submit {prerequisite} before {data.kind}.')
    images = [decode_photo(p) for p in data.photos]
    details = data.model_dump(mode="json", exclude={"store_id", "kind", "photos"})
    if user.role == 'AccountsManager':
        details['report_profile'] = 'accounts_manager'
    report = models.OutletReport(store_id=data.store_id, user_id=user.id, kind=data.kind,
        report_date=stamp.date(), submitted_at=stamp, details=json.dumps(details))
    db.add(report)
    db.flush()
    db.add_all([models.OutletPhoto(report_id=report.id, image=img) for img in images])
    db.commit()
    return {"id": report.id, "day": stamp.date().isoformat()}


@router.patch('/reports/{report_id}')
def edit_report(report_id: int, data: ReportEditInput,
                db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    report = db.query(models.OutletReport).filter_by(id=report_id).with_for_update().first()
    if not report:
        raise HTTPException(404, 'Report not found')
    check_store(db, user, report.store_id)
    if not can_edit_report(db, user, report):
        raise HTTPException(403, 'Only the submitter, assigned team or manager can edit this report.')
    if data.store_id != report.store_id or data.kind != report.kind:
        raise HTTPException(422, 'The outlet and check type cannot be changed.')
    if user.role == 'AccountsManager' and report.kind not in {'Opening', 'Closing'}:
        raise HTTPException(403, 'Accounts Manager can edit only Opening and Closing.')
    details = json.loads(report.details)
    details.update(data.model_dump(mode='json', exclude={
        'store_id', 'kind', 'photos', 'photo_captured_at'}))
    details['edited_by'] = user.username
    details['edited_at'] = now().isoformat()
    report.details = json.dumps(details)
    db.commit()
    return {'id': report.id, 'message': 'Report details updated'}


@router.get("/photos/{photo_id}")
def photo(photo_id: int, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    photo = db.get(models.OutletPhoto, photo_id)
    if not photo:
        raise HTTPException(404, "Photo not found")
    report = db.get(models.OutletReport, photo.report_id)
    check_store(db, user, report.store_id)
    return Response(photo.image, media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})


@router.post("/complaints", status_code=201)
def create_complaint(data: ComplaintInput, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    check_store(db, user, data.store_id)
    if len(data.title.strip()) < 3 or len(data.description.strip()) < 3:
        raise HTTPException(422, "Enter a complaint title and description.")
    stamp = now()
    item = models.OutletComplaint(**data.model_dump(), user_id=user.id, created_at=stamp, updated_at=stamp)
    db.add(item)
    db.commit()
    return {"id": item.id}


@router.patch("/complaints/{complaint_id}")
def update_complaint(complaint_id: int, data: ComplaintUpdate, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    item = db.get(models.OutletComplaint, complaint_id)
    if not item:
        raise HTTPException(404, "Complaint not found")
    check_store(db, user, item.store_id)
    if user.role not in MANAGERS:
        raise HTTPException(403, "Only managers can update complaints.")
    if data.status == "Resolved" and len(data.resolution.strip()) < 3:
        raise HTTPException(422, "Add a resolution note before closing this complaint.")
    item.status, item.resolution = data.status, data.resolution.strip()
    item.updated_at, item.updated_by = now(), user.id
    db.commit()
    return {"id": item.id, "status": item.status}
