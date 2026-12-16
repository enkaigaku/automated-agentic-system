import { createFileRoute } from '@tanstack/react-router'
import { database } from '../../../server/database.server'
import { projectResponse } from '../../../server/project-http.server'

export const Route = createFileRoute('/api/projects/$projectId')({
  server: {
    handlers: {
      GET: ({ request, params }) => projectResponse(database, 'get', request, params.projectId),
      PUT: ({ request, params }) => projectResponse(database, 'update', request, params.projectId),
    },
  },
})
