from datetime import date, datetime, timedelta, timezone

import pytest
from django.contrib.auth.models import Group
from django.contrib.contenttypes.models import ContentType
from rest_framework import status
from rest_framework.test import APIClient

from attendees.occasions.models import Assembly, Attendance, Character, Gathering, Meet
from attendees.persons.models import Attendee, AttendingMeet, Category, Folk, FolkAttendee, Relation
from attendees.persons.services import FastOnboardService
from attendees.users.models import Menu, MenuAuthGroup, User
from attendees.whereabouts.models import Division, Organization


@pytest.mark.django_db
class TestFastOnboardAttendee:
    def setup_method(self):
        self.client = APIClient()
        self.group = Group.objects.create(name="Test Group")
        self.coworker_group = Group.objects.create(name="attendance_coworkers")

        self.org = Organization.objects.create(
            display_name="Test Church",
            infos={
                "grade_converter": [
                    "Nursery", "Pre-K", "Kindergarten",
                    "1st Grade", "2nd Grade", "3rd Grade",
                    "4th Grade", "5th Grade", "6th Grade",
                    "7th Grade", "8th Grade", "9th Grade",
                    "10th Grade", "11th Grade", "12th Grade",
                ]
            },
        )
        self.user = User.objects.create_user(
            username="testuser",
            email="test@example.com",
            organization=self.org,
        )
        self.user.groups.add(self.coworker_group)
        MenuAuthGroup.objects.create(
            menu=Menu.objects.create(
                organization=self.org, url_name="rosters_list_view", display_name="Rosters", html_type="a"
            ),
            auth_group=self.coworker_group,
            write=True,
        )
        self.client.force_login(self.user)

        self.kid_division = Division.objects.create(
            display_name="Children Ministry",
            slug="children-ministry",
            organization=self.org,
            audience_auth_group=self.group,
            infos={"show_attendee_infos": {"infos-grade": True, "infos-insurer": True}},
        )
        self.adult_division = Division.objects.create(
            display_name="Adult Ministry",
            slug="adult-ministry",
            organization=self.org,
            audience_auth_group=self.group,
            infos={"show_attendee_infos": {}},
        )

        self.family_cat, _ = Category.objects.get_or_create(id=0, defaults={"display_name": "Family", "type": "folk"})
        self.other_cat, _ = Category.objects.get_or_create(id=25, defaults={"display_name": "Other", "type": "folk"})
        self.scheduled_cat, _ = Category.objects.get_or_create(id=1, defaults={"display_name": "Scheduled", "type": "attendingmeet"})
        self.attended_cat, _ = Category.objects.get_or_create(
            id=Attendee.ATTENDED_CATEGORY,
            defaults={"display_name": "attended", "type": "attendance"}
        )

        self.relation_default, _ = Relation.objects.get_or_create(
            id=0,
            defaults={"title": "unspecified", "gender": "unspecified"}
        )
        self.relation_parent, _ = Relation.objects.get_or_create(
            id=1,
            defaults={"title": "parent", "gender": "unspecified", "emergency_contact": True, "consanguinity": True, "relative": True}
        )
        self.relation_child, _ = Relation.objects.get_or_create(
            id=2,
            defaults={"title": "child", "gender": "unspecified", "consanguinity": True, "relative": True}
        )
        self.relation_son, _ = Relation.objects.get_or_create(
            id=3,
            defaults={"title": "son", "gender": "male", "consanguinity": True, "relative": True}
        )
        self.relation_daughter, _ = Relation.objects.get_or_create(
            id=4,
            defaults={"title": "daughter", "gender": "female", "consanguinity": True, "relative": True}
        )
        self.relation_husband, _ = Relation.objects.get_or_create(
            id=5,
            defaults={"title": "husband", "gender": "male", "consanguinity": False, "relative": True, "reciprocal_ids": [6, 14]}
        )
        self.relation_wife, _ = Relation.objects.get_or_create(
            id=6,
            defaults={"title": "wife", "gender": "female", "consanguinity": False, "relative": True, "reciprocal_ids": [5, 14]}
        )
        self.relation_spouse, _ = Relation.objects.get_or_create(
            id=14,
            defaults={"title": "spouse", "gender": "unspecified", "consanguinity": False, "relative": True, "reciprocal_ids": [14]}
        )

        # Assemblies
        self.kid_assembly = Assembly.objects.create(
            display_name="Children Assembly",
            slug="children-assembly",
            division=self.kid_division,
            category=self.other_cat,
        )
        self.adult_assembly = Assembly.objects.create(
            display_name="Adult Assembly",
            slug="adult-assembly",
            division=self.adult_division,
            category=self.other_cat,
        )

        # Characters
        self.kid_character = Character.objects.create(
            assembly=self.kid_assembly,
            display_name="Student",
            slug="kid-student",
            display_order=1,
            type="normal",
        )
        self.adult_character = Character.objects.create(
            assembly=self.adult_assembly,
            display_name="Participant",
            slug="adult-participant",
            display_order=1,
            type="normal",
        )

        # Meets
        now = datetime.now(timezone.utc)
        self.site_type = ContentType.objects.get_for_model(Assembly)
        self.kid_meet = Meet.objects.create(
            assembly=self.kid_assembly,
            major_character=self.kid_character,
            shown_audience=True,
            audience_editable=True,
            start=now - timedelta(days=1),
            finish=now + timedelta(days=365),
            display_name="Kindergarten Sunday School",
            slug="kindergarten-sunday-school",
            infos={"kid_search_families_show_grades": True},
            site_type=self.site_type,
            site_id=str(self.kid_assembly.id),
        )
        self.adult_meet = Meet.objects.create(
            assembly=self.adult_assembly,
            major_character=self.adult_character,
            shown_audience=True,
            audience_editable=True,
            start=now - timedelta(days=1),
            finish=now + timedelta(days=365),
            display_name="English Fellowship",
            slug="english-fellowship",
            infos={},
            site_type=self.site_type,
            site_id=str(self.adult_assembly.id),
        )

        # Gathering
        self.kid_gathering = Gathering.objects.create(
            meet=self.kid_meet,
            start=now,
            finish=now + timedelta(hours=2),
            display_name="Sunday Service Gathering",
            site_type=self.site_type,
            site_id=str(self.kid_assembly.id),
        )

    def test_kid_fast_onboard_with_parent_and_attendance(self):
        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "kid_data": {
                "first_name": "Peter",
                "last_name": "Pan",
                "first_name2": "彼得",
                "last_name2": "潘",
                "gender": "male",
                "birthday_year": 2018,
                "birthday_month": 5,
                "birthday_day": 20,
                "grade": 2,  # Kindergarten index
                "food_pref": "Peanut allergy",
                "insurer": "Kaiser Permanente",
            },
            "parent_data": {
                "first_name": "Mary",
                "last_name": "Pan",
                "first_name2": "瑪麗",
                "last_name2": "潘",
                "gender": "female",
                "phone": "510-555-0199",
                "email": "mary@pan.org",
                "relationship": "parent",
            },
            "unaccompanied": False,
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        data = response.data
        assert data["first_name"] == "Peter"
        assert data["last_name"] == "Pan"
        assert data["first_name2"] == "彼得"
        assert data["last_name2"] == "潘"
        assert data["actual_birthday"] == "2018-05-20"
        assert data["estimated_birthday"] is None
        assert data["warning"] is None
        assert data["attendance_id"] is not None

        # Verify kid Attendee DB record
        kid = Attendee.objects.get(id=data["attendee_id"])
        assert kid.actual_birthday == date(2018, 5, 20)
        assert kid.infos["fixed"]["grade"] == 2
        assert kid.infos["fixed"]["food_pref"] == "Peanut allergy"
        assert kid.infos["fixed"]["insurer"] == "Kaiser Permanente"

        # Verify parent DB record
        parent = Attendee.objects.get(id=data["parent_id"])
        assert parent.first_name == "Mary"
        assert parent.last_name == "Pan"
        assert parent.infos["contacts"]["phone1"] == "+15105550199"
        assert parent.infos["contacts"]["email1"] == "mary@pan.org"
        assert "phone" not in parent.infos["contacts"]
        assert "email" not in parent.infos["contacts"]

        # Verify family folk & FolkAttendee links
        family = Folk.objects.filter(attendees=kid, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family is not None
        assert "Pan family" in family.display_name
        kid_fa = FolkAttendee.objects.get(folk=family, attendee=kid)
        assert kid_fa.role == self.relation_son
        assert kid_fa.display_order == 11
        assert kid_fa.start == date(2018, 5, 20)

        parent_fa = FolkAttendee.objects.get(folk=family, attendee=parent)
        assert parent_fa.role == self.relation_parent
        assert parent_fa.display_order == 1

        # Verify Attendance record
        attendance = Attendance.objects.get(id=data["attendance_id"])
        assert attendance.gathering == self.kid_gathering
        assert attendance.attending == kid.attendings.first()
        assert attendance.category_id == Attendee.ATTENDED_CATEGORY

    def test_kid_fast_onboard_unaccompanied_minor(self):
        payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Oliver",
                "last_name": "Twist",
                "birthday_year": 2017,
                "birthday_month": 3,
                "birthday_day": 15,
                "grade": 1,
                "food_pref": "None",
            },
            "unaccompanied": True,
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        data = response.data
        assert data["warning"] == "⚠Missing companion info"
        assert data["parent_id"] is None

        am = AttendingMeet.objects.get(id=data["attendingmeet_id"])
        assert am.infos["special"]["check_in"] == "⚠Missing companion info"

    def test_auto_clear_unaccompanied_warning_when_parent_linked(self):
        # 1. Onboard unaccompanied kid
        payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Timmy",
                "last_name": "Brown",
                "birthday_year": 2016,
                "birthday_month": 8,
                "birthday_day": 10,
                "grade": 3,
                "food_pref": "None",
            },
            "unaccompanied": True,
        }
        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED
        kid_id = response.data["attendee_id"]
        am_id = response.data["attendingmeet_id"]

        am = AttendingMeet.objects.get(id=am_id)
        assert am.infos["special"]["check_in"] == "⚠Missing companion info"

        # 2. Later, parent arrives and is linked to the kid in a family folk
        kid = Attendee.objects.get(id=kid_id)
        parent = Attendee.objects.create(
            first_name="David",
            last_name="Brown",
            gender="male",
            division=self.kid_division,
            infos={"contacts": {"phone": "510-555-9988"}},
        )
        family = Folk.objects.create(
            category=self.family_cat,
            division=self.kid_division,
            display_name="Brown family",
        )
        FolkAttendee.objects.create(
            folk=family,
            attendee=kid,
            role=self.relation_child,
        )

        # Saving parent's FolkAttendee triggers the post_save receiver
        FolkAttendee.objects.create(
            folk=family,
            attendee=parent,
            role=self.relation_parent,
        )

        # 3. Verify that the warning flag in attendingmeet was automatically cleared
        am.refresh_from_db()
        assert "special" not in (am.infos or {}) or "check_in" not in am.infos.get("special", {})

    def test_adult_fast_onboard_partial_birthday(self):
        # Yearless birthday (only month and day given)
        payload = {
            "meet_slug": self.adult_meet.slug,
            "kid_data": {
                "first_name": "Elder",
                "last_name": "Wang",
                "birthday_month": 12,
                "birthday_day": 25,
            },
            "unaccompanied": False,
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        data = response.data
        assert data["actual_birthday"] is None
        assert data["estimated_birthday"] == "1800-12-25"
        assert data["warning"] is None

        attendee = Attendee.objects.get(id=data["attendee_id"])
        assert attendee.estimated_birthday is not None
        assert str(attendee.estimated_birthday) == "1800-12-25"

    def test_kid_fast_onboard_missing_required_fields(self):
        # Missing birthday year
        payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Baby",
                "last_name": "Doe",
                "birthday_month": 5,
                "birthday_day": 10,
                "grade": 0,
                "food_pref": "Milk",
            },
            "unaccompanied": True,
        }
        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "birthday" in response.data

        # Missing grade
        payload2 = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Baby",
                "last_name": "Doe",
                "birthday_year": 2020,
                "birthday_month": 5,
                "birthday_day": 10,
                "food_pref": "Milk",
            },
            "unaccompanied": True,
        }
        response2 = self.client.post("/persons/api/fast_onboard_attendee/", payload2, format="json")
        assert response2.status_code == status.HTTP_400_BAD_REQUEST
        assert "grade" in response2.data

        # Missing food_pref
        payload3 = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Baby",
                "last_name": "Doe",
                "birthday_year": 2020,
                "birthday_month": 5,
                "birthday_day": 10,
                "grade": 0,
            },
            "unaccompanied": True,
        }
        response3 = self.client.post("/persons/api/fast_onboard_attendee/", payload3, format="json")
        assert response3.status_code == status.HTTP_400_BAD_REQUEST
        assert "food_pref" in response3.data

        # Not unaccompanied and missing parent
        payload4 = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Baby",
                "last_name": "Doe",
                "birthday_year": 2020,
                "birthday_month": 5,
                "birthday_day": 10,
                "grade": 0,
                "food_pref": "None",
            },
            "unaccompanied": False,
        }
        response4 = self.client.post("/persons/api/fast_onboard_attendee/", payload4, format="json")
        assert response4.status_code == status.HTTP_400_BAD_REQUEST
        assert "unaccompanied" in response4.data

    def test_single_name_allowed(self):
        # Kid with only first_name
        payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Prince",
                "birthday_year": 2018,
                "birthday_month": 1,
                "birthday_day": 1,
                "grade": 1,
                "food_pref": "None",
            },
            "unaccompanied": True,
        }
        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED
        assert response.data["first_name"] == "Prince"
        assert response.data["last_name"] is None

        # Kid with only last_name2
        payload2 = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "last_name2": "王",
                "birthday_year": 2018,
                "birthday_month": 1,
                "birthday_day": 1,
                "grade": 1,
                "food_pref": "None",
            },
            "unaccompanied": True,
        }
        response2 = self.client.post("/persons/api/fast_onboard_attendee/", payload2, format="json")
        assert response2.status_code == status.HTTP_201_CREATED
        assert response2.data["last_name2"] == "王"

    def test_custom_relationship_assignment(self):
        guardian_rel, _ = Relation.objects.get_or_create(
            id=15,
            defaults={"title": "guardian", "gender": "unspecified", "reciprocal_ids": [16]}
        )
        ward_rel, _ = Relation.objects.get_or_create(
            id=16,
            defaults={"title": "ward", "gender": "unspecified", "reciprocal_ids": [15]}
        )

        payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Oliver",
                "last_name": "Twist",
                "birthday_year": 2017,
                "birthday_month": 3,
                "birthday_day": 15,
                "grade": 2,
                "food_pref": "None",
            },
            "parent_data": {
                "first_name": "John",
                "last_name": "Brown",
                "phone": "555-1234",
                "division_id": self.adult_division.id,
                "relationship": guardian_rel.id,
            },
            "unaccompanied": False,
        }
        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        kid_id = response.data["attendee_id"]
        parent_id = response.data["parent_id"]

        # Guardian is non-consanguinity, so it should be linked in NON_FAMILY_CATEGORY (category 25)
        # without creating duplicate folks
        assert Folk.objects.filter(attendees=kid_id, category_id=Attendee.NON_FAMILY_CATEGORY).count() == 1

        parent_fa = FolkAttendee.objects.filter(folk__category_id=Attendee.NON_FAMILY_CATEGORY, attendee_id=parent_id, role=guardian_rel).first()
        child_fa = FolkAttendee.objects.filter(folk__category_id=Attendee.NON_FAMILY_CATEGORY, attendee_id=kid_id, role=ward_rel).first()

        assert parent_fa is not None
        assert parent_fa.role.id == guardian_rel.id
        assert parent_fa.role.title == "guardian"

        assert child_fa is not None
        assert child_fa.role.id == ward_rel.id
        assert child_fa.role.title == "ward"

    def test_multiple_companions_and_gathering_occurrence(self):
        guardian_rel, _ = Relation.objects.get_or_create(
            id=15,
            defaults={"title": "guardian", "gender": "unspecified", "reciprocal_ids": [16], "consanguinity": False}
        )
        ward_rel, _ = Relation.objects.get_or_create(
            id=16,
            defaults={"title": "ward", "gender": "unspecified", "reciprocal_ids": [15], "consanguinity": False}
        )

        meeting_time = datetime.now(timezone.utc) + timedelta(minutes=15)
        occurrence_str = f"start_{meeting_time.isoformat()}"

        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": occurrence_str,
            "unaccompanied": False,
            "kid_data": {
                "first_name": "Alice",
                "last_name": "Wonderland",
                "birthday_year": 2017,
                "birthday_month": 5,
                "birthday_day": 20,
                "contact_type": "phone",
                "contact_value": "408-111-2222",
                "grade": 2,
                "food_pref": "No peanuts",
            },
            "companions": [
                {
                    "first_name": "Mary",
                    "last_name": "Wonderland",
                    "division_id": self.adult_division.id,
                    "relationship": self.relation_parent.id,
                    "contact_type": "phone",
                    "contact_value": "408-333-4444",
                },
                {
                    "first_name": "Grandpa",
                    "last_name": "Joe",
                    "division_id": self.adult_division.id,
                    "relationship": guardian_rel.id,
                    "contact_type": "wechat",
                    "contact_value": "grandpajoe_wechat",
                },
            ],
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        kid_id = response.data["attendee_id"]
        companion_ids = response.data["companion_ids"]
        assert len(companion_ids) == 2

        comp1 = Attendee.objects.get(pk=companion_ids[0])
        comp2 = Attendee.objects.get(pk=companion_ids[1])
        assert comp1.first_name == "Mary"
        assert comp1.infos["contacts"]["phone1"] == "+14083334444"
        assert comp2.first_name == "Grandpa"
        assert comp2.infos["contacts"]["wechat1"] == "grandpajoe_wechat"

        # Check emergency contacts in kid.infos
        kid = Attendee.objects.get(pk=kid_id)
        emergency_contacts = kid.infos.get("emergency_contacts", {})
        assert len(emergency_contacts) == 2
        assert str(comp1.id) in emergency_contacts
        assert str(comp2.id) in emergency_contacts

        # Family folk (Category 0) has kid + Mary
        family_folk = Folk.objects.filter(attendees=kid_id, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family_folk is not None
        assert comp1 in family_folk.attendees.all()
        assert comp2 not in family_folk.attendees.all()

        # Non-family folk (Category 25) has kid + Grandpa
        non_family_folk = Folk.objects.filter(attendees=kid_id, category_id=Attendee.NON_FAMILY_CATEGORY).first()
        assert non_family_folk is not None
        assert comp2 in non_family_folk.attendees.all()

        # Gathering was auto-created and attended
        assert response.data["gathering_id"] is not None
        gathering = Gathering.objects.get(pk=response.data["gathering_id"])
        assert gathering.meet == self.kid_meet
        attendance = Attendance.objects.filter(gathering=gathering, attending__attendee=kid).first()
        assert attendance is not None

    def test_adult_fast_onboard_with_companion(self):
        payload = {
            "meet_slug": self.adult_meet.slug,
            "unaccompanied": False,
            "attendees_data": [
                {
                    "first_name": "David",
                    "last_name": "Smith",
                    "gender": "male",
                    "birthday_year": 1985,
                    "birthday_month": 8,
                    "birthday_day": 10,
                    "contact_type": "phone",
                    "contact_value": "(408) 555-1111",
                }
            ],
            "companions": [
                {
                    "first_name": "Sarah",
                    "last_name": "Smith",
                    "gender": "female",
                    "division_id": self.adult_division.id,
                    "relationship": self.relation_spouse.id,
                    "contact_type": "email",
                    "contact_value": "sarah@smith.com",
                }
            ],
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        adult_id = response.data["attendee_id"]
        companion_ids = response.data["companion_ids"]
        assert len(companion_ids) == 1

        adult = Attendee.objects.get(pk=adult_id)
        comp = Attendee.objects.get(pk=companion_ids[0])
        assert adult.first_name == "David"
        assert adult.infos["contacts"]["phone1"] == "+14085551111"
        assert "phone" not in adult.infos["contacts"]
        assert comp.first_name == "Sarah"
        assert comp.infos["contacts"]["email1"] == "sarah@smith.com"

        # Check family folk has both David and Sarah
        family_folk = Folk.objects.filter(attendees=adult_id, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family_folk is not None
        assert comp in family_folk.attendees.all()

        # Check FolkAttendee roles and ranks in adult meet:
        # Male -> husband (rank 1), Female -> wife (rank 2)
        david_fa = FolkAttendee.objects.get(folk=family_folk, attendee=adult)
        assert david_fa.role == self.relation_husband
        assert david_fa.display_order == 1

        sarah_fa = FolkAttendee.objects.get(folk=family_folk, attendee=comp)
        assert sarah_fa.role == self.relation_wife
        assert sarah_fa.display_order == 2

    def test_kid_fast_onboard_daughter_and_multiple_contacts(self):
        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "kid_data": {
                "first_name": "Wendy",
                "last_name": "Darling",
                "gender": "female",
                "birthday_year": 2016,
                "birthday_month": 9,
                "birthday_day": 12,
                "grade": 3,
                "food_pref": "None",
                "contacts": [
                    {"type": "phone", "value": "(510) 111-2222"},
                    {"type": "email", "value": "wendy@darling.org"},
                ],
            },
            "companions": [
                {
                    "first_name": "Mary",
                    "last_name": "Darling",
                    "gender": "female",
                    "division_id": self.adult_division.id,
                    "relationship": self.relation_parent.id,
                    "contacts": [
                        {"type": "phone", "value": "510-333-4444"},
                        {"type": "email", "value": "mary@darling.org"},
                        {"type": "wechat", "value": "mary_wechat"},
                    ],
                }
            ],
            "unaccompanied": False,
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        kid_id = response.data["attendee_id"]
        comp_id = response.data["companion_ids"][0]

        kid = Attendee.objects.get(pk=kid_id)
        comp = Attendee.objects.get(pk=comp_id)

        assert kid.gender == "female"
        assert kid.infos["contacts"]["phone1"] == "+15101112222"
        assert kid.infos["contacts"]["email1"] == "wendy@darling.org"

        assert comp.gender == "female"
        assert comp.infos["contacts"]["phone1"] == "+15103334444"
        assert comp.infos["contacts"]["email1"] == "mary@darling.org"
        assert comp.infos["contacts"]["wechat1"] == "mary_wechat"

        # Check family folk attendee roles and display order
        family = Folk.objects.filter(attendees=kid, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family is not None
        assert "Darling family" in family.display_name

        kid_fa = FolkAttendee.objects.get(folk=family, attendee=kid)
        assert kid_fa.role == self.relation_daughter
        assert kid_fa.display_order == 11
        assert kid_fa.start == date(2016, 9, 12)

        parent_fa = FolkAttendee.objects.get(folk=family, attendee=comp)
        assert parent_fa.role == self.relation_parent
        assert parent_fa.display_order == 1

    def test_fast_onboard_multiple_attendees(self):
        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "attendees_data": [
                {
                    "first_name": "James",
                    "last_name": "Taylor",
                    "gender": "male",
                    "birthday_year": 2017,
                    "birthday_month": 4,
                    "birthday_day": 15,
                    "grade": 1,
                    "food_pref": "None",
                    "contact_type": "phone",
                    "contact_value": "510-999-1111",
                },
                {
                    "first_name": "Emma",
                    "last_name": "Taylor",
                    "gender": "female",
                    "birthday_year": 2019,
                    "birthday_month": 11,
                    "birthday_day": 5,
                    "grade": 0,
                    "food_pref": "No dairy",
                    "contact_type": "email",
                    "contact_value": "emma@taylor.org",
                },
            ],
            "companions": [
                {
                    "first_name": "Robert",
                    "last_name": "Taylor",
                    "gender": "male",
                    "division_id": self.adult_division.id,
                    "relationship": self.relation_parent.id,
                    "contact_type": "phone",
                    "contact_value": "(510) 999-0000",
                }
            ],
            "unaccompanied": False,
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        data = response.data
        assert "attendees" in data
        assert len(data["attendees"]) == 2

        # Verify James and Emma are created and enrolled
        att1_id = data["attendees"][0]["attendee_id"]
        att2_id = data["attendees"][1]["attendee_id"]
        james = Attendee.objects.get(pk=att1_id)
        emma = Attendee.objects.get(pk=att2_id)
        assert james.first_name == "James"
        assert emma.first_name == "Emma"

        # Both have AttendingMeet and Attendance
        assert AttendingMeet.objects.filter(attending__attendee=james, meet=self.kid_meet).exists()
        assert AttendingMeet.objects.filter(attending__attendee=emma, meet=self.kid_meet).exists()
        assert Attendance.objects.filter(gathering=self.kid_gathering, attending__attendee=james).exists()
        assert Attendance.objects.filter(gathering=self.kid_gathering, attending__attendee=emma).exists()

        # Both belong to same family folk
        family = Folk.objects.filter(attendees=james, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family is not None
        assert emma in family.attendees.all()

        james_fa = FolkAttendee.objects.get(folk=family, attendee=james)
        emma_fa = FolkAttendee.objects.get(folk=family, attendee=emma)
        assert james_fa.role == self.relation_son
        assert james_fa.display_order == 11
        assert emma_fa.role == self.relation_daughter
        assert emma_fa.display_order == 12

    def test_adult_fast_onboard_companion_contact_optional(self):
        payload = {
            "meet_slug": self.adult_meet.slug,
            "attendees_data": [
                {
                    "first_name": "Alice",
                    "last_name": "Wong",
                    "gender": "female",
                    "birthday_year": 1990,
                    "contact_type": "phone",
                    "contact_value": "415-555-1234",
                }
            ],
            "companions": [
                {
                    "first_name": "Bob",
                    "last_name": "Wong",
                    "gender": "male",
                    # No contact provided! Should succeed for adult meet
                }
            ],
            "unaccompanied": False,
        }

        response = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert response.status_code == status.HTTP_201_CREATED

        adult_id = response.data["attendee_id"]
        comp_id = response.data["companion_ids"][0]
        alice = Attendee.objects.get(pk=adult_id)
        bob = Attendee.objects.get(pk=comp_id)

        assert alice.first_name == "Alice"
        assert bob.first_name == "Bob"

        family = Folk.objects.filter(attendees=alice, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family is not None
        assert bob in family.attendees.all()

        alice_fa = FolkAttendee.objects.get(folk=family, attendee=alice)
        bob_fa = FolkAttendee.objects.get(folk=family, attendee=bob)
        assert alice_fa.role == self.relation_wife
        assert alice_fa.display_order == 2
        assert bob_fa.role == self.relation_husband
        assert bob_fa.display_order == 1

    def test_birthday_validation_future_and_invalid_year(self, monkeypatch):
        class MidYear(date):  # on December 31 the year has no future date left
            @classmethod
            def today(cls):
                return cls(2026, 6, 15)

        monkeypatch.setattr("attendees.persons.services.fast_onboard_service.date", MidYear)
        current_year = MidYear.today().year

        # 1. Year in future
        payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Time",
                "last_name": "Traveler",
                "birthday_year": current_year + 1,
                "birthday_month": 1,
                "birthday_day": 1,
                "grade": 1,
                "food_pref": "None",
            },
            "unaccompanied": True,
        }
        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_400_BAD_REQUEST
        assert "cannot exceed" in str(res.data)

        # 2. Year before 1900
        payload["kid_data"]["birthday_year"] = 1899
        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_400_BAD_REQUEST
        assert "1900 or later" in str(res.data)

        # 3. Future date within current year
        tomorrow = MidYear.today() + timedelta(days=1)
        payload["kid_data"]["birthday_year"] = tomorrow.year
        payload["kid_data"]["birthday_month"] = tomorrow.month
        payload["kid_data"]["birthday_day"] = tomorrow.day
        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_400_BAD_REQUEST
        assert "cannot be in the future" in str(res.data)

    def test_adult_fast_onboard_exclusivity_and_3plus_attendees(self):
        payload = {
            "meet_slug": self.adult_meet.slug,
            "unaccompanied": False,
            "attendees_data": [
                {
                    "first_name": "Father",
                    "last_name": "Lee",
                    "gender": "male",
                    "birthday_year": 1980,
                    "birthday_month": 1,
                    "birthday_day": 1,
                    "contact_type": "phone",
                    "contact_value": "4085551001",
                },
                {
                    "first_name": "Mother",
                    "last_name": "Lee",
                    "gender": "female",
                    "birthday_year": 1982,
                    "birthday_month": 2,
                    "birthday_day": 2,
                    "contact_type": "phone",
                    "contact_value": "4085551002",
                },
                {
                    "first_name": "Sonny",
                    "last_name": "Lee",
                    "gender": "male",
                    "birthday_year": 2010,
                    "birthday_month": 5,
                    "birthday_day": 5,
                    "contact_type": "phone",
                    "contact_value": "4085551003",
                },
            ],
            "companions": [
                {
                    "first_name": "Daughtery",
                    "last_name": "Lee",
                    "gender": "female",
                    "division_id": self.adult_division.id,
                    "relationship": self.relation_child.id,
                },
                {
                    "first_name": "Baby",
                    "last_name": "Lee",
                    "gender": "unspecified",
                    "division_id": self.adult_division.id,
                    "relationship": self.relation_child.id,
                },
            ],
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED

        data = res.data
        assert len(data["attendee_ids"]) == 3
        assert len(data["companion_ids"]) == 2

        father = Attendee.objects.get(pk=data["attendee_ids"][0])
        mother = Attendee.objects.get(pk=data["attendee_ids"][1])
        sonny = Attendee.objects.get(pk=data["attendee_ids"][2])
        daughtery = Attendee.objects.get(pk=data["companion_ids"][0])
        baby = Attendee.objects.get(pk=data["companion_ids"][1])

        family_folk = Folk.objects.filter(attendees=father.id, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family_folk is not None

        # Check FolkAttendee roles and display_order:
        # 1st male -> husband (rank 1)
        father_fa = FolkAttendee.objects.get(folk=family_folk, attendee=father)
        assert father_fa.role == self.relation_husband
        assert father_fa.display_order == 1

        # 1st female -> wife (rank 2)
        mother_fa = FolkAttendee.objects.get(folk=family_folk, attendee=mother)
        assert mother_fa.role == self.relation_wife
        assert mother_fa.display_order == 2

        # 3rd member (male) -> son (rank 11) + start date = actual_birthday
        sonny_fa = FolkAttendee.objects.get(folk=family_folk, attendee=sonny)
        assert sonny_fa.role == self.relation_son
        assert sonny_fa.display_order == 11
        assert sonny_fa.start == date(2010, 5, 5)

        # 4th member (female) -> daughter (rank 12)
        daughtery_fa = FolkAttendee.objects.get(folk=family_folk, attendee=daughtery)
        assert daughtery_fa.role == self.relation_daughter
        assert daughtery_fa.display_order == 12

        # 5th member (unspecified) -> child (rank 13)
        baby_fa = FolkAttendee.objects.get(folk=family_folk, attendee=baby)
        assert baby_fa.role.title.lower() == "child"
        assert baby_fa.display_order == 13

    def test_adult_fast_onboard_two_males_exclusivity(self):
        payload = {
            "meet_slug": self.adult_meet.slug,
            "unaccompanied": False,
            "attendees_data": [
                {
                    "first_name": "Brother1",
                    "last_name": "Wang",
                    "gender": "male",
                    "contact_type": "phone",
                    "contact_value": "4085552001",
                },
                {
                    "first_name": "Brother2",
                    "last_name": "Wang",
                    "gender": "male",
                    "contact_type": "phone",
                    "contact_value": "4085552002",
                },
            ],
            "companions": [],
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED

        b1 = Attendee.objects.get(pk=res.data["attendee_ids"][0])
        b2 = Attendee.objects.get(pk=res.data["attendee_ids"][1])

        family_folk = Folk.objects.filter(attendees=b1.id, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family_folk is not None

        # 1st male is husband (rank 1)
        b1_fa = FolkAttendee.objects.get(folk=family_folk, attendee=b1)
        assert b1_fa.role == self.relation_husband
        assert b1_fa.display_order == 1

        # 2nd male cannot be husband due to exclusivity, so becomes son (rank 11)
        b2_fa = FolkAttendee.objects.get(folk=family_folk, attendee=b2)
        assert b2_fa.role == self.relation_son
        assert b2_fa.display_order == 11

    def test_february_31_returns_400_json_not_500_html(self):
        # 1. Adult meet with month 2, day 31 (no year)
        payload = {
            "meet_slug": self.adult_meet.slug,
            "attendees_data": [
                {
                    "first_name": "Feb31Adult",
                    "birthday_month": 2,
                    "birthday_day": 31,
                }
            ],
        }
        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_400_BAD_REQUEST
        assert "application/json" in res.headers["content-type"]
        assert "Invalid birthday date" in str(res.data)

        # 2. Kid meet with year 2020, month 2, day 31
        kid_payload = {
            "meet_slug": self.kid_meet.slug,
            "kid_data": {
                "first_name": "Feb31Kid",
                "birthday_year": 2020,
                "birthday_month": 2,
                "birthday_day": 31,
                "grade": 1,
                "food_pref": "None",
            },
            "unaccompanied": True,
        }
        res_kid = self.client.post("/persons/api/fast_onboard_attendee/", kid_payload, format="json")
        assert res_kid.status_code == status.HTTP_400_BAD_REQUEST
        assert "application/json" in res_kid.headers["content-type"]
        assert "Invalid birthday date" in str(res_kid.data)

    def test_unhandled_exception_returns_500_json_not_html(self):
        from unittest.mock import patch
        payload = {
            "meet_slug": self.adult_meet.slug,
            "attendees_data": [
                {
                    "first_name": "CrashTest",
                }
            ],
        }
        with patch.object(FastOnboardService, "fast_onboard", side_effect=RuntimeError("Database explosion!")):
            res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
            assert res.status_code == status.HTTP_500_INTERNAL_SERVER_ERROR
            assert "application/json" in res.headers["content-type"]
            assert "Internal server error" in res.data["detail"]
            assert "Database explosion!" not in str(res.data)

    def test_fast_onboard_with_existing_attendee_id_updates_and_merges_contacts(self):
        # 1. Create an existing attendee with phone1
        existing_attendee = Attendee.objects.create(
            first_name="OriginalName",
            last_name="ExistingLast",
            gender="UNSPECIFIED",
            division=self.adult_meet.assembly.division,
            infos={"contacts": {"phone1": "+15101112222"}, "fixed": {"food_pref": "Vegetarian"}},
        )
        initial_count = Attendee.objects.count()

        now = datetime.now(timezone.utc)
        adult_gathering = Gathering.objects.create(
            meet=self.adult_meet,
            start=now,
            finish=now + timedelta(hours=2),
            display_name="Adult Gathering",
            site_type=self.site_type,
            site_id=str(self.adult_assembly.id),
        )

        # 2. Fast onboard with attendee_id and an additional phone2 + updated food_pref
        payload = {
            "meet_slug": self.adult_meet.slug,
            "gathering_id": adult_gathering.id,
            "attendees_data": [
                {
                    "attendee_id": str(existing_attendee.id),
                    "first_name": "UpdatedName",
                    "contacts": [
                        {"type": "phone", "value": "510-111-2222"},  # duplicate number
                        {"type": "phone", "value": "510-999-8888"},  # new number
                        {"type": "email", "value": "updated@example.com"},
                    ],
                }
            ],
            "unaccompanied": True,
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED
        assert Attendee.objects.count() == initial_count  # NO new attendee created!

        existing_attendee.refresh_from_db()
        assert existing_attendee.first_name == "UpdatedName"
        assert existing_attendee.last_name == "ExistingLast"
        assert existing_attendee.infos["fixed"]["food_pref"] == "Vegetarian"  # preserved

        # Contacts merged cleanly with strictly numbered keys:
        contacts = existing_attendee.infos["contacts"]
        assert contacts["phone1"] == "+15101112222"
        assert contacts["phone2"] == "+15109998888"
        assert contacts["email1"] == "updated@example.com"
        assert "phone" not in contacts
        assert "email" not in contacts

        # Attendance check-in recorded for gathering
        attending = existing_attendee.attendings.first()
        assert Attendance.objects.filter(gathering=adult_gathering, attending=attending).count() == 1

    def test_fast_onboard_with_existing_companion_id_updates_and_links(self):
        existing_parent = Attendee.objects.create(
            first_name="DadName",
            last_name="ExistingFamily",
            gender="MALE",
            division=self.kid_meet.assembly.division,
            infos={"contacts": {"phone1": "+15103334444"}},
        )
        initial_count = Attendee.objects.count()

        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "attendees_data": [
                {
                    "first_name": "NewKid",
                    "last_name": "ExistingFamily",
                    "gender": "MALE",
                    "birthday_year": 2017,
                    "birthday_month": 5,
                    "birthday_day": 10,
                    "grade": 3,
                    "food_pref": "None",
                }
            ],
            "companions": [
                {
                    "attendee_id": str(existing_parent.id),
                    "first_name": "DadUpdated",
                    "contacts": [
                        {"type": "email", "value": "dad@family.org"},
                    ],
                    "relationship": "father",
                }
            ],
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED
        assert Attendee.objects.count() == initial_count + 1  # Only the kid is new, parent is updated

        existing_parent.refresh_from_db()
        assert existing_parent.first_name == "DadUpdated"
        assert existing_parent.infos["contacts"]["phone1"] == "+15103334444"
        assert existing_parent.infos["contacts"]["email1"] == "dad@family.org"
        assert "phone" not in existing_parent.infos["contacts"]

        # Family relation linked
        kid = Attendee.objects.get(first_name="NewKid")
        family = Folk.objects.filter(attendees=kid, category_id=Attendee.FAMILY_CATEGORY).first()
        assert family is not None
        assert existing_parent in family.attendees.all()

    def test_fast_onboard_prioritizes_latest_family_folk(self):
        """When an attendee belongs to multiple families, fast onboard defaults to the latest created family."""
        family_cat = Category.objects.get(pk=Attendee.FAMILY_CATEGORY)
        division = self.kid_meet.assembly.division
        parent = Attendee.objects.create(
            first_name="MultiFamParent",
            last_name="Wang",
            division=division,
            gender="MALE",
        )
        old_family = Folk.objects.create(
            category=family_cat,
            division=division,
            display_name="Old Wang Family",
        )
        new_family = Folk.objects.create(
            category=family_cat,
            division=division,
            display_name="New Wang Family",
        )
        father_role = Relation.objects.filter(title__iexact="father").first() or Relation.objects.first()
        FolkAttendee.objects.create(folk=old_family, attendee=parent, role=father_role, display_order=1)
        FolkAttendee.objects.create(folk=new_family, attendee=parent, role=father_role, display_order=1)

        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "attendees_data": [
                {
                    "first_name": "BabyWang",
                    "last_name": "Wang",
                    "gender": "MALE",
                    "birthday_year": 2022,
                    "birthday_month": 1,
                    "birthday_day": 1,
                    "grade": 0,
                    "food_pref": "None",
                }
            ],
            "companions": [
                {
                    "attendee_id": str(parent.id),
                    "first_name": parent.first_name,
                    "last_name": parent.last_name,
                    "relationship": "father",
                    "contacts": [{"type": "phone", "value": "510-111-2222"}],
                }
            ],
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED
        baby = Attendee.objects.get(first_name="BabyWang")
        baby_families = list(baby.folks.filter(category=family_cat))
        assert len(baby_families) == 1
        assert baby_families[0].id == new_family.id
        assert res.json()["family_folk_id"] == str(new_family.id)

    def test_fast_onboard_target_folk_id_joins_specified_family(self):
        """When target_folk_id is passed, new members join that specific family instead of the latest."""
        family_cat = Category.objects.get(pk=Attendee.FAMILY_CATEGORY)
        division = self.kid_meet.assembly.division
        parent = Attendee.objects.create(
            first_name="SpecificFamParent",
            last_name="Lee",
            division=division,
            gender="FEMALE",
        )
        old_family = Folk.objects.create(
            category=family_cat,
            division=division,
            display_name="Old Lee Family",
        )
        new_family = Folk.objects.create(
            category=family_cat,
            division=division,
            display_name="New Lee Family",
        )
        mother_role = Relation.objects.filter(title__iexact="mother").first() or Relation.objects.first()
        FolkAttendee.objects.create(folk=old_family, attendee=parent, role=mother_role, display_order=1)
        FolkAttendee.objects.create(folk=new_family, attendee=parent, role=mother_role, display_order=1)

        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "target_folk_id": str(old_family.id),
            "attendees_data": [
                {
                    "first_name": "ChildLee",
                    "last_name": "Lee",
                    "gender": "FEMALE",
                    "birthday_year": 2020,
                    "birthday_month": 3,
                    "birthday_day": 15,
                    "grade": 1,
                    "food_pref": "None",
                }
            ],
            "companions": [
                {
                    "attendee_id": str(parent.id),
                    "first_name": parent.first_name,
                    "last_name": parent.last_name,
                    "relationship": "mother",
                    "contacts": [{"type": "phone", "value": "510-222-3333"}],
                }
            ],
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED
        child = Attendee.objects.get(first_name="ChildLee")
        child_families = list(child.folks.filter(category=family_cat))
        assert len(child_families) == 1
        assert child_families[0].id == old_family.id
        assert res.json()["family_folk_id"] == str(old_family.id)

    def test_fast_onboard_create_new_folk_creates_separate_family(self):
        """When create_new_folk is True, a new family is created even if an attendee belongs to existing families."""
        family_cat = Category.objects.get(pk=Attendee.FAMILY_CATEGORY)
        division = self.kid_meet.assembly.division
        parent = Attendee.objects.create(
            first_name="IndependentParent",
            last_name="Chen",
            division=division,
            gender="MALE",
        )
        old_family = Folk.objects.create(
            category=family_cat,
            division=division,
            display_name="Old Chen Family",
        )
        father_role = Relation.objects.filter(title__iexact="father").first() or Relation.objects.first()
        FolkAttendee.objects.create(folk=old_family, attendee=parent, role=father_role, display_order=1)

        payload = {
            "meet_slug": self.kid_meet.slug,
            "gathering_id": self.kid_gathering.id,
            "create_new_folk": True,
            "attendees_data": [
                {
                    "first_name": "NewFamilyKid",
                    "last_name": "Chen",
                    "gender": "MALE",
                    "birthday_year": 2021,
                    "birthday_month": 6,
                    "birthday_day": 20,
                    "grade": 0,
                    "food_pref": "None",
                }
            ],
            "companions": [
                {
                    "attendee_id": str(parent.id),
                    "first_name": parent.first_name,
                    "last_name": parent.last_name,
                    "relationship": "father",
                    "contacts": [{"type": "phone", "value": "510-444-5555"}],
                }
            ],
        }

        res = self.client.post("/persons/api/fast_onboard_attendee/", payload, format="json")
        assert res.status_code == status.HTTP_201_CREATED
        kid = Attendee.objects.get(first_name="NewFamilyKid")
        kid_families = list(kid.folks.filter(category=family_cat))
        assert len(kid_families) == 1
        assert kid_families[0].id != old_family.id
        assert kid_families[0].display_name == "Chen family"

    def test_relation_relative_field_determines_family_vs_non_family_folk(self):
        # 1. Custom relation with relative=True -> assigned to FAMILY_CATEGORY (0)
        relative_rel, _ = Relation.objects.get_or_create(
            id=101,
            defaults={
                "title": "godparent",
                "gender": "unspecified",
                "relative": True,
                "consanguinity": False,
            },
        )
        payload_relative = {
            "meet_slug": self.kid_meet.slug,
            "attendees_data": [
                {
                    "first_name": "RelativeKid",
                    "last_name": "Lin",
                    "gender": "FEMALE",
                    "birthday_year": 2020,
                    "birthday_month": 3,
                    "birthday_day": 15,
                    "grade": 1,
                    "food_pref": "None",
                }
            ],
            "companions": [
                {
                    "first_name": "Godparent",
                    "last_name": "Lin",
                    "relationship": str(relative_rel.id),
                    "contacts": [{"type": "phone", "value": "510-777-8888"}],
                }
            ],
        }
        res1 = self.client.post("/persons/api/fast_onboard_attendee/", payload_relative, format="json")
        assert res1.status_code == status.HTTP_201_CREATED
        kid1 = Attendee.objects.get(first_name="RelativeKid")
        assert kid1.folks.filter(category_id=Attendee.FAMILY_CATEGORY).count() == 1
        assert FolkAttendee.objects.filter(
            folk__category_id=Attendee.FAMILY_CATEGORY,
            attendee__first_name="Godparent",
            role=relative_rel,
        ).exists()

        # 2. Custom relation with relative=False -> assigned to NON_FAMILY_CATEGORY (25)
        non_relative_rel, _ = Relation.objects.get_or_create(
            id=102,
            defaults={
                "title": "tutor",
                "gender": "unspecified",
                "relative": False,
                "consanguinity": False,
            },
        )
        payload_non_relative = {
            "meet_slug": self.kid_meet.slug,
            "attendees_data": [
                {
                    "first_name": "TutorKid",
                    "last_name": "Huang",
                    "gender": "MALE",
                    "birthday_year": 2019,
                    "birthday_month": 4,
                    "birthday_day": 10,
                    "grade": 2,
                    "food_pref": "None",
                }
            ],
            "companions": [
                {
                    "first_name": "Private",
                    "last_name": "Tutor",
                    "relationship": str(non_relative_rel.id),
                    "contacts": [{"type": "phone", "value": "510-999-0000"}],
                }
            ],
        }
        res2 = self.client.post("/persons/api/fast_onboard_attendee/", payload_non_relative, format="json")
        assert res2.status_code == status.HTTP_201_CREATED
        kid2 = Attendee.objects.get(first_name="TutorKid")
        assert kid2.folks.filter(category_id=Attendee.FAMILY_CATEGORY).count() == 0
        assert FolkAttendee.objects.filter(
            folk__category_id=Attendee.NON_FAMILY_CATEGORY,
            attendee__first_name="Private",
            role=non_relative_rel,
        ).exists()








