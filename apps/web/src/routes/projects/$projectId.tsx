import { createFileRoute } from '@tanstack/react-router'
import { ProjectPage } from '../../features/projects/ProjectPage'
import { get } from '../../features/projects/api'
import { ReadError, Loading } from '../../features/projects/Common'

export const Route = createFileRoute('/projects/$projectId')({
  ssr: false,
  loader: ({ params }) => get(params.projectId),
  errorComponent: ReadError,
  pendingComponent: Loading,
  component: Detail,
})

function Detail() {
  const project = Route.useLoaderData()
  return <ProjectPage key={project.id} project={project} />
}
