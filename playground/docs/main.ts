/// <reference types="vite/client" />
import type { Example, Section, Source } from './content'
import cursorsSource from '../cursors.ts?raw'
import externalSource from '../external.ts?raw'
import mainSource from '../main.ts?raw'
import sessionSource from '../session.ts?raw'
import { groups } from './content'
import { highlight, region } from './highlight'
import './style.css'

const SOURCES: Record<Source, { code: string, file: string, page: string }> = {
  main: { code: mainSource, file: 'playground/main.ts', page: './' },
  session: { code: sessionSource, file: 'playground/session.ts', page: './session.html' },
  external: { code: externalSource, file: 'playground/external.ts', page: './external.html' },
  cursors: { code: cursorsSource, file: 'playground/cursors.ts', page: './session.html' },
}

const sections = groups.flatMap(g => g.sections)
const sidebar = document.getElementById('sidebar')!
const content = document.getElementById('content')!
const toc = document.getElementById('toc')!

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** `code`, **bold**, [text](url) */
function inline(text: string) {
  return escape(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
}

function slug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function codeBlock(code: string, caption?: string, link?: string) {
  const head = caption
    ? `<div class="code-caption"><span>${escape(caption)}</span>${link ? `<a href="${link}">Open in playground →</a>` : ''}</div>`
    : ''
  return `<div class="code">${head}<button class="copy" title="Copy">Copy</button><pre><code>${highlight(code)}</code></pre></div>`
}

function example(ex: Example) {
  const note = ex.note ? `<p class="note">${inline(ex.note)}</p>` : ''
  if ('code' in ex)
    return note + codeBlock(ex.code)
  const src = SOURCES[ex.source]
  return note + codeBlock(region(src.code, ex.region), src.file, src.page)
}

function renderSidebar(current: string) {
  sidebar.innerHTML = groups.map(g => `
    <div class="group">
      <div class="group-title">${escape(g.title)}</div>
      ${g.sections.map(s => `<a href="#/${s.id}" class="${s.id === current ? 'active' : ''}">${escape(s.title)}</a>`).join('')}
    </div>`).join('')
}

function renderSection(section: Section) {
  const index = sections.indexOf(section)
  const prev = sections[index - 1]
  const next = sections[index + 1]

  content.innerHTML = `
    <h1>${escape(section.title)}</h1>
    ${(section.intro ?? []).map(p => `<p>${inline(p)}</p>`).join('')}
    ${section.entries.map(e => `
      <section class="entry" id="${slug(e.name)}">
        <h2><a href="#/${section.id}/${slug(e.name)}" class="anchor">#</a>${inline(e.name.includes('`') ? e.name : `\`${e.name}\``)}</h2>
        <p class="summary">${inline(e.summary)}</p>
        ${e.type ? `<div class="label">Type</div>${codeBlock(e.type)}` : ''}
        ${e.details?.length ? `<div class="label">Details</div>${e.details.map(d => `<p>${inline(d)}</p>`).join('')}` : ''}
        ${e.examples?.length ? `<div class="label">Example</div>${e.examples.map(example).join('')}` : ''}
      </section>`).join('')}
    <nav class="pager">
      ${prev ? `<a href="#/${prev.id}" class="prev"><small>Previous</small>${escape(prev.title)}</a>` : '<span></span>'}
      ${next ? `<a href="#/${next.id}" class="next"><small>Next</small>${escape(next.title)}</a>` : '<span></span>'}
    </nav>`

  toc.innerHTML = section.entries.length > 1
    ? `<div class="toc-title">On this page</div>${section.entries.map(e => `<a href="#/${section.id}/${slug(e.name)}">${escape(e.name)}</a>`).join('')}`
    : ''

  content.querySelectorAll<HTMLButtonElement>('.copy').forEach((button) => {
    button.addEventListener('click', async () => {
      const code = button.parentElement!.querySelector('pre')!.textContent ?? ''
      await navigator.clipboard?.writeText(code)
      button.textContent = 'Copied'
      setTimeout(() => (button.textContent = 'Copy'), 1200)
    })
  })
}

function route() {
  const [, id, entry] = location.hash.split('/')
  const section = sections.find(s => s.id === id) ?? sections[0]
  renderSidebar(section.id)
  renderSection(section)
  document.title = `${section.title} · Drauu Extended`
  if (entry)
    document.getElementById(entry)?.scrollIntoView()
  else
    window.scrollTo(0, 0)
}

window.addEventListener('hashchange', route)
route()
