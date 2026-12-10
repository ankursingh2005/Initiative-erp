from sqlalchemy import Column, Integer, String, Float, Date, DateTime, ForeignKey, Boolean, LargeBinary, Text, Numeric, UniqueConstraint
from sqlalchemy.orm import relationship
from datetime import datetime
from database import Base


class OutletResponsibility(Base):
    __tablename__ = "outlet360_responsibilities"
    store_id = Column(Integer, ForeignKey("stores.id"), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    kind = Column(String(20), primary_key=True)
    assigned_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    assigned_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class OutletReport(Base):
    __tablename__ = "outlet360_reports"
    id = Column(Integer, primary_key=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    report_date = Column(Date, nullable=False, index=True)
    kind = Column(String(20), nullable=False)
    submitted_at = Column(DateTime, nullable=False)
    details = Column(Text, nullable=False)


class OutletPhoto(Base):
    __tablename__ = "outlet360_photos"
    id = Column(Integer, primary_key=True)
    report_id = Column(Integer, ForeignKey("outlet360_reports.id"), nullable=False, index=True)
    image = Column(LargeBinary, nullable=False)


class OutletComplaint(Base):
    __tablename__ = "outlet360_complaints"
    id = Column(Integer, primary_key=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String(160), nullable=False)
    description = Column(Text, nullable=False)
    priority = Column(String(20), nullable=False)
    status = Column(String(20), nullable=False, default="Open")
    resolution = Column(Text, nullable=False, default="")
    created_at = Column(DateTime, nullable=False)
    updated_at = Column(DateTime, nullable=False)
    updated_by = Column(Integer, ForeignKey("users.id"), nullable=True)


class HomeAdvertisement(Base):
    __tablename__ = "home_advertisement"
    form_url = Column(String(2048), nullable=False, default="", server_default="")
    incentive_plan_id = Column(Integer, ForeignKey("incentive_form_plans.id"), nullable=True)
    id = Column(Integer, primary_key=True)
    title = Column(String(160), nullable=False, default="")
    message = Column(Text, nullable=False, default="")
    visible = Column(Boolean, nullable=False, default=False)
    media = Column(LargeBinary, nullable=True)
    media_type = Column(String(80), nullable=True)
    version = Column(String(40), nullable=True)


class IncentiveFormPlan(Base):
    __tablename__ = "incentive_form_plans"
    id = Column(Integer, primary_key=True)
    name = Column(String(160), nullable=False)
    description = Column(Text, nullable=False, default="")
    active = Column(Boolean, nullable=False, default=True)
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, nullable=False)
    offer_media = Column(LargeBinary, nullable=True)
    offer_media_type = Column(String(80), nullable=True)


class IncentiveFormEntry(Base):
    __tablename__ = "incentive_form_entries"
    __table_args__ = (UniqueConstraint("user_id", "request_id", name="uq_incentive_entry_request"),)
    id = Column(Integer, primary_key=True)
    plan_id = Column(Integer, ForeignKey("incentive_form_plans.id"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    request_id = Column(String(36), nullable=False)
    invoice_no = Column(String(80), nullable=False)
    invoice_date = Column(Date, nullable=False)
    item_name = Column(String(200), nullable=False)
    amount = Column(Numeric(12, 2), nullable=False)
    sales_person_name = Column(String(120), nullable=False)
    upi_mobile = Column(String(10), nullable=False)
    submitted_at = Column(DateTime, nullable=False)
    edited_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    edited_at = Column(DateTime, nullable=True)


# ============================================================
# SIMPLE MASTER TABLES
# (Just enough to test the scheme engine realistically.
#  Your full ERP will expand these later with more fields.)
# ============================================================

class Brand(Base):
    __tablename__ = "brands"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    subcategory_id = Column(Integer, ForeignKey("sub_categories.id"), nullable=True)
    # True only for brands created by the startup CATEGORY_BRAND_LISTS
    # reseed itself. The reseed's "remove previous brands" cleanup step
    # only ever touches brands it marked here - a brand added by a real
    # user (through the UI/API) is never auto-deleted or unassigned by it,
    # no matter what category/subcategory it's placed in.
    is_seeded_default = Column(Boolean, nullable=False, default=False, server_default="0")

    products = relationship("Product", back_populates="brand", cascade="all, delete-orphan")
    subcategory = relationship("SubCategory", back_populates="brands")


class Category(Base):
    __tablename__ = "categories"
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(10), unique=True, nullable=False)
    name = Column(String(100), nullable=False)

    subcategories = relationship("SubCategory", back_populates="category", cascade="all, delete-orphan")


class SubCategory(Base):
    __tablename__ = "sub_categories"
    id = Column(Integer, primary_key=True, index=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=False)
    name = Column(String(100), nullable=False)

    category = relationship("Category", back_populates="subcategories")
    brands = relationship("Brand", back_populates="subcategory")


class Store(Base):
    __tablename__ = "stores"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), unique=True, nullable=False)
    code = Column(String(20), unique=True, nullable=True)
    city = Column(String(100), nullable=True)
    status = Column(String(20), default="Active")
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    geofence_radius_m = Column(Float, nullable=True, default=100)


class Product(Base):
    __tablename__ = "products"
    id = Column(Integer, primary_key=True, index=True)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=False)
    name = Column(String(150), nullable=False)

    brand = relationship("Brand", back_populates="products")
    variants = relationship("Variant", back_populates="product", cascade="all, delete-orphan")


class Variant(Base):
    __tablename__ = "variants"
    id = Column(Integer, primary_key=True, index=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    name = Column(String(150), nullable=False)

    product = relationship("Product", back_populates="variants")


class Customer(Base):
    __tablename__ = "customers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    phone = Column(String(30), nullable=True)
    city = Column(String(100), nullable=True)


class Dealer(Base):
    __tablename__ = "dealers"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    city = Column(String(100), nullable=True)
    contact = Column(String(50), nullable=True)


# ============================================================
# SCHEME TABLES
# ============================================================

class Scheme(Base):
    __tablename__ = "schemes"
    id = Column(Integer, primary_key=True, index=True)
    scheme_code = Column(String(50), unique=True, nullable=False)
    scheme_name = Column(String(200), nullable=False)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=True)
    subcategory_id = Column(Integer, ForeignKey("sub_categories.id"), nullable=True)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    variant_id = Column(Integer, ForeignKey("variants.id"), nullable=True)
    offer_type = Column(String(50), nullable=False, default="Backend")
    offer_value = Column(Float, default=0)
    calculation_method = Column(String(50), nullable=False, default="Fixed Amount")
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    min_qty = Column(Integer, default=0)
    max_qty = Column(Integer, nullable=True)
    applicable_branch_id = Column(Integer, ForeignKey("stores.id"), nullable=True)
    applicable_customer = Column(String(100), nullable=True)
    applicable_dealer = Column(String(100), nullable=True)
    status = Column(String(20), default="Active")
    circular_number = Column(String(50), nullable=True)
    remarks = Column(String(255), nullable=True)
    reward_type = Column(String(20), nullable=False, default="Fixed")
    reward_value = Column(Float, default=0)
    reward_type_other = Column(String(100), nullable=True)

    created_date = Column(DateTime, default=datetime.utcnow)

    conditions = relationship(
        "SchemeCondition", back_populates="scheme", cascade="all, delete-orphan"
    )
    slabs = relationship(
        "SchemeSlab", back_populates="scheme", cascade="all, delete-orphan"
    )
    attachments = relationship(
        "SchemeAttachment", back_populates="scheme", cascade="all, delete-orphan"
    )


class SchemeCondition(Base):
    """
    Each row here is ONE condition for a scheme.
    A scheme can have multiple conditions (all must match - AND logic).

    Examples of field_name: "brand_id", "category_id", "store_id",
                             "min_quantity", "min_value"
    Examples of operator:   "=", ">=", "<="
    """
    __tablename__ = "scheme_conditions"
    id = Column(Integer, primary_key=True, index=True)
    scheme_id = Column(Integer, ForeignKey("schemes.id"), nullable=False)
    field_name = Column(String(50), nullable=False)
    operator = Column(String(10), nullable=False)
    value = Column(String(100), nullable=False)

    scheme = relationship("Scheme", back_populates="conditions")


class SchemeSlab(Base):
    """Used only when reward_type = 'Slab'.
    Example: sell 10+ units -> ₹50/unit, sell 20+ units -> ₹80/unit."""
    __tablename__ = "scheme_slabs"
    id = Column(Integer, primary_key=True, index=True)
    scheme_id = Column(Integer, ForeignKey("schemes.id"), nullable=False)
    min_quantity = Column(Integer, nullable=False)
    reward_per_unit = Column(Float, nullable=False)

    scheme = relationship("Scheme", back_populates="slabs")


# ============================================================
# SCHEME DOCUMENT ATTACHMENTS
# A brand promoter/manager attaches the scheme circular (image, PDF, or
# Excel) they received from the brand. Admin can view/download it. The
# file bytes are stored IN THE DATABASE rather than on disk, because
# Render's web-service filesystem is temporary (same reason this project
# already recommends PostgreSQL over SQLite in production - see README).
# Claude reads the document and pre-fills the linked Scheme's fields; the
# scheme is always created with status="Draft" so an Admin reviews and
# confirms it before it goes Active.
# ============================================================

class SchemeAttachment(Base):
    __tablename__ = "scheme_attachments"
    id = Column(Integer, primary_key=True, index=True)
    scheme_id = Column(Integer, ForeignKey("schemes.id"), nullable=False, index=True)
    original_filename = Column(String(255), nullable=False)
    content_type = Column(String(100), nullable=True)
    file_size = Column(Integer, default=0)
    file_data = Column(LargeBinary, nullable=False)

    uploaded_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    # Pending -> Extracted / Failed / Skipped (no ANTHROPIC_API_KEY configured)
    extraction_status = Column(String(20), default="Pending", nullable=False)
    extraction_error = Column(String(500), nullable=True)
    extraction_raw_json = Column(Text, nullable=True)

    created_date = Column(DateTime, default=datetime.utcnow)

    scheme = relationship("Scheme", back_populates="attachments")


# ============================================================
# SALES TABLE (simplified - just enough to trigger the engine)
# ============================================================

class Sale(Base):
    __tablename__ = "sales"
    id = Column(Integer, primary_key=True, index=True)
    invoice_no = Column(String(50), unique=True, nullable=False)
    invoice_date = Column(Date, nullable=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=False)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=False)
    subcategory_id = Column(Integer, ForeignKey("sub_categories.id"), nullable=True)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=True)
    variant_id = Column(Integer, ForeignKey("variants.id"), nullable=True)
    imei = Column(String(100), nullable=True)
    serial_no = Column(String(100), nullable=True)
    model_no = Column(String(100), nullable=True)
    customer_name = Column(String(150), nullable=True)
    product_name = Column(String(200), nullable=False)
    quantity = Column(Integer, nullable=False)
    sale_value = Column(Float, nullable=False)
    sale_value_exact = Column(String(40), nullable=True)
    gst = Column(Float, default=0)
    schemes = Column(String(50), nullable=True)
    schemes_other = Column(String(255), nullable=True)
    scheme_match = Column(String(20), nullable=True)
    scheme_match_other = Column(String(255), nullable=True)
    scheme_amount = Column(Float, default=0)
    scheme_amount_exact = Column(String(40), nullable=True)
    claim_status = Column(String(50), nullable=True)
    claim_status_other = Column(String(255), nullable=True)
    claim_overall_status = Column(String(50), nullable=True)
    settled_date = Column(Date, nullable=True)
    # "BACKEND & UPI" combined scheme: separate amount + claim tracking for
    # each half instead of one single scheme_amount/claim_status pair.
    upi_scheme_amount = Column(Float, nullable=True)
    upi_scheme_amount_exact = Column(String(40), nullable=True)
    upi_claim_status = Column(String(20), nullable=True)  # Pending / Settled
    backend_scheme_amount = Column(Float, nullable=True)
    backend_scheme_amount_exact = Column(String(40), nullable=True)
    backend_claim_type = Column(String(30), nullable=True)  # Automatic Claim / Mannual Claim
    backend_claim_status = Column(String(20), nullable=True)  # Pending / Settled
    sales_executive = Column(String(150), nullable=True)
    sale_date = Column(Date, nullable=False)


class IntervalSaleUpload(Base):
    __tablename__ = "interval_sales_uploads"
    id = Column(Integer, primary_key=True, index=True)
    sale_date = Column(Date, nullable=False, index=True)
    vch_no = Column(String(80), nullable=True, index=True)
    account = Column(String(200), nullable=True)
    item = Column(String(200), nullable=True, index=True)
    qty = Column(Float, default=0)
    unit = Column(String(50), nullable=True)
    sales_amt = Column(Float, default=0)
    cost_amt = Column(Float, default=0)
    profit_loss = Column(Float, default=0)
    profit_percent = Column(Float, default=0)
    source_file = Column(String(255), nullable=True, index=True)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow)


# ============================================================
# CLAIM TABLES
# ============================================================

class ClaimHeader(Base):
    __tablename__ = "claim_headers"
    id = Column(Integer, primary_key=True, index=True)
    claim_no = Column(String(50), nullable=True)
    scheme_id = Column(Integer, ForeignKey("schemes.id"), nullable=False)
    sale_id = Column(Integer, ForeignKey("sales.id"), nullable=False)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=True)
    invoice_no = Column(String(50), nullable=True)
    branch_id = Column(Integer, ForeignKey("stores.id"), nullable=True)
    claim_amount = Column(Float, nullable=False)
    status = Column(String(20), default="Draft")
    submission_date = Column(Date, nullable=True)
    approval_date = Column(Date, nullable=True)
    received_date = Column(Date, nullable=True)
    payment_amount = Column(Float, default=0)
    balance = Column(Float, default=0)
    remarks = Column(String(255), nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow)

    history = relationship(
        "ClaimStatusHistory", back_populates="claim", cascade="all, delete-orphan"
    )


class ClaimStatusHistory(Base):
    __tablename__ = "claim_status_history"
    id = Column(Integer, primary_key=True, index=True)
    claim_id = Column(Integer, ForeignKey("claim_headers.id"), nullable=False)
    old_status = Column(String(20))
    new_status = Column(String(20))
    changed_date = Column(DateTime, default=datetime.utcnow)
    remarks = Column(String(255))

    claim = relationship("ClaimHeader", back_populates="history")


# ============================================================
# AI ANALYSIS DASHBOARD (home-page "AI Analysis" tile)
# ============================================================

class AnalyticsUpload(Base):
    """One row per Excel/CSV file uploaded to the AI Analysis dashboard.
    Only metadata about the upload - the actual sales rows it produced live
    in AnalyticsSalesRow. Each new upload replaces the previous dataset."""
    __tablename__ = "analytics_uploads"
    id = Column(Integer, primary_key=True, index=True)
    source_file = Column(String(255), nullable=True)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    uploaded_by_username = Column(String(100), nullable=True)
    row_count = Column(Integer, default=0)
    sheet_count = Column(Integer, default=0)
    date_from = Column(Date, nullable=True)
    date_to = Column(Date, nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow)


class AnalyticsSalesRow(Base):
    """One line-item row parsed out of an AI Analysis Excel/CSV upload
    (Date / Item / Division / Qty / Sales Amt / Cost Amt / Profit-Loss).
    Cleared and replaced wholesale on every new upload."""
    __tablename__ = "analytics_sales_rows"
    id = Column(Integer, primary_key=True, index=True)
    upload_id = Column(Integer, ForeignKey("analytics_uploads.id"), nullable=True, index=True)
    sale_date = Column(Date, nullable=False, index=True)
    item = Column(String(255), nullable=True, index=True)
    division = Column(String(100), nullable=True, index=True)
    brand = Column(String(150), nullable=True, index=True)
    store = Column(String(150), nullable=True)
    vch_no = Column(String(150), nullable=True)
    qty = Column(Float, nullable=True)
    sales_amt = Column(Float, default=0)
    cost_amt = Column(Float, default=0)
    profit_loss = Column(Float, default=0)
    source_sheet = Column(String(100), nullable=True)
    source_file = Column(String(255), nullable=True)


# ============================================================
# USERS & ROLE-BASED ACCESS
# ============================================================

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), index=True, nullable=False)  # no longer unique - multiple users may share a username; email is the unique identifier
    email = Column(String(150), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    full_name = Column(String(150))

    # Role controls what this user can see/do.
    # Admin          - full access to everything
    # StoreManager   - limited to ONE assigned store
    # CategoryManager - limited to ONE assigned category
    # BrandManager   - limited to their assigned brand(s)
    # BrandPartner   - limited to their assigned brand(s) (e.g. brand promoter/partner)
    # Accounts       - can see all claims for payment reconciliation
    role = Column(String(30), nullable=False)

    store_id = Column(Integer, ForeignKey("stores.id"), nullable=True)  # used when role = StoreManager
    category_code = Column(String(20), nullable=True)  # used when role = CategoryManager
    status = Column(String(20), default="Active")
    erp_deleted = Column(Boolean, nullable=False, default=False, server_default="0")
    ems_deleted = Column(Boolean, nullable=False, default=False, server_default="0")
    session_version = Column(Integer, nullable=False, default=1)
    # Employee-selected recurring weekly holiday (Monday-Sunday).
    weekoff_day = Column(String(10), nullable=True)
    weekoff_history = Column(Text, nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow)

    # Email OTP hash and persistent recovery limits (shared by all workers).
    reset_token = Column(String(100), nullable=True)
    reset_token_expires = Column(DateTime, nullable=True)
    reset_requested_at = Column(DateTime, nullable=True)
    reset_request_window = Column(DateTime, nullable=True)
    reset_request_count = Column(Integer, default=0)
    reset_attempts = Column(Integer, default=0)

    brands = relationship("UserBrand", back_populates="user", cascade="all, delete-orphan")


class IdentityCardSequence(Base):
    __tablename__ = "identity_card_sequences"
    prefix = Column(String(35), primary_key=True)
    last_number = Column(Integer, nullable=False, default=0)


class IdentityCard(Base):
    __tablename__ = "identity_cards"
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    employee_id = Column(String(40), unique=True, nullable=False)
    employee_name = Column(String(150), nullable=False)
    designation = Column(String(100), nullable=False)
    mobile = Column(String(25), nullable=False, default="")
    dob = Column(Date, nullable=True)
    joining_date = Column(Date, nullable=True)
    photo = Column(Text, nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class UserBrand(Base):
    """A user can be linked to MULTIPLE brands (used for BrandManager / BrandPartner roles)."""
    __tablename__ = "user_brands"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=False)

    user = relationship("User", back_populates="brands")


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=True, index=True)
    attendance_date = Column(Date, nullable=False, index=True)
    checkin_at = Column(DateTime, nullable=True)
    second_punch_at = Column(DateTime, nullable=True)
    checkout_at = Column(DateTime, nullable=True)
    checkin_selfie = Column(Text, nullable=True)
    second_punch_selfie = Column(Text, nullable=True)
    checkout_selfie = Column(Text, nullable=True)
    checkin_latitude = Column(Float, nullable=True)
    checkin_longitude = Column(Float, nullable=True)
    checkout_latitude = Column(Float, nullable=True)
    checkout_longitude = Column(Float, nullable=True)
    checkin_distance_m = Column(Float, nullable=True)
    checkout_distance_m = Column(Float, nullable=True)
    checkin_accuracy_m = Column(Float, nullable=True)
    checkout_accuracy_m = Column(Float, nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow)


class AttendanceLocationPoint(Base):
    __tablename__ = "attendance_location_points"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=True, index=True)
    captured_at = Column(DateTime, nullable=False, index=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    accuracy_m = Column(Float, nullable=True)
    distance_from_store_m = Column(Float, nullable=True)
    route_distance_m = Column(Float, default=0)


class AttendanceLeave(Base):
    __tablename__ = "attendance_leaves"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    leave_date = Column(Date, nullable=False, index=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


# ============================================================
# PURCHASE ORDER REQUESTS
# ============================================================

class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    id = Column(Integer, primary_key=True, index=True)
    request_no = Column(String(50), unique=True, nullable=False, index=True)
    request_date = Column(Date, nullable=False)
    division = Column(String(50), nullable=True)
    branch_id = Column(Integer, ForeignKey("stores.id"), nullable=True)
    brand_name = Column(String(150), nullable=True)
    supplier_name = Column(String(200), nullable=True)
    supplier_email = Column(String(150), nullable=True)
    supplier_address = Column(String(500), nullable=True)
    supplier_gstin = Column(String(30), nullable=True)
    delivery_address = Column(String(255), nullable=True)
    remarks = Column(String(500), nullable=True)
    status = Column(String(30), nullable=False, default="Requested")
    busy_po_number = Column(String(80), nullable=True, unique=True)
    ordered_date = Column(Date, nullable=True)
    processing_notes = Column(String(500), nullable=True)
    exported_to_busy = Column(Boolean, default=False, nullable=False)
    exported_to_busy_at = Column(DateTime, nullable=True)
    email_sent_at = Column(DateTime, nullable=True)
    email_sent_to = Column(Text, nullable=True)
    verified_at = Column(DateTime, nullable=True)
    verified_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    submitted_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    # Admin approval gate: a Category Manager's request must be Approved by
    # an Admin before MIS is allowed to send it to the supplier / finalize it
    # as Ordered. Set when an Admin moves the status to "Approved".
    approved_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_date = Column(DateTime, nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_date = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    items = relationship("PurchaseOrderItem", back_populates="purchase_order", cascade="all, delete-orphan")
    submitted_by = relationship("User", foreign_keys=[submitted_by_user_id])
    approved_by = relationship("User", foreign_keys=[approved_by_user_id])
    verified_by = relationship("User", foreign_keys=[verified_by_user_id])
    receipts = relationship("PurchaseOrderReceipt", back_populates="purchase_order", cascade="all, delete-orphan", order_by="PurchaseOrderReceipt.id")


class PurchaseOrderReceipt(Base):
    __tablename__ = "purchase_order_receipts"
    id = Column(Integer, primary_key=True)
    purchase_order_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False, index=True)
    location_name = Column(String(200), nullable=False)
    store_id = Column(Integer, ForeignKey("stores.id"), nullable=True)
    document_number = Column(String(100), nullable=False)
    received_date = Column(Date, nullable=False)
    notes = Column(String(500), nullable=True)
    received_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    voided_at = Column(DateTime, nullable=True)
    voided_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    purchase_order = relationship("PurchaseOrder", back_populates="receipts")
    received_by = relationship("User", foreign_keys=[received_by_user_id])
    lines = relationship("PurchaseOrderReceiptLine", cascade="all, delete-orphan")


class PurchaseOrderReceiptLine(Base):
    __tablename__ = "purchase_order_receipt_lines"
    id = Column(Integer, primary_key=True)
    receipt_id = Column(Integer, ForeignKey("purchase_order_receipts.id"), nullable=False)
    purchase_order_item_id = Column(Integer, ForeignKey("purchase_order_items.id"), nullable=False)
    quantity = Column(Integer, nullable=False)


class PurchaseOrderItem(Base):
    __tablename__ = "purchase_order_items"
    id = Column(Integer, primary_key=True, index=True)
    purchase_order_id = Column(Integer, ForeignKey("purchase_orders.id"), nullable=False, index=True)
    product_name = Column(String(200), nullable=False)
    model_no = Column(String(100), nullable=True)
    serial_no = Column(String(100), nullable=True)
    variant = Column(String(100), nullable=True)
    color = Column(String(80), nullable=True)
    hsn_code = Column(String(30), nullable=True)
    stock_balance = Column(Float, nullable=True)
    rate_of_sale = Column(Float, nullable=True)
    quantity = Column(Integer, nullable=False)
    unit = Column(String(30), nullable=False, default="Nos")
    estimated_price = Column(Float, nullable=True)

    purchase_order = relationship("PurchaseOrder", back_populates="items")


# ============================================================
# BRAND VISIBILITY PER DIVISION (for Purchase Order dropdowns)
# A brand's `subcategory_id` above is its primary home (used elsewhere for
# schemes/products) and brand names must stay unique, so a brand can't just
# get a second row for a second category. This table instead says "show this
# existing brand in the Procurement Details dropdown for this category too" —
# e.g. Samsung shows for both Home Entertainment and Mobiles/Handset.
# ============================================================

class BrandCategoryVisibility(Base):
    __tablename__ = "brand_category_visibility"
    id = Column(Integer, primary_key=True, index=True)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=False, index=True)
    category_id = Column(Integer, ForeignKey("categories.id"), nullable=False, index=True)



# ============================================================
# IDS PRICE SYSTEM (brand-wise item price master)
# One row per (brand, item/model). Admin/Accounts/MISExecutive can create,
# bulk-upload, and edit every field. CategoryManager/BrandManager/BrandPartner
# can only VIEW rows scoped to their category/brand(s), and the API only
# returns msp/isp to them - purchase_price and total_stock are stripped
# server-side, never just hidden in the UI.
# ============================================================

class PriceListItem(Base):
    __tablename__ = "price_list_items"
    id = Column(Integer, primary_key=True, index=True)
    brand_id = Column(Integer, ForeignKey("brands.id"), nullable=False, index=True)
    item_details = Column(String(255), nullable=False, index=True)
    model_no = Column(String(100), nullable=True)
    serial_no = Column(String(100), nullable=True)
    imei = Column(String(100), nullable=True)
    total_stock = Column(Integer, nullable=True)
    purchase_price = Column(Float, nullable=True)
    msp = Column(Float, nullable=True)
    isp = Column(Float, nullable=True)
    source_file = Column(String(255), nullable=True)
    updated_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_by_username = Column(String(100), nullable=True)
    created_date = Column(DateTime, default=datetime.utcnow)
    updated_date = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    brand = relationship("Brand")


# ============================================================
# BRAND SUPPLIER EMAIL BOOK
# (Pre-fed contact emails per brand so Admin/MIS can send a PO to every
#  distributor contact for that brand in one click, and add more over time.)
# ============================================================

class BrandSupplierEmail(Base):
    __tablename__ = "brand_supplier_emails"
    id = Column(Integer, primary_key=True, index=True)
    brand_name = Column(String(150), nullable=False, index=True)
    email = Column(String(150), nullable=False)


# ============================================================
# SUPPLIER PROFILE (per supplier name, not per brand)
# Once Admin/MIS types a supplier's address and GSTIN on any purchase
# order, it's remembered here and auto-filled next time the same supplier
# name is used on a different request. Emails are tracked separately in
# SupplierEmail so more than one contact can be saved per supplier.
# ============================================================

class SupplierProfile(Base):
    __tablename__ = "supplier_profiles"
    id = Column(Integer, primary_key=True, index=True)
    supplier_name = Column(String(200), unique=True, nullable=False, index=True)
    supplier_address = Column(String(500), nullable=True)
    supplier_gstin = Column(String(30), nullable=True)
    updated_date = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class SupplierEmail(Base):
    __tablename__ = "supplier_emails"
    id = Column(Integer, primary_key=True, index=True)
    supplier_name = Column(String(200), nullable=False, index=True)
    email = Column(String(150), nullable=False)
    created_date = Column(DateTime, default=datetime.utcnow)


# ============================================================
# AGEING STOCK ANALYSIS (home-page "Ageing Stock Analysis" tile)
# One upload replaces the previous dataset (same pattern as AI Analysis).
# The uploaded workbook has an "All Data" sheet (every item, with closing
# qty split across ageing buckets) plus one sheet per physical location -
# the 5 outlets, Warehouse (MWH), PWH, and Vault - that only lists the
# items actually sitting there. On upload, every item in "All Data" is
# matched by name against each location sheet to work out where it's
# physically present, and classified into Category/Brand using keyword
# rules plus the existing Brand/Category master data.
# ============================================================

class AgeingStockUpload(Base):
    """One row per Ageing Stock Analysis workbook uploaded. Only metadata -
    the parsed items live in AgeingStockItem. Each new upload replaces the
    previous dataset wholesale, same as the AI Analysis dashboard."""
    __tablename__ = "ageing_stock_uploads"
    id = Column(Integer, primary_key=True, index=True)
    source_file = Column(String(255), nullable=True)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    uploaded_by_username = Column(String(100), nullable=True)
    item_count = Column(Integer, default=0)
    location_sheets_found = Column(String(255), nullable=True)  # e.g. "ALM,HZT,ASH,GNG,VKN,MWH,PWH,VAULT"
    unclassified_count = Column(Integer, default=0)
    created_date = Column(DateTime, default=datetime.utcnow)


class AgeingStockItem(Base):
    """One row per item from the 'All Data' sheet of an Ageing Stock
    upload, enriched with a derived Category/Brand and the quantity found
    at each of the 8 locations (detected by matching this item's name
    against the other sheets in the same workbook). Cleared and replaced
    wholesale on every new upload."""
    __tablename__ = "ageing_stock_items"
    id = Column(Integer, primary_key=True, index=True)
    upload_id = Column(Integer, ForeignKey("ageing_stock_uploads.id"), nullable=True, index=True)

    item_details = Column(String(255), nullable=False, index=True)
    unit = Column(String(30), nullable=True)
    closing_qty = Column(Float, default=0)
    # From the "All Data" sheet's Model No. column, when the uploaded
    # workbook has one. Lets the Ageing Stock Analysis search box match
    # either Item Details or Model No. from the same field - see
    # AGEING_HEADER_ALIASES / parse_ageing_stock_workbook in main.py.
    model_no = Column(String(150), nullable=True, index=True)

    # Ageing buckets, in days
    age_0_60 = Column(Float, default=0)
    age_61_90 = Column(Float, default=0)
    age_91_150 = Column(Float, default=0)
    age_151_180 = Column(Float, default=0)
    age_181_365 = Column(Float, default=0)
    age_366_plus = Column(Float, default=0)

    # Derived classification - see classify_ageing_item() in main.py.
    category_code = Column(String(10), nullable=True, index=True)
    category_name = Column(String(100), nullable=True)
    brand_name = Column(String(150), nullable=True, index=True)
    # "Keyword" (matched a known product-type/brand keyword), "Brand Master"
    # (matched the existing Brand table), or "Unclassified" (needs manual
    # review - never silently guessed).
    classification_source = Column(String(20), nullable=True)

    # Quantity of this item found at each location, detected by matching
    # Item Details against that location's sheet in the same workbook.
    qty_alm = Column(Float, default=0)
    qty_hzt = Column(Float, default=0)
    qty_ash = Column(Float, default=0)
    qty_gng = Column(Float, default=0)
    qty_vkn = Column(Float, default=0)
    qty_mwh = Column(Float, default=0)
    qty_rbl = Column(Float, default=0)
    qty_pwh = Column(Float, default=0)
    qty_vault = Column(Float, default=0)
    locations_present = Column(String(150), nullable=True)  # e.g. "ALM, HZT, Vault"

    # JSON: {"qty_alm": {"age_0_60": 1.0, ..., "age_366_plus": 0.0}, "qty_hzt": {...}, ...}
    # - the age-bucket breakdown WITHIN each location, read from that
    # location's own sheet in the uploaded workbook (each location sheet
    # carries the same age-bucket columns as "All Data"). Only locations
    # actually present for this item are included. Without this, the
    # qty_xxx columns above are each location's ALL-TIME total regardless
    # of age, so filtering the report to e.g. ">= 366 Days" would still
    # show a branch's full all-time quantity next to a Closing Qty that
    # only counts the >=366 portion - the two would disagree, and their
    # sum would exceed Closing Qty. This field lets the report compute
    # each branch's quantity for exactly the selected duration bucket(s),
    # so Closing Qty, the duration columns, and every branch column always
    # agree - see location_qty_for_durations() in main.py.
    location_age_buckets_json = Column(Text, nullable=True)

    source_file = Column(String(255), nullable=True)


class MonthlyIncentiveRelease(Base):
    """Monthly report snapshots independent of source uploads and payroll."""
    __tablename__ = "monthly_incentive_releases"
    month = Column(String(7), primary_key=True)
    allowed = Column(Boolean, nullable=False, default=False)
    report_json = Column(Text, nullable=False)
    source_file = Column(String(255), nullable=True)
    allowed_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class IncentiveUpload(Base):
    """Latest shared Incentive Project upload and calculated report."""
    __tablename__ = "incentive_uploads"
    id = Column(Integer, primary_key=True, index=True)
    source_file = Column(String(255), nullable=True)
    content_type = Column(String(150), nullable=True)
    file_data = Column(LargeBinary, nullable=False)
    profit_rate = Column(Float, nullable=False, default=7)
    incentive_rate = Column(Float, nullable=False, default=2.5)
    report_version = Column(Integer, nullable=False, default=7)
    report_json = Column(Text, nullable=False)
    uploaded_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    uploaded_by_username = Column(String(100), nullable=True)
    uploaded_at = Column(DateTime, default=datetime.utcnow, nullable=False)
