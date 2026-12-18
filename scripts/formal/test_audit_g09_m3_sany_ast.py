import importlib.util
import tempfile
import unittest
from pathlib import Path
import xml.etree.ElementTree as ET

MODULE = Path(__file__).with_name("audit_g09_m3_sany_ast.py")
SPEC = importlib.util.spec_from_file_location("sany_ast_audit", MODULE)
AUDIT = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(AUDIT)


def entry(uid, kind, name, body="", filename="G09M3WorkerLeaseGeneration"):
    loc = f"<location><filename>{filename}</filename><line><begin>1</begin></line></location>"
    return f"<entry><UID>{uid}</UID><{kind}>{loc}<uniquename>{name}</uniquename>{body}</{kind}></entry>"


class SanyAstAuditTests(unittest.TestCase):
    def setUp(self):
        self.xml = ET.fromstring(
            "<modules><RootModule>G09M3WorkerLeaseGeneration</RootModule><context>"
            + entry("99", "BuiltInKind", "UNCHANGED")
            + entry("98", "BuiltInKind", "'")
            + entry("1", "UserDefinedOpKind", "Action",
                    "<body><OpApplNode><operator><UserDefinedOpKindRef><UID>2</UID></UserDefinedOpKindRef></operator>"
                    "<operands><OpDeclNodeRef><UID>10</UID></OpDeclNodeRef></operands></OpApplNode></body>")
            + entry("2", "UserDefinedOpKind", "Helper",
                    "<body><OpDeclNodeRef><UID>10</UID></OpDeclNodeRef></body>")
            + entry("3", "UserDefinedOpKind", "UnchangedOnly",
                    "<body><OpApplNode><operator><BuiltInKindRef><UID>99</UID></BuiltInKindRef></operator>"
                    "<operands><OpDeclNodeRef><UID>10</UID></OpDeclNodeRef></operands></OpApplNode></body>")
            + entry("10", "OpDeclNode", "workerClock")
            + entry("11", "OpDeclNode", "requestPreLockValid")
            + "</context></modules>"
        )
        self.symbols = AUDIT.load_symbols(self.xml)
        self.unchanged = AUDIT.find_builtin_uid(self.symbols, "UNCHANGED")
        self.prime = AUDIT.find_builtin_uid(self.symbols, "'")
        self.operators = AUDIT.operator_index(self.symbols, "G09M3WorkerLeaseGeneration")

    def test_transitive_resolved_helper_dependency(self):
        result = AUDIT.dependency_closure(
            "Action", "G09M3WorkerLeaseGeneration",
            self.symbols, self.operators, self.unchanged, self.prime
        )
        self.assertEqual(result["hidden_state_reads"], ["workerClock"])
        self.assertEqual(result["hidden_state_writes"], [])
        self.assertEqual({x["name"] for x in result["helper_closure"]}, {"Action", "Helper"})

    def test_unchanged_tuple_is_not_a_hidden_read_dependency(self):
        result = AUDIT.dependency_closure(
            "UnchangedOnly", "G09M3WorkerLeaseGeneration",
            self.symbols, self.operators, self.unchanged, self.prime
        )
        self.assertEqual(result["hidden_state_reads"], [])
        self.assertEqual(result["hidden_state_writes"], [])
        self.assertEqual(result["hidden_unchanged_constraints"], ["workerClock"])

    def test_primed_variable_is_reported_as_write(self):
        symbols = self.symbols.copy()
        node = symbols[self.operators["Action"]]["node"]
        node.find("body").append(
            ET.fromstring("<OpApplNode><operator><BuiltInKindRef><UID>98</UID></BuiltInKindRef></operator>"
                          "<operands><OpDeclNodeRef><UID>11</UID></OpDeclNodeRef></operands></OpApplNode>")
        )
        result = AUDIT.dependency_closure(
            "Action", "G09M3WorkerLeaseGeneration",
            symbols, self.operators, self.unchanged, self.prime
        )
        self.assertIn("requestPreLockValid", result["hidden_state_writes"])

    def test_let_in_fails_closed(self):
        symbols = self.symbols.copy()
        node = symbols[self.operators["Action"]]["node"]
        body = node.find("body")
        body.append(ET.fromstring("<LetInNode />"))
        with self.assertRaises(AUDIT.AuditError):
            AUDIT.dependency_closure(
                "Action", "G09M3WorkerLeaseGeneration",
                symbols, self.operators, self.unchanged, self.prime
            )

    def test_missing_symbol_uid_fails_closed(self):
        symbols = self.symbols.copy()
        node = symbols[self.operators["Action"]]["node"]
        node.find("body").append(
            ET.fromstring("<UserDefinedOpKindRef><UID>404</UID></UserDefinedOpKindRef>")
        )
        with self.assertRaises(AUDIT.AuditError):
            AUDIT.dependency_closure(
                "Action", "G09M3WorkerLeaseGeneration",
                symbols, self.operators, self.unchanged
            )


if __name__ == "__main__":
    unittest.main()
