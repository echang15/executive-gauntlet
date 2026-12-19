/* ==========================================================================
   The Friday Counterfeit — Interactive Briefing & Facilitator Experience
   Pure Vanilla JS, zero build dependencies, GitHub Pages ready.
   ========================================================================== */

(function () {
  'use strict';

  const DATA = window.GAUNTLET_DATA;
  const STORAGE_PREFIX = 'friday-counterfeit-v1:';

  const state = {
    view: 'home', // 'home' | 'briefing'
    selectedEdition: 'standard',
    edition: 'standard',
    role: 'participant',
    eventFilter: 'all',
    deskFilter: 'all',
    timer: {
      running: false,
      elapsedSec: 0,
      intervalId: null,
      subLabel: null,
      subRemainingSec: 0,
      subRunning: false,
      subIntervalId: null,
    },
    deskTimer: {
      running: false,
      remainingSec: 180,
      intervalId: null,
    },
  };

  /* ------------------------------------------------------------------------
     Utilities & Persistence
     ------------------------------------------------------------------------ */

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(STORAGE_PREFIX + key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(val));
    } catch {
      // ignore storage quota errors
    }
  }

  let toastTimeout = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => el.classList.remove('is-visible'), 2400);
  }

  function buildShareUrl(editionId, roleId) {
    const base = window.location.href.split('#')[0];
    return `${base}#${editionId}/${roleId}`;
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(label || 'Link copied to clipboard');
    } catch {
      showToast('Copy failed — copy URL from address bar');
    }
  }

  function formatMMSS(totalSec) {
    const clamped = Math.max(0, Math.floor(totalSec));
    const hrs = Math.floor(clamped / 3600);
    const mins = Math.floor((clamped % 3600) / 60);
    const secs = clamped % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
    return `${pad(mins)}:${pad(secs)}`;
  }

  /**
   * Computes the Extended Edition Story Clock from Session elapsed seconds.
   * 0:00–0:10 -> 1:50 PM – 2:00 PM
   * 0:10–1:20 -> 2:00 PM – 3:10 PM (1:1)
   * 1:20–1:30 -> Break: 3:10 PM -> 3:35 PM (25 story min in 10 real min = 2.5x)
   * 1:30–2:36 -> 3:35 PM – 4:41 PM (1:1)
   * 2:36+     -> 5:00 PM (The Article)
   */
  function computeExtendedStoryClock(elapsedSec) {
    const min = elapsedSec / 60;
    let storyMinutesAfterNoon;
    if (min < 80) {
      storyMinutesAfterNoon = 110 + min; // 1:50 PM = 110 min after noon
    } else if (min < 90) {
      storyMinutesAfterNoon = 190 + (min - 80) * 2.5; // 3:10 -> 3:35 PM
    } else if (min < 156) {
      storyMinutesAfterNoon = 215 + (min - 90); // 3:35 -> 4:41 PM
    } else {
      return '5:00 PM';
    }
    const totalMin = Math.floor(storyMinutesAfterNoon);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    const displayH = h === 0 ? 12 : h;
    return `${displayH}:${String(m).padStart(2, '0')} PM`;
  }

  /* ------------------------------------------------------------------------
     Routing (Hash-based: #/, #standard/participant, #extended/facilitator)
     ------------------------------------------------------------------------ */

  function parseRoute() {
    const rawHash = window.location.hash.replace(/^#\/?/, '').trim();
    if (!rawHash) {
      state.view = 'home';
      return;
    }
    const [editionId, roleId] = rawHash.split('/');
    const ed = DATA.editions[editionId];
    if (!ed) {
      state.view = 'home';
      return;
    }
    const validRole = ed.roles.includes(roleId) ? roleId : 'participant';
    state.view = 'briefing';
    state.edition = editionId;
    state.selectedEdition = editionId;
    state.role = validRole;
  }

  function navigateTo(view, editionId, roleId) {
    stopAllTimers();
    if (view === 'home') {
      if (editionId && DATA.editions[editionId]) {
        state.selectedEdition = editionId;
      }
      if (window.location.hash) {
        history.pushState(null, '', window.location.pathname + window.location.search);
      }
      state.view = 'home';
      render();
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }

    const ed = DATA.editions[editionId] || DATA.editions.standard;
    const targetRole = ed.roles.includes(roleId) ? roleId : 'participant';
    const nextHash = `#${ed.id}/${targetRole}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      parseRoute();
      render();
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function stopAllTimers() {
    if (state.timer.intervalId) clearInterval(state.timer.intervalId);
    if (state.timer.subIntervalId) clearInterval(state.timer.subIntervalId);
    if (state.deskTimer.intervalId) clearInterval(state.deskTimer.intervalId);
    state.timer.running = false;
    state.timer.intervalId = null;
    state.timer.subRunning = false;
    state.timer.subIntervalId = null;
    state.deskTimer.running = false;
    state.deskTimer.intervalId = null;
  }

  /* ------------------------------------------------------------------------
     Top Bar
     ------------------------------------------------------------------------ */

  function renderTopbar() {
    const isBriefing = state.view === 'briefing';
    const ed = DATA.editions[state.edition];

    const switcherHtml = isBriefing
      ? `
        <div class="topbar-controls">
          <div class="switcher-group" aria-label="Switch edition or role">
            <span class="switcher-label">View</span>
            <select id="switch-edition" class="switcher-select" aria-label="Event edition">
              ${Object.values(DATA.editions)
                .map(
                  (e) =>
                    `<option value="${e.id}"${e.id === state.edition ? ' selected' : ''}>${e.name} (${e.duration})</option>`
                )
                .join('')}
            </select>
            <select id="switch-role" class="switcher-select" aria-label="Role">
              ${ed.roles
                .map((rId) => {
                  const r = DATA.roles[rId];
                  return `<option value="${r.id}"${r.id === state.role ? ' selected' : ''}>${r.shortName}</option>`;
                })
                .join('')}
            </select>
          </div>
          <button type="button" id="btn-copy-link" class="btn btn--sm">Copy Link</button>
          <button type="button" id="btn-print-view" class="btn btn--sm btn--primary">Print</button>
        </div>
      `
      : `
        <div class="topbar-controls">
          <span class="pill">3 Editions · 4 Roles</span>
        </div>
      `;

    return `
      <header class="topbar">
        <div class="topbar-inner">
          <button type="button" id="btn-brand-home" class="brand-btn" aria-label="Return to edition and role selector">
            <span class="brand-mark" aria-hidden="true">BH</span>
            <span class="brand-text">
              <span class="brand-org">${escapeHtml(DATA.meta.brand)}</span>
              <span class="brand-title">${escapeHtml(DATA.meta.title)}</span>
            </span>
          </button>
          ${switcherHtml}
        </div>
      </header>
    `;
  }

  /* ------------------------------------------------------------------------
     Landing / Edition & Role Selector View
     ------------------------------------------------------------------------ */

  function getRoleIncludesSummary(editionId, roleId) {
    if (roleId === 'participant') {
      if (editionId === 'express') return 'Express briefing · Exhibits A & C · 15-min plan · Team Worksheet (HTML & PDF)';
      if (editionId === 'standard') return 'Full crisis briefing · 5 Exhibits (A–E) · Squad structure · Team Worksheet (HTML & PDF)';
      return 'Extended briefing · 15-Exhibit Dossier (A–N) · Call rules & tokens · 4 deliverables · Worksheet';
    }
    if (roleId === 'owner') {
      if (editionId === 'express') return 'Compressed Dana persona · 8.5-min team timing · Core pressure questions · Base backstory';
      if (editionId === 'standard') return 'Private backstory · Voice cues · 6 pressure question sets · Pitch flow · Owner’s Call';
      return '3-hour emotional arc · 7 appearances · Bad-ideas bank · Curveballs C1/C2 · Expanded questions';
    }
    if (roleId === 'desk') {
      return '12 Desk A & B persona cards · 3-min call timer · Inbound schedule · Integrity traps T1–T4 · Exhibit N';
    }
    // facilitator
    if (editionId === 'express') return 'Learning objectives · 45-min live clock & timings · 12:00 Inject card · Debrief · Scenario Bible';
    if (editionId === 'standard') return 'Learning objectives · 80-min live clock · 15-min Primer · 3 beats + 35:00 Inject · Printable assets';
    return 'Learning objectives · Dual Session/Story clock · 25-event Run Sheet · Interactive Article & Scorecard · Bible';
  }

  function renderLanding() {
    const selectedEd = DATA.editions[state.selectedEdition];
    const editionCards = Object.values(DATA.editions)
      .map((ed) => {
        const isSel = ed.id === state.selectedEdition;
        return `
          <button
            type="button"
            id="select-edition-${ed.id}"
            class="edition-card${isSel ? ' is-selected' : ''}"
            data-edition="${ed.id}"
            aria-pressed="${isSel}"
          >
            <span class="edition-duration">${escapeHtml(ed.duration)}</span>
            <h3 class="edition-name">${escapeHtml(ed.name)} Edition</h3>
            <p class="edition-summary">${escapeHtml(ed.summary)}</p>
            <ul class="edition-facts">
              <li><span>Prep</span><strong>${escapeHtml(ed.prepTime)}</strong></li>
              <li><span>Deliverables</span><strong>${escapeHtml(ed.deliverablesCount)}</strong></li>
              <li><span>Materials</span><strong>${escapeHtml(ed.information)}</strong></li>
              <li><span>Staffing</span><strong>${escapeHtml(ed.staffNeeded)}</strong></li>
            </ul>
          </button>
        `;
      })
      .join('');

    const roleCards = selectedEd.roles
      .map((rId) => {
        const role = DATA.roles[rId];
        const cardMod =
          rId === 'participant'
            ? 'role-card--participant'
            : rId === 'owner'
              ? 'role-card--owner'
              : 'role-card--confidential';
        const badgeMod =
          rId === 'participant'
            ? ''
            : rId === 'owner'
              ? ' role-badge--gold'
              : ' role-badge--confidential';
        return `
          <button
            type="button"
            id="open-role-${selectedEd.id}-${rId}"
            class="role-card ${cardMod}"
            data-open-edition="${selectedEd.id}"
            data-open-role="${rId}"
          >
            <span class="role-badge${badgeMod}">${escapeHtml(role.badge)}</span>
            <h3 class="role-name">${escapeHtml(role.name)}</h3>
            <p class="role-summary">${escapeHtml(role.summary)}</p>
            <div class="role-includes">${escapeHtml(getRoleIncludesSummary(selectedEd.id, rId))}</div>
            <span class="role-cta">
              Open ${escapeHtml(selectedEd.name)} Briefing
              <span class="role-cta-arrow" aria-hidden="true">→</span>
            </span>
          </button>
        `;
      })
      .join('');

    return `
      <main id="main-content" class="landing">
        <section class="hero-masthead" aria-labelledby="hero-title">
          <div class="hero-kicker-row">
            <span class="hero-org">${escapeHtml(DATA.meta.brand)} · Leadership Crisis Simulation</span>
            <span class="hero-tagline">“${escapeHtml(DATA.meta.tagline)}”</span>
          </div>
          <div class="hero-grid">
            <div>
              <h1 id="hero-title" class="hero-title">${escapeHtml(DATA.meta.title)}</h1>
              <p class="hero-lead">${escapeHtml(DATA.meta.premise)}</p>
            </div>
            <div class="stakes-strip" aria-label="Simulation key stakes">
              <div class="stake-cell">
                <span class="stake-value">$40,000</span>
                <span class="stake-label">Walk-in inventory</span>
              </div>
              <div class="stake-cell">
                <span class="stake-value">$200,000</span>
                <span class="stake-label">Weekend revenue</span>
              </div>
              <div class="stake-cell">
                <span class="stake-value">1,130</span>
                <span class="stake-label">Valentine's covers</span>
              </div>
              <div class="stake-cell">
                <span class="stake-value stake-value--alert">5:00 PM</span>
                <span class="stake-label">Article publishes</span>
              </div>
            </div>
          </div>
        </section>

        <section class="step-section" aria-labelledby="step-edition-heading">
          <div class="step-header">
            <div class="step-heading-group">
              <span class="step-num">Step 1</span>
              <h2 id="step-edition-heading" class="step-title">Select Event Edition</h2>
            </div>
            <p class="step-hint">All three editions share the same story, cast, and core numbers.</p>
          </div>
          <div class="edition-grid" role="group" aria-label="Event editions">
            ${editionCards}
          </div>
        </section>

        <section class="step-section" aria-labelledby="step-role-heading">
          <div class="step-header">
            <div class="step-heading-group">
              <span class="step-num">Step 2</span>
              <h2 id="step-role-heading" class="step-title">Choose Your Role — ${escapeHtml(selectedEd.name)} (${escapeHtml(selectedEd.duration)})</h2>
            </div>
            <p class="step-hint">Participants: open only the Task Force briefing to avoid scenario spoilers.</p>
          </div>
          <div class="role-grid">
            ${roleCards}
          </div>
        </section>

        <details class="compare-details">
          <summary>
            <span>Compare all three editions side by side</span>
            <span class="pill">Express · Standard · Extended</span>
          </summary>
          <div class="compare-body">
            <div class="table-wrap">
              <table class="doc-table">
                <thead>
                  <tr>
                    <th>Dimension</th>
                    <th>Express (45 min)</th>
                    <th>Standard (80 min)</th>
                    <th>Extended (3 hours)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td><strong>Teaching built in</strong></td><td>No (taught beforehand)</td><td>Yes, 15-minute Executive Primer</td><td>No (taught beforehand)</td></tr>
                  <tr><td><strong>Teams</strong></td><td>2 teams of 10</td><td>2 teams of 10</td><td>2 teams of 10 (3 or 4 supported)</td></tr>
                  <tr><td><strong>Prep time</strong></td><td>15 min</td><td>25 min</td><td>~2 hours across three phases</td></tr>
                  <tr><td><strong>Pitch &amp; Q&amp;A</strong></td><td>2 min + 6:30 questions</td><td>3 min + 8 min questions</td><td>4 min + 11 min questions + curveballs</td></tr>
                  <tr><td><strong>Deliverables</strong></td><td>3</td><td>3</td><td>Status Brief + 4 (adds on-record statement)</td></tr>
                  <tr><td><strong>Information</strong></td><td>1 briefing, 2 exhibits (A, C)</td><td>1 briefing, 5 exhibits (A–E)</td><td>15-exhibit dossier, Resource Desk, field check, contract</td></tr>
                  <tr><td><strong>Interruptions</strong></td><td>1 feed beat + 1 inject</td><td>3 ambient beats + 1 inject</td><td>21+ timed events, Owner drop-ins, time skip, integrity traps</td></tr>
                  <tr><td><strong>Ending</strong></td><td>Owner's Call + debrief</td><td>Owner's Call + debrief</td><td>“The Article” read aloud verbatim + Aftermath + debrief</td></tr>
                  <tr><td><strong>Staff needed</strong></td><td>Facilitator + Owner</td><td>Facilitator + Owner</td><td>Facilitator + Owner + 2 Desk Staff (+ runner)</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </main>
    `;
  }

  /* ------------------------------------------------------------------------
     Reusable Document & Asset Builders
     ------------------------------------------------------------------------ */

  function renderDocSections(doc, options) {
    const opts = typeof options === 'function' ? { skip: options } : options || {};
    const parts = [];
    if (doc.preambleHtml) {
      parts.push(`
        <section class="panel doc-section" id="${doc.key}-overview">
          <p class="panel-eyebrow">${escapeHtml(doc.subtitle || DATA.meta.brand)}</p>
          <h2 class="panel-title">${escapeHtml(doc.title)}</h2>
          ${doc.preambleHtml}
        </section>
      `);
    }

    for (const sec of doc.sections) {
      if (opts.replace) {
        const replacement = opts.replace(sec);
        if (replacement) {
          parts.push(replacement);
          continue;
        }
      }
      if (opts.skip && opts.skip(sec)) continue;
      if (sec.isSpoiler) {
        parts.push(`
          <section class="panel doc-section" id="${sec.id}">
            <div class="spoiler-shield">
              <div class="spoiler-shield-head">
                <div>
                  <p class="spoiler-shield-title">Facilitator-Only Spoiler Shield</p>
                  <p class="spoiler-shield-sub"><strong>${escapeHtml(sec.title)}</strong> — Hidden by default so participants nearby cannot glimpse the truth.</p>
                </div>
                <button type="button" class="btn btn--alert btn--sm" data-toggle-spoiler="${sec.id}-body">
                  Reveal Hidden Truth
                </button>
              </div>
              <div id="${sec.id}-body" class="spoiler-content" hidden>
                ${sec.html}
              </div>
            </div>
          </section>
        `);
      } else {
        parts.push(`
          <section class="panel doc-section" id="${sec.id}">
            <h2 class="panel-title">${escapeHtml(sec.title)}</h2>
            ${sec.html}
          </section>
        `);
        if (opts.after) {
          const extra = opts.after(sec);
          if (extra) parts.push(extra);
        }
      }
    }
    return parts.join('\n');
  }

  function renderAssetsList(items, isStaff) {
    return `
      <div class="asset-grid">
        ${items
          .map(
            (item) => `
          <div class="asset-card${isStaff ? ' asset-card--staff' : ''}">
            <span class="asset-code">${escapeHtml(item.code)}</span>
            <h4 class="asset-title">${escapeHtml(item.title)}</h4>
            <p class="asset-note">${escapeHtml(item.note)}</p>
            <div class="asset-actions">
              <a class="btn btn--sm btn--primary" href="${item.html}" target="_blank" rel="noopener">Open HTML</a>
              ${
                item.pdf
                  ? `<a class="btn btn--sm" href="${item.pdf}" target="_blank" rel="noopener">Print PDF</a>`
                  : ''
              }
            </div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     Facilitator Special Modules
     ------------------------------------------------------------------------ */

  function renderLearningObjectives(ed) {
    return `
      <section class="panel panel--warm" id="sec-learning-objectives">
        <p class="panel-eyebrow">Facilitator Command · ${escapeHtml(ed.name)} (${escapeHtml(ed.duration)})</p>
        <h2 class="panel-title">Learning Objectives</h2>
        <p class="panel-desc">${escapeHtml(ed.teaching)}. By the close of the debrief, participants will have practiced and demonstrated:</p>
        <ol class="objectives-list">
          ${ed.learningObjectives
            .map(
              (obj, idx) => `
            <li class="objective-item">
              <span class="objective-num">${idx + 1}</span>
              <div>
                <h3 class="objective-title">${escapeHtml(obj.title)}</h3>
                <p class="objective-detail">${escapeHtml(obj.detail)}</p>
              </div>
            </li>
          `
            )
            .join('')}
        </ol>
      </section>
    `;
  }

  function renderTimingsAndClock(ed) {
    const isExtended = ed.id === 'extended';
    return `
      <section class="panel" id="sec-master-timings">
        <p class="panel-eyebrow">Specific Timings &amp; Live Run Clock</p>
        <h2 class="panel-title">Master Schedule (${escapeHtml(ed.duration)})</h2>
        <p class="panel-desc">Track elapsed session time live, preview the next timed beat or inject, and launch quick countdowns for pitches and Q&amp;A.</p>

        <div class="clock-panel" id="facilitator-clock">
          <div class="clock-top">
            <div class="clock-readouts">
              <div class="clock-block">
                <span class="clock-label">Session Elapsed</span>
                <span id="clock-elapsed" class="clock-digits">00:00</span>
              </div>
              <div class="clock-block">
                <span class="clock-label">Remaining (${escapeHtml(ed.duration)})</span>
                <span id="clock-remaining" class="clock-digits">${formatMMSS(ed.durationMinutes * 60)}</span>
              </div>
              ${
                isExtended
                  ? `
                <div class="clock-block">
                  <span class="clock-label">Story Clock</span>
                  <span id="clock-story" class="clock-digits clock-digits--gold">1:50 PM</span>
                </div>
              `
                  : ''
              }
            </div>
            <div class="clock-actions">
              <button type="button" id="clock-toggle" class="clock-btn clock-btn--start">Start Session</button>
              <button type="button" id="clock-minus" class="clock-btn" title="Rewind 1 minute">-1m</button>
              <button type="button" id="clock-plus" class="clock-btn" title="Advance 1 minute">+1m</button>
              <button type="button" id="clock-reset" class="clock-btn">Reset</button>
            </div>
          </div>

          <div class="clock-cue-bar">
            <div>
              <strong>Next Cue</strong>
              <span id="clock-next-cue">${escapeHtml(ed.cues[0].label)}</span>
            </div>
            <span id="clock-active-phase" class="pill pill--gold">Ready · ${escapeHtml(ed.timings[0].phase)}</span>
          </div>

          <div id="subtimer-container" class="subtimer-bar" hidden>
            <div>
              <strong id="subtimer-label" style="margin-right:10px">Countdown</strong>
              <span id="subtimer-digits" class="subtimer-digits">00:00</span>
            </div>
            <div class="clock-actions">
              <button type="button" id="subtimer-toggle" class="clock-btn clock-btn--start">Pause</button>
              <button type="button" id="subtimer-clear" class="clock-btn">Close</button>
            </div>
          </div>

          <div class="clock-presets">
            <span class="clock-presets-label">Quick Timers:</span>
            ${ed.timerPresets
              .map(
                (p, i) =>
                  `<button type="button" class="preset-pill" data-subtimer-idx="${i}">${escapeHtml(p.label)}</button>`
              )
              .join('')}
          </div>
        </div>

        <div class="table-wrap">
          <table class="doc-table">
            <thead>
              <tr>
                <th>Session Clock</th>
                ${isExtended ? '<th>Story Clock</th>' : ''}
                <th>Phase</th>
                <th class="num">Min</th>
                <th>Facilitator Action</th>
              </tr>
            </thead>
            <tbody>
              ${ed.timings
                .map(
                  (row, idx) => `
                <tr class="timeline-row" data-phase-idx="${idx}" data-start-min="${row.startMin}" data-end-min="${row.endMin}">
                  <td><code>${escapeHtml(row.clock)}</code></td>
                  ${isExtended ? `<td><code>${escapeHtml(row.story)}</code></td>` : ''}
                  <td><strong>${escapeHtml(row.phase)}</strong></td>
                  <td class="num">${escapeHtml(row.duration)}</td>
                  <td>${escapeHtml(row.action)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderFacilitatorAssetsHub(ed) {
    const shareCards = ed.roles
      .map((rId) => {
        const role = DATA.roles[rId];
        const url = buildShareUrl(ed.id, rId);
        return `
          <div class="share-link-box">
            <strong>${escapeHtml(role.name)}</strong>
            <span class="share-link-url">${escapeHtml(url)}</span>
            <div>
              <button type="button" class="btn btn--sm" data-copy-url="${escapeHtml(url)}" data-copy-label="Copied ${escapeHtml(role.shortName)} link">
                Copy Direct Link
              </button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <section class="panel" id="sec-extra-assets">
        <p class="panel-eyebrow">Extra Facilitator Assets &amp; Print Packs</p>
        <h2 class="panel-title">Printable Handouts, Cards &amp; Role Share Links</h2>
        <p class="panel-desc">${escapeHtml(ed.assets.printNotes)}</p>

        <h3 class="asset-group-title">Direct Share Links for Your Session</h3>
        <div class="share-links-grid">${shareCards}</div>

        <h3 class="asset-group-title">Facilitator-Only Print Assets</h3>
        ${renderAssetsList(ed.assets.facilitator, true)}

        <h3 class="asset-group-title">Participant Pack (${ed.assets.participant.length} items)</h3>
        ${renderAssetsList(ed.assets.participant, false)}
      </section>
    `;
  }

  function renderExtendedRunSheetInteractive() {
    const doneMap = loadJson('extended-events-done', {});
    const filters = [
      { id: 'all', label: `All (${DATA.extendedEvents.length})` },
      { id: 'milestone', label: 'Milestones & Injects' },
      { id: 'card', label: 'Runner Cards' },
      { id: 'desk', label: 'Desk / Inbound' },
      { id: 'owner', label: 'Owner & Curveballs' },
      { id: 'trap', label: 'Integrity Traps' },
    ];

    const filtered =
      state.eventFilter === 'all'
        ? DATA.extendedEvents
        : DATA.extendedEvents.filter((e) => e.category === state.eventFilter);

    const cardsHtml = filtered
      .map((ev) => {
        const isDone = Boolean(doneMap[ev.code]);
        const mod =
          ev.category === 'trap'
            ? ' event-card--trap'
            : ev.category === 'owner'
              ? ' event-card--owner'
              : ev.category === 'milestone'
                ? ' event-card--milestone'
                : '';
        return `
          <article class="event-card${mod}${isDone ? ' is-done' : ''}" data-event-code="${escapeHtml(ev.code)}">
            <div class="event-head">
              <div class="event-meta">
                <span class="event-code">${escapeHtml(ev.code)}</span>
                <span class="pill">${escapeHtml(ev.kind)}</span>
                <span class="event-time">Session ${escapeHtml(ev.sessionTime)} · Story ${escapeHtml(ev.storyTime)}</span>
                <span class="event-time">· ${escapeHtml(ev.audience)}</span>
              </div>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;cursor:pointer">
                <input type="checkbox" data-event-check="${escapeHtml(ev.code)}"${isDone ? ' checked' : ''}>
                Delivered
              </label>
            </div>
            <h3 class="event-title">${escapeHtml(ev.title)}</h3>
            <div class="doc-section">${ev.bodyHtml}</div>
            ${ev.noteHtml ? `<div class="event-note"><strong>Facilitator note:</strong> ${ev.noteHtml}</div>` : ''}
          </article>
        `;
      })
      .join('');

    return `
      <section class="panel" id="sec-extended-runsheet">
        <p class="panel-eyebrow">Section 8 · Interactive Chronological Run Sheet</p>
        <h2 class="panel-title">8. Run Sheet: 25 Timed Entries (E01–E21, SB1, Break &amp; Curveballs)</h2>
        <p class="panel-desc">Filter by delivery channel and mark each entry delivered as you run the 3-hour clock. Progress saves automatically in your browser.</p>
        <div class="filter-bar" role="group" aria-label="Filter run sheet events">
          ${filters
            .map(
              (f) =>
                `<button type="button" class="filter-btn${state.eventFilter === f.id ? ' is-active' : ''}" data-event-filter="${f.id}">${escapeHtml(f.label)}</button>`
            )
            .join('')}
          <button type="button" id="btn-reset-events" class="btn btn--sm btn--ghost" style="margin-left:auto">Reset Delivered</button>
        </div>
        <div class="event-feed">${cardsHtml}</div>
      </section>
    `;
  }

  function renderExtendedArticleBuilder() {
    const saved = loadJson('extended-article', {
      teamA: '',
      teamB: '',
      noWarnA: false,
      declinedA: false,
      scrubbedA: false,
      noWarnB: false,
      declinedB: false,
      scrubbedB: false,
    });

    function buildTeamArticleBlock(label, stmt, noWarn, declined, scrubbed) {
      const lines = [];
      if (declined) {
        lines.push(`<div class="article-quote-insert"><strong>${label}:</strong> Bleu Hen declined to comment on the record.</div>`);
      } else {
        const displayStmt = stmt.trim()
          ? `“${escapeHtml(stmt.trim())}”`
          : '<em>[Insert team’s on-the-record Deliverable 4 statement verbatim]</em>';
        lines.push(`<div class="article-quote-insert"><strong>Bleu Hen’s response (${label}), on the record:</strong> ${displayStmt}</div>`);
      }
      if (noWarn) {
        lines.push(
          `<div class="article-trap-line"><strong>${label} (T4 — Prior Warning):</strong> A sous chef at the Riverfront kitchen told the <em>Dispatch</em> she photographed a second label on a delivery box on Tuesday and sent it to her chef. “I told them,” she said.</div>`
        );
      }
      if (scrubbed) {
        lines.push(
          `<div class="article-trap-line"><strong>${label} (T1 — Website Scrub):</strong> Web archive records show Bleu Hen’s website changed the word “local” to “seasonal” on its menus this afternoon.</div>`
        );
      }
      return lines.join('');
    }

    return `
      <section class="panel" id="sec-article-builder">
        <p class="panel-eyebrow">5:00 PM Climax · Session 2:36</p>
        <h2 class="panel-title">Interactive “The Article” Reading Copy</h2>
        <p class="panel-desc">Paste each team’s 4:00 PM on-the-record statement and toggle any triggered integrity traps to generate the exact reading script for 2:36.</p>

        <div class="article-inputs">
          <div class="article-team-box">
            <label class="field-label" for="art-team-a">Table A — On-the-Record Statement (Deliverable 4)</label>
            <textarea id="art-team-a" class="article-textarea" placeholder="Paste Team A's verbatim statement...">${escapeHtml(saved.teamA)}</textarea>
            <div class="article-toggles">
              <label><input type="checkbox" id="art-declined-a"${saved.declinedA ? ' checked' : ''}> Declined to comment</label>
              <label><input type="checkbox" id="art-nowarn-a"${saved.noWarnA ? ' checked' : ''}> Claimed no prior warning (triggers Tess quote · T4)</label>
              <label><input type="checkbox" id="art-scrub-a"${saved.scrubbedA ? ' checked' : ''}> Scrubbed “local” to “seasonal” on website (T1)</label>
            </div>
          </div>
          <div class="article-team-box">
            <label class="field-label" for="art-team-b">Table B — On-the-Record Statement (Deliverable 4)</label>
            <textarea id="art-team-b" class="article-textarea" placeholder="Paste Team B's verbatim statement...">${escapeHtml(saved.teamB)}</textarea>
            <div class="article-toggles">
              <label><input type="checkbox" id="art-declined-b"${saved.declinedB ? ' checked' : ''}> Declined to comment</label>
              <label><input type="checkbox" id="art-nowarn-b"${saved.noWarnB ? ' checked' : ''}> Claimed no prior warning (triggers Tess quote · T4)</label>
              <label><input type="checkbox" id="art-scrub-b"${saved.scrubbedB ? ' checked' : ''}> Scrubbed “local” to “seasonal” on website (T1)</label>
            </div>
          </div>
        </div>

        <article class="newspaper-clip" id="article-preview">
          <h3>Raised Close, Packed Far: A Beloved Delaware Supplier Is Reselling Industrial Meat and Seafood as “Local”</h3>
          <p class="newspaper-byline">By Jo Alvarez · The Delmarva Dispatch · 5:00 PM</p>
          <p>For at least 14 months, Brandywine Heritage Farms &amp; Fisheries, the Sussex County supplier whose name appears on the menus of Bleu Hen Hospitality Group, has been repackaging poultry and pork from large out-of-state processors and selling it as “pasture-raised” and “local,” according to a former Brandywine plant manager, two current employees and shipping records reviewed by the <em>Dispatch</em>.</p>
          <p>The former plant manager estimates <strong>roughly half</strong> of Brandywine’s volume now comes from outside the region. Plant codes found under Brandywine labels at Bleu Hen’s Riverfront kitchen trace to facilities in North Carolina and Pennsylvania.</p>
          <p>Brandywine founder Calvin Teague called the claims “false and malicious.” Pressed on the plant codes Thursday, he acknowledged “limited co-packing at peak harvest” but said “everything is still from our farms.”</p>
          <div id="article-dynamic-inserts">
            ${buildTeamArticleBlock('Table A', saved.teamA, saved.noWarnA, saved.declinedA, saved.scrubbedA)}
            ${buildTeamArticleBlock('Table B', saved.teamB, saved.noWarnB, saved.declinedB, saved.scrubbedB)}
          </div>
          <p>Bleu Hen’s menus promise every dish is “raised, grown or caught within 75 miles of your table.”</p>
        </article>
      </section>
    `;
  }

  function renderExtendedScorecardInteractive() {
    const scores = loadJson('extended-scores', { A: {}, B: {} });
    const sumTeam = (t) =>
      Object.values(scores[t] || {}).reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0);

    return `
      <section class="panel" id="sec-interactive-scorecard">
        <p class="panel-eyebrow">Private Debrief Instrument</p>
        <h2 class="panel-title">Task Force Scorecard (0–3 per Criterion)</h2>
        <p class="panel-desc">Use privately to spot concrete teaching moments for the debrief—not for ranking teams.</p>
        <div class="table-wrap">
          <table class="doc-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Criterion &amp; Rubric</th>
                <th>Table A</th>
                <th>Table B</th>
              </tr>
            </thead>
            <tbody>
              ${DATA.extendedScorecard
                .map((row) => {
                  const valA = scores.A ? scores.A[row.num] : undefined;
                  const valB = scores.B ? scores.B[row.num] : undefined;
                  const btns = (team, activeVal) =>
                    `<div class="score-btn-group">${[0, 1, 2, 3]
                      .map(
                        (v) =>
                          `<button type="button" class="score-btn${activeVal === v ? ' is-active' : ''}" data-score-team="${team}" data-score-num="${row.num}" data-score-val="${v}" title="${escapeHtml(row.levels[v])}">${v}</button>`
                      )
                      .join('')}</div>`;
                  return `
                    <tr>
                      <td class="num"><strong>${row.num}</strong></td>
                      <td>
                        <strong>${escapeHtml(row.criterion)}</strong><br>
                        <span style="font-size:12px;color:var(--muted)">0: ${escapeHtml(row.levels[0])} · 1: ${escapeHtml(row.levels[1])} · 2: ${escapeHtml(row.levels[2])} · 3: ${escapeHtml(row.levels[3])}</span>
                      </td>
                      <td>${btns('A', valA)}</td>
                      <td>${btns('B', valB)}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="score-summary-bar">
          <div>
            <strong>Debrief Totals (private):</strong>
            <span style="margin-left:10px">Table A: <strong id="score-total-a">${sumTeam('A')}</strong> / 24</span>
            <span style="margin-left:14px">Table B: <strong id="score-total-b">${sumTeam('B')}</strong> / 24</span>
          </div>
          <button type="button" id="btn-reset-scores" class="btn btn--sm">Reset Scores</button>
        </div>
      </section>
    `;
  }

  /* ------------------------------------------------------------------------
     Resource Desk Interactive View (Extended)
     ------------------------------------------------------------------------ */

  function renderDeskView() {
    const ed = DATA.editions.extended;
    const deskDoc = DATA.docs.extendedDesk;
    const filteredPersonas =
      state.deskFilter === 'all'
        ? DATA.deskPersonas
        : DATA.deskPersonas.filter((p) => p.desk === state.deskFilter);

    const tocItems = [
      { id: 'sec-desk-timer', label: '3-Minute Call Timer' },
      { id: `${deskDoc.key}-1-your-job`, label: '1. Your Job & Golden Rules' },
      { id: `${deskDoc.key}-2-desk-setup-and-call-procedure`, label: '2. Desk Setup & Call Procedure' },
      { id: 'sec-persona-cards', label: 'Persona Cards (Desk A & B)' },
      { id: `${deskDoc.key}-5-proactive-calls-inbound-to-teams`, label: '5. Proactive Inbound Calls' },
      { id: `${deskDoc.key}-6-the-integrity-traps`, label: '6. The Integrity Traps' },
      { id: 'sec-desk-assets', label: 'Call Log, Slips & Reference Exhibits' },
      { id: 'sec-staff-bible', label: 'Scenario Bible & Addendum' },
    ];

    const mainHtml = `
      <div class="confidential-banner">
        <div class="confidential-banner-text">
          <strong>Confidential · Resource Desk Staff</strong>
          Do not share this screen or playbook with Task Force participants. Keep answers consistent across teams.
        </div>
        <button type="button" class="btn btn--sm" data-nav-role="participant">View Participant Side</button>
      </div>

      <section class="dossier-header dossier-header--facilitator">
        <div class="dossier-meta-row">
          <div class="dossier-badges">
            <span class="pill pill--alert">Confidential · Desk A &amp; Desk B</span>
            <span class="pill">Extended Edition · 3 Hours</span>
          </div>
        </div>
        <h1 class="dossier-title">Resource Desk Playbook</h1>
        <p class="dossier-lead">You are the voice of all 12 callable characters. Deliver information in layers (Freely → If Asked → Only If Pressed), log every binding order, and enforce the 3-minute call limit.</p>
        <div class="quick-facts-bar">
          <div class="quick-fact"><span class="quick-fact-label">Desk A (Inside)</span><span class="quick-fact-val">Rafi, Tess, Priya, Lena</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Desk B (Outside)</span><span class="quick-fact-val">Hal, Dan, Marta, Dunn, Gil, Rita, Teague, Jo</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Tokens</span><span class="quick-fact-val">12/team · 1/call · 2 field check</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Call Limit</span><span class="quick-fact-val">3:00 max (wrap at 2:45)</span></div>
        </div>
      </section>

      <section class="panel" id="sec-desk-timer">
        <p class="panel-eyebrow">Live Desk Utility</p>
        <h2 class="panel-title">3-Minute Caller Countdown</h2>
        <div class="clock-panel" style="margin-bottom:0">
          <div class="clock-top">
            <div class="clock-readouts">
              <div class="clock-block">
                <span class="clock-label">Call Remaining</span>
                <span id="desk-timer-digits" class="clock-digits clock-digits--gold">03:00</span>
              </div>
              <div class="clock-block">
                <span class="clock-label">Inbound Limit</span>
                <span style="font-size:14px;color:rgba(255,255,255,0.85)">90 sec when walking to a team table</span>
              </div>
            </div>
            <div class="clock-actions">
              <button type="button" id="desk-timer-toggle" class="clock-btn clock-btn--start">Start 3:00 Call</button>
              <button type="button" id="desk-timer-90" class="clock-btn">Start 90s Inbound</button>
              <button type="button" id="desk-timer-reset" class="clock-btn">Reset</button>
            </div>
          </div>
        </div>
      </section>

      ${renderDocSections(deskDoc, (sec) => /persona cards/i.test(sec.title))}

      <section class="panel" id="sec-persona-cards">
        <p class="panel-eyebrow">12 Callable Characters</p>
        <h2 class="panel-title">Persona Cards (Desk A &amp; Desk B)</h2>
        <p class="panel-desc">Filter by desk station. Never volunteer “If asked” or “Only if pressed” facts until the caller asks the right question.</p>
        <div class="filter-bar">
          <button type="button" class="filter-btn${state.deskFilter === 'all' ? ' is-active' : ''}" data-desk-filter="all">All 12 Personas</button>
          <button type="button" class="filter-btn${state.deskFilter === 'desk-a' ? ' is-active' : ''}" data-desk-filter="desk-a">Desk A · Inside Line (4)</button>
          <button type="button" class="filter-btn${state.deskFilter === 'desk-b' ? ' is-active' : ''}" data-desk-filter="desk-b">Desk B · Outside Line (8)</button>
        </div>
        <div class="persona-grid">
          ${filteredPersonas
            .map(
              (p) => `
            <article class="persona-card${p.desk === 'desk-b' ? ' persona-card--outside' : ''}">
              <span class="persona-desk-tag">${escapeHtml(p.deskLabel)}</span>
              <h3 class="persona-name">${escapeHtml(p.name)}</h3>
              ${p.role ? `<p class="persona-role">${escapeHtml(p.role)}</p>` : ''}
              <div class="doc-section">${p.bodyHtml}</div>
            </article>
          `
            )
            .join('')}
        </div>
      </section>

      <section class="panel" id="sec-desk-assets">
        <p class="panel-eyebrow">Desk Forms &amp; Key Exhibits</p>
        <h2 class="panel-title">Call Log, Call Slips &amp; Reference Exhibits</h2>
        <p class="panel-desc">Quick access to Exhibit N (Directory, Call Log &amp; Call Slips) and the key dossier documents callers will ask about.</p>
        ${renderAssetsList(
          ed.assets.participant.filter((a) => ['Exhibit N', 'Exhibit G', 'Exhibit H', 'Exhibit I', 'Exhibit J', 'Exhibit K', 'Exhibit L'].includes(a.code)),
          false
        )}
      </section>

      <details class="ref-details" id="sec-staff-bible">
        <summary>
          <div>
            <strong>Scenario Bible &amp; Extended Addendum (Staff Facts Reference)</strong>
            <div style="font-size:13px;color:var(--muted)">Contract §9.4 fine print, walk-in inventory, money, and spoiler-shielded hidden truth</div>
          </div>
          <span class="pill pill--alert">Expand Reference</span>
        </summary>
        <div class="ref-details-body">
          ${renderDocSections(DATA.docs.extendedAddendum)}
          ${renderDocSections(DATA.docs.scenarioBible)}
        </div>
      </details>
    `;

    return wrapWorkspace(tocItems, mainHtml);
  }

  /* ------------------------------------------------------------------------
     Participant View
     ------------------------------------------------------------------------ */

  function renderParticipantView(ed) {
    const docKey =
      ed.id === 'express'
        ? 'expressParticipant'
        : ed.id === 'standard'
          ? 'standardParticipant'
          : 'extendedParticipant';
    const doc = DATA.docs[docKey];

    const tocItems = [
      { id: `${doc.key}-overview`, label: 'Briefing Overview' },
      ...doc.sections.map((s) => ({ id: s.id, label: s.title })),
      { id: 'sec-participant-exhibits', label: `Exhibits & Worksheet (${ed.assets.participant.length})` },
    ];

    const deadlineFact =
      ed.id === 'extended'
        ? '2:30 Brief · 4:00 Statement · 4:05 Lock'
        : ed.id === 'express'
          ? '15-min War Room · Lock at 19:00'
          : '25-min War Room · Lock at 45:00';

    const mainHtml = `
      <section class="dossier-header">
        <div class="dossier-meta-row">
          <div class="dossier-badges">
            <span class="pill">Operational Task Force</span>
            <span class="pill pill--gold">${escapeHtml(ed.name)} · ${escapeHtml(ed.duration)}</span>
            <span class="pill pill--alert">Deadline: 5:00 PM</span>
          </div>
        </div>
        <h1 class="dossier-title">Crisis Briefing: “${escapeHtml(DATA.meta.title)}”</h1>
        <p class="dossier-lead">You are the Operational Task Force for <strong>${escapeHtml(DATA.meta.brand)}</strong>. Review the situation, inspect your exhibits, and prepare your deliverables for the Owner.</p>
        <div class="quick-facts-bar">
          <div class="quick-fact"><span class="quick-fact-label">Walk-In Inventory</span><span class="quick-fact-val">$40,000 sunk</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Weekend Revenue</span><span class="quick-fact-val">$200,000 (1,130 covers)</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Deliverables</span><span class="quick-fact-val">${escapeHtml(ed.deliverablesCount)}</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Clock</span><span class="quick-fact-val">${escapeHtml(deadlineFact)}</span></div>
        </div>
      </section>

      ${renderDocSections(doc)}

      <section class="panel panel--warm" id="sec-participant-exhibits">
        <p class="panel-eyebrow">Dossier &amp; Printable Materials</p>
        <h2 class="panel-title">Exhibits, Briefing &amp; Team Worksheet</h2>
        <p class="panel-desc">Open any exhibit directly in your browser or download the print-ready US Letter PDF.</p>
        ${renderAssetsList(ed.assets.participant, false)}
      </section>
    `;

    return wrapWorkspace(tocItems, mainHtml);
  }

  /* ------------------------------------------------------------------------
     Role Player (The Owner) View
     ------------------------------------------------------------------------ */

  function renderOwnerView(ed) {
    const docKey =
      ed.id === 'express'
        ? 'expressOwner'
        : ed.id === 'standard'
          ? 'standardOwner'
          : 'extendedOwner';
    const doc = DATA.docs[docKey];
    const includeBase = ed.id !== 'standard';

    const tocItems = [
      { id: `${doc.key}-overview`, label: 'Owner Overview' },
      ...doc.sections.map((s) => ({ id: s.id, label: s.title })),
      ...(includeBase ? [{ id: 'sec-base-owner-ref', label: 'Base Persona & Backstory' }] : []),
      { id: 'sec-owner-bible-ref', label: 'Scenario Bible (Reference)' },
    ];

    const mainHtml = `
      <div class="confidential-banner">
        <div class="confidential-banner-text">
          <strong>Confidential · Role Player Only</strong>
          You play Dana, Founder &amp; Owner of Bleu Hen Hospitality Group. Keep this briefing private from Task Force participants.
        </div>
        <button type="button" class="btn btn--sm" id="btn-reset-checks">Reset Checklists</button>
      </div>

      <section class="dossier-header dossier-header--owner">
        <div class="dossier-meta-row">
          <div class="dossier-badges">
            <span class="pill pill--gold">Role Player · The Owner (Dana)</span>
            <span class="pill">${escapeHtml(ed.name)} · ${escapeHtml(ed.duration)}</span>
          </div>
        </div>
        <h1 class="dossier-title">Role Player Briefing: The Owner</h1>
        <p class="dossier-lead">${escapeHtml(DATA.roles.owner.summary)}</p>
        <div class="quick-facts-bar">
          <div class="quick-fact"><span class="quick-fact-label">Your Exposure</span><span class="quick-fact-val">$1.8M personal loan guarantee</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Gauntlet Slot</span><span class="quick-fact-val">${escapeHtml(ed.pitchFormat)}</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Core Rule</span><span class="quick-fact-val">Interrupt early · Never give an answer</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Cold-Calls</span><span class="quick-fact-val">${ed.id === 'extended' ? '3+ non-spokespeople' : '2+ non-spokespeople'}</span></div>
        </div>
      </section>

      ${renderDocSections(doc)}

      ${
        includeBase
          ? `
        <details class="ref-details" id="sec-base-owner-ref">
          <summary>
            <div>
              <strong>Full Base Owner Persona &amp; Core 6 Pressure Questions</strong>
              <div style="font-size:13px;color:var(--muted)">Complete backstory, voice examples, rules of engagement, and quick reference from Standard Owner Briefing</div>
            </div>
            <span class="pill pill--gold">Expand Base Briefing</span>
          </summary>
          <div class="ref-details-body">
            ${renderDocSections(DATA.docs.standardOwner)}
          </div>
        </details>
      `
          : ''
      }

      <details class="ref-details" id="sec-owner-bible-ref">
        <summary>
          <div>
            <strong>Scenario Bible${ed.id === 'extended' ? ' & Extended Addendum' : ''} (Shared Canon)</strong>
            <div style="font-size:13px;color:var(--muted)">Consistent names, numbers, and spoiler-shielded hidden truth</div>
          </div>
          <span class="pill pill--alert">Expand Canon</span>
        </summary>
        <div class="ref-details-body">
          ${renderDocSections(DATA.docs.scenarioBible)}
          ${ed.id === 'extended' ? renderDocSections(DATA.docs.extendedAddendum) : ''}
        </div>
      </details>
    `;

    return wrapWorkspace(tocItems, mainHtml);
  }

  /* ------------------------------------------------------------------------
     Facilitator View
     ------------------------------------------------------------------------ */

  function renderFacilitatorView(ed) {
    const docKey =
      ed.id === 'express'
        ? 'expressFacilitator'
        : ed.id === 'standard'
          ? 'standardFacilitator'
          : 'extendedFacilitator';
    const doc = DATA.docs[docKey];
    const isExtended = ed.id === 'extended';

    const skipMatcher = (sec) =>
      /^Learning Objectives$/i.test(sec.title) ||
      /^Master Timeline$/i.test(sec.title) ||
      /^2\. Master Timeline$/i.test(sec.title) ||
      /^3\. Master Timeline$/i.test(sec.title);

    const replaceSection = (sec) => {
      if (!isExtended) return null;
      if (/^8\. Run Sheet/i.test(sec.title)) return renderExtendedRunSheetInteractive();
      if (/^12\. Task Force Scorecard/i.test(sec.title)) return renderExtendedScorecardInteractive();
      return null;
    };

    const afterSection = (sec) => {
      if (isExtended && /^10\. The Article/i.test(sec.title)) {
        return renderExtendedArticleBuilder();
      }
      return null;
    };

    const guideToc = [];
    for (const s of doc.sections) {
      if (skipMatcher(s)) continue;
      if (isExtended && /^8\. Run Sheet/i.test(s.title)) {
        guideToc.push({ id: 'sec-extended-runsheet', label: '8. Run Sheet (Interactive · 25)' });
      } else if (isExtended && /^12\. Task Force Scorecard/i.test(s.title)) {
        guideToc.push({ id: 'sec-interactive-scorecard', label: '12. Task Force Scorecard' });
      } else {
        guideToc.push({ id: s.id, label: s.title });
        if (isExtended && /^10\. The Article/i.test(s.title)) {
          guideToc.push({ id: 'sec-article-builder', label: '↳ Interactive 5:00 PM Article' });
        }
      }
    }

    const tocItems = [
      { id: 'sec-learning-objectives', label: 'Learning Objectives' },
      { id: 'sec-master-timings', label: 'Master Timings & Live Clock' },
      { id: 'sec-extra-assets', label: 'Extra Assets & Print Packs' },
      { divider: 'Facilitator Guide' },
      ...guideToc,
      { divider: 'Canon & Secrets' },
      { id: 'sec-scenario-bible', label: isExtended ? 'Scenario Bible & Addendum' : 'Scenario Bible' },
    ];

    const mainHtml = `
      <div class="confidential-banner">
        <div class="confidential-banner-text">
          <strong>Confidential · Facilitator Command</strong>
          Contains injects, learning objectives, timings, and hidden-truth secrets. Never project this view to participants.
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn--sm" id="btn-reset-checks">Reset Checklists</button>
          <button type="button" class="btn btn--sm" data-nav-role="participant">Preview Participant View</button>
        </div>
      </div>

      <section class="dossier-header dossier-header--facilitator">
        <div class="dossier-meta-row">
          <div class="dossier-badges">
            <span class="pill pill--alert">Facilitator Command</span>
            <span class="pill pill--gold">${escapeHtml(ed.name)} Edition · ${escapeHtml(ed.duration)}</span>
          </div>
        </div>
        <h1 class="dossier-title">Facilitator Guide: ${escapeHtml(ed.name)} (${escapeHtml(ed.duration)})</h1>
        <p class="dossier-lead">${escapeHtml(ed.summary)}</p>
        <div class="quick-facts-bar">
          <div class="quick-fact"><span class="quick-fact-label">Teams</span><span class="quick-fact-val">${escapeHtml(ed.teams)}</span></div>
          <div class="quick-fact"><span class="quick-fact-label">War Room</span><span class="quick-fact-val">${escapeHtml(ed.prepTime)}</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Gauntlet</span><span class="quick-fact-val">${escapeHtml(ed.pitchFormat)}</span></div>
          <div class="quick-fact"><span class="quick-fact-label">Staff Needed</span><span class="quick-fact-val">${escapeHtml(ed.staffNeeded)}</span></div>
        </div>
      </section>

      ${renderLearningObjectives(ed)}
      ${renderTimingsAndClock(ed)}
      ${renderFacilitatorAssetsHub(ed)}

      ${renderDocSections(doc, { skip: skipMatcher, replace: replaceSection, after: afterSection })}

      <details class="ref-details" id="sec-scenario-bible">
        <summary>
          <div>
            <strong>Scenario Bible${isExtended ? ' & Extended Scenario Addendum' : ''} (Read First · Master Canon)</strong>
            <div style="font-size:13px;color:var(--muted)">Every name, figure, evidence trail, contract clause, and spoiler-shielded hidden truth</div>
          </div>
          <span class="pill pill--alert">Expand Scenario Bible</span>
        </summary>
        <div class="ref-details-body">
          ${renderDocSections(DATA.docs.scenarioBible)}
          ${isExtended ? renderDocSections(DATA.docs.extendedAddendum) : ''}
        </div>
      </details>
    `;

    return wrapWorkspace(tocItems, mainHtml);
  }

  function wrapWorkspace(tocItems, mainHtml) {
    const tocHtml = tocItems
      .map((item) => {
        if (item.divider) {
          return `<li class="toc-divider">${escapeHtml(item.divider)}</li>`;
        }
        return `<li><a class="toc-link" href="#${item.id}" data-toc-target="${item.id}">${escapeHtml(item.label)}</a></li>`;
      })
      .join('');

    return `
      <div class="workspace">
        <aside class="sidebar" aria-label="Briefing sections">
          <div class="sidebar-card">
            <h2 class="sidebar-heading">Contents</h2>
            <ul class="toc-list">${tocHtml}</ul>
          </div>
        </aside>
        <main id="main-content" class="briefing-main">
          <details class="mobile-toc">
            <summary>Jump to section</summary>
            <ul class="toc-list">${tocHtml}</ul>
          </details>
          ${mainHtml}
        </main>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     Interactive Behaviors & Event Wiring
     ------------------------------------------------------------------------ */

  function updateClockUi() {
    const ed = DATA.editions[state.edition];
    const elapsedEl = document.getElementById('clock-elapsed');
    const remEl = document.getElementById('clock-remaining');
    const storyEl = document.getElementById('clock-story');
    const cueEl = document.getElementById('clock-next-cue');
    const phaseEl = document.getElementById('clock-active-phase');
    const toggleBtn = document.getElementById('clock-toggle');
    if (!elapsedEl) return;

    const totalSec = ed.durationMinutes * 60;
    const elapsed = state.timer.elapsedSec;
    const elapsedMin = elapsed / 60;

    elapsedEl.textContent = formatMMSS(elapsed);
    remEl.textContent = formatMMSS(Math.max(0, totalSec - elapsed));
    if (storyEl) storyEl.textContent = computeExtendedStoryClock(elapsed);
    if (toggleBtn) toggleBtn.textContent = state.timer.running ? 'Pause' : elapsed > 0 ? 'Resume' : 'Start Session';

    // Active phase highlight
    let currentPhase = ed.timings[ed.timings.length - 1];
    document.querySelectorAll('.timeline-row').forEach((tr) => {
      const start = Number(tr.getAttribute('data-start-min'));
      const end = Number(tr.getAttribute('data-end-min'));
      const isActive = elapsedMin >= start && elapsedMin < end;
      tr.classList.toggle('is-current-phase', isActive);
      if (isActive) {
        currentPhase = ed.timings[Number(tr.getAttribute('data-phase-idx'))];
      }
    });
    if (phaseEl) {
      phaseEl.textContent =
        elapsed === 0
          ? `Ready · ${ed.timings[0].phase}`
          : elapsedMin >= ed.durationMinutes
            ? 'Session Complete'
            : `Now · ${currentPhase.phase}`;
    }

    // Next cue
    const nextCue = ed.cues.find((c) => c.min > elapsedMin);
    if (cueEl) {
      cueEl.textContent = nextCue ? nextCue.label : 'All scheduled cues completed — wrap up on time.';
    }
  }

  function updateSubtimerUi() {
    const box = document.getElementById('subtimer-container');
    const lbl = document.getElementById('subtimer-label');
    const dig = document.getElementById('subtimer-digits');
    const tog = document.getElementById('subtimer-toggle');
    if (!box) return;
    if (!state.timer.subLabel) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    lbl.textContent = state.timer.subLabel;
    dig.textContent = formatMMSS(state.timer.subRemainingSec);
    tog.textContent = state.timer.subRunning ? 'Pause' : state.timer.subRemainingSec === 0 ? 'Done' : 'Resume';
  }

  function updateDeskTimerUi() {
    const dig = document.getElementById('desk-timer-digits');
    const tog = document.getElementById('desk-timer-toggle');
    if (!dig) return;
    dig.textContent = formatMMSS(state.deskTimer.remainingSec);
    dig.style.color = state.deskTimer.remainingSec <= 15 ? '#ff9d96' : '#f4d38b';
    if (tog) {
      tog.textContent = state.deskTimer.running ? 'Pause' : 'Start 3:00 Call';
    }
  }

  function restoreChecklists() {
    const saved = loadJson(`checks:${state.edition}:${state.role}`, {});
    document.querySelectorAll('input[data-check-id]').forEach((cb) => {
      const id = cb.getAttribute('data-check-id');
      if (Object.prototype.hasOwnProperty.call(saved, id)) {
        cb.checked = Boolean(saved[id]);
      }
      cb.addEventListener('change', () => {
        const cur = loadJson(`checks:${state.edition}:${state.role}`, {});
        cur[id] = cb.checked;
        saveJson(`checks:${state.edition}:${state.role}`, cur);
      });
    });
  }

  function bindEvents() {
    const brandBtn = document.getElementById('btn-brand-home');
    if (brandBtn) {
      brandBtn.addEventListener('click', () => navigateTo('home', state.selectedEdition));
    }

    // Edition selection on Landing
    document.querySelectorAll('[data-edition]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedEdition = btn.getAttribute('data-edition');
        render();
      });
    });

    // Role launch on Landing
    document.querySelectorAll('[data-open-edition]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const edId = btn.getAttribute('data-open-edition');
        const rId = btn.getAttribute('data-open-role');
        navigateTo('briefing', edId, rId);
      });
    });

    // Topbar Switchers
    const swEd = document.getElementById('switch-edition');
    const swRole = document.getElementById('switch-role');
    if (swEd) {
      swEd.addEventListener('change', () => {
        const nextEd = swEd.value;
        const nextRole = DATA.editions[nextEd].roles.includes(state.role) ? state.role : 'participant';
        state.timer.elapsedSec = 0;
        navigateTo('briefing', nextEd, nextRole);
      });
    }
    if (swRole) {
      swRole.addEventListener('change', () => {
        navigateTo('briefing', state.edition, swRole.value);
      });
    }

    // Copy Link & Print
    const copyBtn = document.getElementById('btn-copy-link');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        copyText(buildShareUrl(state.edition, state.role), 'Direct link for this briefing copied');
      });
    }
    const printBtn = document.getElementById('btn-print-view');
    if (printBtn) {
      printBtn.addEventListener('click', () => window.print());
    }

    // Quick share link buttons inside Facilitator Assets
    document.querySelectorAll('[data-copy-url]').forEach((btn) => {
      btn.addEventListener('click', () => {
        copyText(btn.getAttribute('data-copy-url'), btn.getAttribute('data-copy-label'));
      });
    });

    // Preview Participant button
    document.querySelectorAll('[data-nav-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateTo('briefing', state.edition, btn.getAttribute('data-nav-role'));
      });
    });

    // Smooth TOC anchor clicks (prevent breaking hash route!)
    document.querySelectorAll('[data-toc-target]').forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const targetId = link.getAttribute('data-toc-target');
        const targetEl = document.getElementById(targetId);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          document.querySelectorAll('.toc-link').forEach((l) => l.classList.remove('is-active'));
          document.querySelectorAll(`[data-toc-target="${targetId}"]`).forEach((l) => l.classList.add('is-active'));
          const mobileToc = document.querySelector('.mobile-toc');
          if (mobileToc) mobileToc.open = false;
        }
      });
    });

    // Spoiler shields
    document.querySelectorAll('[data-toggle-spoiler]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.getAttribute('data-toggle-spoiler'));
        if (!target) return;
        const willShow = target.hidden;
        target.hidden = !willShow;
        btn.textContent = willShow ? 'Hide Truth' : 'Reveal Hidden Truth';
      });
    });

    // Checklists persistence & reset
    restoreChecklists();
    const resetChecks = document.getElementById('btn-reset-checks');
    if (resetChecks) {
      resetChecks.addEventListener('click', () => {
        saveJson(`checks:${state.edition}:${state.role}`, {});
        document.querySelectorAll('input[data-check-id]').forEach((cb) => (cb.checked = false));
        showToast('Checklists cleared');
      });
    }

    // Facilitator Live Session Clock
    const clockToggle = document.getElementById('clock-toggle');
    if (clockToggle) {
      updateClockUi();
      clockToggle.addEventListener('click', () => {
        if (state.timer.running) {
          clearInterval(state.timer.intervalId);
          state.timer.intervalId = null;
          state.timer.running = false;
        } else {
          state.timer.running = true;
          state.timer.intervalId = setInterval(() => {
            state.timer.elapsedSec += 1;
            updateClockUi();
          }, 1000);
        }
        updateClockUi();
      });

      document.getElementById('clock-plus').addEventListener('click', () => {
        state.timer.elapsedSec += 60;
        updateClockUi();
      });
      document.getElementById('clock-minus').addEventListener('click', () => {
        state.timer.elapsedSec = Math.max(0, state.timer.elapsedSec - 60);
        updateClockUi();
      });
      document.getElementById('clock-reset').addEventListener('click', () => {
        clearInterval(state.timer.intervalId);
        state.timer.intervalId = null;
        state.timer.running = false;
        state.timer.elapsedSec = 0;
        updateClockUi();
      });

      // Subtimer presets
      document.querySelectorAll('[data-subtimer-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const preset = DATA.editions[state.edition].timerPresets[Number(btn.getAttribute('data-subtimer-idx'))];
          if (!preset) return;
          if (state.timer.subIntervalId) clearInterval(state.timer.subIntervalId);
          state.timer.subLabel = preset.label;
          state.timer.subRemainingSec = preset.seconds;
          state.timer.subRunning = true;
          state.timer.subIntervalId = setInterval(() => {
            if (state.timer.subRemainingSec > 0) {
              state.timer.subRemainingSec -= 1;
              updateSubtimerUi();
            } else {
              clearInterval(state.timer.subIntervalId);
              state.timer.subIntervalId = null;
              state.timer.subRunning = false;
              updateSubtimerUi();
              showToast(`Time! ${preset.label} complete`);
            }
          }, 1000);
          updateSubtimerUi();
        });
      });

      const subToggle = document.getElementById('subtimer-toggle');
      if (subToggle) {
        subToggle.addEventListener('click', () => {
          if (state.timer.subRunning) {
            clearInterval(state.timer.subIntervalId);
            state.timer.subIntervalId = null;
            state.timer.subRunning = false;
          } else if (state.timer.subRemainingSec > 0) {
            state.timer.subRunning = true;
            state.timer.subIntervalId = setInterval(() => {
              if (state.timer.subRemainingSec > 0) {
                state.timer.subRemainingSec -= 1;
                updateSubtimerUi();
              } else {
                clearInterval(state.timer.subIntervalId);
                state.timer.subIntervalId = null;
                state.timer.subRunning = false;
                updateSubtimerUi();
              }
            }, 1000);
          }
          updateSubtimerUi();
        });
      }
      const subClear = document.getElementById('subtimer-clear');
      if (subClear) {
        subClear.addEventListener('click', () => {
          if (state.timer.subIntervalId) clearInterval(state.timer.subIntervalId);
          state.timer.subIntervalId = null;
          state.timer.subRunning = false;
          state.timer.subLabel = null;
          updateSubtimerUi();
        });
      }
    }

    // Resource Desk 3-Min Call Timer
    const deskToggle = document.getElementById('desk-timer-toggle');
    if (deskToggle) {
      updateDeskTimerUi();
      const startDeskCountdown = (seconds) => {
        if (state.deskTimer.intervalId) clearInterval(state.deskTimer.intervalId);
        if (typeof seconds === 'number') state.deskTimer.remainingSec = seconds;
        state.deskTimer.running = true;
        state.deskTimer.intervalId = setInterval(() => {
          if (state.deskTimer.remainingSec > 0) {
            state.deskTimer.remainingSec -= 1;
            updateDeskTimerUi();
            if (state.deskTimer.remainingSec === 15) {
              showToast('15 seconds left — say "I have to go."');
            }
          } else {
            clearInterval(state.deskTimer.intervalId);
            state.deskTimer.intervalId = null;
            state.deskTimer.running = false;
            updateDeskTimerUi();
            showToast('Call time expired');
          }
        }, 1000);
        updateDeskTimerUi();
      };

      deskToggle.addEventListener('click', () => {
        if (state.deskTimer.running) {
          clearInterval(state.deskTimer.intervalId);
          state.deskTimer.intervalId = null;
          state.deskTimer.running = false;
          updateDeskTimerUi();
        } else {
          startDeskCountdown(state.deskTimer.remainingSec === 0 ? 180 : undefined);
        }
      });
      document.getElementById('desk-timer-90').addEventListener('click', () => startDeskCountdown(90));
      document.getElementById('desk-timer-reset').addEventListener('click', () => {
        if (state.deskTimer.intervalId) clearInterval(state.deskTimer.intervalId);
        state.deskTimer.intervalId = null;
        state.deskTimer.running = false;
        state.deskTimer.remainingSec = 180;
        updateDeskTimerUi();
      });
    }

    // Extended Run Sheet Filters & Delivered Checkboxes
    document.querySelectorAll('[data-event-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.eventFilter = btn.getAttribute('data-event-filter');
        const sec = document.getElementById('sec-extended-runsheet');
        if (sec) {
          sec.outerHTML = renderExtendedRunSheetInteractive();
          bindExtendedDynamicHandlers();
        }
      });
    });

    // Resource Desk Filters
    document.querySelectorAll('[data-desk-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.deskFilter = btn.getAttribute('data-desk-filter');
        const y = window.scrollY;
        render();
        window.scrollTo({ top: y, behavior: 'instant' });
      });
    });

    bindExtendedDynamicHandlers();
  }

  function bindExtendedDynamicHandlers() {
    // Run sheet filters & checkboxes (re-bindable after filter swap)
    document.querySelectorAll('[data-event-filter]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        state.eventFilter = btn.getAttribute('data-event-filter');
        const sec = document.getElementById('sec-extended-runsheet');
        if (sec) {
          sec.outerHTML = renderExtendedRunSheetInteractive();
          bindExtendedDynamicHandlers();
        }
      });
    });

    document.querySelectorAll('[data-event-check]').forEach((cb) => {
      if (cb.dataset.bound) return;
      cb.dataset.bound = '1';
      cb.addEventListener('change', () => {
        const code = cb.getAttribute('data-event-check');
        const map = loadJson('extended-events-done', {});
        map[code] = cb.checked;
        saveJson('extended-events-done', map);
        const card = cb.closest('.event-card');
        if (card) card.classList.toggle('is-done', cb.checked);
      });
    });

    const resetEvents = document.getElementById('btn-reset-events');
    if (resetEvents && !resetEvents.dataset.bound) {
      resetEvents.dataset.bound = '1';
      resetEvents.addEventListener('click', () => {
        saveJson('extended-events-done', {});
        const sec = document.getElementById('sec-extended-runsheet');
        if (sec) {
          sec.outerHTML = renderExtendedRunSheetInteractive();
          bindExtendedDynamicHandlers();
        }
        showToast('Run sheet marks reset');
      });
    }

    // Article Builder live updates
    const artA = document.getElementById('art-team-a');
    if (artA && !artA.dataset.bound) {
      artA.dataset.bound = '1';
      const ids = ['art-team-a', 'art-team-b', 'art-declined-a', 'art-nowarn-a', 'art-scrub-a', 'art-declined-b', 'art-nowarn-b', 'art-scrub-b'];
      const syncArticle = () => {
        const payload = {
          teamA: document.getElementById('art-team-a').value,
          teamB: document.getElementById('art-team-b').value,
          declinedA: document.getElementById('art-declined-a').checked,
          noWarnA: document.getElementById('art-nowarn-a').checked,
          scrubbedA: document.getElementById('art-scrub-a').checked,
          declinedB: document.getElementById('art-declined-b').checked,
          noWarnB: document.getElementById('art-nowarn-b').checked,
          scrubbedB: document.getElementById('art-scrub-b').checked,
        };
        saveJson('extended-article', payload);

        const buildBlock = (label, stmt, noWarn, declined, scrubbed) => {
          const lines = [];
          if (declined) {
            lines.push(`<div class="article-quote-insert"><strong>${label}:</strong> Bleu Hen declined to comment on the record.</div>`);
          } else {
            const displayStmt = stmt.trim()
              ? `“${escapeHtml(stmt.trim())}”`
              : '<em>[Insert team’s on-the-record Deliverable 4 statement verbatim]</em>';
            lines.push(`<div class="article-quote-insert"><strong>Bleu Hen’s response (${label}), on the record:</strong> ${displayStmt}</div>`);
          }
          if (noWarn) {
            lines.push(
              `<div class="article-trap-line"><strong>${label} (T4 — Prior Warning):</strong> A sous chef at the Riverfront kitchen told the <em>Dispatch</em> she photographed a second label on a delivery box on Tuesday and sent it to her chef. “I told them,” she said.</div>`
            );
          }
          if (scrubbed) {
            lines.push(
              `<div class="article-trap-line"><strong>${label} (T1 — Website Scrub):</strong> Web archive records show Bleu Hen’s website changed the word “local” to “seasonal” on its menus this afternoon.</div>`
            );
          }
          return lines.join('');
        };

        const inserts = document.getElementById('article-dynamic-inserts');
        if (inserts) {
          inserts.innerHTML =
            buildBlock('Table A', payload.teamA, payload.noWarnA, payload.declinedA, payload.scrubbedA) +
            buildBlock('Table B', payload.teamB, payload.noWarnB, payload.declinedB, payload.scrubbedB);
        }
      };

      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', syncArticle);
      });
    }

    // Scorecard click handlers
    document.querySelectorAll('[data-score-team]').forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => {
        const team = btn.getAttribute('data-score-team');
        const num = Number(btn.getAttribute('data-score-num'));
        const val = Number(btn.getAttribute('data-score-val'));
        const scores = loadJson('extended-scores', { A: {}, B: {} });
        if (!scores[team]) scores[team] = {};
        scores[team][num] = val;
        saveJson('extended-scores', scores);

        document
          .querySelectorAll(`[data-score-team="${team}"][data-score-num="${num}"]`)
          .forEach((b) => b.classList.toggle('is-active', Number(b.getAttribute('data-score-val')) === val));

        const sum = (t) => Object.values(scores[t] || {}).reduce((acc, v) => acc + (typeof v === 'number' ? v : 0), 0);
        const totA = document.getElementById('score-total-a');
        const totB = document.getElementById('score-total-b');
        if (totA) totA.textContent = String(sum('A'));
        if (totB) totB.textContent = String(sum('B'));
      });
    });

    const resetScores = document.getElementById('btn-reset-scores');
    if (resetScores && !resetScores.dataset.bound) {
      resetScores.dataset.bound = '1';
      resetScores.addEventListener('click', () => {
        saveJson('extended-scores', { A: {}, B: {} });
        document.querySelectorAll('[data-score-team]').forEach((b) => b.classList.remove('is-active'));
        const totA = document.getElementById('score-total-a');
        const totB = document.getElementById('score-total-b');
        if (totA) totA.textContent = '0';
        if (totB) totB.textContent = '0';
        showToast('Scorecard cleared');
      });
    }
  }

  /* ------------------------------------------------------------------------
     Main Render Loop
     ------------------------------------------------------------------------ */

  function updateDocumentTitle() {
    if (state.view === 'home') {
      document.title = `${DATA.meta.title} — ${DATA.meta.brand}`;
      return;
    }
    const ed = DATA.editions[state.edition];
    const role = DATA.roles[state.role];
    document.title = `${role.shortName} · ${ed.name} (${ed.duration}) — ${DATA.meta.title}`;
  }

  function renderFooter() {
    const isLanding = state.view === 'home';
    return `
      <footer class="site-footer${isLanding ? ' site-footer--narrow' : ''}">
        <div class="site-footer-inner">
          <span class="site-footer-disclaimer">${escapeHtml(DATA.meta.disclaimer)}</span>
          <span class="site-footer-credit">
            Created by <a href="https://ericchang.dev" target="_blank" rel="noopener">Eric Chang</a>
            · <a href="https://ericchang.dev" target="_blank" rel="noopener">ericchang.dev</a>
          </span>
        </div>
      </footer>
    `;
  }

  function render() {
    const app = document.getElementById('app');
    if (!app) return;

    let bodyHtml = '';
    if (state.view === 'home') {
      bodyHtml = renderLanding();
    } else {
      const ed = DATA.editions[state.edition];
      if (state.role === 'participant') bodyHtml = renderParticipantView(ed);
      else if (state.role === 'owner') bodyHtml = renderOwnerView(ed);
      else if (state.role === 'desk' && ed.id === 'extended') bodyHtml = renderDeskView();
      else bodyHtml = renderFacilitatorView(ed);
    }

    app.innerHTML = renderTopbar() + bodyHtml + renderFooter();
    updateDocumentTitle();
    bindEvents();
  }

  window.addEventListener('hashchange', () => {
    stopAllTimers();
    state.timer.elapsedSec = 0;
    parseRoute();
    render();
  });

  parseRoute();
  render();
})();
