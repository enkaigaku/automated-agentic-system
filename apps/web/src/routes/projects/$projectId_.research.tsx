import { createFileRoute } from '@tanstack/react-router'
import { Research, loadResearch } from '../../features/research/Research'
import { ReadError, Loading } from '../../features/projects/Common'

export const Route = createFileRoute('/projects/$projectId_/research')({
  ssr: false,
  loader: ({ params }) => loadResearch(params.projectId),
  errorComponent: ReadError,
  pendingComponent: Loading,
  component: Page,
})

function Page() {
  const { projectId } = Route.useParams()
  return <Research key={projectId} id={projectId} initial={Route.useLoaderData()} />
}
