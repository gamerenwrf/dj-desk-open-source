"""Cloudflare D1 migration invariant tests against an isolated SQLite database."""
import pathlib
import sqlite3
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
START = "2026-03-01T04:05:06.010Z"
END = "2026-03-01T08:00:00.000Z"


class SchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA foreign_keys=ON")
        for path in sorted((ROOT / "migrations").glob("*.sql")):
            self.db.executescript(path.read_text(encoding="utf-8"))

    def event(self, event_id="e", **updates):
        params = dict(id=event_id, title="Свадьба", type="wedding",
                      fee_kopecks=125_000, start_at=START, end_at=END)
        params.update(updates)
        self.db.execute("""
            INSERT INTO events(id,title,type,fee_kopecks,start_at,end_at)
            VALUES(:id,:title,:type,:fee_kopecks,:start_at,:end_at)
            """, params)

    def pay(self, txid="tx", **updates):
        params = dict(id=txid, event_id="e", kind="income", category="deposit",
                      amount=25_000, occurred_at=START, idem=None)
        params.update(updates)
        self.db.execute("""
            INSERT INTO financial_transactions
            (id,event_id,kind,category,amount_kopecks,occurred_at,idempotency_key)
            VALUES(:id,:event_id,:kind,:category,:amount,:occurred_at,:idem)
            """, params)

    def test_empty_production_starts_with_default_settings_only(self):
        tables = {row[0] for row in self.db.execute(
            "SELECT name FROM sqlite_schema WHERE type='table'")}
        expected = {"events", "contacts", "event_contacts", "financial_transactions",
                    "tracks", "setlists", "setlist_tracks", "checklist_templates",
                    "checklist_items", "event_checklists", "settings", "activity_log"}
        self.assertTrue(expected.issubset(tables))
        for table in sorted(expected - {"settings"}):
            self.assertEqual(self.db.execute(f"SELECT count(*) FROM {table}").fetchone()[0], 0)
        self.assertEqual(self.db.execute("SELECT id,currency,locale FROM settings").fetchone(),
                         (1, "RUB", "ru-RU"))
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO settings (id) VALUES (2)")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE settings SET currency='USD'")

    def test_events_accept_utc_only_and_reject_bad_intervals(self):
        self.event()
        for i, patch in enumerate((
            {"start_at": ""}, {"start_at": "2026-03-01T09:05:06.010+05:00"},
            {"start_at": "2026-02-31T04:05:06.010Z"},
            {"start_at": "2026-03-01T04:05:06Z"},
            {"start_at": "2026-03-01T04:05:06.010z"},
            {"end_at": "2026-02-28T15:00:00.000Z"},
            {"type": "future_unknown"}, {"title": "   "},
            {"fee_kopecks": -1}, {"fee_kopecks": 12.5}
        )):
            with self.subTest(patch=patch), self.assertRaises(sqlite3.IntegrityError):
                self.event(f"bad{i}", **patch)
        self.event("open_end", end_at=None)
        self.assertEqual(self.db.execute("SELECT start_at,end_at,status FROM events WHERE id='e'").fetchone(),
                         (START, END, "lead"))

    def test_contacts_link_to_multiple_events(self):
        self.event()
        self.event("e2")
        self.db.execute("INSERT INTO contacts(id,name,category) VALUES('c','Ирина','host')")
        self.db.executemany("INSERT INTO event_contacts VALUES(?,?,?)",
                            [("e", "c", "host"), ("e2", "c", "host")])
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO event_contacts VALUES('e','c','host')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO event_contacts VALUES('e','missing','host')")
        self.db.execute("DELETE FROM events WHERE id='e'")
        self.assertEqual(self.db.execute("SELECT event_id FROM event_contacts WHERE contact_id='c'").fetchall(),
                         [("e2",)])
        self.db.execute("DELETE FROM contacts WHERE id='c'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM event_contacts").fetchone()[0], 0)

    def test_ledger_keeps_money_separate_from_agreed_fee(self):
        self.event()
        self.assertEqual(self.db.execute("SELECT sum(amount_kopecks) FROM financial_transactions").fetchone()[0], None)
        self.pay(idem="one-payment")
        with self.assertRaises(sqlite3.IntegrityError):
            self.pay("duplicate", idem="one-payment")
        with self.assertRaises(sqlite3.IntegrityError):
            self.pay("bogus", event_id="missing")
        with self.assertRaises(sqlite3.IntegrityError):
            self.pay("wrong-kind", kind="expense")
        with self.assertRaises(sqlite3.IntegrityError):
            self.pay("fractional", amount=17.1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.pay("negative", amount=-100)
        self.pay("tip", category="extra", amount=1000)
        self.pay("expense", event_id=None, kind="expense", category="transport", amount=300)
        self.pay("other-income", event_id=None, category="other_income", amount=900)
        self.assertEqual(self.db.execute("""
            SELECT events.fee_kopecks - coalesce(sum(t.amount_kopecks),0)
            FROM events LEFT JOIN financial_transactions AS t
            ON t.event_id=events.id AND t.kind='income' AND t.category IN ('fee','deposit')
            WHERE events.id='e' GROUP BY events.id
            """).fetchone()[0], 100_000)
        self.db.execute("DELETE FROM events WHERE id='e'")
        self.assertEqual(self.db.execute("SELECT event_id,amount_kopecks FROM financial_transactions WHERE id='tx'").fetchone(),
                         (None, 25_000))

    def test_library_tracks_order_and_cross_set_membership(self):
        self.db.executemany("INSERT INTO tracks(id,title,artist,bpm,duration_seconds) VALUES(?,?,?,?,?)",
                            [("t1", "Одна", "Группа", 128.5, 65), ("t2", "Две", "Группа", 95, 190)])
        self.db.executemany("INSERT INTO setlists(id,name) VALUES(?,?)", [("s1", "Сет 1"), ("s2", "Сет 2")])
        self.db.executemany("INSERT INTO setlist_tracks VALUES(?,?,?)",
                            [("s1", "t1", 0), ("s1", "t2", 1), ("s2", "t1", 0)])
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE setlist_tracks SET position=1 WHERE setlist_id='s1' AND track_id='t1'")
        self.db.execute("UPDATE setlist_tracks SET position = position+10 WHERE setlist_id='s1'")
        self.db.execute("UPDATE setlist_tracks SET position = 11-position WHERE setlist_id='s1'")
        self.assertEqual(self.db.execute("SELECT track_id FROM setlist_tracks WHERE setlist_id='s1' ORDER BY position").fetchall(),
                         [("t2",), ("t1",)])
        self.assertEqual(self.db.execute("""
            SELECT sum(tracks.duration_seconds) FROM tracks JOIN setlist_tracks ON tracks.id=setlist_tracks.track_id
            WHERE setlist_tracks.setlist_id='s1'
            """).fetchone()[0], 255)
        self.db.execute("DELETE FROM setlists WHERE id='s2'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM tracks").fetchone()[0], 2)
        self.db.execute("DELETE FROM tracks WHERE id='t1'")
        self.assertEqual(self.db.execute("SELECT track_id FROM setlist_tracks").fetchall(), [("t2",)])

    def test_checklist_copied_instance_survives_template_deletion(self):
        self.event()
        self.db.execute("INSERT INTO checklist_templates(id,name) VALUES('tpl','Площадка')")
        self.db.execute("INSERT INTO event_checklists(id,event_id,template_id,name) VALUES('evt','e','tpl','Звук')")
        self.db.execute("INSERT INTO checklist_items(id,template_id,title) VALUES('t','tpl','Ноутбук')")
        self.db.execute("""
            INSERT INTO checklist_items(id,event_checklist_id,category,title,position)
            SELECT 'ec', 'evt', category,title,position FROM checklist_items WHERE template_id='tpl'
            """)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO checklist_items(id,title) VALUES('bad','Ничей')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("""
                INSERT INTO checklist_items(id,title,event_checklist_id,template_id)
                VALUES('bad','Две связи','evt','tpl')
                """)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("UPDATE checklist_items SET completed_at=? WHERE id='t'", (START,))
        self.db.execute("UPDATE checklist_items SET completed_at=? WHERE id='ec'", (START,))
        self.db.execute("DELETE FROM checklist_templates WHERE id='tpl'")
        self.assertEqual(self.db.execute("SELECT template_id FROM event_checklists WHERE id='evt'").fetchone(),
                         (None,))
        self.assertEqual(self.db.execute("SELECT id,title,completed_at FROM checklist_items").fetchall(),
                         [("ec", "Ноутбук", START)])
        self.db.execute("DELETE FROM events WHERE id='e'")
        self.assertEqual(self.db.execute("SELECT count(*) FROM checklist_items").fetchone()[0], 0)
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_activity_survives_entity_deletion(self):
        self.event()
        self.db.execute("INSERT INTO activity_log(id,entity_type,entity_id,action) VALUES('a','event','e','deleted')")
        self.db.execute("DELETE FROM events WHERE id='e'")
        self.assertEqual(self.db.execute("SELECT action FROM activity_log WHERE entity_id='e'").fetchone(),
                         ("deleted",))


if __name__ == "__main__":
    unittest.main()
