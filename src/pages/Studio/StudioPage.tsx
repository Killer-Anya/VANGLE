import { useParams } from 'react-router-dom';
import { NewProjectView } from './NewProjectView';
import { StudioWorkspace } from './StudioWorkspace';

export function StudioPage() {
  const { projectId } = useParams();
  return projectId ? <StudioWorkspace key={projectId} projectId={projectId} /> : <NewProjectView />;
}
