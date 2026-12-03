import { isValidElement, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"

import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"

interface ChatMarkdownProps {
  content: string
}

function validateSafeHttpUrl(href: string | undefined): string | null {
  if (!href) return null
  const trimmed = href.trim()
  if (!trimmed || trimmed.startsWith("//")) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) return null
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

function normalizeCodeLanguage(className: string | undefined): string {
  if (!className) return "text"
  const match = /language-([a-zA-Z0-9_+-]+)/.exec(className)
  return match?.[1]?.toLowerCase() ?? "text"
}

function HighlightedCodeBlock({
  code,
  language,
}: {
  code: string
  language: string
}) {
  const lines = useHighlightedCode(code, language)
  const displayLang = language || "text"

  return (
    <CodeBlock size="sm" className="my-3 bg-card">
      <CodeBlockHeader className="border-b border-border/60 pb-2">
        <CodeBlockTitle className="font-mono text-xs text-muted-foreground">
          {displayLang}
        </CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton
            value={code}
            aria-label={`Copy ${displayLang} snippet`}
          />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent className="text-xs">
        {lines.map((line, idx) => (
          <CodeBlockLine key={idx}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

function extractTextFromChildren(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromChildren).join("")
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextFromChildren(node.props.children)
  }
  return ""
}

const markdownComponents: Components = {
  // Offset headings so model output never collides with page h1/h2 or turn h3.
  h1: ({ children }) => (
    <h4 className="mt-4 mb-2 text-base font-semibold text-foreground first:mt-0">
      {children}
    </h4>
  ),
  h2: ({ children }) => (
    <h5 className="mt-3 mb-1.5 text-sm font-semibold text-foreground first:mt-0">
      {children}
    </h5>
  ),
  h3: ({ children }) => (
    <h6 className="mt-3 mb-1 text-sm font-medium text-foreground first:mt-0">
      {children}
    </h6>
  ),
  h4: ({ children }) => (
    <h6 className="mt-2.5 mb-1 text-sm font-medium text-foreground first:mt-0">
      {children}
    </h6>
  ),
  h5: ({ children }) => (
    <h6 className="mt-2 mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:mt-0">
      {children}
    </h6>
  ),
  h6: ({ children }) => (
    <h6 className="mt-2 mb-1 text-xs font-medium text-muted-foreground first:mt-0">
      {children}
    </h6>
  ),
  p: ({ children }) => (
    <p className="mb-2.5 leading-relaxed last:mb-0">{children}</p>
  ),
  ul: ({ children }) => (
    <ul className="mb-2.5 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2.5 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2.5 border-l-2 border-border pl-3 text-muted-foreground italic">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-border" />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto rounded-lg border border-border">
      <table className="w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-border bg-muted/50 text-foreground">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th scope="col" className="px-3 py-2 font-semibold">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-t border-border/60 px-3 py-2 align-top">
      {children}
    </td>
  ),
  pre: ({ children }) => {
    if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
      const language = normalizeCodeLanguage(children.props.className)
      const code = extractTextFromChildren(children.props.children)
      return <HighlightedCodeBlock code={code} language={language} />
    }
    return (
      <pre className="my-2 overflow-x-auto rounded-lg border border-border bg-card p-3 font-mono text-xs">
        {children}
      </pre>
    )
  },
  code: ({ className, children }) => (
    <code
      className={
        className
          ? className
          : "rounded bg-muted px-1.5 py-0.5 font-mono text-[0.85em] text-foreground"
      }
    >
      {children}
    </code>
  ),
  a: ({ href, children }) => {
    const safeUrl = validateSafeHttpUrl(href)
    if (!safeUrl) {
      return (
        <span className="text-muted-foreground underline decoration-dotted">
          {children}
        </span>
      )
    }
    return (
      <a
        href={safeUrl}
        title={safeUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-accent-foreground underline underline-offset-4 hover:opacity-80 focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-ring"
        onClick={(e) => {
          e.preventDefault()
          const win = window.open(safeUrl, "_blank", "noopener,noreferrer")
          if (win) win.opener = null
        }}
      >
        {children}
        <span className="sr-only"> (opens in new tab)</span>
      </a>
    )
  },
  // Text-only Phase 6: block remote Markdown image beacons from fetching URLs.
  img: ({ alt }) => (
    <span className="inline-block rounded border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs text-muted-foreground">
      [Image: {alt || "omitted"}]
    </span>
  ),
}

export function ChatMarkdown({ content }: ChatMarkdownProps) {
  return (
    <div className="max-w-[65ch] text-sm text-foreground">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={markdownComponents}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
