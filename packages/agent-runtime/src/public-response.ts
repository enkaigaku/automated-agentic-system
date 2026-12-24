export async function boundedText(response: Response) {
  if (!response.ok || !response.body) throw Error()
  const reader = response.body.getReader()
  let value = '',
    total = 0
  const decoder = new TextDecoder('utf-8', { fatal: true })
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.length
      if (total > 524288) throw Error()
      value += decoder.decode(next.value, { stream: true })
    }
    return value + decoder.decode()
  } finally {
    await reader.cancel()
  }
}
