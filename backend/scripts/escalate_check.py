"""
Checks the "status gets worse only after N worse readings in a row" rule
(STATUS_ESCALATE_READINGS in .env). No MongoDB and no TensorFlow needed.

Run from the backend folder:

    python scripts/escalate_check.py

Levels used below: 0 = Normal, 1 = Warning, 2 = Critical (what the model says for ONE reading).
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("MONGODB_URI", "mongodb://localhost:27017/check")   # only so the settings load
os.environ.setdefault("JWT_SECRET", "check")

from app.config import settings          # noqa: E402
from app.pipeline import step_level      # noqa: E402

NAMES = ["Normal", "Warning", "Critical"]
ESCALATE = settings.STATUS_ESCALATE_READINGS
RECOVER = settings.STATUS_RECOVER_READINGS


def statuses(raw_levels):
    """Status after every reading, exactly as the pipeline computes it."""
    level = up = down = down_max = 0
    out = []
    for raw in raw_levels:
        level, up, down, down_max = step_level(level, up, down, down_max, raw, ESCALATE, RECOVER)
        out.append(level)
    return out


def main() -> int:
    print(f"STATUS_ESCALATE_READINGS = {ESCALATE}   STATUS_RECOVER_READINGS = {RECOVER}\n")
    cases = [
        ("one Critical spike is ignored",        [0, 2, 0, 0],       [0, 0, 0, 0]),
        ("one Warning spike is ignored",         [0, 1, 0, 0],       [0, 0, 0, 0]),
        ("2 Warnings in a row -> Warning",       [0, 1, 1],          [0, 0, 1]),
        ("2 Criticals in a row -> Critical",     [0, 2, 2],          [0, 0, 2]),
        ("Warning then Critical -> Critical",    [0, 1, 2],          [0, 0, 2]),
        ("Critical then Warning -> Warning",     [0, 2, 1],          [0, 0, 1]),
        ("recovers after 3 Normal readings",     [0, 2, 2, 0, 0, 0], [0, 0, 2, 2, 2, 0]),
    ]
    failed = 0
    for title, raw, expected in cases:
        got = statuses(raw)
        ok = got == expected
        failed += not ok
        print(("PASS  " if ok else "FAIL  ") + title)
        print("      model :", " ".join(f"{NAMES[r]:<8}" for r in raw))
        print("      status:", " ".join(f"{NAMES[g]:<8}" for g in got))
        if not ok:
            print("      wanted:", " ".join(f"{NAMES[e]:<8}" for e in expected))
    if ESCALATE != 2 or RECOVER != 3:
        print("\nNOTE: these cases are written for ESCALATE=2 and RECOVER=3.")
        print("      Put STATUS_ESCALATE_READINGS=2 in backend/.env, then run this again.")
    print(f"\n{len(cases) - failed}/{len(cases)} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())