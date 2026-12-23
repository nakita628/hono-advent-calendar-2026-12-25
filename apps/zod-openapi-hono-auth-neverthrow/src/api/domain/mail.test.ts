import { describe, expect, test } from 'vite-plus/test'

import {
  makeEmailVerificationMail,
  makePasswordChangedMail,
  makePasswordResetMail,
  makeRegisteredNoticeMail,
} from './mail'

const TOKEN = '3e7b1d9f5a2c8e4b6d0f1a3c5e7b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a0c1e3b'

describe('makeEmailVerificationMail', () => {
  test('リンクは登録のページに向かい、トークンはフラグメントに入る', () => {
    const mail = makeEmailVerificationMail({
      origin: 'http://localhost:8787',
      token: TOKEN,
      maxAge: 60 * 60 * 24,
    })
    expect(mail.subject).toBe('登録を完了してください')
    expect(mail.text).toContain(`http://localhost:8787/signup#token=${TOKEN}`)
    expect(mail.html).toContain(`<a href="http://localhost:8787/signup#token=${TOKEN}">`)
  })

  test('トークンはクエリに入れない（サーバーのログに残る）', () => {
    const mail = makeEmailVerificationMail({
      origin: 'https://auth.example.com',
      token: TOKEN,
      maxAge: 60 * 60 * 24,
    })
    expect(mail.text).not.toContain('?')
    expect(mail.html).not.toContain('?')
  })

  test('リンクが使える時間を伝える', () => {
    const mail = makeEmailVerificationMail({
      origin: 'http://localhost:8787',
      token: TOKEN,
      maxAge: 60 * 60 * 24,
    })
    expect(mail.text).toContain('リンクの有効期限は 24 時間です。')
    expect(mail.html).toContain('リンクの有効期限は 24 時間です。')
  })

  test('トークンでリンクの属性を終わらせたり、タグを始めたりはできない', () => {
    const mail = makeEmailVerificationMail({
      origin: 'http://localhost:8787',
      token: '"><script>alert(1)</script>',
      maxAge: 60 * 60 * 24,
    })
    expect(mail.html).not.toContain('<script>')
    expect(mail.html).toContain(
      '<a href="http://localhost:8787/signup#token=%22%3E%3Cscript%3Ealert(1)%3C/script%3E">',
    )
  })
})

describe('makeRegisteredNoticeMail', () => {
  test('ログインのページとパスワードの再設定を案内し、トークンは入れない', () => {
    const mail = makeRegisteredNoticeMail({ origin: 'http://localhost:8787' })
    expect(mail.subject).toBe('すでにアカウントがあります')
    expect(mail.text).toContain('こちらからログインしてください。\nhttp://localhost:8787/\n')
    expect(mail.text).toContain('http://localhost:8787/forgot-password')
    expect(mail.html).toContain('<a href="http://localhost:8787/">')
    expect(mail.html).toContain('<a href="http://localhost:8787/forgot-password">')
    expect(mail.text).not.toContain('token')
    expect(mail.html).not.toContain('token')
  })
})

describe('makePasswordResetMail', () => {
  test('リンクは再設定のページに向かい、トークンはフラグメントに入る', () => {
    const mail = makePasswordResetMail({
      origin: 'http://localhost:8787',
      token: TOKEN,
      maxAge: 60 * 30,
    })
    expect(mail.subject).toBe('パスワードの再設定')
    expect(mail.text).toContain(`http://localhost:8787/reset-password#token=${TOKEN}`)
    expect(mail.html).toContain(`<a href="http://localhost:8787/reset-password#token=${TOKEN}">`)
    expect(mail.text).not.toContain('?')
  })

  test('リンクが使えるのは 1 回だけであることと、使える時間を伝える', () => {
    const mail = makePasswordResetMail({
      origin: 'http://localhost:8787',
      token: TOKEN,
      maxAge: 60 * 30,
    })
    expect(mail.text).toContain('リンクが使えるのは 1 回だけで、有効期限は 30 分です。')
    expect(mail.html).toContain('リンクが使えるのは 1 回だけで、有効期限は 30 分です。')
  })

  test('トークンでリンクの属性を終わらせたり、タグを始めたりはできない', () => {
    const mail = makePasswordResetMail({
      origin: 'http://localhost:8787',
      token: '"><img src=x onerror=alert(1)>',
      maxAge: 60 * 30,
    })
    expect(mail.html).not.toContain('<img')
    expect(mail.html).not.toContain('"><')
  })
})

describe('makePasswordChangedMail', () => {
  test('何が起きたかを伝え、パスワードの再設定を案内する', () => {
    const mail = makePasswordChangedMail({ origin: 'https://auth.example.com' })
    expect(mail.subject).toBe('パスワードが変更されました')
    expect(mail.text).toContain('すべての端末からログアウトしました')
    expect(mail.text).toContain('https://auth.example.com/forgot-password')
    expect(mail.html).toContain('<a href="https://auth.example.com/forgot-password">')
  })
})
