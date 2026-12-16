import { createFileRoute } from '@tanstack/react-router'
import { ProjectPage } from '../../features/projects/ProjectPage'

export const Route = createFileRoute('/projects/new')({
  ssr: false,
  component: () => <ProjectPage />,
})
