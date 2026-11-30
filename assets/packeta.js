// Expédition Packeta : tableau Excel récapitulatif (.xlsx) et étiquettes A5 (nom + N° Packeta).
// Le fichier Excel est construit ici, sans bibliothèque externe (zip « stocké », non compressé).

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xml = v => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const norm = s => String(s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
const round2 = v => Math.round((+v || 0) * 100) / 100;

const byOrderNo = (a, b) => (a.order_no ?? 1e9) - (b.order_no ?? 1e9) || String(a.submitted_at).localeCompare(String(b.submitted_at));

// Adresse complète sur une ligne : rue, code postal ville, pays
export function fullAddress(o) {
  return [norm(o.company), norm(o.street), norm([o.postal_code, o.city].filter(Boolean).join(' ')), norm(o.country)]
    .filter(Boolean).join(', ');
}

// N° Packeta lisible : Z1234567890 → Z 123 4567 890 (sinon tel quel)
export function formatPacketa(v) {
  const s = norm(v), m = s.replace(/\s/g, '').match(/^(Z?)(\d{3})(\d{4})(\d{3})$/i);
  return m ? [m[1].toUpperCase(), m[2], m[3], m[4]].filter(Boolean).join(' ') : s;
}

// Lignes du tableau Packeta (une par commande)
export function packetaRows(orders, { t, payLabel }) {
  const cols = [
    { key: 'no', label: t('pk.col.no'), width: 9, type: 'int' },
    { key: 'name', label: t('pk.col.name'), width: 26 },
    { key: 'phone', label: t('pk.col.phone'), width: 17 },
    { key: 'email', label: t('pk.col.email'), width: 30 },
    { key: 'address', label: t('pk.col.address'), width: 52 },
    { key: 'items_eur', label: t('pk.col.items_eur'), width: 16, type: 'money' },
    { key: 'grand_eur', label: t('pk.col.grand_eur'), width: 19, type: 'money' },
    { key: 'packeta', label: t('pk.col.packeta'), width: 18, type: 'packeta' },
    { key: 'pickup', label: t('pk.col.pickup'), width: 34 },
    { key: 'pay', label: t('pk.col.pay'), width: 14 },
    { key: 'items_czk', label: t('pk.col.items_czk'), width: 16, type: 'money' },
    { key: 'grand_czk', label: t('pk.col.grand_czk'), width: 19, type: 'money' },
  ];
  const rows = [...orders].sort(byOrderNo).map(o => ({
    no: o.order_no ?? '',
    name: norm(o.customer_name || [o.first_name, o.last_name].filter(Boolean).join(' ')),
    phone: norm(o.phone),
    email: norm(o.email),
    address: fullAddress(o),
    items_eur: round2(o.total_eur),
    grand_eur: o.shipping_unknown ? '' : round2(o.grand_total_eur),
    packeta: formatPacketa(o.tracking_number),
    pickup: norm(o.pickup_point),
    pay: payLabel(o),
    items_czk: round2(o.total_czk),
    grand_czk: o.shipping_unknown ? '' : round2(o.grand_total_czk),
  }));
  return { cols, rows };
}

// ---------------------------------------------------------------------
// Fichier .xlsx minimal
// ---------------------------------------------------------------------
const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tbl[n] = c >>> 0; }
  return tbl;
})();
const crc32 = bytes => { let c = 0xffffffff; for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// Archive zip sans compression : [{ name, data: string }] → Uint8Array
export function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const d = new Date(), dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true); head.setUint16(8, 0, true);
    head.setUint16(10, dosTime, true); head.setUint16(12, dosDate, true); head.setUint32(14, crc, true);
    head.setUint32(18, data.length, true); head.setUint32(22, data.length, true); head.setUint16(26, name.length, true); head.setUint16(28, 0, true);
    parts.push(new Uint8Array(head.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
    cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true); cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true); cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let pos = 0; for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

const colName = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };

// { cols, rows } → Uint8Array du fichier .xlsx
export function buildXlsx({ cols, rows }, sheetName = 'Packeta') {
  // styles : 0 normal · 1 en-tête · 2 montant 0.00 · 3 N° Packeta (gras, fond jaune) · 4 entier
  const styles = { money: 2, packeta: 3, int: 4 };
  const cell = (v, ref, s) => {
    if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
    if (v === '' || v == null) return s ? `<c r="${ref}" s="${s}"/>` : '';
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  };
  const header = `<row r="1" ht="32" customHeight="1">${cols.map((c, i) => cell(c.label, colName(i) + 1, 1)).join('')}</row>`;
  const body = rows.map((r, k) => `<row r="${k + 2}">${cols.map((c, i) => cell(r[c.key], colName(i) + (k + 2), styles[c.type] || 0)).join('')}</row>`).join('');
  const last = colName(cols.length - 1) + (rows.length + 1);
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 14}" customWidth="1"/>`).join('')}</cols>
<sheetData>${header}${body}</sheetData>
<autoFilter ref="A1:${last}"/>
<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>
</worksheet>`;
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE8E8E8"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFFFF2CC"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top/><bottom style="thin"><color rgb="FF999999"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="5">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="49" fontId="1" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"/></xf>
<xf numFmtId="1" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
  return zipStore([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>` },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${xml(sheetName.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${xml(sheetName.slice(0, 31))}'!$A$1:$${last.replace(/\d+$/, '')}$${rows.length + 1}</definedName></definedNames>
</workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>` },
    { name: 'xl/worksheets/sheet1.xml', data: sheet },
    { name: 'xl/styles.xml', data: stylesXml },
  ]);
}

// ---------------------------------------------------------------------
// Étiquettes A5 : une page par colis, NOM Prénom + N° Packeta en grand
// ---------------------------------------------------------------------
export function buildLabelsHtml(orders, { t }) {
  orders = [...orders].sort(byOrderNo);
  // taille du texte selon la longueur, pour tenir dans la largeur utile de l'étiquette (en pt)
  const fit = (s, width, max, ratio) => Math.max(14, Math.min(max, Math.floor(width / (ratio * Math.max(1, s.length)))));
  const labels = orders.map(o => {
    const name = norm(o.customer_name || [o.first_name, o.last_name].filter(Boolean).join(' ')) || '—';
    const pk = formatPacketa(o.tracking_number);
    return `<section class="label">
      <div class="top"><span>ADACTA merch</span><span>${esc(t('pk.lbl.order', { no: o.order_no ?? '—' }))}</span></div>
      <div class="block">
        <div class="cap">${esc(t('pk.lbl.name'))}</div>
        <div class="name" style="font-size:${fit(name, 300, 46, 0.62)}pt">${esc(name)}</div>
      </div>
      <div class="block">
        <div class="cap">${esc(t('pk.lbl.packeta'))}</div>
        ${pk ? `<div class="pk" style="font-size:${fit(pk, 260, 44, 0.62)}pt">${esc(pk)}</div>` : '<div class="pk empty">Z ___ ____ ___</div>'}
      </div>
      ${o.pickup_point ? `<div class="foot">${esc(t('pk.lbl.pickup'))}: ${esc(norm(o.pickup_point))}</div>` : '<div class="foot"></div>'}
    </section>`;
  }).join('');
  const nos = orders.map(o => o.order_no).filter(n => n != null);
  const title = nos.length ? `Adacta_Packeta_labels_${Math.min(...nos)}-${Math.max(...nos)}` : 'Adacta_Packeta_labels';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
    @page { size: A5 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body { font-family: "DejaVu Sans", system-ui, -apple-system, "Segoe UI", Arial, sans-serif; color: #000; }
    .label { width: 128mm; height: 189mm; display: flex; flex-direction: column; justify-content: space-between;
             border: 1.5pt solid #000; border-radius: 4mm; padding: 8mm; break-after: page; overflow: hidden; }
    .label:last-child { break-after: auto; }
    .top { display: flex; justify-content: space-between; font-size: 11pt; font-weight: 700; letter-spacing: .04em;
           border-bottom: 1pt solid #000; padding-bottom: 3mm; }
    .cap { font-size: 10pt; text-transform: uppercase; letter-spacing: .08em; color: #444; margin-bottom: 2mm; }
    .name { font-weight: 800; line-height: 1.1; overflow-wrap: anywhere; }
    .pk { font-family: "DejaVu Sans Mono", ui-monospace, Menlo, Consolas, monospace; font-weight: 800; line-height: 1.1;
          border: 2pt solid #000; border-radius: 2mm; padding: 3mm 4mm; white-space: nowrap; }
    .pk.empty { color: #999; font-size: 30pt; }
    .foot { font-size: 10pt; color: #333; min-height: 1em; }
    @media screen { body { background: #ddd; padding: 12px; }
      .label { background: #fff; margin: 0 auto 12px; box-shadow: 0 1px 4px rgba(0,0,0,.2); }
      .bar { text-align: center; font: 14px system-ui; margin-bottom: 12px; } }
    @media print { .bar { display: none; } }
  </style></head><body>
    <div class="bar">${esc(t('pk.lbl.hint', { n: orders.length }))} <button onclick="print()">${esc(t('pdf.print'))}</button></div>
    ${labels}
    <script>addEventListener('load', () => setTimeout(() => print(), 300));</script>
  </body></html>`;
}
