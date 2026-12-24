# 两次断线，两个核对入口

[源码地图](module-map.md)列出实现位置。下面的箭头表示业务顺序，无需启动模型即可在[验证场景表](../../verification/feature-map.md)找到对应测试。

[开发模式](../onboarding/platforms.md)下，Mock 的规划授权与核对使用相同的 HTTP 接口，事务只访问独立库，生成由固定样例完成，不经过真实网关。

## 保存项目时丢失回执

```mermaid
sequenceDiagram
  actor U as 用户
  participant B as 项目表单
  participant H as 同源项目接口
  participant D as 项目事务
  U->>B: 保存表单
  B->>H: 请求键与原始输入，编辑时携带原版本
  H->>D: 校验请求，交给事务
  alt 同键同内容重放
    D-->>H: 返回原回执
  else 编辑基准过期
    D-->>H: 版本冲突，拒绝覆盖
  else 新的合法请求
    D->>D: 一起提交项目与回执
    D-->>H: 已提交
  end
  H--xB: 假设成功回执在途中丢失
  U->>B: 重试核对
  B->>H: 同一个请求键与原始内容
  H->>D: 查原回执
  D-->>B: 经接口返回原结果
```

[项目提交状态](../../apps/web/src/features/projects/submission.ts)在浏览器允许时暂存待核对请求。同键不同内容不能复用旧结果。收到成功回执后若读取详情失败，只需重新读取。发生版本冲突时比较最新资料与本地输入，由用户从最新版重新编辑，后台刷新不能替换原 `expectedVersion`。参见 SPEC-001 AC-03、AC-10 的[验收记录](../../specs/001-project-management/quickstart.md)。

## 授权规划后断线

下图展示具备受控通道时的行为。当前生产入口在获取真实报价前即受限，完整路径由合成场景覆盖。

```mermaid
sequenceDiagram
  actor U as 用户
  participant B as 规划页面
  participant S as 规划服务与数据库
  participant W as 调度器
  participant R as 隔离运行时与宿主出口
  participant A as 模型服务或测试替身
  R->>A: 正式通道初始化时匿名 HEAD 检查连通性
  U->>B: 获取报价
  B->>S: 请求报价
  S-->>B: 待发送的主题、目标、范围及费用条件
  alt 用户拒绝
    U->>B: 拒绝报价
    B->>S: 拒绝报价，零调用
  else 用户接受费用与超额风险
    U->>B: 授权并生成
    B->>S: 原报价、授权基准与请求键
    S->>S: 校验并持久化预留、请求与回执
    S->>W: 提交后调度
    S--xB: 授权回执丢失
    B->>S: 重读概览，按 quoteId 查找原请求
    W->>S: 领取可派发请求
    W->>R: 按授权输入生成，每次转发前核对额度与停止条件
    loop 每笔调用，含重试
      R->>S: 申请唯一许可，复查原绑定、预算与停止状态
      opt 许可已提交且未停止
        R->>A: 宿主转发
        alt 明确建连失败
          R->>S: 记录本次未发出，停止后续转发
        else 已连接或状态未知
          A-->>R: 响应、分类用量或中断
          R->>S: 记录已核实的终局，保留未知费用
        end
      end
    end
    R-->>W: 结果或中断
    W->>S: 关闭许可，核对所有转发，允许补记在途费用
    W->>S: 分别核对发布条件与费用
    S-->>B: 读取计划、请求及账目
  end
```

- **页面恢复**。[待核对命令](../../apps/web/src/features/planning/pending.ts)保留原始授权。先点「核对提交结果」。若没有找到原请求，再确认可能首次送达授权。已记录的请求使用「核对原请求」，只查证据。重启后[调度器](../../apps/web/src/server/planning-worker.server.ts)区分可领取与已派发请求，后者只核对。
- **费用**。达到软上限时请求停止并拒绝后续派发，在途调用仍可能超额。用量未知时保留未决余额。API 模式按所有转发的完整分类用量和锁定价格合计后一次取整。原订阅按核实用量与锁定费率折算，实际账单单列，重复证据不可重复抵扣。详见[费用与恢复](../../specs/002-research-planning/data-model.md)。
- **版本**。迟到且失效的输出不能覆盖新计划，已发生费用仍须核对。重复保存草稿沿用同一版，确认后实质修改或重新生成成功才形成新草稿。主题、目标或范围变更会使旧版只读。确认计划不会启动研究。见[规划验收](../../specs/002-research-planning/quickstart.md)。

## 研究运行

[启动命令](../../packages/planning/src/research.ts)携带确认时的版本、任务词、来源与授权键。[执行服务](../../packages/database/src/research.ts)立即事务按项目读取规划和运行支出，逐次许可。工具输出校验后按任务尝试写入检查点。取消先关闭运行，再中止在途读取。网络中断时重新读回原记录，不能据此授权新运行。见[操作指南](../onboarding/research.md)。

审批 → 核对项目版本及计划 → 原子更新待审状态 → 授予一次执行。预算调整 → 核对余额与版本 → 写入变更并使未派发的旧授权失效。

研究执行经逐次授权也可连接 learn.microsoft.com/api/mcp。运行时仅发送检索词及协议元数据，不调用目录中的其他工具，拒绝重定向，截取受限的官方文档片段进入证据路径。
