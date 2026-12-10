"""Run with: python -m unittest discover -s tests -p test_outlet360.py"""
import base64
import unittest
from io import BytesIO
from datetime import timedelta

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import auth
import models
import outlet360
from database import Base, get_db


class Outlet360Tests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.db.add_all([models.Store(id=1, name='One', status='Active'), models.Store(id=2, name='Two', status='Active')])
        self.user = models.User(id=1, username='Executive', email='one@example.test', password_hash='unused', role='SalesExecutive', store_id=1, status='Active')
        self.other = models.User(id=2, username='Other', email='two@example.test', password_hash='unused', role='SalesExecutive', store_id=2, status='Active')
        self.db.add_all([self.user, self.other])
        self.db.commit()
        app = FastAPI()
        app.include_router(outlet360.router)
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[auth.get_current_user] = lambda: self.user
        self.client = TestClient(app)
        output = BytesIO()
        Image.new('RGB', (20, 20), 'blue').save(output, 'JPEG')
        self.photo = 'data:image/jpeg;base64,' + base64.b64encode(output.getvalue()).decode()

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def report(self, **changes):
        return dict(store_id=1, kind='Opening', event_time='10:00', cleanliness='Good', led_working=True,
                    products_arranged=True, price_tags=True, entrance_clean=True, counters_clean=True,
                    floor_clean=True, photos=[self.photo], **changes)

    def test_store_scope_blocks_foreign_reads_and_writes(self):
        self.assertEqual(self.client.get('/api/outlet360/bootstrap').json()['stores'], [{'id': 1, 'name': 'One'}])
        self.assertEqual(self.client.get('/api/outlet360/dashboard', params={'store_id': 2, 'day': '2026-12-01'}).status_code, 403)
        payload = self.report()
        payload['store_id'] = 2
        self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 403)

    def test_report_and_protected_photo_round_trip(self):
        response = self.client.post('/api/outlet360/reports', json=self.report())
        self.assertEqual(response.status_code, 201, response.text)
        data = self.client.get('/api/outlet360/dashboard', params={'store_id': 1, 'day': response.json()['day']}).json()
        self.assertEqual(data['reports'][0]['submitted_by'], 'Executive')
        photo_id = data['reports'][0]['photos'][0]
        self.assertEqual(self.client.get(f'/api/outlet360/photos/{photo_id}').headers['content-type'], 'image/jpeg')
        self.user.store_id = 2
        self.assertEqual(self.client.get(f'/api/outlet360/photos/{photo_id}').status_code, 403)

    def test_invalid_photos_do_not_save_reports(self):
        payload = self.report()
        for value in [[], ['data:image/jpeg;base64,AAAA'], ['data:text/html;base64,AAAA']]:
            payload['photos'] = value
            self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 422)
        self.assertEqual(self.db.query(models.OutletReport).count(), 0)

    def test_complaint_resolution_requires_manager_and_note(self):
        response = self.client.post('/api/outlet360/complaints', json={'store_id': 1, 'title': 'Broken TV', 'description': 'No sound', 'priority': 'High'})
        self.assertEqual(response.status_code, 201)
        path = '/api/outlet360/complaints/' + str(response.json()['id'])
        self.assertEqual(self.client.patch(path, json={'status': 'Resolved', 'resolution': 'Fixed speaker'}).status_code, 403)
        self.user.role = 'Supervisor'
        self.assertEqual(self.client.patch(path, json={'status': 'Resolved'}).status_code, 422)
        self.assertEqual(self.client.patch(path, json={'status': 'Resolved', 'resolution': 'Fixed speaker'}).status_code, 200)

    def test_leave_and_weekoff_excluded_from_missing_checkins(self):
        day = outlet360.now().date()
        self.user.weekoff_day = day.strftime('%A')
        staff = models.User(id=3, username='Leave', email='leave@example.test', password_hash='unused', role='Employee', store_id=1, status='Active')
        self.db.add(staff)
        self.db.add(models.AttendanceLeave(user_id=3, leave_date=day, created_by=1))
        self.db.commit()
        summary = self.client.get('/api/outlet360/dashboard', params={'store_id': 1, 'day': day.isoformat()}).json()['attendance']
        self.assertEqual(summary, {'total': 2, 'present': 0, 'weekly_off': 1, 'leave': 1, 'not_checked_in': 0})


    def test_opening_and_closing_reject_multiple_photos(self):
        for kind in ['Opening', 'Closing']:
            payload = self.report()
            payload['kind'] = kind
            payload['photos'] = [self.photo, self.photo]
            response = self.client.post('/api/outlet360/reports', json=payload)
            self.assertEqual(response.status_code, 422)
            self.assertIn('exactly one photo', response.json()['detail'])

    def test_edit_retains_photos_and_submission_and_checks_permissions(self):
        created = self.client.post('/api/outlet360/reports', json=self.report()).json()
        report = self.db.get(models.OutletReport, created['id'])
        submitted = report.submitted_at
        photo_ids = [p.id for p in self.db.query(models.OutletPhoto).all()]
        payload = self.report()
        payload.pop('photos')
        payload['event_time'] = '10:30'
        payload['notes'] = 'Corrected details'
        path = f"/api/outlet360/reports/{report.id}"
        self.assertEqual(self.client.patch(path, json=payload).status_code, 200)
        import json
        self.assertEqual(json.loads(report.details)['event_time'], '10:30')
        self.assertEqual(report.submitted_at, submitted)
        self.assertEqual([p.id for p in self.db.query(models.OutletPhoto).all()], photo_ids)
        report.user_id = 2
        self.db.commit()
        self.assertEqual(self.client.patch(path, json=payload).status_code, 403)
        self.db.add(models.OutletResponsibility(store_id=1, user_id=1, kind='Opening', assigned_by=2))
        self.db.commit()
        self.assertEqual(self.client.patch(path, json=payload).status_code, 200)
        payload['store_id'] = 2
        self.assertEqual(self.client.patch(path, json=payload).status_code, 422)

    def test_opening_google_review_counts_persist_and_validate(self):
        payload = self.report()
        payload.update(successful_reviews=3, total_customer_visits=8)
        response = self.client.post('/api/outlet360/reports', json=payload)
        self.assertEqual(response.status_code, 201)
        import json
        details = json.loads(self.db.get(models.OutletReport, response.json()['id']).details)
        self.assertEqual(details['successful_reviews'], 3)
        self.assertEqual(details['total_customer_visits'], 8)
        for reviews, visits in [(-1, 8), (9, 8), (1.5, 8)]:
            payload.update(successful_reviews=reviews, total_customer_visits=visits)
            self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 422)

    def test_accounts_manager_has_outlet_manager_permissions(self):
        self.user.role = 'AccountsManager'
        self.other.store_id = 1
        self.db.commit()
        data = self.client.get('/api/outlet360/bootstrap').json()
        self.assertTrue(data['can_manage'])
        self.assertFalse(data['is_leadership'])
        self.assertEqual([store['id'] for store in data['stores']], [1])
        self.assertEqual(self.client.get('/api/outlet360/overview', params={'day': '2026-12-01'}).status_code, 403)
        self.assertEqual(self.client.put('/api/outlet360/responsibilities/1', json={
            'opening': [2], 'closing': [2]}).status_code, 200)
        for kind in ['Opening', 'Closing']:
            payload = self.report()
            payload['kind'] = kind
            response = self.client.post('/api/outlet360/reports', json=payload)
            self.assertEqual(response.status_code, 201, response.text)
            patch = dict(payload)
            patch.pop('photos')
            patch['notes'] = 'Updated by Accounts Manager'
            self.assertEqual(self.client.patch(
                f"/api/outlet360/reports/{response.json()['id']}", json=patch).status_code, 200)
        display = self.report()
        display['kind'] = 'Display'
        self.assertEqual(self.client.post('/api/outlet360/reports', json=display).status_code, 403)
        self.assertEqual(self.client.get('/api/outlet360/dashboard', params={
            'store_id': 2, 'day': '2026-12-01'}).status_code, 403)

    def test_unmarked_executives_do_not_inflate_outlet_absence(self):
        from datetime import datetime
        self.user.role = 'Admin'
        self.other.store_id = 1
        self.other.role = 'CEO'
        self.db.commit()
        day = outlet360.now().date()
        path = f'/api/outlet360/dashboard?store_id=1&day={day.isoformat()}'
        data = self.client.get(path).json()['attendance']
        self.assertEqual(data['total'], 1)
        self.assertEqual(data['not_checked_in'], 1)
        self.db.add(models.AttendanceRecord(user_id=2, store_id=1, attendance_date=day,
            checkin_at=datetime.combine(day, datetime.min.time())))
        self.db.commit()
        data = self.client.get(path).json()['attendance']
        self.assertEqual(data['total'], 2)
        self.assertEqual(data['present'], 1)
        self.assertEqual(data['not_checked_in'], 1)

    def test_daily_photo_sequence(self):
        payload = self.report()
        for kind in ['Display', 'Closing']:
            payload['kind'] = kind
            self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 409)
        for kind in ['Opening', 'Display', 'Closing']:
            payload['kind'] = kind
            self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 201)
        payload['kind'] = 'Display'
        self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 409)

    def test_manager_and_team_share_one_daily_opening_and_closing(self):
        self.user.role = 'Supervisor'
        self.other.store_id = 1
        self.db.commit()
        for kind in ['Opening', 'Closing']:
            self.db.add(models.OutletResponsibility(store_id=1, user_id=1, kind=kind, assigned_by=1))
        self.db.commit()
        for kind in ['Opening', 'Closing']:
            if kind == 'Closing':
                display = self.report()
                display['kind'] = 'Display'
                self.assertEqual(self.client.post('/api/outlet360/reports', json=display).status_code, 201)
            payload = self.report()
            payload['kind'] = kind
            self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 201)
            self.assertEqual(self.client.post('/api/outlet360/reports', json=payload).status_code, 409)
        self.user.role = 'SalesExecutive'
        self.db.commit()
        self.assertEqual(self.client.post('/api/outlet360/reports', json=self.report()).status_code, 409)
        self.assertEqual(self.db.query(models.OutletReport).count(), 3)

if __name__ == '__main__':
    unittest.main()

    def test_multiple_responsibilities_persist_and_require_manager(self):
        path = '/api/outlet360/responsibilities/1'
        body = {'opening': [1], 'closing': [1]}
        self.assertEqual(self.client.put(path, json=body).status_code, 403)
        self.user.role = 'Supervisor'
        self.other.store_id = 1
        self.db.commit()
        body = {'opening': [1, 2], 'closing': [2]}
        self.assertEqual(self.client.put(path, json=body).status_code, 200)
        data = self.client.get('/api/outlet360/dashboard', params={'store_id': 1, 'day': outlet360.now().date().isoformat()}).json()
        self.assertEqual(set(data['responsibilities']['Opening']), {1, 2})
        self.assertEqual(data['responsibilities']['Closing'], [2])
        self.assertEqual(data['my_responsibilities'], ['Opening'])
        self.other.store_id = 2
        self.db.commit()
        self.assertEqual(self.client.put(path, json=body).status_code, 422)
        self.assertEqual(self.client.put(path, json={'opening': [], 'closing': []}).status_code, 200)
        self.assertEqual(self.db.query(models.OutletResponsibility).count(), 0)

    def test_assigned_employee_can_submit_opening_and_closing_photos(self):
        self.db.add_all([models.OutletResponsibility(store_id=1, user_id=1, kind=kind, assigned_by=1)
                         for kind in ['Opening', 'Closing']])
        self.db.commit()
        for kind in ['Opening', 'Closing']:
            payload = self.report()
            payload['kind'] = kind
            response = self.client.post('/api/outlet360/reports', json=payload)
            self.assertEqual(response.status_code, 201, response.text)
        self.db.query(models.OutletResponsibility).filter_by(kind='Opening').update({'user_id': 2})
        self.db.commit()
        self.assertEqual(self.client.post('/api/outlet360/reports', json=self.report()).status_code, 403)

    def test_outlet_includes_ids_manual_and_brand_promoter_employees(self):
        self.other.store_id = 1
        self.other.role = 'BrandPartner'
        self.db.add(models.User(id=3, username='IDS Staff', email='ids@example.test', password_hash='unused', role='EMSManual', store_id=1, status='Active'))
        self.db.commit()
        data = self.client.get('/api/outlet360/dashboard', params={'store_id': 1, 'day': outlet360.now().date().isoformat()}).json()
        self.assertEqual(data['attendance']['total'], 3)
        self.assertEqual({e['id'] for e in data['employees']}, {1, 2, 3})
        self.user.role = 'Supervisor'
        self.db.commit()
        self.assertEqual(self.client.put('/api/outlet360/responsibilities/1', json={'opening': [2, 3], 'closing': [2, 3]}).status_code, 200)
