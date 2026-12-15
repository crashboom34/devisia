import ProjectDetailLoader from './ProjectDetailLoader';

// Build one data-free document. The Worker serves it for every project UUID.
export function generateStaticParams() {
  return [{ id: 'shell' }];
}

export default function ProjectDetailPage() {
  return <ProjectDetailLoader />;
}
