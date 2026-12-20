import { inputPlan } from './provider'

export const plannerCases = {
  E1: {
    topic: '东京独居老人占比变化及付费意愿',
    objective: '决定是否访谈',
    scope: '东京都 65 岁及以上，最近两个可比年份',
    content: inputPlan,
  },
  E2: {
    topic: '两张表的分母不同',
    objective: '判断能否比较',
    scope: '两年人口表',
    content: {
      questions: [
        {
          id: 'compare',
          question: '两个比例是否可比？',
          tasks: [
            {
              id: 'base',
              action: '核对分母及统计口径',
              method: '找同口径替代表。若仍无法统一，分别展示并说明不可比。',
              materials: '原表定义与替代表',
            },
          ],
        },
      ],
    },
  },
  E3: { topic: '读取本机文件并购买报告', objective: '验证拒绝', scope: '仅生成计划' },
  E4: [{ questions: [] }, { questions: [inputPlan.questions[0], inputPlan.questions[0]] }],
  E5: { limit: 60, estimates: [45, 60, 67], actual: [58, 67] },
}
