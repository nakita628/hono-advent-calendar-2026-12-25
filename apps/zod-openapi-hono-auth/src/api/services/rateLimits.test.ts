import { describe, expect, test } from 'vite-plus/test'

import { countLoginAttempt, countMail } from './rateLimits'

const TARO = 'taro@example.com'

/** 同じアドレスで続けて呼んだときの答え。 */
async function repeat(times: number, count: () => Promise<boolean>) {
  const answers: boolean[] = []
  while (answers.length < times) answers.push(await count())
  return answers
}

describe('countLoginAttempt', () => {
  test('同じアドレスは 10 回まで受け付け、11 回目から断る', async () => {
    const answers = await repeat(12, () => countLoginAttempt({ email: TARO }))
    expect(answers).toStrictEqual([...Array.from({ length: 10 }, () => true), false, false])
  })

  test('アドレスごとに数える', async () => {
    await repeat(11, () => countLoginAttempt({ email: TARO }))
    await expect(countLoginAttempt({ email: 'hanako@example.com' })).resolves.toBe(true)
  })
})

describe('countMail', () => {
  test('同じ宛先は 5 通まで受け付け、6 通目から断る', async () => {
    const answers = await repeat(7, () => countMail({ email: TARO }))
    expect(answers).toStrictEqual([...Array.from({ length: 5 }, () => true), false, false])
  })

  test('ログインの試行とは別に数える', async () => {
    await repeat(6, () => countMail({ email: TARO }))
    await expect(countLoginAttempt({ email: TARO })).resolves.toBe(true)
    await expect(countMail({ email: 'hanako@example.com' })).resolves.toBe(true)
  })
})
