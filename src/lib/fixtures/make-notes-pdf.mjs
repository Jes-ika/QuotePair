// One-off: writes the small two-page PDF used by the tests. Run from the project root:
//   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON src/lib/fixtures/make-notes-pdf.mjs
import { writeFileSync } from "node:fs";

// Each line: [y, font, size, ...runs] where a run is [x, text]: every run sits at an absolute position.
const PAGES = [
  [
    [720, "/F2", 16, [72, "Photosynthesis"]],
    [700, "/F1", 11, [72, "Occurs in the chloroplasts, mainly in the mesophyll cells of the leaf"]],
    // Two runs on one baseline with a word-sized gap between them.
    [684, "/F1", 11, [72, "Chlorophyll absorbs"], [176, "light energy"]],
    [668, "/F1", 11, [72, "The Calvin cycle takes place in the stroma"]],
  ],
  [[720, "/F1", 11, [72, "Light-dependent reactions take place in the thylakoid membranes"]]],
];

const escape = (text) => text.replace(/[\\()]/g, (character) => "\\" + character);

function contentStream(lines) {
  const parts = [];
  for (const [y, font, size, ...runs] of lines) {
    for (const [x, text] of runs) {
      parts.push(`BT /${font.slice(1)} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escape(text)}) Tj ET`);
    }
  }
  return parts.join("\n");
}

const objects = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  `<< /Type /Pages /Kids [${PAGES.map((_, index) => `${3 + index * 2} 0 R`).join(" ")}] /Count ${PAGES.length} >>`,
];
PAGES.forEach((lines, index) => {
  const stream = contentStream(lines);
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${4 + index * 2} 0 R /Resources << /Font << /F1 ${3 + PAGES.length * 2} 0 R /F2 ${4 + PAGES.length * 2} 0 R >> >> >>`,
  );
  objects.push(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
});
objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");

let pdf = "%PDF-1.4\n";
const offsets = [];
objects.forEach((body, index) => {
  offsets.push(Buffer.byteLength(pdf, "latin1"));
  pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
});
const xrefAt = Buffer.byteLength(pdf, "latin1");
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;

writeFileSync(new URL("./notes.pdf", import.meta.url), Buffer.from(pdf, "latin1"));
console.log(`wrote notes.pdf: ${objects.length} objects, ${PAGES.length} pages, ${pdf.length} bytes`);
