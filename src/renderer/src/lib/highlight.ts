import { createHighlighterCore, type HighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import githubDarkDefault from '@shikijs/themes/github-dark-default'
import githubLightDefault from '@shikijs/themes/github-light-default'

import langTs from '@shikijs/langs/typescript'
import langTsx from '@shikijs/langs/tsx'
import langJs from '@shikijs/langs/javascript'
import langJsx from '@shikijs/langs/jsx'
import langJson from '@shikijs/langs/json'
import langBash from '@shikijs/langs/bash'
import langPython from '@shikijs/langs/python'
import langRust from '@shikijs/langs/rust'
import langGo from '@shikijs/langs/go'
import langCss from '@shikijs/langs/css'
import langHtml from '@shikijs/langs/html'
import langYaml from '@shikijs/langs/yaml'
import langSql from '@shikijs/langs/sql'
import langDiff from '@shikijs/langs/diff'
import langMd from '@shikijs/langs/markdown'

let highlighterPromise: Promise<HighlighterCore> | null = null

const LANG_ALIASES: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  powershell: 'bash',
  ps1: 'bash',
  py: 'python',
  rs: 'rust',
  yml: 'yaml',
  md: 'markdown',
  jsonc: 'json'
}

const SUPPORTED = new Set([
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'json',
  'bash',
  'python',
  'rust',
  'go',
  'css',
  'html',
  'yaml',
  'sql',
  'diff',
  'markdown'
])

function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [githubDarkDefault, githubLightDefault],
      langs: [
        langTs,
        langTsx,
        langJs,
        langJsx,
        langJson,
        langBash,
        langPython,
        langRust,
        langGo,
        langCss,
        langHtml,
        langYaml,
        langSql,
        langDiff,
        langMd
      ],
      engine: createJavaScriptRegexEngine()
    })
  }
  return highlighterPromise
}

export async function highlightCode(
  code: string,
  rawLang: string | undefined,
  theme: 'dark' | 'light'
): Promise<string | null> {
  const normalized = (rawLang || '').trim().toLowerCase()
  const lang = LANG_ALIASES[normalized] ?? normalized
  if (!lang || !SUPPORTED.has(lang)) return null

  try {
    const hl = await getHighlighter()
    return hl.codeToHtml(code, {
      lang,
      theme: theme === 'light' ? 'github-light-default' : 'github-dark-default'
    })
  } catch {
    return null
  }
}
