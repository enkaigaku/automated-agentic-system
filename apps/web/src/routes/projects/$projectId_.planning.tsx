import { createFileRoute } from '@tanstack/react-router'
import { PlanningPage, snapshot } from '../../features/planning/PlanningPage'
import { ReadError, Loading } from '../../features/projects/Common'

export const Route = createFileRoute('/projects/$projectId_/planning')({
  ssr: false,
  loader: ({ params }) => snapshot(params.projectId),
  errorComponent: ReadError,
  pendingComponent: Loading,
  component: Page,
})

function Page() {
  const data = Route.useLoaderData()
  return <PlanningPage key={data.project.id} initial={data} />
}
