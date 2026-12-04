// Fabricant de zip PIEGES pour les tests de la garde et du lecteur (donnees fictives, octets construits ici).
import { deflateRawSync, crc32 } from "node:zlib";

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

/**
 * entrees : [{ nom, donnees: Buffer, methode?: 0|8, flags?: number, declare?: number, chevauche?: number }]
 *  - declare   : taille decompressee ECRITE dans les deux en-tetes (menteuse si differente de la reelle)
 *  - chevauche : index d'une entree dont on reprend l'offset et les octets (zip a entrees partageant leurs donnees)
 */
export function construireZip(entrees, { eocdTotal } = {}) {
  const locaux = [];
  const centraux = [];
  let offset = 0;
  const infos = [];
  for (const e of entrees) {
    const methode = e.methode ?? 8;
    let comp;
    let decl;
    let off;
    if (e.chevauche !== undefined) {
      const src = infos[e.chevauche];
      comp = src.comp; decl = e.declare ?? src.decl; off = src.off;
      infos.push({ comp, decl, off });
    } else {
      const data = methode === 8 ? deflateRawSync(e.donnees) : e.donnees;
      comp = data.length;
      decl = e.declare ?? e.donnees.length;
      off = offset;
      const nom = Buffer.from(e.nom);
      const entete = Buffer.concat([
        u32(0x04034b50), u16(20), u16(e.flags ?? 0), u16(methode), u16(0), u16(0x21),
        u32(crc32(e.donnees)), u32(comp), u32(decl), u16(nom.length), u16(0), nom,
      ]);
      locaux.push(entete, data);
      offset += entete.length + data.length;
      infos.push({ comp, decl, off });
    }
    const nom = Buffer.from(e.nom);
    centraux.push(Buffer.concat([
      u32(0x02014b50), u16(20), u16(20), u16(e.flags ?? 0), u16(methode), u16(0), u16(0x21),
      u32(crc32(e.donnees ?? Buffer.alloc(0))), u32(comp), u32(decl), u16(nom.length), u16(0), u16(0),
      u16(0), u16(0), u32(0), u32(off), nom,
    ]));
  }
  const cd = Buffer.concat(centraux);
  const cdOffset = offset;
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(eocdTotal ?? entrees.length), u16(eocdTotal ?? entrees.length),
    u32(cd.length), u32(cdOffset), u16(0),
  ]);
  return Buffer.concat([...locaux, cd, eocd]);
}

const CT = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
const RELS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
const WB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Affectations" sheetId="1" r:id="rId1"/></sheets></workbook>';
const WBR = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';

/** Classeur minimal valide dont la feuille contient `remplissage` octets de blancs (la bombe). */
export function classeurAvecFeuille(remplissage, { declare, entreesEnPlus = [], corps } = {}) {
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const feuille = Buffer.concat([
    Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><worksheet ${NS}><sheetData>`),
    Buffer.alloc(remplissage, 0x20),
    Buffer.from((corps ?? '<row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>') + '</sheetData></worksheet>'),
  ]);
  return construireZip([
    { nom: "[Content_Types].xml", donnees: Buffer.from(CT) },
    { nom: "_rels/.rels", donnees: Buffer.from(RELS) },
    { nom: "xl/workbook.xml", donnees: Buffer.from(WB) },
    { nom: "xl/_rels/workbook.xml.rels", donnees: Buffer.from(WBR) },
    { nom: "xl/worksheets/sheet1.xml", donnees: feuille, declare },
    ...entreesEnPlus,
  ]);
}
