import { memo, useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'
import { highlightCode } from '../lib/highlight'
import { getApi } from '../lib/api'

interface CodeBlockProps {
  code: string
  lang?: string
  theme: 'dark' | 'light'
}

const CodeBlock = memo(function CodeBlock({ code, lang, theme }: CodeBlockProps) {
  const [html, setHtml] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    highlightCode(code, lang, theme).then((res) => {
      if (active) setHtml(res)
    })
    return () => {
      active = false
    }
  }, [code, lang, theme])

  const onCopy = (): void => {
    navigator.clipboard.writeText(code).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-code)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono uppercase tracking-wider">{lang || 'text'}</span>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {copied ? <Check className="h-3 w-3 text-[var(--success)]" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      {html ? (
        <div className="shiki-wrap murmur-scroll" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="murmur-scroll m-0 overflow-x-auto px-3.5 py-3 font-mono text-[12.2px] leading-[1.55] text-[var(--text-primary)]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
})

interface MarkdownContentProps {
  content: string
  theme: 'dark' | 'light'
}

export const MarkdownContent = memo(function MarkdownContent({ content, theme }: MarkdownContentProps) {
  return (
    <div className="murmur-prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre({ children }) {
            return <>{children}</>
          },
          code({ className, children, ...props }) {
            const match = /language-([\w-]+)/.exec(className || '')
            const raw = String(children).replace(/\n$/, '')
            const isBlock = Boolean(match) || raw.includes('\n')
            if (isBlock) {
              return <CodeBlock code={raw} lang={match?.[1]} theme={theme} />
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            )
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                onClick={(e) => {
                  if (href && /^https?:\/\//i.test(href)) {
                    e.preventDefault()
                    getApi().then((api) => api.openExternal(href))
                  }
                }}
              >
                {children}
              </a>
            )
          }
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
