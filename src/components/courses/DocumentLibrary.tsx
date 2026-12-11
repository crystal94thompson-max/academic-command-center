import { Eye, FileText, Pencil, PenLine, Search, Upload } from 'lucide-react';
import { useState } from 'react';
import type { AcademicDocument, DocumentKind, ID } from '../../db/schema';
import { sortUnits, unitName } from '../../lib/courses';
import { Badge, Button, SelectInput } from '../ui';
import { Empty } from './bits';
import { useCourseUI } from './context';
import { courseName, DOC_KINDS, labelOf } from './labels';

const size = (n?: number) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/**
 * Searchable list of documents. With `courseId` it shows one course's files;
 * `kinds` narrows to certain categories (e.g. announcements).
 */
export function DocumentLibrary({ courseId, kinds, addKind, writeLabel, emptyText }: { courseId?: ID; kinds?: DocumentKind[]; addKind?: DocumentKind; writeLabel?: string; emptyText?: string }) {
  const { data, open } = useCourseUI();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [course, setCourse] = useState('');
  const [unit, setUnit] = useState('');
  const [tag, setTag] = useState('');
  const effectiveCourse = courseId ?? course;
  const docs = data.documents.filter((d) => d.archived === 0);
  const scoped = docs.filter((d) => (!effectiveCourse || d.courseId === effectiveCourse) && (!kinds || kinds.includes(d.kind)));
  const tags = [...new Set(scoped.flatMap((d) => d.tags ?? []))].sort();
  const needle = q.trim().toLowerCase();
  const list = scoped
    .filter((d) => !kind || d.kind === kind)
    .filter((d) => !unit || d.unitId === unit)
    .filter((d) => !tag || d.tags?.includes(tag))
    .filter((d) => !needle || [d.title, d.fileName, d.notes, d.body, ...(d.tags ?? [])].some((x) => x?.toLowerCase().includes(needle)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const courseObj = data.courses.find((c) => c.id === effectiveCourse);
  const units = courseObj ? sortUnits(data.units.filter((u) => u.courseId === courseObj.id && u.archived === 0)) : [];
  const usedKinds = DOC_KINDS.filter((k) => (!kinds || kinds.includes(k.value as DocumentKind)) && scoped.some((d) => d.kind === k.value));

  return (
    <div className="stack-sm">
      <div className="toolbar">
        <Button variant="primary" onClick={() => open({ kind: 'document', courseId: courseId ?? null, docKind: addKind })}>
          <Upload size={18} aria-hidden /> Add a file
        </Button>
        {writeLabel && (
          <Button variant="secondary" onClick={() => open({ kind: 'document', courseId: courseId ?? null, docKind: addKind, write: true })}>
            <PenLine size={18} aria-hidden /> {writeLabel}
          </Button>
        )}
      </div>
      {scoped.length > 0 && (
        <section className="filter-bar" aria-label="Find documents">
          <label className="search">
            <Search size={18} aria-hidden />
            <span className="visually-hidden">Search documents</span>
            <input className="input" type="search" placeholder="Search titles, tags and notes" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          {!kinds && usedKinds.length > 1 && <SelectInput label="Category" value={kind} onChange={setKind} options={usedKinds} emptyLabel="All categories" />}
          {!courseId && (
            <SelectInput
              label="Course"
              value={course}
              onChange={(v) => {
                setCourse(v);
                setUnit('');
              }}
              options={data.courses.filter((c) => c.archived === 0).map((c) => ({ value: c.id, label: courseName(c) }))}
              emptyLabel="All courses"
            />
          )}
          {units.length > 0 && courseObj && <SelectInput label="Unit" value={unit} onChange={setUnit} options={units.map((u) => ({ value: u.id, label: unitName(courseObj, u) }))} emptyLabel="All units" />}
          {tags.length > 0 && <SelectInput label="Tag" value={tag} onChange={setTag} options={tags.map((t) => ({ value: t, label: t }))} emptyLabel="Any tag" />}
        </section>
      )}
      {list.length === 0 ? (
        <Empty>{scoped.length ? 'Nothing matches. Try clearing the search or filters.' : emptyText ?? 'No documents yet. Files you add stay on this device.'}</Empty>
      ) : (
        <ul className="list" aria-label="Documents">
          {list.map((d) => (
            <DocRow key={d.id} doc={d} showCourse={!courseId} />
          ))}
        </ul>
      )}
    </div>
  );
}

function DocRow({ doc, showCourse }: { doc: AcademicDocument; showCourse: boolean }) {
  const { data, open } = useCourseUI();
  const c = data.courses.find((x) => x.id === doc.courseId);
  const u = data.units.find((x) => x.id === doc.unitId);
  return (
    <li className="list-row">
      <FileText size={20} aria-hidden className="muted" />
      <span className="grow">
        <strong>{doc.title}</strong>
        <span className="small muted" style={{ display: 'block' }}>
          {[labelOf(DOC_KINDS, doc.kind), showCourse && c ? c.code || c.title : null, c && u ? unitName(c, u) : null, doc.fileName ? `${doc.fileName} ${size(doc.sizeBytes)}` : 'Written in the app', new Date(doc.createdAt).toLocaleDateString()]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {doc.tags?.length ? (
          <span className="badges">
            {doc.tags.map((t) => (
              <Badge key={t} tone="neutral">
                {t}
              </Badge>
            ))}
          </span>
        ) : null}
      </span>
      <span className="row-actions">
        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'preview', id: doc.id })} aria-label={`View ${doc.title}`}>
          <Eye size={16} aria-hidden /> View
        </Button>
        <Button size="sm" variant="ghost" onClick={() => open({ kind: 'document', id: doc.id })} aria-label={`Edit ${doc.title}`}>
          <Pencil size={16} aria-hidden /> Edit
        </Button>
      </span>
    </li>
  );
}
