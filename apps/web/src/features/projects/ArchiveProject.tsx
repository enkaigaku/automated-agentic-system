import type { Project } from '@research/projects'
import { Confirm } from './Common'

export function ArchiveProject({
  snapshot,
  onCancel,
  onConfirm,
}: {
  snapshot: Project
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Confirm title="归档项目？" onCancel={onCancel} onConfirm={onConfirm} confirm="确认归档">
      <p>
        <strong>{snapshot.name}</strong>
      </p>
      <small>
        {snapshot.id} · v{snapshot.version}
      </small>
      <p>项目将移至已归档，资料和成果仍可查阅。归档后仅可阅读，无法再编辑。</p>
    </Confirm>
  )
}
