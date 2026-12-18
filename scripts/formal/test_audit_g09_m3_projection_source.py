import importlib.util
import unittest
from pathlib import Path
p=Path(__file__).with_name("audit_g09_m3_projection_source.py")
spec=importlib.util.spec_from_file_location("projection_audit",p)
audit=importlib.util.module_from_spec(spec); spec.loader.exec_module(audit)

class Tests(unittest.TestCase):
    def test_nested_comments_and_strings_are_ignored(self):
        src='''(* outer (* nested fake == workerClock *)\n fake == requestPreLockValid *)\nText == "workerClock fake == tokens"\nReal == value\n'''
        masked=audit.mask_source(src)
        self.assertNotIn("workerClock",masked)
        self.assertNotIn("requestPreLockValid",masked)
        self.assertIn("Real",audit.definitions(src))
        self.assertNotIn("fake",audit.definitions(src))
    def test_unchanged_tuple_is_not_dependency(self):
        d=audit.definitions("Action == /\\\\ UNCHANGED <<workerClock, requestPreLockValid>>")
        self.assertEqual(audit.hidden_refs(["Action"],d),{})
    def test_transitive_helper_dependencies_are_reported(self):
        d=audit.definitions("Guard == requestPreLockValid\nWrapper == Guard /\\\\ workerClock < 1\nAction == Wrapper\n")
        chain=audit.closure("Action",d)
        refs=audit.hidden_refs(chain,d)
        self.assertEqual(chain,["Action","Guard","Wrapper"])
        self.assertIn("workerClock",refs); self.assertIn("requestPreLockValid",refs)
    def test_prime_write_is_reported(self):
        d=audit.definitions("Action == workerClock' = workerClock + 1")
        self.assertEqual(audit.hidden_refs(["Action"],d)["workerClock"]["prime_mentions"],["Action"])
    def test_comments_do_not_create_false_dependency(self):
        d=audit.definitions("Guard == TRUE\nAction == Guard\n(* workerClock *)\n")
        self.assertEqual(audit.hidden_refs(audit.closure("Action",d),d),{})

if __name__=="__main__": unittest.main()
