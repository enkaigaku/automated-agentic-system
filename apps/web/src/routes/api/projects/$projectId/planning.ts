import { createFileRoute } from '@tanstack/react-router'
import { planning } from '../../../../server/planning.server'
import { planningResponse } from '../../../../server/planning-http.server'

export const Route = createFileRoute('/api/projects/$projectId/planning')({
  server: { handlers: { GET: ({ request }) => planningResponse(planning, request) } },
})
