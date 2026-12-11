import SAMPLE_TEXT from '../../../tests/fixtures/sample-syllabus.txt?raw';
import { describe, expect, it } from 'vitest';
import { docxXmlToText, extractText, readZipEntry, rtfToText, UnsupportedFileError } from './extractText';
import { findDates, findTime, parseSyllabus } from './parse';

const SAMPLE = SAMPLE_TEXT;
const CTX = { rangeStart: '2027-01-11', rangeEnd: '2027-05-10' };

describe('syllabus parsing', () => {
  const d = parseSyllabus(SAMPLE, CTX);

  it('finds course and instructor details', () => {
    expect(d.course.code?.value).toBe('BIO 210');
    expect(d.course.title?.value).toBe('Microbiology for Health Sciences');
    expect(d.course.credits?.value).toBe(4);
    expect(d.course.description?.value).toMatch(/^An introduction to microorganisms/);
    expect(d.instructor.name?.value).toBe('Dr. Jordan Ellis');
    expect(d.instructor.email?.value).toBe('j.ellis@riverside.example.edu');
    expect(d.instructor.officeHours?.value).toMatch(/Tuesdays/);
  });

  it('finds objectives, textbooks and policies', () => {
    expect(d.objectives.map((o) => o.value)).toEqual([
      'Describe the structure of bacterial and viral cells.',
      'Apply aseptic technique in the laboratory.',
      'Explain how the immune system responds to infection.',
    ]);
    expect(d.textbooks.map((t) => t.value)).toEqual([
      { title: 'Microbiology: A Systems Approach', author: 'Marjorie Cowan', isbn: '978-1-260-25836-3', required: true },
      { title: 'Lab Atlas of Microbiology', author: 'Ann Smith', isbn: undefined, required: false },
    ]);
    expect(d.attendance?.value).toMatch(/laboratory sessions is required/);
    expect(d.latePolicy?.value).toMatch(/10% per day/);
  });

  it('finds grading categories, drop rules and the scale', () => {
    expect(d.categories.map((c) => [c.value.name, c.value.weight, c.value.dropLowest])).toEqual([
      ['Exams', 40, null],
      ['Lab reports', 25, null],
      ['Quizzes', 15, 1],
      ['Discussions', 20, null],
    ]);
    expect(d.categoriesWarning).toBeUndefined();
    expect(d.scale.map((s) => `${s.value.letter}${s.value.min}`)).toEqual(['A93', 'A-90', 'B+87', 'B83', 'B-80', 'C70', 'D60', 'F0']);
  });

  it('finds weekly units with dates and topics', () => {
    expect(d.units.map((u) => [u.value.number, u.value.title, u.value.startDate, u.value.endDate])).toEqual([
      [1, 'Introduction to microbiology', '2027-01-11', '2027-01-17'],
      [2, 'Bacterial cell structure', '2027-01-18', '2027-01-24'],
      [3, 'Microbial growth', '2027-01-25', '2027-01-31'],
    ]);
  });

  it('finds dated coursework, keeps stated times only, and flags guesses', () => {
    const items = d.items.map((i) => [i.value.title, i.value.kind, i.value.date, i.value.time]);
    expect(items).toEqual([
      ['Discussion 1', 'discussion', '2027-01-21', null],
      ['Quiz 1', 'quiz', '2027-01-29', '23:59'],
      ['Lab report 1: aseptic technique', 'lab', '2027-02-05', null],
      ['Midterm exam', 'exam', '2027-03-04', null],
      ['Final exam', 'exam', '2027-05-06', '09:00'],
    ]);
    expect(d.items[0].ambiguous).toMatch(/year is not written/);
    expect(d.items[2].ambiguous).toMatch(/month\/day or day\/month/);
    expect(d.items[1].ambiguous).toBeUndefined();
  });

  it('never invents: missing year without term dates is left blank, odd weights are flagged', () => {
    const p = parseSyllabus('Grading\nPapers 50%\nQuizzes 30%\n\nEssay 1 due Feb 3', {});
    expect(p.items[0].value.date).toBeNull();
    expect(p.items[0].ambiguous).toMatch(/choose the date/);
    expect(p.categoriesWarning).toMatch(/80%/);
    expect(p.scale).toEqual([]);
    expect(p.instructor.name).toBeUndefined();
  });

  it('reads many date and time formats', () => {
    expect(findDates('Due 2027-03-04').map((h) => h.date)).toEqual(['2027-03-04']);
    expect(findDates('Due Mar. 4th, 2027').map((h) => h.date)).toEqual(['2027-03-04']);
    expect(findDates('Due 4 March 2027').map((h) => h.date)).toEqual(['2027-03-04']);
    expect(findDates('Due 3/14/27').map((h) => h.date)).toEqual(['2027-03-14']);
    expect(findDates('Due 14/3/2027').map((h) => h.date)).toEqual(['2027-03-14']);
    expect(findTime('by 5pm')).toBe('17:00');
    expect(findTime('at 11:59 p.m.')).toBe('23:59');
    expect(findTime('by midnight')).toBe('23:59');
    expect(findTime('Chapter 3')).toBeNull();
  });

  it('gives the same fingerprint for the same text regardless of spacing', () => {
    expect(parseSyllabus(SAMPLE).fingerprint).toBe(parseSyllabus(SAMPLE.replace(/\n/g, '\n\n')).fingerprint);
  });
});

/** Builds a zip with stored (uncompressed) entries — enough to test the .docx reader. */
function storedZip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder();
  const chunks: number[] = [];
  const central: number[] = [];
  const u16 = (a: number[], n: number) => a.push(n & 255, (n >> 8) & 255);
  const u32 = (a: number[], n: number) => a.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255);
  let count = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameB = [...enc.encode(name)];
    const data = [...enc.encode(text)];
    const offset = chunks.length;
    u32(chunks, 0x04034b50); u16(chunks, 20); u16(chunks, 0); u16(chunks, 0); u16(chunks, 0); u16(chunks, 0);
    u32(chunks, 0); u32(chunks, data.length); u32(chunks, data.length); u16(chunks, nameB.length); u16(chunks, 0);
    chunks.push(...nameB, ...data);
    u32(central, 0x02014b50); u16(central, 20); u16(central, 20); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0);
    u32(central, 0); u32(central, data.length); u32(central, data.length); u16(central, nameB.length); u16(central, 0); u16(central, 0);
    u16(central, 0); u16(central, 0); u32(central, 0); u32(central, offset);
    central.push(...nameB);
    count++;
  }
  const cdOffset = chunks.length;
  const end: number[] = [];
  u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, count); u16(end, count); u32(end, central.length); u32(end, cdOffset); u16(end, 0);
  return new Uint8Array([...chunks, ...central, ...end]);
}

describe('reading syllabus files', () => {
  it('reads Word .docx text', async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>BIO 210: Microbiology</w:t></w:r></w:p><w:p><w:r><w:t>Quiz 1 due Jan 29 &amp; more</w:t></w:r></w:p></w:body></w:document>';
    const zip = storedZip({ '[Content_Types].xml': '<x/>', 'word/document.xml': xml });
    expect(await readZipEntry(zip, 'word/document.xml')).toBe(xml);
    const file = Object.assign(new Blob([zip as BlobPart]), { name: 'syllabus.docx' });
    const r = await extractText(file);
    expect(r.method).toBe('docx');
    expect(r.text.split('\n').slice(0, 2)).toEqual(['BIO 210: Microbiology', 'Quiz 1 due Jan 29 & more']);
    expect(docxXmlToText('<w:p><w:t>a</w:t><w:tab/><w:t>b</w:t></w:p>')).toBe('a\tb\n');
  });
  it('reads plain text and RTF, and explains unsupported files', async () => {
    expect((await extractText(Object.assign(new Blob(['Hello'], { type: 'text/plain' }), { name: 'a.txt' }))).text).toBe('Hello');
    expect(rtfToText('{\\rtf1\\ansi {\\b Grading}\\par Exams 40%\\par}')).toBe('Grading\nExams 40%');
    await expect(extractText(Object.assign(new Blob(['x']), { name: 'old.doc' }))).rejects.toBeInstanceOf(UnsupportedFileError);
    await expect(extractText(Object.assign(new Blob(['x'], { type: 'image/png' }), { name: 'scan.png' }))).rejects.toThrow(/cannot be read/);
  });
});
