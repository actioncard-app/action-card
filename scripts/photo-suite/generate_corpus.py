"""Render clean pages and independent, human-authored ground truth. Requires Pillow."""
import ast
import json
import shutil
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "test-docs/photo-suite"
PRINT = Path("/workspace/letterscan-test-letters")
FOOT = "SAMPLE – LetterScan test document – not a real letter"
KEYS = dict(parking_fine="pay", debt_collection="owe dispute", visa_entry="documents",
            utility_bill="meter pay", medicine_label="pharmacist", rental_move_in="damage signed",
            rent_notice="reply", airline_cancellation="refund", hotel_cancellation="cancel")
letters = []


def font(size, bold=False):
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    try:
        return ImageFont.truetype(name, size)
    except OSError:
        return ImageFont.truetype("/System/Library/Fonts/Supplemental/" +
                                  ("Arial Bold.ttf" if bold else "Arial.ttf"), size)


def render(path, lines, label=False):
    """Fit long printed originals without truncating tables, payment lines or the footer."""
    color = ["#16476b", "#723444", "#13584d"][len(letters) % 3]
    height = 900 if label else 1650
    im = Image.new("RGB", (1240, height), "white")
    draw = ImageDraw.Draw(im)
    title, *body = lines
    size = 44
    while font(size, True).getlength(title) > 1080:
        size -= 1
    draw.text((80, 66), title, color, font(size, True))
    draw.line((80, 143, 1160, 143), color, 5)
    for size in range(34, 18, -1):
        face = font(size)
        y, rows = 195, []
        for line in body:
            row = ""
            for word in line.split(" "):
                if face.getlength(row + " " + word) > 1070:
                    rows.append((y, row))
                    row = ""
                    y += int(size * 1.32)
                row = (row + " " + word).lstrip()
            rows.append((y, row))
            y += int(size * (1.55 if len(body) > 15 else 1.85))
        if y < height - 90:
            break
    else:
        raise ValueError(path)
    for y, line in rows:
        draw.text((82, y), line, "#191b20", face)
    draw.line((80, height-100, 1160, height-100), "#919191", 2)
    draw.text((620, height-72), FOOT, "#444444", font(24), anchor="mt")
    im.save(path)


def add(uid, source, lang, kind, pages, date=None, amount=None, currency=None,
        direction=None, time=None, originals=()):
    category = ("appointment" if time else "credit_note" if kind == "utility_bill" and direction == "receive"
                else "zero_bill" if amount == 0 else kind)
    extra = lang in ("pl", "tr")
    words = {"appointment": "attend appointment", "credit_note": "refund",
             "zero_bill": "no payment"}.get(category, KEYS[kind])
    expected = dict(docType=None if extra else kind, deadline=date, appointmentTime=time,
                    amount=amount, currency=currency, direction=None if extra else direction,
                    nextActionKeywords=[] if extra else [words] if amount == 0 else words.split())
    paths = []
    for n, lines in enumerate(pages):
        path = OUT / f"clean/{uid}-{n+1}.png"
        if originals and (PRINT / "page-01.png").exists():
            shutil.copyfile(PRINT / f"page-{originals[n]:02}.png", path)
        else:
            render(path, lines, kind == "medicine_label")
        paths.append(path.relative_to(OUT).as_posix())
    letters.append(dict(id=uid, title=pages[0][0], source=source, lang=lang, category=category,
                        pages=paths, cleanCheck=len(letters) % 5 == 0, expected=expected))


def printed():
    # Text transcribed from the nine print pages, excluding the answer sheet.
    data = json.loads((HERE / "printed.json").read_text())
    for i, (numbers, title, kind, day, money, direction, time) in enumerate([
        ([1], "Bußgeldbescheid", "parking_fine", 15, 35, "pay", None),
        ([2, 3], "Muster-Inkasso", "debt_collection", 19, 1234.56, "pay", None),
        ([4], "Aufenthaltserlaubnis", "visa_entry", 18, None, None, "10:30"),
        ([5], "Stromrechnung und Gutschrift", "utility_bill", 26, 142.5, "receive", None),
        ([6], "Multa de aparcamiento", "parking_fine", 23, 45, "pay", None),
        ([7], "Actualización del alquiler", "rent_notice", 22, 1250, "pay", None),
        ([8], "Huellas de la TIE", "visa_entry", 25, None, None, "09:40"),
        ([9], "Factura de la luz", "utility_bill", None, 0, "nothing", None),
    ], 1):
        pages = [[p[0] + "   " + p[1], *p[2:-1]] for p in (data[n-1] for n in numbers)]
        add(f"print-{i:02}", "printed", "de" if i <= 4 else "es", kind, pages,
            f"2027-02-{day}" if day else None, money, "EUR" if money is not None else None,
            direction, time, numbers)
        letters[-1]["title"] = title


def held_out():
    # Read literal drawing instructions only. Running the old scripts would overwrite other suites.
    key = json.loads((OUT.parent / "expected.json").read_text())
    for name in ("holdout", "fresh"):
        lines = []
        for node in ast.parse((HERE.parent / f"make_{name}_docs.py").read_text()).body:
            if not isinstance(node, ast.Expr) or not isinstance(node.value, ast.Call):
                continue
            call = node.value
            fn = ast.unparse(call.func)
            if fn == "d.text":
                lines.append(ast.literal_eval(call.args[1]))
            elif fn == "write":
                lines.extend(ast.literal_eval(call.args[3]))
            elif fn == "im.save":
                file = ast.literal_eval(call.args[0].right)
                body, lines = lines, []
                if file in ("it_receipt_unrelated.png", "es_visa_appointment.png"):
                    continue
                e = key[file]
                kind = e["docType"]
                direction = None if e["amount"] is None else "receive" if kind == "airline_cancellation" else "pay"
                add(Path(file).stem, name, e["docLanguage"], kind, [body], e["deadline"],
                    e["amount"], e["currency"], direction, "09:15" if kind == "visa_entry" else None)


def synthetic():
    for i, row in enumerate((HERE / "synthetic.txt").read_text().splitlines(), 1):
        if not row or row.startswith("#"):
            continue
        lang, kind, date, time, money, direction, text = row.split("|")
        amount, currency = money.split() if money else (None, None)
        pages = []
        for n, part in enumerate(text.split("//"), 1):
            heading, *body = part.split("~")
            ref = f"Ref. LS-{lang.upper()}-{7100+i}"
            if "//" in text:
                ref += f"     •     {n} / 2"
                if n == 2:
                    body.extend(["", "IBAN: DE89 3704 0044 0532 0130 00", ref])
            pages.append([heading, ref, "", *body])
        add(f"sample-{i:02}", "synthetic", lang, kind, pages, date or None,
            float(amount) if amount else None, currency, direction or None, time or None)


if __name__ == "__main__":
    (OUT / "clean").mkdir(parents=True, exist_ok=True)
    printed()
    held_out()
    synthetic()
    count = sum(len(x["pages"]) for x in letters)
    assert len({x["id"] for x in letters}) == len(letters) >= 54 and count >= 60
    assert sum(x["source"] == "synthetic" for x in letters) >= 36
    (OUT / "expected.json").write_text(json.dumps(letters, ensure_ascii=False, indent=2) + "\n")
    print(len(letters), "letters,", count, "pages")
