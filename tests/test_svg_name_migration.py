import importlib.util
import tempfile
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "tools" / "normalize_svg_names.py"
SPEC = importlib.util.spec_from_file_location("normalize_svg_names", MODULE_PATH)
MIGRATION = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MIGRATION)


class SvgNameMigrationTests(unittest.TestCase):
    def test_transliterates_cyrillic_basename_and_preserves_extension(self):
        self.assertEqual(MIGRATION.normalize_svg_filename("Автомат тип А.svg"), "Avtomat_tip_A.svg")

    def test_keeps_already_normalized_filename_unchanged(self):
        self.assertEqual(
            MIGRATION.normalize_svg_filename("1P+N_10kA_Chint_NB1L_tip_A.svg"),
            "1P+N_10kA_Chint_NB1L_tip_A.svg",
        )

    def test_plan_is_idempotent_after_a_rename(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "svg" / "Автоматы" / "Автомат тип А.svg"
            source.parent.mkdir(parents=True)
            source.write_text("<svg/>", encoding="utf-8")
            plan, errors, count = MIGRATION.build_rename_plan(root)
            self.assertEqual(errors, [])
            self.assertEqual(count, 1)
            self.assertEqual(plan, {
                "svg/Автоматы/Автомат тип А.svg": "svg/Автоматы/Avtomat_tip_A.svg"
            })
            target = source.with_name("Avtomat_tip_A.svg")
            target.write_text(source.read_text(encoding="utf-8"), encoding="utf-8")
            source.unlink()
            plan_after, errors_after, _ = MIGRATION.build_rename_plan(root)
            self.assertEqual(errors_after, [])
            self.assertEqual(plan_after, {})

    def test_collision_is_reported_instead_of_overwriting(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            folder = root / "svg" / "Автоматы"
            folder.mkdir(parents=True)
            (folder / "Автомат.svg").write_text("<svg/>", encoding="utf-8")
            (folder / "Avtomat.svg").write_text("<svg/>", encoding="utf-8")
            plan, errors, _ = MIGRATION.build_rename_plan(root)
            self.assertTrue(plan)
            self.assertTrue(any("Name collision" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
