export function parseBudget(input: string) {
  const text = input.trim().replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 65296))
  if (!text) return null
  const integer = /^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/
  const range = '金额应在 1 至 999,999,999 日元之间'
  if (text.startsWith('-') && integer.test(text.slice(1))) return range
  if (!integer.test(text)) return '请输入整数，逗号需按每三位分组'
  const digits = text.replaceAll(',', '').replace(/^0+/, '')
  return digits.length === 0 || digits.length > 9 ? range : Number(digits)
}
