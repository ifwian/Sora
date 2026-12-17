// Minimal .xlsx writer (no dependencies): styled header, borders, column widths, frozen row, filter.
const enc = new TextEncoder();
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };

function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  const rec = (size, fields) => {
    const b = new Uint8Array(size), v = new DataView(b.buffer);
    for (const [at, val, len] of fields) len === 4 ? v.setUint32(at, val, true) : v.setUint16(at, val, true);
    return b;
  };
  for (const [name, text] of files) {
    const n = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const local = rec(30, [[0, 0x04034b50, 4], [4, 20], [12, 33], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, n.length]]);
    central.push(rec(46, [[0, 0x02014b50, 4], [4, 20], [6, 20], [14, 33], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, n.length], [42, offset, 4]]), n);
    parts.push(local, n, data);
    offset += 30 + n.length + data.length;
  }
  const size = central.reduce((s, p) => s + p.length, 0);
  const end = rec(22, [[0, 0x06054b50, 4], [8, files.length], [10, files.length], [12, size, 4], [16, offset, 4]]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]);
const col = i => (i >= 26 ? col(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** sheets: [{ name, rows: [header, ...rows], widths? }]. A cell is a string, number or { time: 'HH:MM' }. */
export function xlsx(sheets) {
  const sheetXml = ({ rows, widths }) => {
    const cell = (v, r, c) => {
      const ref = col(c) + (r + 1), style = r === 0 ? 1 : 2;
      if (v && v.time) { const [h, m] = v.time.split(':').map(Number); return `<c r="${ref}" s="3"><v>${(h * 60 + m) / 1440}</v></c>`; }
      if (typeof v === 'number') return `<c r="${ref}" s="${style}"><v>${v}</v></c>`;
      return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v ?? '')}</t></is></c>`;
    };
    const cols = rows[0].map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${widths?.[i] ?? 18}" customWidth="1"/>`).join('');
    return `<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>`
      + rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => cell(v, r, c)).join('')}</row>`).join('')
      + `</sheetData><autoFilter ref="A1:${col(rows[0].length - 1)}${rows.length}"/><pageSetup orientation="landscape"/></worksheet>`;
  };
  const styles = `<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>`
    + `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3F4A8A"/></patternFill></fill></fills>`
    + `<borders count="2"><border/><border><left style="thin"><color rgb="FFD0D0D8"/></left><right style="thin"><color rgb="FFD0D0D8"/></right><top style="thin"><color rgb="FFD0D0D8"/></top><bottom style="thin"><color rgb="FFD0D0D8"/></bottom></border></borders>`
    + `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/>`
    + `<xf borderId="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="18" borderId="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const names = sheets.map(s => esc(s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)));
  return zip([
    ['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'],
    ['_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
  ]);
}

/** CSV with a BOM for Excel; cells that look like formulas are neutralised. */
export const csv = rows => '\ufeff' + rows.map(r => r.map(v => {
  let s = String(v?.time ?? v ?? '');
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}).join(',')).join('\r\n');

export function parseCsv(text) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === ',' || c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; if (c === '\n') rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.replace(/\r$/, ''));
  return rows.filter(r => r.some(x => x.trim()));
}

export function ics(events) {
  const t = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '').replace(/[,;]/g, '\\$&');
  const d = s => s.replaceAll('-', ''), hm = s => s.replace(':', '') + '00';
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ClassRep OS//EN'];
  for (const e of events) {
    out.push('BEGIN:VEVENT', `UID:${e.type || 'events'}-${e.id}@classrep-os`, `DTSTAMP:${stamp}`, `SUMMARY:${t(e.title)}`);
    if (e.start_time) out.push(`DTSTART:${d(e.date)}T${hm(e.start_time)}`, ...(e.end_time ? [`DTEND:${d(e.date)}T${hm(e.end_time)}`] : []));
    else out.push(`DTSTART;VALUE=DATE:${d(e.date)}`);
    if (e.recurrence && e.recurrence !== 'none')
      out.push(`RRULE:FREQ=${e.recurrence.toUpperCase()}${e.recur_until ? `;UNTIL=${d(e.recur_until)}${e.start_time ? 'T235959' : ''}` : ''}`);
    if (e.location) out.push(`LOCATION:${t(e.location)}`);
    if (e.description) out.push(`DESCRIPTION:${t(e.description)}`);
    out.push('END:VEVENT');
  }
  return [...out, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}
