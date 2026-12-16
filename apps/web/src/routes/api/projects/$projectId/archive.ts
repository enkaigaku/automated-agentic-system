import { createFileRoute } from '@tanstack/react-router'
import { database } from '../../../../server/database.server'
import { projectResponse } from '../../../../server/project-http.server'

export const Route = createFileRoute('/api/projects/$projectId/archive')({
  server: {
    handlers: {
      POST: ({ request, params }) =>
        projectResponse(database, 'archive', request, params.projectId),
    },
  },
})
