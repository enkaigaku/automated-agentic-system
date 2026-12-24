import { createFileRoute } from '@tanstack/react-router'
import { researchResponse } from '../../../../server/research.server'

export const Route = createFileRoute('/api/projects/$projectId/research')({
  server: {
    handlers: {
      GET: ({ params, request }) => researchResponse(request, params.projectId),
      POST: ({ params, request }) => researchResponse(request, params.projectId),
    },
  },
})
