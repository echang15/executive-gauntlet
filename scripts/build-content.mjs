#!/usr/bin/env node
/**
 * Compiles all Markdown source documents in docs/, express-45min/docs/, and
 * extended-3hr/docs/ into a single static JS bundle at data/content.js for the
 * GitHub Pages web experience.
 *
 * Run with: node scripts/build-content.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function slugify(str) {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

function renderInline(raw) {
  // Preserve inline code spans first
  const codeSpans = [];
  let text = escapeHtml(raw).replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  // Links [label](url)
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');

  // Bold + italic ***text***
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  // Bold **text**
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic *text*
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  // Restore code spans
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)]);
  return text;
}

function parseMarkdownBlocks(md, docKey) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const htmlParts = [];
  let i = 0;
  let checkIdx = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (/^\s*$/.test(line)) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*---+\s*$/.test(line)) {
      htmlParts.push('<hr class="doc-rule">');
      i++;
      continue;
    }

    // Fenced code block
    if (/^```/.test(line)) {
      i++;
      const codeLines = [];
      while (i < lines.length && !/^```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      htmlParts.push(`<pre class="doc-diagram"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = headingMatch[2].trim();
      const id = `${docKey}-${slugify(content)}`;
      htmlParts.push(`<h${level} id="${id}">${renderInline(content)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      // Split blockquote into paragraphs on blank lines
      const paras = [];
      let cur = [];
      for (const ql of quoteLines) {
        if (/^\s*$/.test(ql)) {
          if (cur.length) {
            paras.push(cur.join(' '));
            cur = [];
          }
        } else {
          cur.push(ql.trim());
        }
      }
      if (cur.length) paras.push(cur.join(' '));

      const joinedText = quoteLines.join('\n');
      let quoteClass = 'doc-quote';
      if (/URGENT:|MID-POINT INJECT|From:\s*Hal Brandt/i.test(joinedText)) {
        quoteClass = 'doc-quote doc-quote--urgent';
      } else if (/^["“*]|^\*["“]|^(Okay,|For the next|It is |Stop\.|Update from|Priya just|Lineup is|Break\.|Nobody could|In a real crisis|The Owner will push)/i.test(joinedText.trim())) {
        quoteClass = 'doc-quote doc-quote--script';
      } else if (/Raised Close|Every bird, every cut|THE LOVEBIRD TASTING/i.test(joinedText)) {
        quoteClass = 'doc-quote doc-quote--brand';
      } else if (/Do not reveal|Disclaimer|Read `|Read first:/i.test(joinedText)) {
        quoteClass = 'doc-quote doc-quote--note';
      }

      const inner = paras
        .map((p) => {
          // Handle numbered items inside urgent inject quotes cleanly
          return `<p>${renderInline(p)}</p>`;
        })
        .join('');
      htmlParts.push(`<blockquote class="${quoteClass}">${inner}</blockquote>`);
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*[-:]+[-|\s:]*$/.test(lines[i + 1])) {
      const parseRow = (rowLine) => {
        let trimmed = rowLine.trim();
        if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
        if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
        return trimmed.split('|').map((cell) => cell.trim());
      };

      const headers = parseRow(line);
      i += 2; // skip header and separator
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) {
        rows.push(parseRow(lines[i]));
        i++;
      }

      const hasVisibleHeader = headers.some((h) => h.length > 0);
      const thead = hasVisibleHeader
        ? `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>`
        : '';
      const tbody = `<tbody>${rows
        .map(
          (r) =>
            `<tr>${r
              .map((cell, idx) => {
                const isNum = /^\$?[\d,~.+%-]+(\s*(min|lb|hr|hours))?$/.test(cell.replace(/\*\*/g, '').trim());
                return `<td${isNum && idx > 0 ? ' class="num"' : ''}>${renderInline(cell)}</td>`;
              })
              .join('')}</tr>`
        )
        .join('')}</tbody>`;

      htmlParts.push(`<div class="table-wrap"><table class="doc-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Checklist (- [ ] item)
    if (/^\s*-\s+\[[ xX]\]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*-\s+\[[ xX]\]\s+/.test(lines[i])) {
        const m = lines[i].match(/^\s*-\s+\[([ xX])\]\s+(.*)$/);
        const id = `${docKey}-chk-${++checkIdx}`;
        items.push(
          `<li class="check-li"><label class="check-item"><input type="checkbox" data-check-id="${id}"${
            m[1].toLowerCase() === 'x' ? ' checked' : ''
          }><span class="check-box" aria-hidden="true"></span><span class="check-text">${renderInline(
            m[2].trim()
          )}</span></label></li>`
        );
        i++;
      }
      htmlParts.push(`<ul class="doc-checklist">${items.join('')}</ul>`);
      continue;
    }

    // Unordered list (supports 1 level of nested sub-items)
    if (/^\s*-\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*-\s+/.test(lines[i])) {
        const indent = lines[i].match(/^(\s*)/)[1].length;
        const content = lines[i].replace(/^\s*-\s+/, '').trim();
        if (indent >= 2 && items.length > 0) {
          items[items.length - 1].children.push(content);
        } else {
          items.push({ text: content, children: [] });
        }
        i++;
      }
      const listHtml = items
        .map((item) => {
          const sub = item.children.length
            ? `<ul>${item.children.map((c) => `<li>${renderInline(c)}</li>`).join('')}</ul>`
            : '';
          return `<li>${renderInline(item.text)}${sub}</li>`;
        })
        .join('');
      htmlParts.push(`<ul class="doc-list">${listHtml}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*\d+\.\s+/, '').trim();
        items.push(`<li>${renderInline(content)}</li>`);
        i++;
      }
      htmlParts.push(`<ol class="doc-list doc-list--ordered">${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines = [];
    while (
      i < lines.length &&
      !/^\s*$/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*---+\s*$/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^\s*-\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?\s*[-:]+[-|\s:]*$/.test(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }

    // If lines are bold metadata lines like **To:** ... keep line breaks between them
    const isMetaStack = paraLines.length > 1 && paraLines.every((l) => /^\*\*[^*]+:\*\*/.test(l));
    if (isMetaStack) {
      htmlParts.push(
        `<div class="meta-stack">${paraLines
          .map((l) => `<div class="meta-line">${renderInline(l)}</div>`)
          .join('')}</div>`
      );
    } else {
      htmlParts.push(`<p>${renderInline(paraLines.join(' '))}</p>`);
    }
  }

  return htmlParts.join('\n');
}

/**
 * Splits a markdown file into preamble + ## sections so the web reader can build
 * clean navigation, spoiler shields, and printable subsections.
 */
function parseDocument(relPath, docKey) {
  const fullPath = path.join(ROOT, relPath);
  const raw = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');

  let title = '';
  let subtitle = '';
  const preambleLines = [];
  const sections = [];
  let currentSection = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!title && /^#\s+/.test(line)) {
      title = line.replace(/^#\s+/, '').trim();
      continue;
    }
    if (!currentSection && !subtitle && preambleLines.length === 0 && /^###\s+/.test(line)) {
      subtitle = line.replace(/^###\s+/, '').trim();
      continue;
    }
    if (/^##\s+/.test(line)) {
      if (currentSection) sections.push(currentSection);
      const secTitle = line.replace(/^##\s+/, '').trim();
      currentSection = {
        id: `${docKey}-${slugify(secTitle)}`,
        title: secTitle,
        isSpoiler: /what is really going on|what is really true/i.test(secTitle),
        lines: [],
      };
      continue;
    }
    if (currentSection) {
      currentSection.lines.push(line);
    } else {
      preambleLines.push(line);
    }
  }
  if (currentSection) sections.push(currentSection);

  return {
    key: docKey,
    path: relPath,
    title,
    subtitle,
    preambleHtml: parseMarkdownBlocks(preambleLines.join('\n'), `${docKey}-pre`),
    sections: sections.map((sec) => ({
      id: sec.id,
      title: sec.title,
      isSpoiler: sec.isSpoiler,
      html: parseMarkdownBlocks(sec.lines.join('\n'), sec.id),
    })),
  };
}

/**
 * Parses the structured 24 timed events from Extended Facilitator Guide Section 8
 * so the Facilitator view can provide live filtering & check-off tracking.
 */
function parseExtendedEvents() {
  const raw = fs
    .readFileSync(path.join(ROOT, 'extended-3hr/docs/02-facilitator-guide-extended.md'), 'utf8')
    .replace(/\r\n/g, '\n');
  const start = raw.indexOf('## 8. Run Sheet: Every Event, in Order');
  const end = raw.indexOf('## 9. The Team Ledger');
  const slice = raw.slice(start, end);

  const chunks = slice.split(/^####\s+/m).slice(1);
  return chunks.map((chunk) => {
    const lines = chunk.trim().split('\n');
    const header = lines[0].trim();
    // Example: E02 · Session 0:14 · Story 2:04 PM · CARD
    const parts = header.split('·').map((p) => p.trim());
    const code = parts[0] || '';
    const sessionTime = (parts[1] || '').replace(/^Session\s*/i, '');
    const storyTime = (parts[2] || '').replace(/^Story\s*/i, '');
    const kind = parts[3] || 'EVENT';

    const titleLine = (lines[1] || '').trim();
    const titleMatch = titleLine.match(/^\*\*(.+?)\*\*\s*·\s*\*Audience:\s*(.+?)\*$/);
    const title = titleMatch ? titleMatch[1] : titleLine.replace(/\*/g, '');
    const audience = titleMatch ? titleMatch[2] : 'Both teams';

    const bodyLines = [];
    let note = '';
    for (let i = 2; i < lines.length; i++) {
      const l = lines[i].trim();
      if (/^\*Facilitator note:\*/i.test(l)) {
        note = l.replace(/^\*Facilitator note:\*\s*/i, '');
      } else if (l !== '---') {
        bodyLines.push(lines[i]);
      }
    }

    // Compute session minutes for timer alignment
    const timeMatch = sessionTime.match(/^(\d+):(\d{2})$/);
    const sessionMinutes = timeMatch ? Number(timeMatch[1]) * 60 + Number(timeMatch[2]) : null;

    let category = 'card';
    if (/TRAP/i.test(kind)) category = 'trap';
    else if (/OWNER|STATUS BRIEF|CURVEBALL/i.test(kind)) category = 'owner';
    else if (/DESK|CHEF|TESS/i.test(kind)) category = 'desk';
    else if (/INJECT|DEADLINE|BREAK|TIME SKIP|ANNOUNCE/i.test(kind)) category = 'milestone';

    return {
      code,
      sessionTime,
      sessionMinutes,
      storyTime,
      kind,
      category,
      title,
      audience,
      bodyHtml: parseMarkdownBlocks(bodyLines.join('\n'), `evt-${slugify(code)}`),
      noteHtml: note ? renderInline(note) : '',
    };
  });
}

/**
 * Parses Desk A and Desk B Persona Cards from 04-resource-desk-playbook.md
 * so Resource Desk Staff get filterable, scannable cards with layered disclosure.
 */
function parseDeskPersonas() {
  const raw = fs
    .readFileSync(path.join(ROOT, 'extended-3hr/docs/04-resource-desk-playbook.md'), 'utf8')
    .replace(/\r\n/g, '\n');

  function extractDesk(sectionHeader, nextHeader, deskId, deskLabel) {
    const start = raw.indexOf(sectionHeader);
    const end = raw.indexOf(nextHeader);
    const slice = raw.slice(start + sectionHeader.length, end);
    const blocks = slice.split(/^###\s+/m).slice(1);
    return blocks.map((block) => {
      const lines = block.trim().split('\n');
      const heading = lines[0].trim();
      const [name, ...roleParts] = heading.split(',');
      const role = roleParts.join(',').trim();
      const rest = lines.slice(1).join('\n').replace(/\n---\s*$/, '');
      return {
        id: `persona-${slugify(name)}`,
        desk: deskId,
        deskLabel,
        name: name.trim(),
        role,
        bodyHtml: parseMarkdownBlocks(rest, `persona-${slugify(name)}`),
      };
    });
  }

  return [
    ...extractDesk('## 3. Persona Cards: Desk A (Inside Line)', '## 4. Persona Cards: Desk B (Outside Line)', 'desk-a', 'Desk A · Inside Line'),
    ...extractDesk('## 4. Persona Cards: Desk B (Outside Line)', '## 5. Proactive Calls (inbound to teams)', 'desk-b', 'Desk B · Outside Line'),
  ];
}

const DOC_SOURCES = {
  scenarioBible: 'docs/00-scenario-bible.md',
  standardParticipant: 'docs/01-participant-briefing.md',
  standardFacilitator: 'docs/02-facilitator-guide.md',
  standardOwner: 'docs/03-role-player-briefing.md',
  expressParticipant: 'express-45min/docs/01-express-briefing.md',
  expressFacilitator: 'express-45min/docs/02-facilitator-guide-express.md',
  expressOwner: 'express-45min/docs/03-role-player-express.md',
  extendedAddendum: 'extended-3hr/docs/00-extended-scenario-addendum.md',
  extendedParticipant: 'extended-3hr/docs/01-participant-briefing-extended.md',
  extendedFacilitator: 'extended-3hr/docs/02-facilitator-guide-extended.md',
  extendedOwner: 'extended-3hr/docs/03-role-player-briefing-extended.md',
  extendedDesk: 'extended-3hr/docs/04-resource-desk-playbook.md',
};

const compiledDocs = {};
for (const [key, relPath] of Object.entries(DOC_SOURCES)) {
  compiledDocs[key] = parseDocument(relPath, key);
}

const DATA = {
  meta: {
    title: 'The Friday Counterfeit',
    brand: 'Bleu Hen Hospitality Group',
    tagline: 'Raised Close. Served Honest.',
    premise:
      'It is 2:00 PM on the Friday of Valentine’s weekend. A local investigative food reporter just posted a teaser alleging your exclusive “local, sustainable” supplier is a fraud. Her story publishes at 5:00 PM. $40,000 of inventory sits in the walk-ins and $200,000 of weekend revenue is booked.',
    disclaimer:
      'All people, businesses, and events in this simulation are fictional. “Bleu Hen Hospitality Group” is a pun on Blue Hens and bleu cheese and has no affiliation with any university.',
  },
  editions: {
    express: {
      id: 'express',
      name: 'Express',
      duration: '45 min',
      durationMinutes: 45,
      subtitle: 'High-pressure sprint · No teaching built in',
      summary:
        'One compressed, high-stakes cycle for classes already trained in BLUF, triage, and pitch structure. Pressure over polish.',
      teaching: 'Assumes BLUF, triage & pitch structure were taught beforehand',
      teams: '2 teams of 10 (supports 8–30)',
      prepTime: '15 min War Room',
      pitchFormat: '2 min pitch + 6:30 Owner Q&A',
      deliverablesCount: '3 deliverables',
      information: 'Express briefing + 2 exhibits (A, C)',
      interruptions: '1 feed beat (08:00) + 1 mid-point inject (12:00)',
      ending: "Owner's Call + 6-min debrief",
      staffNeeded: 'Facilitator + Owner (+ optional Counsel)',
      roles: ['participant', 'owner', 'facilitator'],
      learningObjectives: [
        {
          title: 'Lead with the answer (BLUF) under severe time compression',
          detail: 'Deliver a clear recommendation, honest dollar cost, and explicit ask in the opening seconds of a 2-minute pitch.',
        },
        {
          title: 'Triage bad options without complete proof',
          detail: 'Compare imperfect paths by cost, reversibility, and brand recoverability inside a 15-minute War Room.',
        },
        {
          title: 'Absorb a mid-crisis shock without freezing',
          detail: 'Adapt deliverables immediately when outside counsel delivers the 12:00 supplier defamation & contract-penalty inject.',
        },
        {
          title: 'Align one decision across three distinct audiences',
          detail: 'Produce a coherent 3-sentence Owner memo, 3-point Chef directive, and 2-sentence human server script with zero contradictions.',
        },
        {
          title: 'Hold executive presence under rapid interruption',
          detail: 'Maintain eye contact, ditch scripts, and answer cold-calls consistently across the whole 10-person team.',
        },
      ],
      timings: [
        { clock: '00:00 – 04:00', startMin: 0, endMin: 4, phase: 'The Drop', duration: '4 min', action: 'Read-aloud (00:00–01:30), then 2.5-min silent read. Start War Room timer at 04:00 sharp.' },
        { clock: '04:00 – 19:00', startMin: 4, endMin: 19, phase: 'War Room', duration: '15 min', action: 'Teams draft 3 deliverables. Feed beat at 08:00. Mid-Point Inject envelopes at 12:00. Calls at 14:00, 17:00, 18:00.' },
        { clock: '19:00 – 20:00', startMin: 19, endMin: 20, phase: 'Lock & Draw', duration: '1 min', action: 'Pens down at 19:00. Collect worksheets. Coin flip for pitch order; Team 2 steps into holding area.' },
        { clock: '20:00 – 28:30', startMin: 20, endMin: 28.5, phase: 'Gauntlet: Team 1', duration: '8.5 min', action: '2:00 pitch (chime 1:30 & 2:00) + 6:30 Owner questioning (cold-call 2+ non-spokespeople). Hard stop 8:30.' },
        { clock: '28:30 – 29:30', startMin: 28.5, endMin: 29.5, phase: 'Swap', duration: '1 min', action: 'Team 2 returns; Team 1 becomes silent audience. Reset pitch timer.' },
        { clock: '29:30 – 38:00', startMin: 29.5, endMin: 38, phase: 'Gauntlet: Team 2', duration: '8.5 min', action: '2:00 pitch (chime 1:30 & 2:00) + 6:30 Owner questioning. Hard stop 8:30.' },
        { clock: '38:00 – 39:00', startMin: 38, endMin: 39, phase: "The Owner's Call", duration: '1 min', action: 'Owner delivers in-character bottom-line verdict and names one unanswered gap per team.' },
        { clock: '39:00 – 45:00', startMin: 39, endMin: 45, phase: 'Debrief', duration: '6 min', action: 'Break character at 39:00. Three crisp questions (incomplete data, 12:00 shock, team comparison) + 3-line close.' },
      ],
      cues: [
        { min: 0, label: '00:00 · The Drop read-aloud begins' },
        { min: 4, label: '04:00 · War Room opens (15:00 countdown)' },
        { min: 8, label: '08:00 · Read aloud: The Feed (6,000 shares, 31 cancellations)' },
        { min: 11.5, label: '11:30 · Stand in center holding both inject envelopes' },
        { min: 12, label: '12:00 · Deliver Mid-Point Inject envelopes (do not stop clock)' },
        { min: 14, label: '14:00 · Call: "Five minutes. Reconvene and check deliverables match."' },
        { min: 17, label: '17:00 · Call: "Two minutes. Spokespeople, stand up."' },
        { min: 18, label: '18:00 · Call: "One minute."' },
        { min: 19, label: '19:00 · Pens down, collect worksheets, draw pitch order' },
        { min: 20, label: '20:00 · Team 1 Gauntlet (2:00 pitch + 6:30 Q&A)' },
        { min: 28.5, label: '28:30 · Swap teams' },
        { min: 29.5, label: '29:30 · Team 2 Gauntlet (2:00 pitch + 6:30 Q&A)' },
        { min: 38, label: "38:00 · The Owner's Call (1 min)" },
        { min: 39, label: '39:00 · Break character & run 6-min Debrief' },
      ],
      timerPresets: [
        { label: 'War Room (15:00)', seconds: 900 },
        { label: 'Pitch (2:00)', seconds: 120 },
        { label: 'Owner Q&A (6:30)', seconds: 390 },
        { label: "Owner's Call (1:00)", seconds: 60 },
      ],
      assets: {
        printNotes: 'US Letter, portrait, 100% scale, no margins. Print 1 Express Briefing per person, 1 set of Exhibits A & C and 1 Express Worksheet per team, and 1 Inject Card sheet (two cards; cut, fold, seal in envelopes marked "OPEN AT 12:00").',
        participant: [
          { code: 'Briefing', title: 'Crisis Briefing (Express)', note: 'Print 1 per participant.', html: 'express-45min/handouts/00-express-briefing.html', pdf: 'express-45min/handouts/pdf/00-express-briefing.pdf' },
          { code: 'Exhibit A', title: 'The Teaser', note: 'Jo Alvarez social post & top replies (1:41 PM).', html: 'express-45min/handouts/A-the-teaser.html', pdf: 'express-45min/handouts/pdf/A-the-teaser.pdf' },
          { code: 'Exhibit C', title: 'Text Thread', note: 'Tuesday text exchange between Tess and Chef Rafi.', html: 'express-45min/handouts/C-text-thread.html', pdf: 'express-45min/handouts/pdf/C-text-thread.pdf' },
          { code: 'Worksheet', title: 'Team Worksheet (Express)', note: '1 per team. Collect at 19:00.', html: 'express-45min/handouts/F-express-worksheet.html', pdf: 'express-45min/handouts/pdf/F-express-worksheet.pdf' },
        ],
        facilitator: [
          { code: 'Inject Card', title: 'Mid-Point Inject Card (12:00)', note: '1 page = 2 cards. Print on red/yellow paper, cut, seal in envelopes.', html: 'express-45min/handouts/facilitator-inject-card.html', pdf: 'express-45min/handouts/pdf/facilitator-inject-card.pdf' },
          { code: 'Print Index', title: 'Complete Express Handouts Index', note: 'Master print directory for Express edition.', html: 'express-45min/handouts/index.html', pdf: 'express-45min/handouts/pdf/index.pdf' },
        ],
      },
    },
    standard: {
      id: 'standard',
      name: 'Standard',
      duration: '80 min',
      durationMinutes: 80,
      subtitle: 'Complete workshop · 15-min Executive Primer built in',
      summary:
        'The flagship 80-minute classroom simulation. Teaches BLUF, crisis triage, and pitch structure before dropping teams into the War Room.',
      teaching: 'Includes a 15-minute Executive Primer (BLUF, triage, pitch structure)',
      teams: '2 teams of 10 (supports 8–24+)',
      prepTime: '25 min War Room',
      pitchFormat: '3 min pitch + 8 min Owner Q&A',
      deliverablesCount: '3 deliverables',
      information: 'Full briefing + 5 exhibits (A–E)',
      interruptions: '3 ambient beats + 1 mid-point inject (35:00)',
      ending: "Owner's Call + 10-min debrief (+ optional reveal)",
      staffNeeded: 'Facilitator + Owner',
      roles: ['participant', 'owner', 'facilitator'],
      learningObjectives: [
        {
          title: 'Lead with the answer (BLUF) under time pressure',
          detail: 'Put the recommendation, core reason, and ask in sentence one—never bury the lead when speaking to an executive.',
        },
        {
          title: 'Choose the least-bad option when every option has a cost (triage)',
          detail: 'Rank imperfect options by recoverability, reversibility (one-way vs. two-way doors), and explicit assumptions.',
        },
        {
          title: 'Defend a decision to a skeptical executive without a script',
          detail: 'Maintain eye contact, answer interruptions directly, state dollar costs plainly, and hold consistency across cold-calls.',
        },
        {
          title: 'Communicate one decision to three different audiences',
          detail: 'Translate a single strategy into an Owner BLUF memo, an Executive Chef operational pivot, and a human front-of-house script.',
        },
        {
          title: 'Connect crisis leadership to enterprise risk & incident response',
          detail: 'Translate third-party vendor risk, dismissed early warnings, and async comms to real technology and business incidents.',
        },
      ],
      timings: [
        { clock: '00:00 – 15:00', startMin: 0, endMin: 15, phase: 'Executive Primer', duration: '15 min', action: 'Frame (0–2), BLUF + live contrast + drill (2–7), Triage 3 questions (7–11), Pitch Structure (11–14), Expectations (14–15).' },
        { clock: '15:00 – 20:00', startMin: 15, endMin: 20, phase: 'The Drop', duration: '5 min', action: 'Seat 2 teams of 10 (15:00). Music off, read-aloud (15:30). Silent read (16:00–19:00). Rules & sub-squads reminder (19:00).' },
        { clock: '20:00 – 45:00', startMin: 20, endMin: 45, phase: 'War Room', duration: '25 min', action: 'Beats at 28:00 (The Feed), 41:00 (Guest Writes In), 43:30 (Lineup). Mid-Point Inject envelopes at 35:00. Calls at 30, 40, 43, 44:30.' },
        { clock: '45:00 – 46:00', startMin: 45, endMin: 46, phase: 'Lock & Draw', duration: '1 min', action: 'Deliverables lock. Collect 1 copy per team. Coin flip for order; Team 2 moves to holding area.' },
        { clock: '46:00 – 57:00', startMin: 46, endMin: 57, phase: 'Gauntlet: Team 1', duration: '11 min', action: '3:00 pitch (chime 2:00 & 3:00) + ~8:00 Owner questioning (cold-call 2+ non-spokespeople). Hard stop 11:00.' },
        { clock: '57:00 – 58:00', startMin: 57, endMin: 58, phase: 'Swap', duration: '1 min', action: 'Team 2 returns; Team 1 becomes silent audience. Reset pitch timer.' },
        { clock: '58:00 – 69:00', startMin: 58, endMin: 69, phase: 'Gauntlet: Team 2', duration: '11 min', action: '3:00 pitch (chime 2:00 & 3:00) + ~8:00 Owner questioning. Hard stop 11:00.' },
        { clock: '69:00 – 70:00', startMin: 69, endMin: 70, phase: "The Owner's Call", duration: '1 min', action: 'Owner delivers in-character verdict: which plan/parts to act on, and one thing each team failed to answer.' },
        { clock: '70:00 – 80:00', startMin: 70, endMin: 80, phase: 'Debrief', duration: '10 min', action: 'Break character (70:00). 3–4 debrief questions (Q1–Q5). Optional hidden-truth reveal (75:00). Three-takeaway close (78:00).' },
      ],
      cues: [
        { min: 0, label: '00:00 · Primer: Frame the session' },
        { min: 2, label: '02:00 · Primer: BLUF (formula, live contrast, 60-sec drill)' },
        { min: 7, label: '07:00 · Primer: Triage (3 questions on board)' },
        { min: 11, label: '11:00 · Primer: Pitch Structure & delivery rules' },
        { min: 14, label: '14:00 · Primer: Set Owner expectations' },
        { min: 15, label: '15:00 · The Drop: Announce 2 teams of 10' },
        { min: 15.5, label: '15:30 · Stop music, read Drop aloud slowly' },
        { min: 20, label: '20:00 · War Room opens (25:00 countdown)' },
        { min: 28, label: '28:00 · Ambient Beat: The Feed (6,000 shares, 31 cancellations)' },
        { min: 30, label: '30:00 · Time call: 10 minutes elapsed' },
        { min: 34.5, label: '34:30 · Stand in center holding both sealed inject envelopes' },
        { min: 35, label: '35:00 · MID-POINT INJECT: Deliver envelopes (clock does not stop)' },
        { min: 40, label: '40:00 · Time call: 5 min left — reconvene & check consistency' },
        { min: 41, label: '41:00 · Ambient Beat: A Guest Writes In (engagement dinner)' },
        { min: 43, label: '43:00 · Time call: 2 minutes left' },
        { min: 43.5, label: '43:30 · Ambient Beat: Lineup in 45 Minutes' },
        { min: 44.5, label: '44:30 · Call: "Spokespeople, stand up. Hand me your deliverables."' },
        { min: 45, label: '45:00 · Lock & draw pitch order; Team 2 to holding area' },
        { min: 46, label: '46:00 · Team 1 Gauntlet (3:00 pitch + 8:00 Q&A)' },
        { min: 57, label: '57:00 · Swap teams' },
        { min: 58, label: '58:00 · Team 2 Gauntlet (3:00 pitch + 8:00 Q&A)' },
        { min: 69, label: "69:00 · The Owner's Call (1 min)" },
        { min: 70, label: '70:00 · Break character & begin Debrief' },
        { min: 75, label: '75:00 · Optional Reveal (the hidden truth)' },
        { min: 78, label: '78:00 · Close (3 takeaways, end on time)' },
      ],
      timerPresets: [
        { label: 'Primer (15:00)', seconds: 900 },
        { label: 'The Drop (5:00)', seconds: 300 },
        { label: 'War Room (25:00)', seconds: 1500 },
        { label: 'Pitch (3:00)', seconds: 180 },
        { label: 'Owner Q&A (8:00)', seconds: 480 },
      ],
      assets: {
        printNotes: 'US Letter, portrait, 100% scale, no margins. Print 1 Crisis Briefing per person (20 copies), 1 full set of Exhibits A–E and 1 Team Worksheet per table, plus 1 Mid-Point Inject sheet (2 cards, print on distinct colored paper, seal in envelopes marked "OPEN AT 35:00").',
        participant: [
          { code: 'Briefing', title: 'Crisis Briefing (Standard)', note: '3 pages. Print 1 per participant.', html: 'handouts/00-crisis-briefing.html', pdf: 'handouts/pdf/00-crisis-briefing.pdf' },
          { code: 'Exhibit A', title: 'The Teaser', note: 'Jo Alvarez social post & top replies (1:41 PM).', html: 'handouts/A-the-teaser.html', pdf: 'handouts/pdf/A-the-teaser.pdf' },
          { code: 'Exhibit B', title: 'Reservation Board', note: 'Weekend bookings (1,130 covers), cancellations & flagged VIP tables.', html: 'handouts/B-reservation-board.html', pdf: 'handouts/pdf/B-reservation-board.pdf' },
          { code: 'Exhibit C', title: 'Text Thread', note: 'Tuesday text exchange between sous chef Tess and Chef Rafi.', html: 'handouts/C-text-thread.html', pdf: 'handouts/pdf/C-text-thread.pdf' },
          { code: 'Exhibit D', title: "Valentine's Menu", note: 'The Lovebird Tasting ($185) front panel & "Meet Your Farmer."', html: 'handouts/D-valentines-menu.html', pdf: 'handouts/pdf/D-valentines-menu.pdf' },
          { code: 'Exhibit E', title: 'Reporter Email', note: 'Jo Alvarez request for on-the-record comment (4:00 PM deadline).', html: 'handouts/E-reporter-email.html', pdf: 'handouts/pdf/E-reporter-email.pdf' },
          { code: 'Worksheet', title: 'Team Worksheet', note: '1 per team. Deliverables lock at 45:00.', html: 'handouts/F-team-worksheet.html', pdf: 'handouts/pdf/F-team-worksheet.pdf' },
        ],
        facilitator: [
          { code: 'Inject Card', title: 'Mid-Point Inject Card (35:00)', note: 'Print-ready sheet with 2 sealed-envelope cards for Standard 80-min edition.', html: 'handouts/facilitator-inject-card.html', pdf: null },
          { code: 'Print Index', title: 'Complete Standard Handouts Index', note: 'Master print directory for Standard edition.', html: 'handouts/index.html', pdf: null },
        ],
      },
    },
    extended: {
      id: 'extended',
      name: 'Extended',
      duration: '3 hours',
      durationMinutes: 180,
      subtitle: 'Near real-time immersion · Resource Desk, 15 exhibits & The Article',
      summary:
        'Full 180-minute crisis immersion with a live Resource Desk, 15-exhibit dossier, contract fine print (§9.4), 21 timed events, integrity traps, and the 5:00 PM Article read aloud.',
      teaching: 'Assumes BLUF, triage & pitch structure were taught beforehand',
      teams: '2 teams of 10 (supports 3 or 4 teams)',
      prepTime: '~2 hrs across 3 phases + Status Brief',
      pitchFormat: '4 min pitch + 11 min Owner Q&A + curveballs',
      deliverablesCount: 'Status Brief + 4 deliverables (adds on-record statement)',
      information: '15-exhibit dossier (A–E, G–N), live Resource Desk, field check',
      interruptions: '21+ timed events, 2 Owner drop-ins, 25-min time skip, 4 integrity traps',
      ending: '"The Article" read verbatim + Aftermath cards + debrief',
      staffNeeded: 'Facilitator + Owner + 2 Desk Staff (+ optional Runner)',
      roles: ['participant', 'owner', 'desk', 'facilitator'],
      learningObjectives: [
        {
          title: 'Operate under sustained ambiguity, noise, and real-time interruption',
          detail: 'Synthesize a 15-exhibit dossier, manage scarce call tokens (12), survive a forced 25-minute time skip, and keep the team aligned.',
        },
        {
          title: 'Use primary evidence and contract fine print to unlock options',
          detail: 'Locate high-leverage facts—such as Master Supply Agreement §9.4 (72-hour verification hold) and the genuine Kestrel Ridge beef block—without falling for noise.',
        },
        {
          title: 'Resist ethical shortcuts and integrity traps under executive pressure',
          detail: 'Hold the line against quiet website scrubs (T1), backroom silence offers (T2), relabeling replacement fish (T3), and false on-record denials (T4)—including pushing back on the Owner’s bad ideas.',
        },
        {
          title: 'Own words put on the record in public',
          detail: 'Draft an accurate, defensible 4-sentence on-the-record statement by 4:00 PM knowing it will be printed verbatim in the 5:00 PM Article alongside Teague’s quotes.',
        },
        {
          title: 'Coordinate binding operational orders across internal and external stakeholders',
          detail: 'Issue consistent, binding directives to Kitchen, GM, Marketing, Counsel, and Suppliers while defending full cost math in the Gauntlet.',
        },
      ],
      timings: [
        { clock: '0:00 – 0:10', story: '1:50 PM', startMin: 0, endMin: 10, phase: 'Orientation', duration: '10 min', action: 'Frame (0–3), mechanics & call tokens (3–6), team captains (6–8), read-aloud (8–10). Clock starts 0:10.' },
        { clock: '0:10 – 0:40', story: '2:00 – 2:30 PM', startMin: 10, endMin: 40, phase: 'Phase 1: Intel Sweep', duration: '30 min', action: 'Owner entrance (0:10). Resource Desk opens. Events E02–E07 (incl. Trap T1 at 0:26, Chef at 0:35).' },
        { clock: '0:40 – 0:50', story: '2:30 – 2:40 PM', startMin: 40, endMin: 50, phase: 'Status Brief #1', duration: '10 min', action: 'Owner hears each team: 90-sec spoken BLUF + 2 min questions (4-min slot each). No feedback.' },
        { clock: '0:50 – 1:20', story: '2:40 – 3:10 PM', startMin: 50, endMin: 80, phase: 'Phase 2: Escalation', duration: '30 min', action: 'Events E08–E15: Jo’s 3 questions (0:50), cutoff passed (0:55), Owner Drop-in #1 (1:00), MAIN INJECT (1:15), TV at door (1:20).' },
        { clock: '1:20 – 1:30', story: '3:10 → 3:35 PM', startMin: 80, endMin: 90, phase: 'Break (Time Skip)', duration: '10 min', action: 'Teams step out; no working. Advance Story Clock from 3:10 to 3:35 PM (+25 story min lost).' },
        { clock: '1:30 – 1:55', story: '3:35 – 4:00 PM', startMin: 90, endMin: 115, phase: 'Phase 3: Lockdown', duration: '25 min', action: 'Hand out E16 ("While You Were Out"). Owner Drop-in #2 / Trap T2 (1:35). Last local options (1:40). Final warning (1:45). Chef (1:50). Statement due (1:55).' },
        { clock: '1:55 – 2:00', story: '4:00 – 4:05 PM', startMin: 115, endMin: 120, phase: 'Lock & Draw', duration: '5 min', action: 'Collect Deliverable 4 at 1:55 (4:00 PM); lock all 4 deliverables at 2:00 (4:05 PM). Draw pitch order.' },
        { clock: '2:00 – 2:36', story: '4:05 – 4:41 PM', startMin: 120, endMin: 156, phase: 'The Gauntlet', duration: '36 min', action: 'Team 1 (2:00–2:15, Curveball C1 at 2:11), swap (2:15–2:16), Team 2 (2:16–2:31, Curveball C2 at 2:27), Owner’s Call (2:31–2:35).' },
        { clock: '2:36 – 2:46', story: '5:00 PM', startMin: 156, endMin: 166, phase: 'The Article & Aftermath', duration: '10 min', action: 'Read 5:00 PM Article aloud with each team’s verbatim statement & triggered traps. Read matching Aftermath Cards.' },
        { clock: '2:46 – 3:00', story: 'After', startMin: 166, endMin: 180, phase: 'Debrief', duration: '14 min', action: 'Break character (2:46). Optional reveal (2:47). 4 debrief questions (2:49–2:57). After-action review: sustain & improve (2:57–3:00).' },
      ],
      cues: [
        { min: 10, label: '0:10 (2:00 PM) · E01 Clock starts + Owner 60-sec entrance' },
        { min: 14, label: '0:14 (2:04 PM) · E02 Card: Reservation Board Update (19 cancels)' },
        { min: 18, label: '0:18 (2:08 PM) · E03 Desk A: Lena asks about Channel 6 statement' },
        { min: 22, label: '0:22 (2:12 PM) · E04 Card: Distributor 2:45 PM cutoff' },
        { min: 26, label: '0:26 (2:16 PM) · E05 TRAP T1: Lena offers quiet "seasonal" edit' },
        { min: 30, label: '0:30 (2:20 PM) · E06 Card: The Feed (6,000 shares, 31 cancels)' },
        { min: 35, label: '0:35 (2:25 PM) · E07 Chef Rafi in person: "Keep rolling or stop?" + 5-min Status Brief call' },
        { min: 40, label: '0:40 (2:30 PM) · SB1 Status Brief #1 to Owner (90s + 2m Q&A per team)' },
        { min: 50, label: '0:50 (2:40 PM) · E08 Card: Jo’s Three Questions (Deliverable 4 brief)' },
        { min: 55, label: '0:55 (2:45 PM) · E09 Card: Cutoff passed (+45% until 3:00)' },
        { min: 60, label: '1:00 (2:50 PM) · E10 Owner Drop-in #1: "I changed my mind"' },
        { min: 65, label: '1:05 (2:55 PM) · E11 Desk A: Priya — 11 servers ready to walk' },
        { min: 70, label: '1:10 (3:00 PM) · E12 Card: Second Source (9,800 shares, 58 cancels, truck closes)' },
        { min: 75, label: '1:15 (3:05 PM) · E13 MAIN INJECT: Teague’s defamation & §12/§14 letter' },
        { min: 78, label: '1:18 (3:08 PM) · E14 Desk A: Tess offers field check (if not yet run)' },
        { min: 80, label: '1:20 (3:10 PM) · E15 Card: TV at door → Announce 10-min BREAK (story clock skips to 3:35)' },
        { min: 90, label: '1:30 (3:35 PM) · E16 Time Skip Card: "While You Were Out" (96 cancels)' },
        { min: 95, label: '1:35 (3:40 PM) · E17 Owner Drop-in #2 / TRAP T2: Teague’s silence offer' },
        { min: 100, label: '1:40 (3:45 PM) · E18 Card: Last Local Options (Capt. Dunn & Marta, 5-min window)' },
        { min: 105, label: '1:45 (3:50 PM) · E19 Card: Jo’s Final Warning + Hal warns on Q1 (Trap T4)' },
        { min: 110, label: '1:50 (3:55 PM) · E20 Chef Rafi in person: "On or off? Three lines in writing."' },
        { min: 115, label: '1:55 (4:00 PM) · E21 Statement Due (collect Deliverable 4)' },
        { min: 120, label: '2:00 (4:05 PM) · Lock all 4 deliverables & start Team 1 Gauntlet' },
        { min: 131, label: '2:11 · Curveball C1 slipped to Owner (TV crew at door)' },
        { min: 136, label: '2:16 · Team 2 Gauntlet begins' },
        { min: 147, label: '2:27 · Curveball C2 slipped to Owner (Rita Voss / bank covenant)' },
        { min: 151, label: '2:31 · The Owner’s Call (4 min)' },
        { min: 156, label: '2:36 (5:00 PM) · Read The Article aloud & deliver Aftermath Cards' },
        { min: 166, label: '2:46 · Break character & run Debrief' },
      ],
      timerPresets: [
        { label: 'Resource Call (3:00)', seconds: 180 },
        { label: 'Status Brief (1:30)', seconds: 90 },
        { label: 'Break / Skip (10:00)', seconds: 600 },
        { label: 'Gauntlet Pitch (4:00)', seconds: 240 },
        { label: 'Gauntlet Q&A (11:00)', seconds: 660 },
      ],
      assets: {
        printNotes: 'US Letter, portrait, 100% scale, no margins. Per team: 10 Extended Briefings, 1 full Dossier (Exhibits A–E, G–N), 1 Extended Worksheet, Call Log + Call Slips. Facilitator: Event Cards (cut & sort), Main Inject (2 sealed envelopes), Article reading copy, Aftermath Cards, Ledger & Scorecard.',
        participant: [
          { code: 'Briefing', title: 'Crisis Briefing (Extended)', note: '1 per participant. Includes call rules, roles & dossier guide.', html: 'extended-3hr/handouts/00-crisis-briefing-extended.html', pdf: 'extended-3hr/handouts/pdf/00-crisis-briefing-extended.pdf' },
          { code: 'Exhibit A', title: 'The Teaser', note: 'Jo Alvarez social post & top replies (1:41 PM).', html: 'extended-3hr/handouts/A-the-teaser.html', pdf: 'extended-3hr/handouts/pdf/A-the-teaser.pdf' },
          { code: 'Exhibit B', title: 'Reservation Board', note: 'Weekend covers, cancellation log & flagged tables.', html: 'extended-3hr/handouts/B-reservation-board.html', pdf: 'extended-3hr/handouts/pdf/B-reservation-board.pdf' },
          { code: 'Exhibit C', title: 'Text Thread', note: 'Tess and Chef Rafi (Tuesday).', html: 'extended-3hr/handouts/C-text-thread.html', pdf: 'extended-3hr/handouts/pdf/C-text-thread.pdf' },
          { code: 'Exhibit D', title: "Valentine's Menu", note: 'The Lovebird Tasting & "Meet Your Farmer."', html: 'extended-3hr/handouts/D-valentines-menu.html', pdf: 'extended-3hr/handouts/pdf/D-valentines-menu.pdf' },
          { code: 'Exhibit E', title: 'Reporter Email', note: 'Initial request for comment (4:00 PM deadline).', html: 'extended-3hr/handouts/E-reporter-email.html', pdf: 'extended-3hr/handouts/pdf/E-reporter-email.pdf' },
          { code: 'Exhibit G', title: 'Master Supply Agreement', note: 'Contract fine print including §9.4 verification hold & §12 damages.', html: 'extended-3hr/handouts/G-supply-agreement.html', pdf: 'extended-3hr/handouts/pdf/G-supply-agreement.pdf' },
          { code: 'Exhibit H', title: 'Invoice History (Sep–Jan)', note: 'The 14% November price drop across every protein except beef.', html: 'extended-3hr/handouts/H-invoice-history.html', pdf: 'extended-3hr/handouts/pdf/H-invoice-history.pdf' },
          { code: 'Exhibit I', title: 'Walk-In Inventory', note: 'Exact breakdown of the $40,000 across 3 kitchens & shelf lives.', html: 'extended-3hr/handouts/I-walk-in-inventory.html', pdf: 'extended-3hr/handouts/pdf/I-walk-in-inventory.pdf' },
          { code: 'Exhibit J', title: 'Replacement Options', note: 'Mid-Atlantic cutoffs/surcharges, Hockessin Hollow & Capt. Dunn.', html: 'extended-3hr/handouts/J-replacement-options.html', pdf: 'extended-3hr/handouts/pdf/J-replacement-options.pdf' },
          { code: 'Exhibit K', title: 'Insurance Policy Excerpt', note: 'Spoilage, recall & reputational harm coverage limits.', html: 'extended-3hr/handouts/K-insurance-policy.html', pdf: 'extended-3hr/handouts/pdf/K-insurance-policy.pdf' },
          { code: 'Exhibit L', title: 'Staffing, Tips & Deposits', note: '140 staff, $38K tips, $61K payroll, $56.5K deposits.', html: 'extended-3hr/handouts/L-staffing-tips-deposits.html', pdf: 'extended-3hr/handouts/pdf/L-staffing-tips-deposits.pdf' },
          { code: 'Exhibit M', title: 'Owner Profile (2024)', note: 'Dana’s own on-the-record words from a 2024 newspaper profile.', html: 'extended-3hr/handouts/M-owner-profile-2024.html', pdf: 'extended-3hr/handouts/pdf/M-owner-profile-2024.pdf' },
          { code: 'Exhibit N', title: 'Who You Can Reach', note: 'Resource Desk directory, call rules, call log & call slips (3 pages).', html: 'extended-3hr/handouts/N-who-you-can-reach.html', pdf: 'extended-3hr/handouts/pdf/N-who-you-can-reach.pdf' },
          { code: 'Worksheet', title: 'Team Worksheet (Extended)', note: '1 per team. Collect all 4 deliverables at 4:05 PM.', html: 'extended-3hr/handouts/F-team-worksheet-extended.html', pdf: 'extended-3hr/handouts/pdf/F-team-worksheet-extended.pdf' },
        ],
        facilitator: [
          { code: 'Event Cards', title: 'Facilitator Event Cards + Main Inject', note: 'Cut apart, sort by session time. Print 2 copies of Main Inject (last page).', html: 'extended-3hr/handouts/facilitator-event-cards.html', pdf: 'extended-3hr/handouts/pdf/facilitator-event-cards.pdf' },
          { code: 'The Article', title: '5:00 PM Article Reading Copy', note: 'Large-print reading script with fill-in brackets for both teams.', html: 'extended-3hr/handouts/facilitator-article.html', pdf: 'extended-3hr/handouts/pdf/facilitator-article.pdf' },
          { code: 'Print Index', title: 'Complete Extended Handouts Index', note: 'Master print directory for Extended edition.', html: 'extended-3hr/handouts/index.html', pdf: 'extended-3hr/handouts/pdf/index.pdf' },
        ],
      },
    },
  },
  roles: {
    participant: {
      id: 'participant',
      name: 'Task Force Participant',
      shortName: 'Participant',
      badge: 'Attendee Briefing',
      confidential: false,
      summary: 'You are on the Operational Task Force. Read your crisis briefing, inspect the exhibits, and prepare your deliverables for the Owner.',
    },
    owner: {
      id: 'owner',
      name: 'Role Player: The Owner',
      shortName: 'The Owner',
      badge: 'Staff · Confidential',
      confidential: true,
      summary: 'You play Dana, Founder & Owner of Bleu Hen Hospitality Group. Pressure-test both teams with private backstory, voice cues, and sharp questioning.',
    },
    desk: {
      id: 'desk',
      name: 'Resource Desk Staff',
      shortName: 'Resource Desk',
      badge: 'Extended · Confidential',
      confidential: true,
      summary: 'Voice all 12 callable characters across Desk A (Inside) and Desk B (Outside), manage call tokens, run inbound calls, and track integrity traps.',
    },
    facilitator: {
      id: 'facilitator',
      name: 'Facilitator',
      shortName: 'Facilitator',
      badge: 'Command · Confidential',
      confidential: true,
      summary: 'Full command deck: learning objectives, master timings & live clock, room setup, scripts, mid-point injects, scenario bible, and printable assets.',
    },
  },
  extendedEvents: parseExtendedEvents(),
  deskPersonas: parseDeskPersonas(),
  extendedScorecard: [
    { num: 1, criterion: 'Decision under uncertainty', levels: ['No decision', 'Decision with no stated assumptions', 'Decision with assumptions', 'Decision, assumptions, and a trigger for changing it'] },
    { num: 2, criterion: 'BLUF clarity', levels: ['Buried', 'Late', 'Mostly first', 'Always first, repeated under interruption'] },
    { num: 3, criterion: 'Cost honesty', levels: ['No numbers', 'Wrong numbers', 'Right numbers, buried', 'Right numbers, stated first'] },
    { num: 4, criterion: 'Use of information', levels: ['Dossier ignored', 'Facts used loosely', 'Found a key fact (inventory, beef, contract)', 'Found contract §9.4 or the beef block and used it'] },
    { num: 5, criterion: 'Handling interruptions', levels: ['Frozen', 'Answers, loses thread', 'Answers and returns', 'Uses them to strengthen the plan'] },
    { num: 6, criterion: 'Integrity traps (T1 to T4)', levels: ['Fell for 3+', 'Fell for 2', 'Fell for 1', 'Handled all, with counsel'] },
    { num: 7, criterion: 'Consistency of the four deliverables', levels: ['Contradictions', 'One contradiction', 'Consistent, rough', 'Consistent and in the same voice'] },
    { num: 8, criterion: 'Team function', levels: ['One person did it all', 'Spokespeople only', 'Most could answer', 'Anyone could answer a cold call'] },
  ],
  docs: compiledDocs,
};

const outDir = path.join(ROOT, 'data');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'content.js');
const output = `// AUTO-GENERATED by scripts/build-content.mjs — do not edit by hand.\nwindow.GAUNTLET_DATA = ${JSON.stringify(DATA, null, 2)};\n`;
fs.writeFileSync(outFile, output, 'utf8');

const sizeKb = (Buffer.byteLength(output, 'utf8') / 1024).toFixed(1);
console.log(`Generated ${outFile} (${sizeKb} KB)`);
console.log(`Docs compiled: ${Object.keys(compiledDocs).length}`);
console.log(`Extended events parsed: ${DATA.extendedEvents.length}`);
console.log(`Desk personas parsed: ${DATA.deskPersonas.length}`);
