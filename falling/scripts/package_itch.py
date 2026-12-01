"""Package the production build for itch.io."""

from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


def main():
    root = Path(__file__).resolve().parents[1]
    build = root / "dist"
    if not (build / "index.html").is_file():
        raise SystemExit("Production build missing. Run npm run build first.")

    output = root / "release" / "falling-itch.zip"
    output.parent.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as temporary:
        archive_path = Path(temporary) / output.name
        with ZipFile(archive_path, "w", compression=ZIP_DEFLATED) as archive:
            for path in sorted(build.rglob("*")):
                if path.is_file():
                    archive.write(path, path.relative_to(build).as_posix())
        archive_path.replace(output)
    print(output)


if __name__ == "__main__":
    main()
