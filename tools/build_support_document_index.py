import base64
import hashlib
import html
import json
import re
import sys
import zipfile
from pathlib import Path

from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader


ROOT = Path(sys.argv[1]).resolve()
OUTPUT = Path(sys.argv[2]).resolve()
DOCUMENT_EXTENSIONS = {
    ".html", ".pdf", ".docx", ".doc", ".odt", ".txt", ".sql", ".json", ".xml",
    ".xlsx", ".xls", ".xlsm", ".ods", ".pptx", ".ppt", ".odp", ".csv", ".md",
    ".js", ".css", ".py", ".cs", ".config", ".props", ".targets", ".sln",
    ".csproj", ".ssmssqlproj"
}
MEDIA_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".mp4", ".mkv", ".avi", ".mov"}
TEXT_LIMIT = 120000


def clean_text(value):
    value = html.unescape(str(value or "")).replace("\r", "")
    value = re.sub(r"[ \t]+", " ", value)
    value = re.sub(r"\n[ \t]+", "\n", value)
    value = re.sub(r"\n{3,}", "\n\n", value)
    return value.strip()[:TEXT_LIMIT]


def file_id(relative_path):
    return base64.urlsafe_b64encode(str(relative_path).encode("utf-8")).decode("ascii").rstrip("=")


def title_from_path(file_path):
    return re.sub(r"[_-]+", " ", file_path.stem).strip()


def extract_docx(file_path):
    document = Document(file_path)
    lines = [paragraph.text for paragraph in document.paragraphs if paragraph.text.strip()]
    for table in document.tables:
        for row in table.rows:
            values = [cell.text.strip() for cell in row.cells]
            if any(values):
                lines.append(" | ".join(values))
    return "\n".join(lines)


def extract_pdf(file_path):
    reader = PdfReader(str(file_path))
    return "\n\n".join((page.extract_text() or "") for page in reader.pages[:150])


def extract_xlsx(file_path):
    workbook = load_workbook(file_path, read_only=True, data_only=True)
    lines = []
    for sheet in workbook.worksheets[:20]:
        lines.append(f"Planilha: {sheet.title}")
        for index, row in enumerate(sheet.iter_rows(values_only=True)):
            if index >= 1000 or len("\n".join(lines)) >= TEXT_LIMIT:
                break
            values = [str(value).strip() for value in row if value not in (None, "")]
            if values:
                lines.append(" | ".join(values))
    workbook.close()
    return "\n".join(lines)


def extract_zip_xml(file_path):
    values = []
    with zipfile.ZipFile(file_path) as archive:
        names = [
            name for name in archive.namelist()
            if name.endswith(".xml") and (
                name == "content.xml"
                or name.startswith("ppt/slides/slide")
                or name.startswith("xl/sharedStrings")
            )
        ]
        for name in names[:250]:
            raw = archive.read(name).decode("utf-8", errors="ignore")
            raw = re.sub(r"<[^>]+>", " ", raw)
            text = clean_text(raw)
            if text:
                values.append(text)
            if len("\n".join(values)) >= TEXT_LIMIT:
                break
    return "\n".join(values)


def extract_plain(file_path):
    value = file_path.read_text(encoding="utf-8", errors="ignore")
    if file_path.suffix.lower() == ".html":
        value = re.sub(r"<script[\s\S]*?</script>", " ", value, flags=re.I)
        value = re.sub(r"<style[\s\S]*?</style>", " ", value, flags=re.I)
        value = re.sub(r"<[^>]+>", " ", value)
    return value


def extract_text(file_path):
    extension = file_path.suffix.lower()
    try:
        if extension in {
            ".txt", ".sql", ".json", ".xml", ".html", ".csv", ".md", ".js", ".css",
            ".py", ".cs", ".config", ".props", ".targets", ".sln", ".csproj",
            ".ssmssqlproj"
        }:
            return clean_text(extract_plain(file_path)), ""
        if extension == ".docx":
            return clean_text(extract_docx(file_path)), ""
        if extension == ".pdf":
            return clean_text(extract_pdf(file_path)), ""
        if extension in {".xlsx", ".xlsm"}:
            return clean_text(extract_xlsx(file_path)), ""
        if extension in {".odt", ".ods", ".odp", ".pptx"}:
            return clean_text(extract_zip_xml(file_path)), ""
        return "", "Formato legado disponível para download; texto não extraído."
    except Exception as error:
        return "", f"Falha na extração: {error}"


def category_for(relative_path):
    parts = relative_path.parts
    if len(parts) >= 2 and parts[0].upper() == "IMPORTADOS":
        source = parts[1]
        section = parts[2] if len(parts) >= 4 else ""
        return " / ".join(item.replace("_", " ") for item in [source, section] if item)
    return parts[0].replace("_", " ") if parts else "GERAL"


def nearby_media(file_path):
    rows = []
    try:
        candidates = list(file_path.parent.iterdir())
    except OSError:
        candidates = []
    for candidate in candidates:
        if candidate.is_file() and candidate.suffix.lower() in MEDIA_EXTENSIONS:
            relative = candidate.relative_to(ROOT)
            rows.append({
                "type": "video" if candidate.suffix.lower() in {".mp4", ".mkv", ".avi", ".mov"} else "image",
                "name": candidate.name,
                "url": f"/support-file/{file_id(relative)}"
            })
    return rows[:40]


articles = []
errors = []
seen_hashes = {}
duplicate_files = []
for file_path in sorted(ROOT.rglob("*")):
    if not file_path.is_file() or file_path.suffix.lower() not in DOCUMENT_EXTENSIONS:
        continue
    if file_path.name in {
        "import_manifest.json", "import_manifest_latest.json", "import_progress.json",
        "document_index.json"
    }:
        continue
    relative = file_path.relative_to(ROOT)
    if relative.parts and relative.parts[0].upper() != "IMPORTADOS":
        continue
    digest = hashlib.sha256(file_path.read_bytes()).hexdigest()
    if digest in seen_hashes:
        duplicate_files.append({
            "path": str(relative),
            "same_as": seen_hashes[digest]
        })
        continue
    seen_hashes[digest] = str(relative)
    text, extraction_note = extract_text(file_path)
    title = title_from_path(file_path)
    codes = [text] if file_path.suffix.lower() == ".sql" and text else []
    article = {
        "id": file_id(relative),
        "title": title,
        "category": category_for(relative),
        "source": relative.parts[1] if len(relative.parts) > 1 else "Importado",
        "relativePath": str(relative),
        "fileType": file_path.suffix.lower().lstrip(".").upper() or "ARQUIVO",
        "size": file_path.stat().st_size,
        "text": text,
        "excerpt": (text[:420] if text else extraction_note),
        "codes": codes,
        "media": nearby_media(file_path),
        "download": f"/support-file/{file_id(relative)}",
        "extractionNote": extraction_note
    }
    articles.append(article)
    if extraction_note:
        errors.append({"path": str(relative), "note": extraction_note})

payload = {
    "generated_at": __import__("datetime").datetime.now().isoformat(),
    "root": str(ROOT),
    "total": len(articles),
    "articles": articles,
    "duplicate_files": duplicate_files,
    "extraction_notes": errors
}
OUTPUT.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
print(json.dumps({
    "total": len(articles),
    "with_text": sum(1 for article in articles if article["text"]),
    "without_text": sum(1 for article in articles if not article["text"]),
    "duplicates_hidden": len(duplicate_files),
    "output": str(OUTPUT)
}, ensure_ascii=False))
