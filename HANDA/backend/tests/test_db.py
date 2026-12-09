import json
import unittest
from datetime import date
from unittest.mock import MagicMock, patch

import psycopg
from fastapi import HTTPException
from psycopg_pool import PoolTimeout

from app.db import get_connection
from app.main import BINAN_CENTERS_FILE, create_center, create_evacuation_registration, create_incident, database_readiness, evacuation_center_status, get_resident_active_sos, health, lifespan, list_evacuation_registrations, resident_evacuation_status, seed_binan_evacuation_centers, update_center_details, update_current_profile, update_evacuee_status, write_evacuee
from app.schemas import AdminEvacuationRegistrationCreate, CenterCreate, CenterDetailsUpdate, EvacueeCreate, EvacueeStatusUpdate, IncidentCreate, SelfProfileUpdate


class DatabaseDependencyTests(unittest.TestCase):
    def test_evacuation_registrations_can_be_scoped_to_one_center(self):
        connection = MagicMock()
        connection.execute.return_value.fetchall.return_value = []
        admin = MagicMock(id="admin-1", role="admin")

        result = list_evacuation_registrations(
            include_released=True,
            center_id="center-1",
            connection=connection,
            _=admin,
        )

        self.assertEqual(result, [])
        query, parameters = connection.execute.call_args.args
        self.assertIn("registration.center_id = %s", query)
        self.assertNotIn("registration.status <> 'released'", query)
        self.assertEqual(parameters, ["center-1"])

    def test_resident_active_sos_is_scoped_to_reporter_and_unresolved_sos(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {
            "id": "sos-123",
            "type": "SOS - Medical",
            "status": "in_progress",
            "location_text": "Biñan City",
            "latitude": 14.33,
            "longitude": 121.08,
            "response_eta_minutes": 5,
            "created_at": "2026-11-11T09:00:00Z",
        }

        result = get_resident_active_sos(MagicMock(id="resident-1"), connection)

        self.assertEqual(result["id"], "sos-123")
        self.assertEqual(result["status"], "in_progress")
        query, parameters = connection.execute.call_args.args
        self.assertIn("reporter_user_id = %s", query)
        self.assertIn("type LIKE 'SOS - %%'", query)
        self.assertIn("status <> 'resolved'", query)
        self.assertEqual(parameters, ("resident-1",))

    def test_resident_active_sos_returns_none_when_no_open_alert_exists(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = None

        result = get_resident_active_sos(MagicMock(id="resident-1"), connection)

        self.assertIsNone(result)

    def test_released_registration_is_not_returned_as_resident_status(self):
        connection = MagicMock()
        registration_query = MagicMock()
        member_count_query = MagicMock()
        registration_query.fetchone.return_value = None
        member_count_query.fetchone.return_value = {"member_count": 2}
        connection.execute.side_effect = [registration_query, member_count_query]

        result = resident_evacuation_status(connection, MagicMock(id="resident-1", name="Resident"))

        self.assertIsNone(result["registrationId"])
        self.assertEqual(result["status"], "not_registered")
        self.assertIn("status <> 'released'", connection.execute.call_args_list[0].args[0])

    def test_resident_status_preserves_legacy_registration_status(self):
        registration_query = MagicMock()
        registration_query.fetchone.return_value = {
            "id": "registration-1",
            "verification_code": "123456789",
            "status": "registered",
            "registered_at": None,
            "checked_in_at": None,
            "first_name": "Alex",
            "middle_name": None,
            "last_name": "Rivera",
            "age": 30,
            "sex": "Female",
            "contact_number": None,
            "address": "Poblacion",
            "household_size": 1,
            "checked_in_by": None,
            "center_id": "center-1",
            "center_name": "Community Hall",
            "center_location": "Poblacion",
        }
        members_query = MagicMock()
        members_query.fetchall.return_value = []
        connection = MagicMock()
        connection.execute.side_effect = [registration_query, members_query]

        result = resident_evacuation_status(connection, MagicMock(id="resident-1", name="Alex Rivera"))

        self.assertEqual(result["status"], "registered")
        self.assertEqual(result["center"]["name"], "Community Hall")
        self.assertEqual(result["verificationCode"], "123456789")
        self.assertIn("SELECT registration.id, registration.verification_code", connection.execute.call_args_list[0].args[0])

    @patch("app.main.create_evacuation_verification_code", return_value="123456789")
    def test_admin_can_create_walk_in_household_and_update_occupancy(self, _verification_code):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {
            "id": "center-1", "name": "Community Hall", "capacity": 100,
            "current_occupancy": 20, "status": "available",
        }
        registration = AdminEvacuationRegistrationCreate(
            centerId="center-1",
            firstName="Alex",
            lastName="Rivera",
            age=30,
            sex="Female",
            contactNumber=None,
            address="Poblacion",
            householdSize=2,
            members=[{"name": "Jamie Rivera", "relationship": "Child"}],
        )

        result = create_evacuation_registration(registration, connection, MagicMock(id="admin-1"))

        self.assertEqual(result["status"], "evacuated")
        self.assertIsNone(result["residentUserId"])
        self.assertEqual(result["verificationCode"], "123456789")
        registration_insert = next(call for call in connection.execute.call_args_list if "INSERT INTO evacuation_registrations" in call.args[0])
        self.assertIsNone(registration_insert.args[1][1])
        self.assertEqual(registration_insert.args[1][-1], "evacuated")
        occupancy_update = next(call for call in connection.execute.call_args_list if "UPDATE evacuation_centers" in call.args[0])
        self.assertEqual(occupancy_update.args[1], (2, 2, "center-1"))
        self.assertTrue(any("INSERT INTO evacuation_household_members" in call.args[0] for call in connection.execute.call_args_list))
        connection.commit.assert_called_once()

    @patch("app.main.create_evacuation_verification_code", return_value="123456789")
    @patch("app.main.enqueue_evacuation_status")
    def test_admin_can_link_household_to_resident_and_notify_them(self, enqueue_status, _verification_code):
        connection = MagicMock()
        query_results = [
            {"id": "resident-1", "name": "Alex Rivera"},
            None,
            {"id": "center-1", "name": "Community Hall", "capacity": 100, "current_occupancy": 20, "status": "available"},
            {"id": "center-1", "name": "Community Hall", "capacity": 100, "current_occupancy": 21, "status": "limited"},
        ]
        connection.execute.return_value.fetchone.side_effect = query_results
        registration = AdminEvacuationRegistrationCreate(
            residentUserId="resident-1",
            centerId="center-1",
            firstName="Alex",
            lastName="Rivera",
            age=30,
            sex="Female",
            address="Poblacion",
            householdSize=1,
        )

        result = create_evacuation_registration(registration, connection, MagicMock(id="admin-1"))

        self.assertEqual(result["residentUserId"], "resident-1")
        self.assertEqual(result["verificationCode"], "123456789")
        resident_lookup = connection.execute.call_args_list[0].args[0]
        self.assertIn("role = 'Resident'", resident_lookup)
        self.assertEqual(result["status"], "evacuated")
        enqueue_status.assert_called_once()
        self.assertEqual(enqueue_status.call_args.args[1], "resident-1")
        self.assertIn("Community Hall", enqueue_status.call_args.args[3])
        self.assertTrue(any("UPDATE evacuation_centers" in call.args[0] for call in connection.execute.call_args_list))
        connection.commit.assert_called_once()

    def test_admin_cannot_register_at_full_center(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {
            "id": "center-1", "name": "Community Hall", "capacity": 10,
            "current_occupancy": 10, "status": "full",
        }
        registration = AdminEvacuationRegistrationCreate(
            centerId="center-1",
            firstName="Alex",
            lastName="Rivera",
            age=30,
            sex="Female",
            address="Poblacion",
            householdSize=1,
        )

        with self.assertRaises(HTTPException) as error:
            create_evacuation_registration(registration, connection, MagicMock(id="admin-1"))

        self.assertEqual(error.exception.status_code, 409)
        connection.commit.assert_not_called()

    def test_admin_cannot_register_household_over_remaining_capacity(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {
            "id": "center-1", "name": "Community Hall", "capacity": 10,
            "current_occupancy": 9, "status": "limited",
        }
        registration = AdminEvacuationRegistrationCreate(
            centerId="center-1",
            firstName="Alex",
            lastName="Rivera",
            age=30,
            sex="Female",
            address="Poblacion",
            householdSize=2,
            members=[{"name": "Jamie Rivera", "relationship": "Child"}],
        )

        with self.assertRaises(HTTPException) as error:
            create_evacuation_registration(registration, connection, MagicMock(id="admin-1"))

        self.assertEqual(error.exception.status_code, 409)
        self.assertFalse(any("UPDATE evacuation_centers" in call.args[0] for call in connection.execute.call_args_list))
        connection.commit.assert_not_called()

    def test_admin_can_update_center_details_and_close_it(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.side_effect = [
            {"id": "center-1", "name": "Community Hall", "status": "available", "current_occupancy": 3},
            {"id": "center-1", "name": "Community Hall", "status": "closed", "capacity": 100, "current_occupancy": 3},
        ]
        update = CenterDetailsUpdate(
            name="Community Hall",
            location="Poblacion, Biñan",
            capacity=100,
            status="closed",
            coordinatorName="Ana Santos",
            contactNumber="09171234567",
            notes="Accessible entrance",
        )

        result = update_center_details("center-1", update, connection, MagicMock(id="admin-1"))

        self.assertEqual(result["status"], "closed")
        self.assertEqual(connection.execute.call_args_list[1].args[1][3], "closed")
        connection.commit.assert_called_once()

    @patch("app.db.open_connection_pool")
    def test_connection_is_borrowed_from_pool_and_returned(self, open_pool):
        connection = MagicMock()
        pool = open_pool.return_value
        pool.connection.return_value.__enter__.return_value = connection

        dependency = get_connection()
        self.assertIs(next(dependency), connection)
        with self.assertRaises(StopIteration):
            next(dependency)

        pool.connection.assert_called_once_with(timeout=4)
        pool.connection.return_value.__exit__.assert_called_once_with(None, None, None)

    @patch("app.db.open_connection_pool")
    @patch("app.db.logger.warning")
    def test_pool_timeout_returns_service_unavailable(self, log_warning, open_pool):
        open_pool.return_value.connection.return_value.__enter__.side_effect = PoolTimeout("pooler timeout")
        with self.assertRaises(HTTPException) as error:
            next(get_connection())

        self.assertEqual(error.exception.status_code, 503)
        open_pool.return_value.connection.assert_called_once_with(timeout=4)
        log_warning.assert_called_once()

    @patch("app.db.open_connection_pool")
    def test_connection_error_returns_service_unavailable(self, open_pool):
        open_pool.return_value.connection.return_value.__enter__.side_effect = psycopg.OperationalError("authentication failed")

        with self.assertRaises(HTTPException) as error:
            next(get_connection())

        self.assertEqual(error.exception.status_code, 503)
        open_pool.return_value.connection.assert_called_once_with(timeout=4)

    def test_liveness_does_not_require_database(self):
        self.assertEqual(health(), {"status": "ok"})

    def test_readiness_executes_lightweight_database_query(self):
        connection = MagicMock()

        self.assertEqual(database_readiness(connection), {"status": "ready", "database": "ok"})
        connection.execute.assert_called_once_with("SELECT 1")

    def test_binan_center_seed_data_is_complete_and_unique(self):
        centers = json.loads(BINAN_CENTERS_FILE.read_text(encoding="utf-8"))

        self.assertEqual(len(centers), 26)
        self.assertEqual(len({center["id"] for center in centers}), 26)
        self.assertTrue(all(center["name"] and center["location"] and center["contactNumber"] for center in centers))
        self.assertFalse(any("?" in center["location"] for center in centers))

    def test_seeding_upserts_centers_without_overwriting_admin_edits(self):
        connection = MagicMock()
        cursor = connection.cursor.return_value.__enter__.return_value

        seed_binan_evacuation_centers(connection)

        sql = cursor.executemany.call_args.args[0]
        self.assertEqual(len(cursor.executemany.call_args.args[1]), 26)
        self.assertIn("ON CONFLICT (id) DO UPDATE", sql)
        self.assertNotIn("capacity = EXCLUDED", sql)
        self.assertIn("NOT EXISTS", connection.execute.call_args.args[0])

    def test_write_evacuee_passes_sql_parameters_as_a_tuple(self):
        connection = MagicMock()
        evacuee = EvacueeCreate(
            id="evacuee-1",
            firstName="Alex",
            lastName="Rivera",
            age=30,
            sex="Other",
            address="Biñan",
        )

        result = write_evacuee(connection, evacuee)

        self.assertEqual(result["id"], "evacuee-1")
        self.assertEqual(len(connection.execute.call_args.args), 2)
        self.assertEqual(connection.execute.call_args.args[1][0], "evacuee-1")

    def test_update_evacuee_status_passes_sql_parameters_as_a_tuple(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {"id": "evacuee-1"}

        update_evacuee_status("evacuee-1", EvacueeStatusUpdate(evacuationStatus="checked_in"), connection)

        self.assertEqual(len(connection.execute.call_args.args), 2)
        self.assertEqual(connection.execute.call_args.args[1], ("checked_in", "evacuee-1"))

    def test_create_center_passes_sql_parameters_as_a_tuple(self):
        connection = MagicMock()
        center = CenterCreate(name="Community Hall", location="Poblacion", capacity=100)

        create_center(center, connection, MagicMock())

        self.assertEqual(len(connection.execute.call_args.args), 2)
        self.assertEqual(connection.execute.call_args.args[1][1:5], ("Community Hall", "Poblacion", 100, 0))

    def test_center_status_is_derived_from_occupancy_and_capacity(self):
        self.assertEqual(evacuation_center_status(10, 0, "available"), "available")
        self.assertEqual(evacuation_center_status(10, 2, "available"), "limited")
        self.assertEqual(evacuation_center_status(10, 10, "limited"), "full")
        self.assertEqual(evacuation_center_status(10, 2, "closed"), "closed")

    def test_unregistered_resident_count_includes_user_and_saved_household(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.side_effect = [None, {"member_count": 2}]

        result = resident_evacuation_status(connection, MagicMock(id="resident-1", name="Resident"))

        self.assertEqual(result["householdCount"], 3)

    def test_registered_household_count_includes_resident(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {
            "id": "registration-1",
            "status": "registered",
            "registered_at": None,
            "checked_in_at": None,
            "first_name": "Alex",
            "middle_name": None,
            "last_name": "Rivera",
            "age": 30,
            "sex": "Other",
            "contact_number": "09171234567",
            "address": "Biñan",
            "household_size": 1,
            "checked_in_by": None,
            "center_id": "center-1",
            "center_name": "Community Hall",
            "center_location": "Poblacion",
        }
        connection.execute.return_value.fetchall.return_value = [
            {"id": "member-1"},
            {"id": "member-2"},
        ]

        result = resident_evacuation_status(connection, MagicMock(id="resident-1", name="Resident"))

        self.assertEqual(result["householdCount"], 3)

    def test_create_incident_persists_resident_report_and_commits(self):
        connection = MagicMock()
        photo_uris = ["data:image/jpeg;base64,Y2FwdHVyZWQtcGhvdG8="]
        incident = IncidentCreate(
            id="incident-1",
            type="Flooding",
            description="Flood water is rising.",
            location="Poblacion",
            photoUris=photo_uris,
        )

        result = create_incident(incident, connection, MagicMock(id="resident-1", role="resident"))

        self.assertEqual(result["status"], "accepted")
        self.assertEqual(connection.execute.call_args.args[1][3], "medium")
        self.assertEqual(json.loads(connection.execute.call_args.args[1][7]), photo_uris)
        self.assertEqual(connection.execute.call_args.args[1][-1], "resident-1")
        connection.commit.assert_called_once()

    def test_update_current_profile_persists_structured_profile_fields(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.return_value = {
            "id": "user-1",
            "name": "Alex Marie Rivera III",
            "first_name": "Alex",
            "middle_name": "Marie",
            "last_name": "Rivera",
            "suffix": "III",
            "job_position": "Coordinator",
            "email": "alex@example.org",
            "birthday": date(1990, 1, 2),
            "sex": "Female",
            "mobile_number": "",
            "current_address": "123 Main Street",
            "role": "Responder",
        }

        result = update_current_profile(
            SelfProfileUpdate(
                firstName="Alex",
                middleName="Marie",
                lastName="Rivera",
                suffix="III",
                position="Coordinator",
                birthday=date(1990, 1, 2),
                sex="Female",
                currentAddress="123 Main Street",
            ),
            MagicMock(id="user-1"),
            connection,
        )

        self.assertEqual(result["name"], "Alex Marie Rivera III")
        self.assertEqual(result["suffix"], "III")
        self.assertEqual(result["position"], "Coordinator")
        self.assertEqual(connection.execute.call_args_list[1].args[1], ("Alex Marie Rivera III", "Alex", "Marie", "Rivera", "III", "Coordinator", date(1990, 1, 2), "Female", "123 Main Street", "user-1"))
        connection.commit.assert_called_once()

    def test_update_current_profile_preserves_suffix_and_position_for_older_clients(self):
        connection = MagicMock()
        connection.execute.return_value.fetchone.side_effect = [
            {"suffix": "Jr.", "job_position": "Coordinator"},
            {
                "id": "user-1",
                "name": "Alex Marie Rivera Jr.",
                "first_name": "Alex",
                "middle_name": "Marie",
                "last_name": "Rivera",
                "suffix": "Jr.",
                "job_position": "Coordinator",
                "email": "alex@example.org",
                "birthday": date(1990, 1, 2),
                "sex": "Female",
                "mobile_number": "",
                "current_address": "123 Main Street",
                "role": "Responder",
            },
        ]
        connection.execute.return_value.fetchall.return_value = []

        update_current_profile(
            SelfProfileUpdate(
                firstName="Alex",
                middleName="Marie",
                lastName="Rivera",
                birthday=date(1990, 1, 2),
                sex="Female",
                currentAddress="123 Main Street",
            ),
            MagicMock(id="user-1"),
            connection,
        )

        self.assertEqual(connection.execute.call_args_list[1].args[1][4:6], ("Jr.", "Coordinator"))


class DatabaseStartupTests(unittest.IsolatedAsyncioTestCase):
    @patch("app.main.logger.warning")
    @patch("app.main.ensure_default_users")
    @patch("app.main.ensure_operational_schema", side_effect=psycopg.OperationalError("database unavailable"))
    async def test_startup_continues_when_database_is_unavailable(self, ensure_schema, ensure_users, log_warning):
        async with lifespan(None):
            self.assertTrue(True)

        ensure_schema.assert_called_once()
        ensure_users.assert_not_called()
        log_warning.assert_called_once()


if __name__ == "__main__":
    unittest.main()