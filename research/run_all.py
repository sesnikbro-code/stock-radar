"""Runs the experiments listed here, one after the other. Each writes its results to results/."""
import importlib
import logging
import sys
import time
import traceback
from pathlib import Path

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
EXPERIMENTS = ["exp_methods"]

if __name__ == "__main__":
    Path("results").mkdir(exist_ok=True)
    for name in EXPERIMENTS:
        t = time.time()
        try:
            importlib.import_module(f"research.{name}").main()
            logging.info("%s done in %.1f min", name, (time.time() - t) / 60)
        except Exception:  # noqa: BLE001
            Path(f"results/{name}_error.txt").write_text(traceback.format_exc())
            traceback.print_exc()
    sys.exit(0)
