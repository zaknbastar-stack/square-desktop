"""Apply the packaged Square Desktop update to the checked-out repository."""
import base64
import hashlib
import io
import lzma
import pathlib
import sys
import tarfile

EXPECTED_SHA256 = "0c351b0d05d894263715cb4d018c665f980585379790d63bca005aedc5eda974"
EXPECTED_PARTS = {
    "part-01.b64": "f2d0c28b32e4e66759b306d6c1c6b65833b9ec98",
    "part-02.b64": "16c051793281069549021aa9f62a3506697c7413",
    "part-03.b64": "b45343a54f4718cf2222e169675fdce7abc829b5",
    "part-04.b64": "b332aaa3b6a5a0bd92f9b68c3caedb3a7c962e72",
    "part-05.b64": "6e7113c65a4d3fd891b1f60d3d4eb5a514d20303",
    "part-06.b64": "574558a186da0e7b4170f2d83607870435e74d7f",
    "part-07.b64": "c56860e1c359f7ee771500b1d1133b4f88a327c1",
    "part-08.b64": "b029aa8c502cdd4f41b6e91f5b967095d1636e24",
    "part-09.b64": "af747dac000a3ff1b86bbe2c11de100ec57a8675",
    "part-10.b64": "74299f391ff46a7ada0e4831346cb03692e45285",
}
# The workflow token is not allowed to update workflow files, so keep the
# existing workflow (the update's cosmetic workflow rename is skipped).
SKIP_FILES = {".github/workflows/build.yml"}


def blob_sha(text):
    data = text.encode("ascii")
    return hashlib.sha1(b"blob " + str(len(data)).encode("ascii") + b"\0" + data).hexdigest()


root = pathlib.Path(__file__).resolve().parent
parts = sorted(root.glob("part-*.b64"))
if not parts:
    sys.exit("No update parts found.")
texts = []
for part in parts:
    text = "".join(part.read_text(encoding="ascii").split())
    if part.name == "part-01.b64" and text[130:143] == "RAjQYgWDvAXw0":
        # The first upload dropped one character on line 2; restore it.
        text = text[:132] + "I" + text[132:]
    expected = EXPECTED_PARTS.get(part.name)
    if expected is not None and blob_sha(text) != expected:
        sys.exit(f"Update part {part.name} is corrupt: {blob_sha(text)}")
    texts.append(text)
b64 = "".join(texts)
try:
    blob = base64.b64decode(b64, validate=True)
except Exception as exc:  # noqa: BLE001
    sys.exit(f"Update payload is not valid base64: {exc}")
digest = hashlib.sha256(blob).hexdigest()
if digest != EXPECTED_SHA256:
    sys.exit(f"Update archive hash mismatch: {digest}")
tar_bytes = lzma.decompress(blob)
applied = 0
with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:") as tf:
    for member in tf.getmembers():
        name = member.name.replace("\\", "/")
        if (
            not member.isfile()
            or name.startswith("/")
            or ".." in name.split("/")
            or ":" in name
        ):
            sys.exit(f"Refusing unsafe archive member: {name}")
        if name in SKIP_FILES:
            continue
        data = tf.extractfile(member).read()
        target = pathlib.Path(".") / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        applied += 1
print(f"Applied {applied} updated files from {len(parts)} parts.")
