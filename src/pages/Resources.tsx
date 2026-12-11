import { AcademicUIProvider } from '../components/courses/context';
import { DocumentLibrary } from '../components/courses/DocumentLibrary';
import { PageHeader } from '../components/ui';

export default function Resources() {
  return (
    <AcademicUIProvider>
      <PageHeader
        eyebrow="Documents & notes"
        title="Academic Resources"
        lede="Syllabi, rubrics, slides, transcripts, study guides and your own notes — stored on this device and filed by course and unit."
      />
      <DocumentLibrary addKind="notes" writeLabel="Write a note" emptyText="Nothing saved yet. Files you upload stay on this device." />
    </AcademicUIProvider>
  );
}
