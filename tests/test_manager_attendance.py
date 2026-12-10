"""Isolated authorization regressions for manager outlet attendance."""
from datetime import date, datetime
from io import BytesIO
import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from openpyxl import load_workbook
import test_analytics as isolated
import auth
import models
from attendance_exports import router

main = isolated.main
tearDownModule = isolated.tearDownModule


def attendance_export_emp_ids(content):
    workbook = load_workbook(BytesIO(content))
    if 'Attendance Detail' in workbook.sheetnames:
        rows = list(workbook['Attendance Detail'].values)[1:]
    else:
        rows = list(workbook.active.values)[1:]
    return {row[0] for row in rows if row and row[0] is not None}


class ManagerAttendanceTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        models.Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()
        self.stores = [models.Store(name='Outlet A'), models.Store(name='Outlet B')]
        self.db.add_all(self.stores)
        self.db.flush()
        self.users = []
        for index, (role, outlet) in enumerate([('CategoryManager', 0), ('Employee', 0), ('Employee', 1), ('CategoryManager', None), ('Admin', None)]):
            user = models.User(username='user'+str(index), email=str(index)+'@example.test', role=role,
                               password_hash='unused', status='Active', store_id=self.stores[outlet].id if outlet is not None else None)
            self.db.add(user)
            self.users.append(user)
        self.db.flush()
        for index, user in enumerate(self.users, 1):
            self.db.add(models.IdentityCard(user_id=user.id, employee_id=f'IDS-TEST-2600{index}',
                employee_name=user.username, designation=user.role, mobile=''))
        self.records = []
        for employee, outlet in [(1, 0), (2, 1), (1, 1)]:
            record = models.AttendanceRecord(user_id=self.users[employee].id, store_id=self.stores[outlet].id,
                attendance_date=date(2026, 9, 23 if outlet == 0 else 22), checkin_at=datetime(2026, 9, 23 if outlet == 0 else 22, 9), checkin_selfie='saved-photo')
            self.db.add(record)
            self.records.append(record)
        self.db.commit()
        self.actor = self.users[0]
        app = FastAPI()
        app.include_router(router)
        app.get('/summary')(main.attendance_admin_summary)
        app.get('/profile', response_model=main.schemas.MyProfileOut)(main.get_my_profile)
        app.get('/history/{user_id}')(main.attendance_user_history)
        app.get('/selfies/{record_id}')(main.get_attendance_selfies)
        app.dependency_overrides[main.get_db] = lambda: self.db
        app.dependency_overrides[auth.get_current_user] = lambda: self.actor
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def test_unmarked_executives_are_excluded_and_marked_executives_are_present(self):
        self.actor = self.users[4]
        for role in ('CEO', 'Director'):
            person = self.users[0]
            person.role = role
            self.db.commit()
            response = self.client.get('/summary?from_date=2026-09-23&to_date=2026-09-24').json()
            self.assertNotIn(person.id, {row['user_id'] for row in response['rows']})
            punch = models.AttendanceRecord(user_id=person.id, store_id=self.stores[0].id,
                attendance_date=date(2026, 9, 23), checkin_at=datetime(2026, 9, 23, 9))
            self.db.add(punch)
            self.db.commit()
            response = self.client.get('/summary?from_date=2026-09-23&to_date=2026-09-24').json()
            row = next(row for row in response['rows'] if row['user_id'] == person.id)
            self.assertEqual(row['present_days'], 1)
            self.assertEqual(row['absent_days'], 0)
            self.db.delete(punch)
            self.db.commit()

    def test_exports_never_invent_executive_absences(self):
        from attendance_exports import export_rows, _build_monthly_workbook
        person = self.users[0]
        person.role = 'Director'
        self.db.commit()
        start, end = date(2026, 9, 23), date(2026, 9, 24)
        self.assertEqual(export_rows(self.db, start=start, end=end, user_id=person.id), [])
        self.db.add(models.AttendanceRecord(user_id=person.id, store_id=self.stores[0].id,
            attendance_date=start, checkin_at=datetime(2026, 9, 23, 9)))
        self.db.commit()
        rows = export_rows(self.db, start=start, end=end, user_id=person.id)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][3], 'Present')
        self.assertEqual(export_rows(self.db, start=start, end=end, user_id=person.id, status='Absent'), [])
        exported = _build_monthly_workbook(self.db, start, end)
        workbook = load_workbook(BytesIO(exported.body))
        row = next(row for row in workbook['Working Hrs'].values if row[0] == 'IDS-TEST-26001')
        self.assertEqual(row[2], 1)
        self.assertEqual(row[4], 0)

    def test_dashboard_defaults_to_own_outlet_and_rejects_override(self):
        response = self.client.get('/summary?from_date=2026-09-23&to_date=2026-09-23')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual({row['user_id'] for row in response.json()['rows']}, {self.users[0].id, self.users[1].id})
        self.assertEqual(self.client.get('/summary?store_id='+str(self.stores[1].id)).status_code, 403)
        self.actor = self.users[3]
        self.assertEqual(self.client.get('/summary').status_code, 403)
        self.actor = self.users[1]
        self.assertEqual(self.client.get('/summary').status_code, 403)
        self.actor = self.users[4]
        self.assertEqual(self.client.get('/summary?store_id='+str(self.stores[1].id)).status_code, 200)

    def test_history_and_photos_are_scoped_and_profiles_remain_read_only(self):
        response = self.client.get('/history/'+str(self.users[1].id))
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()['can_edit_profile'])
        self.assertEqual([row['id'] for row in response.json()['history']], [self.records[0].id])
        self.assertEqual(self.client.get('/history/'+str(self.users[2].id)).status_code, 403)
        self.assertEqual(self.client.get('/selfies/'+str(self.records[0].id)).status_code, 200)
        for record in self.records[1:]:
            self.assertEqual(self.client.get('/selfies/'+str(record.id)).status_code, 403)

    def test_exports_cannot_leak_other_outlet_users_or_records(self):
        employee = self.users[1]
        employee.weekoff_day = 'Sunday'
        employee_record = self.records[0]
        employee_record.checkin_at = datetime(2026, 9, 23, 9)
        employee_record.checkout_at = datetime(2026, 9, 23, 17, 30)
        self.db.commit()
        for path in ['/api/attendance/admin-export?date=2026-09-23', '/api/attendance/monthly-export?month=2026-09']:
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else '')
            if 'monthly-export' in path:
                workbook = load_workbook(BytesIO(response.content))
                self.assertEqual(workbook.sheetnames, ['Monthly Summary', 'Attendance Detail', 'Working Hrs'])
                self.assertEqual([workbook['Monthly Summary'].cell(4, column).value for column in range(1, 7)],
                                 ['Emp ID', 'Employee', '1', '2', '3', '4'])
                self.assertEqual(list(workbook['Attendance Detail'].values)[0],
                                 ('Emp ID', 'Employee', 'Date', 'Day', 'Status', 'Punch In', 'Punch Out',
                                  'Working Hrs', 'Punch In Distance (m)', 'Punch Out Distance (m)',
                                  'Punch In Photo', 'Punch Out Photo'))
                detail_row = next(row for row in list(workbook['Attendance Detail'].values)[1:]
                                  if row[0] == 'IDS-TEST-26002')
                self.assertEqual(detail_row[7], 8.5)
                working_sheet = workbook['Working Hrs']
                self.assertEqual(list(working_sheet.values)[0],
                                 ('Emp ID', 'Emp Name', 'Total Present', 'Weekoff', 'Total Absent',
                                  'Working Days', 'Total Working Hrs'))
                totals = next(row for row in list(working_sheet.values)[1:] if row[0] == 'IDS-TEST-26002')
                self.assertEqual(totals, ('IDS-TEST-26002', 'user1', 1, 4, 24, 25, 8.5))
            emp_ids = attendance_export_emp_ids(response.content)
            self.assertTrue(emp_ids)
            self.assertTrue(emp_ids <= {'IDS-TEST-26001', 'IDS-TEST-26002'})
            self.assertEqual(self.client.get(path+'&store_id='+str(self.stores[1].id)).status_code, 403)
        self.assertEqual(self.client.get('/api/attendance/admin-user-export?user_id='+str(self.users[2].id)).status_code, 403)
        response = self.client.get('/api/attendance/admin-user-export?user_id='+str(self.users[1].id))
        self.assertEqual(response.status_code, 200)
        rows = list(load_workbook(BytesIO(response.content)).active.values)[1:]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][0], 'IDS-TEST-26002')
        self.assertEqual(list(load_workbook(BytesIO(response.content)).active.values)[0][-1], 'Working Hrs')
        self.assertEqual(rows[0][-1], 8.5)

    def test_manager_only_sees_ids_and_brand_categories(self):
        brand = models.User(username='Promoter', email='promoter@example.test', role='BrandPartner', store_id=self.stores[0].id, status='Active', password_hash='unused')
        ac = models.User(username='AC', email='ac@example.test', role='AC Technician A', store_id=self.stores[0].id, status='Active', password_hash='unused')
        assigned = models.User(username='Assigned AC', email='akhtarnoor3112@gmail.com', role='Service Manager A', store_id=self.stores[0].id, status='Active', password_hash='unused')
        self.db.add_all([brand, ac, assigned])
        self.db.commit()
        response = self.client.get('/summary')
        self.assertEqual(response.status_code, 200)
        ids = {row['user_id'] for row in response.json()['rows']}
        self.assertIn(brand.id, ids)
        self.assertNotIn(ac.id, ids)
        self.assertNotIn(assigned.id, ids)
        for user in (ac, assigned):
            self.assertEqual(self.client.get('/history/'+str(user.id)).status_code, 403)
            self.assertEqual(self.client.get('/api/attendance/admin-user-export?user_id='+str(user.id)).status_code, 403)
        for category in ('ac_retails', 'ac_projects'):
            self.assertEqual(self.client.get('/summary?emp_category='+category).status_code, 403)
            self.assertEqual(self.client.get('/api/attendance/admin-export?date=2026-09-23&emp_category='+category).status_code, 403)
            self.assertEqual(self.client.get('/api/attendance/monthly-export?month=2026-09&emp_category='+category).status_code, 403)

    def test_summary_uses_latest_saved_profile_name_and_email(self):
        employee = self.users[1]
        card = self.db.get(models.IdentityCard, employee.id)
        card.employee_id = 'IDS-TEST-26099'
        card.employee_name = 'MAHESH PRATAP SINGH'
        card.designation = 'Employee'
        card.mobile = '9876543210'
        employee.full_name = 'MAHESH PRATAP SINGH'
        employee.email = 'updated@example.test'
        self.db.commit()
        for actor in (self.users[0], self.users[4]):
            self.actor = actor
            response = self.client.get('/summary')
            self.assertEqual(response.status_code, 200)
            row = next(item for item in response.json()['rows'] if item['user_id'] == employee.id)
            self.assertEqual(row['display_name'], 'MAHESH PRATAP SINGH')
            self.assertEqual(row['employee_id'], 'IDS-TEST-26099')
            self.assertEqual(row['designation'], 'Employee')
            self.assertEqual(row['email'], 'updated@example.test')
            self.assertEqual(row['username'], employee.username)


    def test_noor_service_manager_is_limited_to_ac_projects(self):
        noor = models.User(username='Noor Akhtar', email='akhtarnoor3112@gmail.com', role='Service Manager A', status='Active', password_hash='unused')
        project = models.User(username='Project tech', email='project@example.test', role='AC Technician A', status='Active', password_hash='unused', store_id=self.stores[1].id)
        retail = models.User(username='Retail tech', email='retail@example.test', role='AC Technician B', status='Active', password_hash='unused')
        other = models.User(username='Other service manager', email='other@example.test', role='Service Manager B', status='Active', password_hash='unused')
        self.db.add_all([noor, project, retail, other])
        self.db.flush()
        self.db.add(models.IdentityCard(user_id=noor.id, employee_id='IDS-TEST-26101',
            employee_name=noor.username, designation=noor.role, mobile=''))
        self.db.add(models.IdentityCard(user_id=project.id, employee_id='IDS-TEST-26102',
            employee_name=project.username, designation=project.role, mobile=''))
        record = models.AttendanceRecord(user_id=project.id, store_id=self.stores[1].id, attendance_date=date(2026, 9, 23), checkin_at=datetime(2026, 9, 23, 9), checkin_selfie='project-photo')
        self.db.add(record)
        self.db.commit()
        self.actor = noor
        response = self.client.get('/summary?from_date=2026-09-23&to_date=2026-09-23')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual({row['user_id'] for row in response.json()['rows']}, {noor.id, project.id})
        self.assertEqual(self.client.get('/history/'+str(project.id)).status_code, 200)
        self.assertFalse(self.client.get('/history/'+str(project.id)).json()['can_edit_profile'])
        self.assertEqual(self.client.get('/selfies/'+str(record.id)).status_code, 200)
        for user in (retail, other, self.users[1]):
            self.assertEqual(self.client.get('/history/'+str(user.id)).status_code, 403)
            self.assertEqual(self.client.get('/api/attendance/admin-user-export?user_id='+str(user.id)).status_code, 403)
        self.assertEqual(self.client.get('/selfies/'+str(self.records[0].id)).status_code, 403)
        for path in ('/summary', '/api/attendance/admin-export?date=2026-09-23', '/api/attendance/monthly-export?month=2026-09'):
            for category in ('ids_emp', 'brand_pro', 'ac_retails'):
                self.assertEqual(self.client.get(path+('&' if '?' in path else '?')+'emp_category='+category).status_code, 403)
        for path in ('/api/attendance/admin-export?date=2026-09-23', '/api/attendance/monthly-export?month=2026-09'):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 200)
            emp_ids = attendance_export_emp_ids(response.content)
            self.assertTrue(emp_ids)
            self.assertTrue(emp_ids <= {'IDS-TEST-26101', 'IDS-TEST-26102'})
        self.actor = other
        self.assertEqual(self.client.get('/summary').status_code, 200)
        self.assertEqual(self.client.get('/history/'+str(project.id)).status_code, 403)
        self.assertEqual(self.client.get('/api/attendance/admin-export?date=2026-09-23').status_code, 200)
        self.actor = noor
        noor.role = 'Employee'
        self.db.commit()
        self.assertEqual(self.client.get('/summary').status_code, 403)


    def test_profile_exposes_service_dashboard_permission_through_response_schema(self):
        for role, email, allowed in (
                ('Service Manager A', 'akhtarnoor3112@gmail.com', True),
                ('Service Manager A', 'other@example.test', True),
                ('Employee', 'akhtarnoor3112@gmail.com', False)):
            with self.subTest(role=role, email=email):
                self.actor.role = role
                self.actor.email = email
                self.db.commit()
                response = self.client.get('/profile')
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIs(response.json()['ac_project_dashboard'], allowed)


    def test_leadership_can_view_all_outlets_details_and_exports(self):
        for role in ('CEO', 'Director', 'AccountsManager'):
            with self.subTest(role=role):
                self.actor = self.users[0]
                self.actor.role = role
                self.db.commit()
                response = self.client.get('/summary')
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual({row['user_id'] for row in response.json()['rows']}, {user.id for user in self.users if user.role not in {'CEO', 'Director'}})
                response = self.client.get('/summary?store_id='+str(self.stores[1].id))
                self.assertEqual(response.status_code, 200)
                self.assertEqual({row['user_id'] for row in response.json()['rows']}, {self.users[2].id})
                response = self.client.get('/history/'+str(self.users[2].id))
                self.assertEqual(response.status_code, 200)
                self.assertFalse(response.json()['can_edit_profile'])
                self.assertEqual(self.client.get('/selfies/'+str(self.records[1].id)).status_code, 200)
                for path in ('/api/attendance/admin-export?date=2026-09-22', '/api/attendance/monthly-export?month=2026-09', '/api/attendance/admin-user-export?user_id='+str(self.users[2].id)):
                    response = self.client.get(path)
                    self.assertEqual(response.status_code, 200, path)
                    self.assertIn('IDS-TEST-26003', attendance_export_emp_ids(response.content))
