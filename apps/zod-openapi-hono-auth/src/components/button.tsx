import { createLink } from '@tanstack/react-router'
import type { ComponentProps } from 'react'
import { cva } from 'styled-system/css'

const button = cva({
  base: { cursor: 'pointer', _disabled: { opacity: 0.5, cursor: 'not-allowed' } },
  variants: {
    variant: {
      /** フォームの主な操作 */
      primary: {
        rounded: 'md',
        bg: 'orange.500',
        px: '4',
        py: '2',
        fontWeight: 'bold',
        color: 'white',
      },
      /** 主な操作の隣に置く操作 */
      outline: {
        rounded: 'md',
        borderWidth: '1px',
        borderColor: 'gray.300',
        px: '4',
        py: '2',
        textAlign: 'center',
      },
      /** 取り消せない操作 */
      danger: {
        rounded: 'md',
        bg: 'red.600',
        px: '4',
        py: '2',
        fontWeight: 'bold',
        color: 'white',
      },
      /** 重要度の低い操作。リンクとして表示する */
      link: {
        textAlign: 'center',
        fontSize: 'sm',
        color: 'orange.600',
        textDecoration: 'underline',
      },
    },
  },
  defaultVariants: { variant: 'primary' },
})

type ButtonVariant = 'primary' | 'outline' | 'danger' | 'link'

type ButtonProps = Omit<ComponentProps<'button'>, 'className'> & {
  /** ボタンの見た目。省略すると `primary` */
  readonly variant?: ButtonVariant
}

/** ボタン。`type="submit"` を渡さない限り、フォームを送信しない。 */
export function Button({ variant = 'primary', type = 'button', ...props }: ButtonProps) {
  return <button {...props} type={type} className={button({ variant })} />
}

type LinkButtonProps = Omit<ComponentProps<'a'>, 'className'> & {
  /** リンクの見た目。省略すると `outline` */
  readonly variant?: ButtonVariant
}

/** ボタンに見えるリンク（ページ内の操作ではなく、画面遷移）。 */
export function LinkButton({ variant = 'outline', children, ...props }: LinkButtonProps) {
  return (
    <a {...props} className={button({ variant })}>
      {children}
    </a>
  )
}

/** 画面の中の別のページへのリンク。見た目は LinkButton と同じで、行き先（`to`）はルートの型で決まる。 */
export const RouteLink = createLink(LinkButton)
