"""Isolated incentive-plan forms, validation, access and advertisement linking."""
import unittest
from datetime import date
from uuid import uuid4
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
import auth
import models
from database import get_db
from incentive_forms import router
from home_ads import router as ads_router


class IncentiveFormTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        models.Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.admin = models.User(username='Admin', email='admin@test', password_hash='unused', role='Admin')
        self.employee = models.User(username='Employee', email='employee@test', password_hash='unused', role='SalesExecutive')
        self.other = models.User(username='Other', email='other@test', password_hash='unused', role='BrandPartner')
        self.db.add_all([self.admin, self.employee, self.other])
        self.db.commit()
        self.actor = self.admin
        app = FastAPI()
        app.include_router(router)
        app.include_router(ads_router)
        app.dependency_overrides[get_db] = lambda: self.db
        app.dependency_overrides[auth.get_current_user] = lambda: self.actor
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def plan(self, name='December offer'):
        response = self.client.post('/api/incentive-forms/plans', json={'name': name})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()['id']

    def entry(self, **changes):
        return dict(request_id=str(uuid4()), invoice_no='INV-100', invoice_date='2026-01-01',
                    item_name='Water heater', amount='1500.50', sales_person_name='Sales Person',
                    upi_mobile='9876543210', **changes)

    def test_plans_keep_entries_separate_and_private(self):
        first, second = self.plan(), self.plan('Another plan')
        self.actor = self.employee
        result = self.client.post(f'/api/incentive-forms/plans/{first}/entries', json=self.entry())
        self.assertEqual(result.status_code, 201, result.text)
        self.assertEqual(result.json()['amount'], '1500.50')
        self.assertEqual(result.json()['upi_mobile'], '9876543210')
        self.assertEqual(self.client.get(f'/api/incentive-forms/plans/{first}/entries').status_code, 403)
        self.assertEqual(self.client.get(f'/api/incentive-forms/plans/{second}/entries').status_code, 403)
        self.actor = self.other
        self.assertEqual(self.client.get(f'/api/incentive-forms/plans/{first}/entries').status_code, 403)
        self.assertEqual(self.client.get(f'/api/incentive-forms/plans/{first}/export').status_code, 403)
        self.assertEqual(self.client.post('/api/incentive-forms/plans', json={'name': 'Unauthorized'}).status_code, 403)
        self.actor = self.admin
        self.assertEqual(len(self.client.get(f'/api/incentive-forms/plans/{first}/entries').json()['entries']), 1)
        self.assertIn('INV-100', self.client.get(f'/api/incentive-forms/plans/{first}/export').text)

    def test_retry_is_idempotent_and_does_not_move_between_plans(self):
        first, second = self.plan(), self.plan('Other')
        self.actor = self.employee
        data = self.entry()
        path = f'/api/incentive-forms/plans/{first}/entries'
        one = self.client.post(path, json=data)
        two = self.client.post(path, json=data)
        self.assertEqual(one.json()['id'], two.json()['id'])
        self.assertEqual(self.db.query(models.IncentiveFormEntry).count(), 1)
        self.assertEqual(self.client.post(f'/api/incentive-forms/plans/{second}/entries', json=data).status_code, 409)

    def test_plan_dates_validation_closure_and_existing_history(self):
        plan = self.plan()
        update = {'name': 'Dated plan', 'start_date': '2026-01-01', 'end_date': '2026-01-31'}
        self.assertEqual(self.client.put(f'/api/incentive-forms/plans/{plan}', json=update).status_code, 200)
        path = f'/api/incentive-forms/plans/{plan}/entries'
        self.actor = self.employee
        payload = self.entry()
        for key, bad in [('amount', '-1'), ('amount', '1.001'), ('amount', 'NaN'),
                         ('upi_mobile', '123'), ('invoice_no', '   '),
                         ('invoice_date', '2099-01-01'), ('invoice_date', '2026-02-01')]:
            with self.subTest(key=key, value=bad):
                data = {**payload, key: bad}
                self.assertEqual(self.client.post(path, json=data).status_code, 422)
        self.assertEqual(self.client.post(path, json=payload).status_code, 201)
        self.actor = self.admin
        self.client.put(f'/api/incentive-forms/plans/{plan}', json={**update, 'active': False})
        self.actor = self.employee
        self.assertEqual(self.client.post(path, json=self.entry()).status_code, 409)
        self.assertEqual(self.client.get('/api/incentive-forms/plans').json()['plans'][0]['id'], plan)

    def test_ad_automatically_links_its_new_form(self):
        response = self.client.put('/api/home-ad', data={'title': 'December plan', 'visible': 'true'})
        self.assertEqual(response.status_code, 200, response.text)
        plan = response.json()['incentive_plan_id']
        self.assertEqual(self.db.get(models.IncentiveFormPlan, plan).name, 'December plan')
        self.actor = self.employee
        self.assertEqual(self.client.get('/api/home-ad').json()['incentive_plan_id'], plan)
        result = self.client.post(f'/api/incentive-forms/plans/{plan}/entries', json=self.entry())
        self.assertEqual(result.status_code, 201, result.text)

    def test_submission_access_and_edits_follow_exact_role_matrix(self):
        plan = self.plan()
        self.actor = self.employee
        data = self.entry()
        entry = self.client.post(f'/api/incentive-forms/plans/{plan}/entries', json=data).json()
        original_time = entry['submitted_at']
        patch = {key: value for key, value in data.items() if key != 'request_id'}
        patch['amount'] = '2000.00'
        self.actor = self.admin
        for role in ['Admin', 'HR', 'CEO', 'Director', 'AccountsManager', 'Owner', 'SalesExecutive', 'CategoryManager', 'BrandPartner']:
            self.actor.role = role
            can_read = role in {'Admin', 'HR', 'CEO', 'Director', 'AccountsManager'}
            can_edit = role in {'Admin', 'HR'}
            with self.subTest(role=role):
                listed = self.client.get(f'/api/incentive-forms/plans/{plan}/entries')
                self.assertEqual(listed.status_code, 200 if can_read else 403)
                self.assertEqual(self.client.get(f'/api/incentive-forms/plans/{plan}/export').status_code, 200 if can_read else 403)
                updated = self.client.patch(f"/api/incentive-forms/plans/{plan}/entries/{entry['id']}", json=patch)
                self.assertEqual(updated.status_code, 200 if can_edit else 403)
                if can_edit:
                    self.assertEqual(updated.json()['submitted_at'], original_time)
                    self.assertEqual(updated.json()['user_id'], self.employee.id)
                    self.assertEqual(updated.json()['amount'], '2000.00')
                    self.assertEqual(updated.json()['edited_by'], self.admin.id)
        self.assertEqual(self.db.query(models.IncentiveFormEntry).count(), 1)

    def test_users_can_submit_multiple_times_and_history_is_always_own_only(self):
        plan = self.plan()
        self.actor = self.employee
        path = f'/api/incentive-forms/plans/{plan}'
        for _ in range(2):
            self.assertEqual(self.client.post(path + '/entries', json=self.entry()).status_code, 201)
        self.actor = self.other
        self.assertEqual(self.client.post(path + '/entries', json=self.entry()).status_code, 201)
        self.assertEqual(len(self.client.get(path + '/my-entries').json()['entries']), 1)
        self.actor = self.employee
        history = self.client.get(path + '/my-entries').json()['entries']
        self.assertEqual(len(history), 2)
        self.assertTrue(all(entry['user_id'] == self.employee.id for entry in history))
        self.assertEqual(self.client.get(path + '/entries').status_code, 403)
        self.actor = self.admin
        self.assertEqual(self.client.get(path + '/my-entries').json()['entries'], [])
        self.assertEqual(len(self.client.get(path + '/entries').json()['entries']), 3)

    def test_editing_an_offer_keeps_old_submissions_with_original_offer(self):
        plan = self.plan('Previous offer')
        self.actor = self.employee
        self.assertEqual(self.client.post(f'/api/incentive-forms/plans/{plan}/entries', json=self.entry()).status_code, 201)
        self.actor = self.admin
        revised = self.client.put(f'/api/incentive-forms/plans/{plan}', json={
            'name': 'New offer', 'description': 'New terms'}).json()
        self.assertNotEqual(revised['id'], plan)
        self.assertEqual(self.db.get(models.IncentiveFormPlan, plan).name, 'Previous offer')
        self.assertEqual(len(self.client.get(f'/api/incentive-forms/plans/{plan}/entries').json()['entries']), 1)
        self.assertEqual(self.client.get(f"/api/incentive-forms/plans/{revised['id']}/entries").json()['entries'], [])

    def test_offer_count_increases_for_each_successful_entry_and_is_reviewer_only(self):
        result = self.client.put('/api/home-ad', data={'title': 'Offer', 'visible': 'true'}).json()
        plan = result['incentive_plan_id']
        self.assertEqual(self.client.get('/api/home-ad').json()['submission_count'], 0)
        self.actor = self.employee
        for _ in range(3):
            self.assertEqual(self.client.post(f'/api/incentive-forms/plans/{plan}/entries', json=self.entry()).status_code, 201)
        self.assertIsNone(self.client.get('/api/home-ad').json()['submission_count'])
        self.actor = self.admin
        for role in ['Admin', 'HR', 'CEO', 'Director', 'AccountsManager']:
            self.actor.role = role
            self.assertEqual(self.client.get('/api/home-ad').json()['submission_count'], 3)
        self.actor.role = 'Owner'
        self.assertIsNone(self.client.get('/api/home-ad').json()['submission_count'])

    def test_old_advertisement_gets_one_form_without_being_resaved(self):
        from incentive_forms import backfill_ad_form
        ad = models.HomeAdvertisement(id=1, title='NOV 2026 OFFERS', message='Offer', visible=True)
        self.db.add(ad)
        self.db.commit()
        backfill_ad_form(self.db)
        plan_id = ad.incentive_plan_id
        self.assertIsNotNone(plan_id)
        self.assertEqual(self.db.get(models.IncentiveFormPlan, plan_id).name, 'NOV 2026 OFFERS')
        backfill_ad_form(self.db)
        self.assertEqual(ad.incentive_plan_id, plan_id)
        self.assertEqual(self.db.query(models.IncentiveFormPlan).count(), 1)


if __name__ == '__main__':
    unittest.main()
