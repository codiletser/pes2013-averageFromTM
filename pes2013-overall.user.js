// ==UserScript==
// @name         Overall Pro Evolution Soccer
// @namespace    http://tampermonkey.net/
// @version      2.2.0
// @description  Adds a "PES" rating column to Transfermarkt tables (clubs, national teams, advanced search) and a badge on player profiles, estimated from market value and age.
// @author       codiletser
// @include      /^https:\/\/www\.transfermarkt\.[a-z.]+\/.*/
// @icon         https://www.google.com/s2/favicons?sz=64&domain=transfermarkt.com
// @grant        none
// @run-at       document-idle
// @homepageURL  https://github.com/codiletser/pes2013-averageFromTM
// @updateURL    https://raw.githubusercontent.com/codiletser/pes2013-averageFromTM/main/pes2013-overall.user.js
// @downloadURL  https://raw.githubusercontent.com/codiletser/pes2013-averageFromTM/main/pes2013-overall.user.js
// ==/UserScript==

(function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * 1. MODEL
   *    EA-scale OVR estimated by regression on FC 26 ratings + Transfermarkt
   *    values (10,297 players).
   *      lv = log10(value in EUR) - 6 ; a = (age - 25) / 5
   *      h  = max(0, lv - 1.5): correction for values above ~32M EUR, where
   *           EA flattens the OVR and young stars were underestimated.
   *    Cross-validated MAE ~2.0 (~1.25 for players worth 50M EUR or more).
   * ------------------------------------------------------------------ */
  const MIN_VALUE = 25000;   // EUR: anything lower is treated as 25,000
  const MIN_AGE = 16, MAX_AGE = 42;
  const MIN_OVR = 45;

  // value in EUR (<= 0 / null = no value) + age -> EA-style OVR (45+)
  function calculateOVR(value, age) {
    if (!(value > 0)) return MIN_OVR;
    const v = Math.max(value, MIN_VALUE);
    const e = Math.min(Math.max(age, MIN_AGE), MAX_AGE);
    const lv = Math.log10(v) - 6;
    const a = (e - 25) / 5;
    const h = Math.max(0, lv - 1.5);
    const ovr = 66.913 + 7.822 * lv + 0.436 * lv * lv
      + 3.042 * a + 0.272 * a * a + 0.780 * lv * a
      + 5.445 * h - 4.231 * h * a;
    return Math.max(MIN_OVR, ovr);
  }

  // EA OVR -> PES 2013 scale (50-99+; going past 99 is intentional)
  function toPES(ovr) {
    return Math.round(((ovr - 45) / 50) * 49 + 50);
  }

  /* ------------------------------------------------------------------ *
   * 2. PARSING (independent of Transfermarkt's language / domain)
   * ------------------------------------------------------------------ */

  // "220,00 M€", "450 mil €", "€15.00m", "€800k", "15,00 Mio. €", "1,20 mil M €" -> EUR | null
  function parseValue(text) {
    if (!text) return null;
    const s = text.replace(/[ \s]+/g, ' ').trim().toLowerCase();
    const m = s.match(/(\d[\d.,]*)\s*([a-zñ.]*(?:\s+[a-zñ.]+)?)/);
    if (!m) return null;                    // "-" or any text without digits
    let num = m[1];
    const unit = (m[2] || '').replace(/[€$£\s]+/g, ' ').trim();

    // decimal separator: the last separator, unless exactly 3 digits follow it (thousands)
    const last = Math.max(num.lastIndexOf(','), num.lastIndexOf('.'));
    if (last >= 0) {
      const decimals = num.length - last - 1;
      const hasBoth = num.includes(',') && num.includes('.');
      if (hasBoth || decimals !== 3 || unit) {
        num = num.slice(0, last).replace(/[.,]/g, '') + '.' + num.slice(last + 1);
      } else {
        num = num.replace(/[.,]/g, '');
      }
    }
    const n = parseFloat(num);
    if (!isFinite(n)) return null;

    let mult = 1;
    if (/^(mil|mila|mille)\s+(m|mill|mio|mln|mi)\b/.test(unit) || /^(bn|mrd|b)\b/.test(unit)) mult = 1e9;
    else if (/^(mill|mio|mln|mi|m)\b\.?/.test(unit) || /^m$/.test(unit)) mult = 1e6;
    else if (/^(mil|mila|th|tsd|k|bin)\b\.?/.test(unit)) mult = 1e3;
    return n * mult;
  }

  // "06/05/2002 (24)" -> 24 ; "24" -> 24 ; "Jul 21, 2000 (26)" -> 26
  function parseAge(text) {
    if (!text) return null;
    const t = text.replace(/\s+/g, ' ').trim();
    let m = t.match(/\((\d{1,2})\)\s*$/);
    if (m) return +m[1];
    m = t.match(/^(\d{1,2})$/);
    return m ? +m[1] : null;
  }

  const txt = (el) => (el ? el.textContent : '');

  /* ------------------------------------------------------------------ *
   * 3. STYLE
   * ------------------------------------------------------------------ */
  function colorPES(p) {
    if (p >= 95) return 'background-color:red;color:white';
    if (p >= 90) return 'background-color:orange';
    if (p >= 85) return 'background-color:#ffe300';
    if (p >= 80) return 'background-color:yellow';
    if (p >= 75) return 'background-color:greenyellow';
    if (p >= 70) return 'background-color:#adff2f96';
    if (p >= 65) return 'background-color:#adff2f26';
    return '';
  }

  function details(value, age, ovr) {
    return 'Estimated EA OVR: ' + ovr.toFixed(1) + ' · value: ' +
      (value > 0 ? Math.round(value).toLocaleString('en-US') + ' €' : 'none') +
      ' · age: ' + age;
  }

  /* ------------------------------------------------------------------ *
   * 4. TABLES (clubs, national teams, advanced search, ...)
   * ------------------------------------------------------------------ */

  // Header text of the "Market value" column in several languages
  const RE_VALUE = /valor de mercado|market value|marktwert|valore di mercato|valeur marchande|piyasa de/i;

  function valueColumn(table, row) {
    const ths = table.querySelectorAll('thead th');
    if (ths.length && ths.length === row.cells.length) {
      for (let i = ths.length - 1; i >= 0; i--) {
        if (RE_VALUE.test(txt(ths[i]))) return i;
      }
    }
    // fallback: the cell linking to the market value history (/marktwertverlauf/)
    for (let i = row.cells.length - 1; i >= 0; i--) {
      if (row.cells[i].querySelector('a[href*="marktwertverlauf"]')) return i;
    }
    return -1;
  }

  function ageCell(row) {
    // start at 2: 0 = shirt number, 1 = name/position
    const c = row.cells;
    for (let i = 2; i < c.length; i++) {            // 1st choice: date of birth + (age)
      if (/\(\d{1,2}\)\s*$/.test(txt(c[i]).trim())) return c[i];
    }
    for (let i = 2; i < c.length; i++) {            // 2nd choice: compact view, age only
      if (/^\d{1,2}$/.test(txt(c[i]).trim()) && c[i].classList.contains('zentriert')) return c[i];
    }
    return null;
  }

  // Sorts the visible rows by PES. First click: high to low; then toggles.
  // Rows without a readable age ("–") always stay at the bottom.
  function sortByPES(table, th) {
    const tbody = table.tBodies[0];
    const dir = th.dataset.dir === 'desc' ? 'asc' : 'desc';
    th.dataset.dir = dir;
    const keyOf = (r) => {
      const v = parseFloat(r.querySelector('td.pes-ovr').dataset.ovr);
      return isNaN(v) ? null : v;
    };
    Array.from(tbody.rows)
      .filter((r) => r.querySelector('td.pes-ovr'))
      .map((r, i) => ({ r, i, k: keyOf(r) }))
      .sort((a, b) => {
        if (a.k === null || b.k === null) return a.k === b.k ? a.i - b.i : (a.k === null ? 1 : -1);
        return (dir === 'desc' ? b.k - a.k : a.k - b.k) || a.i - b.i;
      })
      .forEach((x, n) => {
        tbody.appendChild(x.r);
        x.r.classList.remove('odd', 'even');          // keep Transfermarkt's zebra striping
        x.r.classList.add(n % 2 ? 'even' : 'odd');
      });
    const arrow = th.querySelector('.pes-arrow');
    if (arrow) arrow.textContent = dir === 'desc' ? ' ▼' : ' ▲';
  }

  function processTable(table) {
    const tbody = table.tBodies[0];
    if (!tbody) return;
    const rows = Array.from(tbody.rows).filter((r) => r.querySelector('a[href*="/profil/spieler/"]'));
    if (!rows.length) return;

    const valueIdx = valueColumn(table, rows[0]);
    if (valueIdx < 0) return;                        // not a table with market values

    // header (idempotent)
    const headRow = table.querySelector('thead tr');
    if (headRow && !headRow.querySelector('th.pes-ovr')) {
      const th = document.createElement('th');
      th.className = 'zentriert pes-ovr';
      th.innerHTML = '<center>PES<span class="pes-arrow"></span></center>';
      th.title = 'PES overall estimated from market value and age. Click to sort.';
      th.style.cursor = 'pointer';
      th.style.userSelect = 'none';
      th.addEventListener('click', () => sortByPES(table, th));
      headRow.appendChild(th);
    }

    rows.forEach((row) => {
      if (row.querySelector('td.pes-ovr')) return;   // already processed

      const value = parseValue(txt(row.cells[valueIdx]));
      const ageTd = ageCell(row);
      const age = ageTd ? parseAge(txt(ageTd)) : null;

      const td = document.createElement('td');
      td.className = 'zentriert pes-ovr';

      if (age == null) {
        td.innerHTML = '<center>–</center>';
      } else {
        const ovr = calculateOVR(value, age);
        const pes = toPES(ovr);
        td.dataset.ovr = ovr;                        // sort key
        const noValue = !(value > 0);
        const style = noValue ? 'color:#888;font-style:italic' : colorPES(pes);
        td.setAttribute('style', style);
        td.title = details(value, age, ovr);
        td.innerHTML = '<center><b>' + pes + '</b></center>';
      }
      row.appendChild(td);
    });
  }

  /* ------------------------------------------------------------------ *
   * 5. SINGLE PLAYER PROFILE
   * ------------------------------------------------------------------ */
  function processProfile() {
    const wrap = document.querySelector('.data-header__market-value-wrapper');
    if (!wrap || document.querySelector('.pes-ovr-badge')) return;

    // number + currency, without the "Last update: ..." line
    const num = Array.from(wrap.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ');
    const currency = txt(wrap.querySelector('.waehrung'));
    const value = parseValue((num + ' ' + currency).trim());

    const born = document.querySelector('[itemprop="birthDate"]');
    const age = born ? parseAge(txt(born)) : null;
    if (age == null) return;

    const ovr = calculateOVR(value, age);
    const pes = toPES(ovr);
    const badge = document.createElement('div');
    badge.className = 'pes-ovr-badge';
    badge.title = details(value, age, ovr);
    badge.setAttribute('style',
      'display:inline-block;margin:6px 0 0 0;padding:2px 10px;border-radius:4px;font-weight:bold;' +
      (value > 0 ? colorPES(pes) : 'color:#888;font-style:italic'));
    badge.textContent = 'PES ' + pes;
    wrap.insertAdjacentElement('afterend', badge);
  }

  /* ------------------------------------------------------------------ *
   * 6. RUN + RE-APPLY WHEN TRANSFERMARKT REPLACES THE TABLE (AJAX)
   * ------------------------------------------------------------------ */
  function run() {
    document.querySelectorAll('table.items').forEach(processTable);
    processProfile();
  }

  let pending = null;
  function schedule() {
    if (pending) return;
    pending = setTimeout(() => { pending = null; run(); }, 80);
  }

  run();
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });

  // exposed for console testing only
  window.__pesOverall = { calculateOVR, toPES, parseValue, parseAge };
})();
