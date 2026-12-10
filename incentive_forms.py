"""Plan-specific incentive forms and private submissions inside the ERP."""
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from uuid import UUID, uuid4
import csv
from io import StringIO

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, defer
from sqlalchemy import func, or_

import auth
import models
from database import get_db

router = APIRouter(prefix='/api/incentive-forms', tags=['Incentive forms'])
EDITORS = {'Admin', 'HR'}
REVIEWERS = EDITORS | {'CEO', 'Director', 'AccountsManager'}
IST = timezone(timedelta(hours=5, minutes=30))


def stamp():
    return datetime.now(IST).replace(tzinfo=None)


def backfill_ad_form(db):
    """Give advertisements saved before ERP forms existed their own form once."""
    ad = db.query(models.HomeAdvertisement).filter_by(id=1).with_for_update().first()
    if not ad or not (ad.title or ad.message or ad.media_type):
        return
    if ad.incentive_plan_id and db.get(models.IncentiveFormPlan, ad.incentive_plan_id):
        plan = db.get(models.IncentiveFormPlan, ad.incentive_plan_id)
        if ad.media_type and not plan.offer_media_type:
            plan.offer_media, plan.offer_media_type = ad.media, ad.media_type
            db.commit()
        return
    owner = db.query(models.User).filter(models.User.role.in_(EDITORS)).order_by(models.User.id).first()
    owner = owner or db.query(models.User).order_by(models.User.id).first()
    if not owner:
        return
    plan = models.IncentiveFormPlan(name=ad.title or 'Incentive offer', description=ad.message or '',
                                   active=True, created_by=owner.id, created_at=stamp(),
                                   offer_media=ad.media, offer_media_type=ad.media_type)
    db.add(plan)
    db.flush()
    ad.incentive_plan_id = plan.id
    ad.version = uuid4().hex
    db.commit()


class PlanInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra='forbid')
    name: str = Field(min_length=1, max_length=160)
    description: str = Field(default='', max_length=4000)
    active: bool = True
    start_date: date | None = None
    end_date: date | None = None

    @model_validator(mode='after')
    def date_order(self):
        if self.start_date and self.end_date and self.start_date > self.end_date:
            raise ValueError('End date must be on or after start date.')
        return self


class EntryDetailsInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra='forbid')
    invoice_no: str = Field(min_length=1, max_length=80)
    invoice_date: date
    item_name: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    sales_person_name: str = Field(min_length=1, max_length=120)
    upi_mobile: str = Field(pattern=r'^[0-9]{10}$')

    @field_validator('invoice_date')
    @classmethod
    def not_future(cls, value):
        if value > stamp().date():
            raise ValueError('Invoice date cannot be in the future.')
        return value


class EntryInput(EntryDetailsInput):
    request_id: UUID


def editor(user=Depends(auth.get_current_user)):
    if user.role not in EDITORS:
        raise HTTPException(403, 'Only Admin and HR can manage incentive plans.')
    return user


def plan_data(plan):
    return {key: getattr(plan, key) for key in
            ('id', 'name', 'description', 'active', 'start_date', 'end_date', 'created_at', 'offer_media_type')}


def entry_data(entry):
    return {'id': entry.id, 'plan_id': entry.plan_id, 'user_id': entry.user_id,
            'invoice_no': entry.invoice_no, 'invoice_date': entry.invoice_date,
            'item_name': entry.item_name, 'amount': str(entry.amount),
            'sales_person_name': entry.sales_person_name, 'upi_mobile': entry.upi_mobile,
            'edited_by': entry.edited_by,
            'edited_at': entry.edited_at.replace(tzinfo=IST).isoformat() if entry.edited_at else None,
            'submitted_at': entry.submitted_at.replace(tzinfo=IST).isoformat()}


def get_plan(db, plan_id):
    plan = db.query(models.IncentiveFormPlan).options(defer(models.IncentiveFormPlan.offer_media)).filter_by(id=plan_id).first()
    if not plan:
        raise HTTPException(404, 'Incentive plan not found.')
    return plan


@router.get('/plans')
def plans(response: Response, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    response.headers['Cache-Control'] = 'no-store'
    query = db.query(models.IncentiveFormPlan).options(defer(models.IncentiveFormPlan.offer_media))
    if user.role not in REVIEWERS:
        own_plans = db.query(models.IncentiveFormEntry.plan_id).filter_by(user_id=user.id)
        query = query.filter(or_(models.IncentiveFormPlan.active == True,
                                 models.IncentiveFormPlan.id.in_(own_plans)))
    counts = dict(db.query(models.IncentiveFormEntry.plan_id, func.count(models.IncentiveFormEntry.id))
                  .filter(models.IncentiveFormEntry.user_id == user.id)
                  .group_by(models.IncentiveFormEntry.plan_id).all())
    return {'can_manage': user.role in EDITORS, 'can_review': user.role in REVIEWERS,
            'name': (user.full_name or user.username).upper(), 'today': stamp().date(),
            'plans': [{**plan_data(p), 'my_entries': counts.get(p.id, 0)}
                      for p in query.order_by(models.IncentiveFormPlan.id.desc()).all()]}


@router.post('/plans', status_code=201)
def create_plan(data: PlanInput, db: Session = Depends(get_db), user=Depends(editor)):
    plan = models.IncentiveFormPlan(**data.model_dump(), created_by=user.id, created_at=stamp())
    db.add(plan)
    db.commit()
    return plan_data(plan)


@router.put('/plans/{plan_id}')
def update_plan(plan_id: int, data: PlanInput, db: Session = Depends(get_db), user=Depends(editor)):
    plan = get_plan(db, plan_id)
    changed = any(getattr(plan, key) != getattr(data, key)
                  for key in ('name', 'description', 'start_date', 'end_date'))
    has_entries = db.query(models.IncentiveFormEntry.id).filter_by(plan_id=plan_id).first() is not None
    ad = db.query(models.HomeAdvertisement).filter_by(incentive_plan_id=plan_id).first()
    if changed and (has_entries or ad):
        revision = models.IncentiveFormPlan(**data.model_dump(), created_by=user.id, created_at=stamp(),
                                           offer_media=plan.offer_media, offer_media_type=plan.offer_media_type)
        db.add(revision)
        db.flush()
        if ad:
            ad.incentive_plan_id, ad.title, ad.message = revision.id, revision.name, revision.description
            ad.version = uuid4().hex
        db.commit()
        return plan_data(revision)
    for key, value in data.model_dump().items():
        setattr(plan, key, value)
    db.commit()
    return plan_data(plan)


@router.get('/plans/{plan_id}/media')
def offer_media(plan_id: int, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    if user.role not in REVIEWERS:
        raise HTTPException(403, 'Only authorized reviewers can view archived offers.')
    plan = get_plan(db, plan_id)
    if not plan.offer_media_type or not plan.offer_media:
        raise HTTPException(404, 'No saved media for this offer.')
    return Response(plan.offer_media, media_type=plan.offer_media_type,
                    headers={'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})


@router.post('/plans/{plan_id}/entries', status_code=201)
def submit(plan_id: int, data: EntryInput, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    plan = db.query(models.IncentiveFormPlan).filter_by(id=plan_id).with_for_update().first()
    if not plan:
        raise HTTPException(404, 'Incentive plan not found.')
    existing = db.query(models.IncentiveFormEntry).filter_by(
        user_id=user.id, request_id=str(data.request_id)).first()
    if existing:
        if existing.plan_id != plan_id:
            raise HTTPException(409, 'This submission request belongs to a different plan.')
        return entry_data(existing)
    if not plan.active:
        raise HTTPException(409, 'This incentive form is closed.')
    if ((plan.start_date and data.invoice_date < plan.start_date) or
            (plan.end_date and data.invoice_date > plan.end_date)):
        raise HTTPException(422, 'Invoice date must fall within the incentive plan dates.')
    entry = models.IncentiveFormEntry(**data.model_dump(exclude={'request_id'}),
        request_id=str(data.request_id), plan_id=plan_id, user_id=user.id, submitted_at=stamp())
    db.add(entry)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.query(models.IncentiveFormEntry).filter_by(
            user_id=user.id, request_id=str(data.request_id)).first()
        if not existing or existing.plan_id != plan_id:
            raise HTTPException(409, 'Unable to save this submission. Refresh and try again.')
        return entry_data(existing)
    return entry_data(entry)


@router.get('/plans/{plan_id}/entries')
def entries(plan_id: int, response: Response, db: Session = Depends(get_db),
            user=Depends(auth.get_current_user)):
    response.headers['Cache-Control'] = 'no-store'
    if user.role not in REVIEWERS:
        raise HTTPException(403, 'Only Admin, HR, CEO, Director and Accounts Manager can view submissions.')
    get_plan(db, plan_id)
    query = db.query(models.IncentiveFormEntry).filter_by(plan_id=plan_id)
    rows = query.order_by(models.IncentiveFormEntry.id.desc()).all()
    names = dict(db.query(models.User.id, models.User.username).filter(
        models.User.id.in_({entry.user_id for entry in rows})).all()) if rows else {}
    return {'entries': [{**entry_data(e), 'submitted_by': names.get(e.user_id, '').upper()}
                        for e in rows]}


@router.get('/plans/{plan_id}/my-entries')
def my_entries(plan_id: int, response: Response, db: Session = Depends(get_db),
               user=Depends(auth.get_current_user)):
    response.headers['Cache-Control'] = 'no-store'
    get_plan(db, plan_id)
    rows = db.query(models.IncentiveFormEntry).filter_by(
        plan_id=plan_id, user_id=user.id).order_by(models.IncentiveFormEntry.id.desc()).all()
    return {'entries': [entry_data(entry) for entry in rows]}


@router.patch('/plans/{plan_id}/entries/{entry_id}')
def update_entry(plan_id: int, entry_id: int, data: EntryDetailsInput,
                 db: Session = Depends(get_db), user=Depends(editor)):
    plan = get_plan(db, plan_id)
    entry = db.query(models.IncentiveFormEntry).filter_by(id=entry_id, plan_id=plan_id).with_for_update().first()
    if not entry:
        raise HTTPException(404, 'Submission not found in this incentive plan.')
    if ((plan.start_date and data.invoice_date < plan.start_date) or
            (plan.end_date and data.invoice_date > plan.end_date)):
        raise HTTPException(422, 'Invoice date must fall within the incentive plan dates.')
    for key, value in data.model_dump().items():
        setattr(entry, key, value)
    entry.edited_by, entry.edited_at = user.id, stamp()
    db.commit()
    return entry_data(entry)


@router.get('/plans/{plan_id}/export')
def export(plan_id: int, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    if user.role not in REVIEWERS:
        raise HTTPException(403, 'Only authorized reviewers can export incentive submissions.')
    get_plan(db, plan_id)
    rows = db.query(models.IncentiveFormEntry).filter_by(plan_id=plan_id).order_by(
        models.IncentiveFormEntry.id).all()
    def safe(value):
        value = str(value)
        return "'" + value if value.lstrip().startswith(('=', '+', '-', '@')) else value
    output = StringIO()
    writer = csv.writer(output)
    writer.writerow(['Entry ID', 'Invoice No.', 'Date', 'Item Name', 'Amount',
                     'Sales Person Name', 'Mobile No. for UPI', 'Submitted at (IST)'])
    for e in rows:
        writer.writerow([e.id, safe(e.invoice_no), e.invoice_date, safe(e.item_name), str(e.amount),
                         safe(e.sales_person_name), e.upi_mobile, e.submitted_at.isoformat()])
    return Response('\ufeff' + output.getvalue(), media_type='text/csv', headers={
        'Content-Disposition': f'attachment; filename="incentive-plan-{plan_id}.csv"',
        'Cache-Control': 'no-store'})
