"""Permanent home advertisement, including media stored in the database."""
from uuid import uuid4
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session, defer
from sqlalchemy import func
import auth
import models
from database import get_db
from incentive_forms import stamp, REVIEWERS

router = APIRouter(prefix="/api/home-ad", tags=["Home advertisement"])
MAX_MEDIA = 50 * 1024 * 1024
MEDIA_TYPES = {"image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "video/mp4", "video/webm", "video/ogg", "video/quicktime"}
AD_EDITOR_ROLES = {"Admin", "HR"}


def admin(user=Depends(auth.get_current_user)):
    if user.role not in AD_EDITOR_ROLES:
        raise HTTPException(403, "Only Admin and HR can manage advertisements")
    return user


def state(db):
    return db.query(models.HomeAdvertisement).options(defer(models.HomeAdvertisement.media)).filter_by(id=1).first()


def serialize(ad):
    return {"title": ad.title if ad else "", "message": ad.message if ad else "",
            "incentive_plan_id": ad.incentive_plan_id if ad else None,
            "visible": bool(ad and ad.visible), "media_type": ad.media_type if ad else None,
            "version": ad.version if ad else None}


@router.get("")
def read_ad(response: Response, db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    response.headers['Cache-Control'] = 'no-store'
    ad = state(db)
    shown = ad if user.role in AD_EDITOR_ROLES or (ad and ad.visible) else None
    result = serialize(shown)
    result['submission_count'] = (db.query(func.count(models.IncentiveFormEntry.id)).filter(
        models.IncentiveFormEntry.plan_id == shown.incentive_plan_id).scalar()
        if shown and shown.incentive_plan_id and user.role in REVIEWERS else None)
    return result


@router.put("")
async def save_ad(title: str = Form(""), message: str = Form(""), visible: bool = Form(True),
                  remove_media: bool = Form(False), media: UploadFile | None = File(None),
                  db: Session = Depends(get_db), user=Depends(admin)):
    title, message = title.strip(), message.strip()
    if len(title) > 160 or len(message) > 4000:
        raise HTTPException(422, "Title limit is 160 characters; message limit is 4,000 characters")
    data = None
    if media:
        if media.content_type not in MEDIA_TYPES:
            raise HTTPException(422, "Choose a supported image or video")
        data = await media.read(MAX_MEDIA + 1)
        if not data or len(data) > MAX_MEDIA:
            raise HTTPException(422, "Upload a non-empty file up to 50 MB")
    # Serialize updates to the current advertisement and its automatic form.
    ad = db.query(models.HomeAdvertisement).filter_by(id=1).with_for_update().first()
    if not ad:
        ad = models.HomeAdvertisement(id=1)
        db.add(ad)
    plan = db.get(models.IncentiveFormPlan, ad.incentive_plan_id) if ad.incentive_plan_id else None
    changed = (title != (ad.title or '') or message != (ad.message or '') or
               bool(media and (data != ad.media or media.content_type != ad.media_type)) or
               bool(remove_media and ad.media_type))
    # Preserve the previous offer before replacing its media or text.
    if plan and ad.media_type and not plan.offer_media_type:
        plan.offer_media, plan.offer_media_type = ad.media, ad.media_type
    if remove_media:
        ad.media, ad.media_type = None, None
    if media:
        ad.media, ad.media_type = data, media.content_type
    if not (title or message or ad.media_type):
        raise HTTPException(422, "Add text, an image or a video before saving")
    # Changed offers receive a separate form so historical submissions stay with the old offer.
    if not plan or changed:
        plan = models.IncentiveFormPlan(name=title or 'Incentive offer', description=message,
                                       active=True, created_by=user.id, created_at=stamp(),
                                       offer_media=ad.media, offer_media_type=ad.media_type)
        db.add(plan)
        db.flush()
    ad.form_url = ""
    ad.incentive_plan_id = plan.id
    ad.title, ad.message, ad.visible, ad.version = title, message, visible, uuid4().hex
    db.commit()
    return serialize(ad)


@router.patch("/visibility")
def visibility(visible: bool = Form(...), db: Session = Depends(get_db), user=Depends(admin)):
    ad = state(db)
    if not ad or not (ad.title or ad.message or ad.media_type or ad.incentive_plan_id):
        raise HTTPException(422, "Save an advertisement first")
    ad.visible = visible
    db.commit()
    return serialize(ad)


@router.delete("")
def clear_ad(db: Session = Depends(get_db), user=Depends(admin)):
    ad = state(db)
    if ad:
        db.delete(ad)
        db.commit()
    return serialize(None)


@router.get("/media")
def read_media(db: Session = Depends(get_db), user=Depends(auth.get_current_user)):
    ad = state(db)
    if not ad or not ad.media_type or (not ad.visible and user.role not in AD_EDITOR_ROLES):
        raise HTTPException(404, "No advertisement media")
    return Response(ad.media, media_type=ad.media_type, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
