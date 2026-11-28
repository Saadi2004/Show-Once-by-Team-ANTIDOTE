import argparse
import os
from pathlib import Path
import sys


def main() -> None:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--port", default="3000")
    parser.add_argument("--host", default="0.0.0.0")
    args, _unknown = parser.parse_known_args()

    root_dir = Path(__file__).resolve().parent
    streamlit_bin = root_dir / ".venv" / "bin" / "streamlit"
    executable = str(streamlit_bin) if streamlit_bin.exists() else "streamlit"

    cmd = [
        executable,
        "run",
        str(root_dir / "app.py"),
        f"--server.port={args.port}",
        f"--server.address={args.host}",
        "--server.headless=true",
        "--server.enableCORS=false",
        "--server.enableXsrfProtection=false",
        "--browser.gatherUsageStats=false",
    ]
    os.execvp(executable, cmd)


if __name__ == "__main__":
    main()
