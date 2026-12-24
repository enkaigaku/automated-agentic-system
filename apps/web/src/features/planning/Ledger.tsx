import { Wallet, ReceiptText } from 'lucide-react'
import { active, type Budget, type PlanningRequest } from '@research/planning'
import { time } from '../projects/Common'
import { yen } from './Confirm'

const labels: Record<PlanningRequest['quote']['mode'], string> = {
  api_usage: 'API 用量成本',
  subscription: '订阅折算',
  invoice: '已结算',
}
const decisions = { authorized: '已授权', revoked: '已撤销', invalidated: '授权已失效' }
const results = {
  reserved: '等待派发',
  dispatching: '生成中',
  unknown: '结果待核对',
  failed: '生成失败',
  cancelled: '已取消',
  stopped: '已停止',
  succeeded: '已生成',
  stale: '结果已过期',
}
const billing = {
  held: '已预留',
  pending: '费用待核对',
  settled: '已结算',
  released: '已释放',
  anomaly: '费用异常',
}
const reasons: Record<string, string> = {
  CONNECT_REFUSED: '连接未建立，本次转发未发出。请检查服务端网络和代理。',
  DNS_FAILED: '域名解析失败，本次转发未发出。请检查服务端网络。',
  NETWORK_UNKNOWN: '连接中断，送达情况未知。',
  HTTP_ERROR: '模型服务或代理返回错误，未取得完整用量。',
  INVALID_RESPONSE: '未能核实模型响应中的完整用量。',
  USAGE_CONFIRMED: '已线下核实用量',
  SOFT_LIMIT: '达到费用软上限',
  MONITOR_LOST: '监控中断或授权已失效',
  SDK_BUDGET: 'SDK 预算触顶',
  TIMEOUT: '已超时',
  TURN_LIMIT: '达到轮次上限',
  BALANCE: '项目余额不足',
  NOT_SENT: '确认未发出',
  DENIED: '拒绝越权操作',
  INVALID_OUTPUT: '计划结构不符合要求',
  NO_RESULT: '无有效结果',
  INTERRUPTED: '生成中断',
}

export function BudgetCard({ budget: b }: { budget: Budget }) {
  return (
    <section className="panel plan-box">
      <h2>
        <Wallet />
        项目预算
      </h2>
      <span className="amount">{b.availableJpy === null ? '未设置' : yen(b.availableJpy)}</span>
      <small>当前可用 · 总预算 {yen(b.limitJpy)}</small>
      {b.limitJpy !== null && (
        <div className="balance-bar">
          <i style={{ width: Math.min(100, (b.settledJpy / b.limitJpy) * 100) + '%' }} />
          <b style={{ width: Math.min(100, (b.reservedJpy / b.limitJpy) * 100) + '%' }} />
        </div>
      )}
      <dl className="ledger-lines">
        <div>
          <dt>已用</dt>
          <dd>{yen(b.settledJpy)}</dd>
        </div>
        <div>
          <dt>已预留</dt>
          <dd>{yen(b.reservedJpy)}</dd>
        </div>
        <div className={b.shortfallJpy ? 'danger' : ''}>
          <dt>项目缺口</dt>
          <dd>{yen(b.shortfallJpy)}</dd>
        </div>
      </dl>
    </section>
  )
}

export function Ledger({
  rows,
  locked,
  act,
  archived,
}: {
  rows: PlanningRequest[]
  locked: boolean
  act: (op: 'revoke' | 'reconcile', target: string) => void
  archived: boolean
}) {
  if (!rows.length) return null
  return (
    <section className="panel plan-box">
      <h2>
        <ReceiptText />
        生成记录与费用
      </h2>
      {rows.map((r, i) => {
        const delivery = r.events.find((e) => e.kind === 'deliveryFailure')?.reason
        const review = r.events.find((e) => e.kind === 'manualReview')?.reason
        const reason = delivery ?? r.stop?.reason ?? r.reason
        const uncertain = active(r.result) || r.billing === 'pending' || r.billing === 'anomaly'
        return (
          <details key={r.requestId} open={i === 0 || uncertain} className="ledger-entry">
            <summary>
              {results[r.result]}
              {r.resultVersion ? ' v' + r.resultVersion : ''} · {billing[r.billing]}
              <small>{time(r.authorizedAt)}</small>
            </summary>
            <small>
              {decisions[r.decision]} · {r.quote.model} · 配置 {r.quote.configVersion}
            </small>
            <small>
              请求 {r.requestId} · 更新于 {time(r.updatedAt)}
            </small>
            {reason && <p>{reasons[reason] ?? reason}</p>}
            {review && <p>人工核对 · {reasons[review]}</p>}
            {r.stop && (
              <p>
                首次停止于 {time(r.stop.at)} · 当时估算 {yen(r.stop.estimateJpy)}
              </p>
            )}
            <dl className="ledger-lines">
              <div>
                <dt>软上限</dt>
                <dd>{yen(r.quote.softLimitJpy)}</dd>
              </div>
              <div>
                <dt>预留中</dt>
                <dd>{yen(r.heldJpy)}</dd>
              </div>
              <div>
                <dt>累计估算</dt>
                <dd>{yen(r.estimateJpy)}</dd>
              </div>
              <div>
                <dt>{labels[r.quote.mode]}</dt>
                <dd>{yen(r.settledJpy)}</dd>
              </div>
              <div>
                <dt>实际账单</dt>
                <dd>{r.invoice ? r.invoice.amount + ' ' + r.invoice.currency : '未提供'}</dd>
              </div>
              <div>
                <dt>本次超额</dt>
                <dd>{yen(r.overrunJpy)}</dd>
              </div>
            </dl>
            {r.quote.mode === 'api_usage' && r.billing === 'pending' && (
              <>
                <p>本次用量尚未核清，预留暂不释放。请核对原请求，不会重复生成。</p>
                {r.result === 'stopped' && (
                  <p>
                    「核对原请求」只检查本机记录。若仍待核对，请让管理员按模型、时间和原请求核对服务商记录，补录逐笔凭据。
                  </p>
                )}
              </>
            )}
            {r.usage && (
              <p>已核实用量 · {r.usage.map((x) => x.category + ' ' + x.units).join('，')}</p>
            )}
            {r.billing === 'anomaly' && (
              <p className="danger">计费证据冲突，暂停新增生成。请核对原请求。</p>
            )}
            {r.result === 'unknown' && <p>结果尚未确定，核对不会重新生成。</p>}
            {r.result === 'stale' && <p>已保留新内容，请按最新资料重新报价。</p>}
            {r.result === 'reserved'
              ? !archived && (
                  <button
                    className="secondary"
                    disabled={locked}
                    onClick={() => act('revoke', r.requestId)}
                  >
                    撤销授权
                  </button>
                )
              : r.result !== 'cancelled' && (
                  <button
                    className="plan-link"
                    disabled={locked}
                    onClick={() => act('reconcile', r.requestId)}
                  >
                    核对原请求
                  </button>
                )}
          </details>
        )
      })}
    </section>
  )
}
