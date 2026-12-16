import { createFileRoute } from '@tanstack/react-router'
import { database } from '../../server/database.server'
import { projectResponse } from '../../server/project-http.server'

export const Route = createFileRoute('/api/projects')({
  server: {
    handlers: {
      GET: ({ request }) => projectResponse(database, 'list', request),
      POST: ({ request }) => projectResponse(database, 'create', request),
    },
  },
})
