import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Plan, Quote, Budget } from '@research/planning'
import { Inputs, Questions } from './History'
import { time } from '../projects/Common'

const modeText: Record<Quote['mode'], string> = {
  api_usage:
    'Anthropic API 按量付费。按完整用量和本次锁定单价、汇率结算 API 用量成本，实际账单单列。',
  subscription: '按订阅用量折算，实际账单单列',
  invoice: '按最终账单计费',
}

export function yen(value: number | null) {
  return value === null ? '未提供' : value.toLocaleString('en-US') + ' 日元'
}

function Modal({
  title,
  children,
  cancel,
}: {
  title: string
  children: ReactNode
  cancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="plan-modal"
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  )
}

export function ConfirmPlan({
  plan,
  disabled,
  stale,
  cancel,
  confirm,
}: {
  plan: Plan
  disabled: boolean
  stale: boolean
  cancel: () => void
  confirm: () => void
}) {
  return (
    <Modal title={'确认研究计划 v' + plan.version} cancel={cancel}>
      <p>请核对第 {plan.revision} 次保存的完整内容。确认只记录认可，不会启动研究或产生费用。</p>
      <Inputs input={plan.input} />
      <Questions content={plan.content} />
      {stale && <p role="alert">计划或项目已更新，请关闭后核对最新版。</p>}
      <div className="actions">
        <button className="secondary" disabled={disabled} onClick={cancel}>
          取消
        </button>
        <button className="primary" disabled={disabled || stale} onClick={confirm}>
          确认此版本
        </button>
      </div>
    </Modal>
  )
}

export function Preview({
  quote: q,
  project,
  budget,
  stale,
  disabled,
  cancel,
  confirm,
  retry = false,
}: {
  quote: Quote
  project: string
  budget: Budget
  stale: boolean
  disabled: boolean
  cancel: () => void
  confirm: () => void
  retry?: boolean
}) {
  const [accepted, setAccepted] = useState(false)
  const [expired, setExpired] = useState(() => Date.now() >= Date.parse(q.expiresAt))
  useEffect(() => {
    const timeout = setTimeout(
      () => setExpired(true),
      Math.max(0, Date.parse(q.expiresAt) - Date.now()),
    )
    return () => clearTimeout(timeout)
  }, [q.expiresAt])
  const gap = q.softLimitJpy - (budget.availableJpy ?? 0)
  const warning = expired
    ? '报价已过期，请重新获取。'
    : stale
      ? '项目或计划已更新，请重新获取报价。'
      : gap > 0
        ? '余额不足，还差 ' + yen(gap)
        : budget.blockedBy.length
          ? '当前无法授权，请核对项目状态。'
          : null
  return (
    <Modal title={retry ? '核对原授权' : '确认本次报价'} cancel={cancel}>
      <p>
        {project} · 项目 v{q.basis.projectVersion} · {q.model}
      </p>
      {retry && <p role="alert">尚未找到对应请求。继续可能首次提交这份授权。</p>}
      <strong>以下三项资料将发送给模型</strong>
      <Inputs input={q.input} />
      {q.basis.plan && <p>生成成功后，v{q.basis.plan.version} 将转入只读历史。</p>}
      <div className="quote-total">
        <span>本次软上限与预留</span>
        <strong>{yen(q.softLimitJpy)}</strong>
      </div>
      <p>
        {modeText[q.mode]} · 报价有效至 {time(q.expiresAt)}
      </p>
      <ul>
        {q.rates.map((r) => (
          <li key={r.category}>
            {r.category} · {r.quotedUnits} 单位，每 {r.unitSize} 单位 {r.unitPrice} {q.currency}
          </li>
        ))}
      </ul>
      <small>
        {q.rateSource} · 1 {q.currency} = {q.fxJpyPerUnit} 日元 · {q.fxSource} · {time(q.fxAsOf)}
      </small>
      <p>
        项目已用 {yen(budget.settledJpy)}，已预留 {yen(budget.reservedJpy)}，可用{' '}
        {yen(budget.availableJpy)}。
      </p>
      <div className="plan-warning">一次生成可能包含多轮调用。{q.riskNotice}</div>
      <label className="risk-check">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
        我接受本次费用可能超出报价和项目预算
      </label>
      {warning && <p role="alert">{warning}</p>}
      <div className="actions">
        <button className="secondary" disabled={disabled} onClick={cancel}>
          {retry ? '取消' : '拒绝报价'}
        </button>
        <button className="primary" disabled={disabled || !!warning || !accepted} onClick={confirm}>
          {retry ? '继续提交原授权' : '授权并生成'}
        </button>
      </div>
    </Modal>
  )
}
