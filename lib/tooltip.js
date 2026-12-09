import { el, padMapId, normalizeAssetPath, makeEquipStatLine, makeEquipReqLine, toItemThumbPath, makeElementBadge } from './utils.js';
import { getMobThumbUrl, getMapUrl } from './data.js';
import { describeElements, parseElementsValue } from './constants.js';

let _tooltip = null;
function getTooltip() {
  if (!_tooltip) {
    _tooltip = el('div', { className: 'item-tooltip', id: 'craft-item-tooltip' });
    document.body.appendChild(_tooltip);
    installGlobalDismiss();
  }
  return _tooltip;
}

// Hover tooltips are shown on mouseenter, which touch browsers synthesize on
// tap *without* a matching mouseleave (and on iOS often without a click
// either). Without this, a tapped tooltip sticks around while scrolling and
// across tab switches. Dismiss the tooltip on anything that invalidates the
// hover: any scroll (capture catches scrollable containers too, not just the
// window), viewport changes, tapping anywhere, Escape, and page hide.
let _dismissInstalled = false;
function installGlobalDismiss() {
  if (_dismissInstalled) return;
  _dismissInstalled = true;
  const hide = () => hideItemTooltip();
  document.addEventListener('scroll', hide, { capture: true, passive: true });
  window.addEventListener('resize', hide);
  window.addEventListener('orientationchange', hide);
  // pointerdown fires before the tap-synthesized mouseenter, so hiding here
  // still lets a tap on a new anchor show its tooltip right after.
  document.addEventListener('pointerdown', hide, { capture: true, passive: true });
  document.addEventListener('touchmove', hide, { capture: true, passive: true });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  window.addEventListener('hashchange', hide);
  window.addEventListener('pagehide', hide);
}

function positionTooltip(tip, e) {
  tip.style.left = '0px';
  tip.style.top = '0px';
  tip.style.visibility = 'hidden';
  tip.classList.add('visible');

  const vpW = window.innerWidth;
  const vpH = window.innerHeight;
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  const offset = 12;

  let x = e.clientX + offset;
  let y = e.clientY + offset;
  if (x + tw > vpW - 8) x = e.clientX - tw - offset;
  if (y + th > vpH - 8) y = e.clientY - th - offset;

  // Fixed positioning: viewport coords, no scroll offsets. An absolutely
  // positioned tooltip parked at scrollY + clientY would inflate the
  // document's scrollable overflow even while hidden (opacity:0).
  tip.style.left = `${Math.max(8, Math.min(x, vpW - tw - 8))}px`;
  tip.style.top = `${Math.max(8, Math.min(y, vpH - th - 8))}px`;
  tip.style.visibility = '';
}

// "Changes this patch" rows, shared by the item and map tooltips. A field
// carrying `wordDiff` ([op, text] pairs from the patch notes tab) is long
// prose: it renders under its label as one paragraph with the edits marked,
// instead of the full old paragraph struck through beside the full new one.
const MAX_TIP_CHANGES = 8;
function appendChangeRows(tip, changesDiv, changeRows) {
  let wide = false;
  changeRows.slice(0, MAX_TIP_CHANGES).forEach((field) => {
    if (Array.isArray(field.wordDiff)) {
      wide = true;
      const block = el('div', { className: 'item-tooltip-change item-tooltip-change-text' });
      block.appendChild(el('span', { className: 'item-tooltip-change-label', textContent: field.label }));
      const para = el('div', { className: 'item-tooltip-worddiff' });
      field.wordDiff.forEach(([op, text]) => {
        if (op === '=') para.appendChild(document.createTextNode(text));
        else para.appendChild(el(op === '-' ? 'del' : 'ins', { textContent: text }));
      });
      block.appendChild(para);
      changesDiv.appendChild(block);
      return;
    }
    const row = el('div', { className: 'item-tooltip-change' });
    row.appendChild(el('span', { className: 'item-tooltip-change-label', textContent: field.label }));
    const value = el('span', { className: 'item-tooltip-change-value' });
    if (field.added?.length || field.removed?.length) {
      const parts = [];
      if (field.added?.length) parts.push(`+${field.added.length}`);
      if (field.removed?.length) parts.push(`−${field.removed.length}`);
      value.appendChild(el('span', { textContent: parts.join(' ') }));
    } else {
      const before = field.before ?? '-';
      const after = field.after ?? '-';
      value.appendChild(el('span', { className: 'item-tooltip-old', textContent: String(before) }));
      value.appendChild(document.createTextNode(' → '));
      value.appendChild(el('span', { className: 'item-tooltip-new', textContent: String(after) }));
    }
    row.appendChild(value);
    changesDiv.appendChild(row);
  });
  if (changeRows.length > MAX_TIP_CHANGES) {
    changesDiv.appendChild(el('div', {
      className: 'item-tooltip-changes-more',
      textContent: `+${changeRows.length - MAX_TIP_CHANGES} more`,
    }));
  }
  tip.classList.toggle('item-tooltip-wide', wide);
}

export function showItemTooltip(e, itemData, changes = null) {
  if (!itemData) return;
  const tip = getTooltip();
  tip.innerHTML = '';
  tip.classList.remove('mob-tooltip', 'portal-tooltip', 'item-tooltip-wide');

  const header = el('div', { className: 'item-tooltip-header' });
  // Records carrying an explicit thumbnail (beauty, cash shop) use it;
  // plain item records fall back to the id-derived asset path.
  const thumbSrc = itemData.thumbnail
    ? normalizeAssetPath(itemData.thumbnail)
    : toItemThumbPath(itemData.id);
  if (thumbSrc) {
    const img = el('img', { className: 'item-tooltip-thumb', loading: 'lazy' });
    img.src = normalizeAssetPath(thumbSrc);
    img.addEventListener('error', () => img.remove(), { once: true });
    img.addEventListener('load', () => { if (img.naturalWidth === 0) img.remove(); }, { once: true });
    header.appendChild(img);
  }
  const nameWrap = el('div', { className: 'tooltip-name-wrap' });
  nameWrap.appendChild(el('span', { className: 'item-tooltip-name', textContent: itemData.name }));
  const equipType = itemData.weapon_type || (itemData.category === 'Equipment' ? itemData.sub_category : null);
  if (equipType) {
    nameWrap.appendChild(el('span', { className: 'equip-type-badge', textContent: equipType }));
  }
  header.appendChild(nameWrap);
  tip.appendChild(header);

  // Patch changes, same contract as the mob tooltip: when a change list is
  // present the tooltip shows identity + changes only, since the live
  // description and stat lines would duplicate the before → after rows.
  const changeRows = Array.isArray(changes) ? changes.filter((f) => f && f.label) : [];

  if (changeRows.length) {
    const changesDiv = el('div', { className: 'item-tooltip-changes' });
    changesDiv.appendChild(el('div', {
      className: 'item-tooltip-changes-label',
      textContent: 'Changes this patch',
    }));
    appendChangeRows(tip, changesDiv, changeRows);
    tip.appendChild(changesDiv);
    positionTooltip(tip, e);
    tip.classList.add('visible');
    return;
  }

  if (itemData.description) {
    tip.appendChild(el('p', { className: 'item-tooltip-desc', textContent: itemData.description }));
  }

  let hasContent = !!itemData.description;

  if (itemData.category === 'Equipment') {
    const statLine = makeEquipStatLine(itemData);
    if (statLine) { tip.appendChild(statLine); hasContent = true; }
    const reqLine = makeEquipReqLine(itemData);
    if (reqLine) { tip.appendChild(reqLine); hasContent = true; }
  }

  if (!hasContent) {
    tip.appendChild(el('span', { className: 'item-tooltip-desc', textContent: 'No details available.' }));
  }

  positionTooltip(tip, e);
  tip.classList.add('visible');
}

export function hideItemTooltip() {
  if (_tooltip) {
    _tooltip.classList.remove('visible', 'mob-tooltip', 'portal-tooltip', 'item-tooltip-wide');
  }
  // The formulas status tooltip is a separate body-level div; a tab switch or
  // scroll that dismisses this one must dismiss that one too.
  document.querySelector('.formula-status-tooltip.visible')?.classList.remove('visible');
}

export function showMobTooltip(e, mobData, changes = null) {
  if (!mobData) return;
  const tip = getTooltip();
  tip.innerHTML = '';
  tip.classList.remove('portal-tooltip', 'item-tooltip-wide');
  tip.classList.add('mob-tooltip');

  // ── Header ───────────────────────────────────────────────────
  const header = el('div', { className: 'mob-tooltip-header' });
  const thumbSrc = getMobThumbUrl(mobData.thumbnail);
  if (thumbSrc) {
    const img = el('img', { className: 'mob-tooltip-img', loading: 'lazy' });
    img.src = thumbSrc;
    img.addEventListener('error', () => img.remove(), { once: true });
    img.addEventListener('load', () => { if (img.naturalWidth === 0) img.remove(); }, { once: true });
    header.appendChild(img);
  }
  const headerText = el('div', { className: 'mob-tooltip-header-text' });
  headerText.appendChild(el('span', { className: 'mob-tooltip-name', textContent: mobData.name }));
  if (mobData.level != null) {
    headerText.appendChild(el('span', { className: 'mob-tooltip-level', textContent: `Lv. ${mobData.level}` }));
  }
  if (mobData.is_boss) {
    headerText.appendChild(el('span', { className: 'badge badge-boss mob-tooltip-boss', textContent: 'BOSS' }));
  }
  header.appendChild(headerText);
  tip.appendChild(header);

  const changeRows = Array.isArray(changes) ? changes.filter((f) => f && f.label) : [];

  // ── Stat groups ───────────────────────────────────────────────
  // Skipped when a change list is present (Patch Notes changed mobs): the
  // live values would just duplicate the before → after rows below.
  const showLiveStats = changeRows.length === 0;
  const baseStats = (showLiveStats ? [
    ['HP',  mobData.hp  != null ? mobData.hp.toLocaleString()  : null],
    ['EXP', mobData.exp != null ? mobData.exp.toLocaleString() : null],
  ] : []).filter(([, v]) => v != null);

  const combatStats = (showLiveStats ? [
    ['P.ATK', mobData.PADamage],
    ['M.ATK', mobData.MADamage],
    ['P.DEF', mobData.PDDamage],
    ['M.DEF', mobData.MDDamage],
    ['AVOID', mobData.eva],
  ] : []).filter(([, v]) => v != null && v !== 0);

  function makeStatGroup(rows) {
    const grid = el('div', { className: 'mob-tooltip-stat-grid' });
    rows.forEach(([label, value]) => {
      grid.appendChild(el('span', { className: 'mob-tooltip-stat-label', textContent: label }));
      grid.appendChild(el('span', { className: 'mob-tooltip-stat-value', textContent: value }));
    });
    return grid;
  }

  const hasBase   = baseStats.length > 0;
  const hasCombat = combatStats.length > 0;

  if (hasBase || hasCombat) {
    const body = el('div', { className: 'mob-tooltip-body' });
    if (hasBase)   body.appendChild(makeStatGroup(baseStats));
    if (hasBase && hasCombat) body.appendChild(el('div', { className: 'mob-tooltip-divider' }));
    if (hasCombat) body.appendChild(makeStatGroup(combatStats));
    tip.appendChild(body);
  }

  // ── Elemental resistances ─────────────────────────────────────
  // Also skipped with a change list: unchanged elements are current-state
  // noise next to the diff, and changed ones are covered by its counts.
  const elemEntries = showLiveStats ? describeElements(mobData.elements) : [];
  if (elemEntries.length) {
    const elemDiv = el('div', { className: 'mob-tooltip-elements' });
    elemEntries.forEach((elem) => elemDiv.appendChild(makeElementBadge(elem)));
    tip.appendChild(elemDiv);
  }

  // ── Patch changes ───────────────────────────────────────────────
  // Optional before → after list supplied by the Patch Notes tab, so a
  // changed mob's tooltip answers "what changed" without opening the row.
  // Scalar fields read "HP: 84,740 → 86,400"; set-valued fields (spawn maps)
  // summarize as "+1 −0".
  if (changeRows.length) {
    const changesDiv = el('div', { className: 'mob-tooltip-changes' });
    changesDiv.appendChild(el('div', {
      className: 'mob-tooltip-changes-label',
      textContent: 'Changes this patch',
    }));
    const grid = el('div', { className: 'mob-tooltip-stat-grid' });
    const MAX_TIP_CHANGES = 8;
    changeRows.slice(0, MAX_TIP_CHANGES).forEach((field) => {
      grid.appendChild(el('span', { className: 'mob-tooltip-stat-label', textContent: field.label }));
      const value = el('span', { className: 'mob-tooltip-stat-value' });
      const isElements = (field.field === 'elements' || field.label === 'Elements')
        && !(field.added?.length || field.removed?.length);
      const bMap = isElements ? parseElementsValue(field.before) : null;
      const aMap = isElements ? parseElementsValue(field.after) : null;
      const beforeElems = bMap !== null && aMap !== null ? describeElements(bMap) : null;
      const afterElems = bMap !== null && aMap !== null ? describeElements(aMap) : null;
      if (field.added?.length || field.removed?.length) {
        const parts = [];
        if (field.added?.length) parts.push(`+${field.added.length}`);
        if (field.removed?.length) parts.push(`−${field.removed.length}`);
        value.appendChild(el('span', { textContent: parts.join(' ') }));
      } else if (beforeElems && afterElems && (beforeElems.length || afterElems.length)) {
        value.classList.add('mob-tooltip-elem-diff');
        value.appendChild(beforeElems.length
          ? el('span', { className: 'mob-tooltip-elem-group mob-tooltip-elem-before' },
              ...beforeElems.map((elem) => makeElementBadge(elem)))
          : el('span', { className: 'mob-tooltip-old', textContent: '-' }));
        value.appendChild(el('span', { className: 'mob-tooltip-elem-arrow', textContent: '→' }));
        value.appendChild(afterElems.length
          ? el('span', { className: 'mob-tooltip-elem-group mob-tooltip-elem-after' },
              ...afterElems.map((elem) => makeElementBadge(elem)))
          : el('span', { className: 'mob-tooltip-new', textContent: '-' }));
      } else {
        const before = field.before ?? '-';
        const after = field.after ?? '-';
        value.appendChild(el('span', { className: 'mob-tooltip-old', textContent: String(before) }));
        value.appendChild(document.createTextNode(' → '));
        value.appendChild(el('span', { className: 'mob-tooltip-new', textContent: String(after) }));
      }
      grid.appendChild(value);
    });
    changesDiv.appendChild(grid);
    if (changeRows.length > MAX_TIP_CHANGES) {
      changesDiv.appendChild(el('div', {
        className: 'mob-tooltip-changes-more',
        textContent: `+${changeRows.length - MAX_TIP_CHANGES} more`,
      }));
    }
    tip.appendChild(changesDiv);
  }

  if (!changeRows.length && !hasBase && !hasCombat && !(mobData.elements && Object.keys(mobData.elements).length)) {
    tip.appendChild(el('span', { className: 'item-tooltip-desc', textContent: 'No details available.' }));
  }

  positionTooltip(tip, e);
  tip.classList.add('visible');
}

// Maps had no tooltip of their own; this reuses the portal tooltip's
// destination-map presentation (thumbnail, name, spawn chips) so a map preview
// looks the same wherever it appears.
export function showMapTooltip(e, mapData, changes = null) {
  if (!mapData || !mapData.map) return;
  const { map, mobs } = mapData;
  const tip = getTooltip();
  tip.innerHTML = '';
  tip.classList.remove('mob-tooltip', 'item-tooltip-wide');
  tip.classList.add('portal-tooltip');

  const header = el('div', { className: 'portal-tooltip-dest-header' });
  const thumbSrc = map.thumbnail || map.minimap || (map.id != null ? getMapUrl(map.id) : '');
  if (thumbSrc) {
    const img = el('img', {
      className: 'portal-tooltip-dest-thumb', loading: 'lazy',
      src: normalizeAssetPath(thumbSrc),
    });
    img.addEventListener('error', () => img.remove(), { once: true });
    header.appendChild(img);
  }
  header.appendChild(el('span', {
    className: 'portal-tooltip-dest-name',
    textContent: map.name || `Map #${map.id}`,
  }));
  tip.appendChild(header);

  const context = [map.region, map.street_name].filter(Boolean).join(' · ');
  if (context) {
    tip.appendChild(el('div', { className: 'portal-tooltip-dest-label', textContent: context }));
  }

  if (mobs && mobs.length) {
    tip.appendChild(el('div', { className: 'portal-tooltip-mobs-label', textContent: 'Mob spawns:' }));
    const list = el('div', { className: 'portal-tooltip-mob-list' });
    mobs.forEach((mob) => {
      const chip = el('div', { className: 'portal-tooltip-mob-chip' });
      if (mob.thumbnail) {
        chip.appendChild(el('img', {
          className: 'portal-tooltip-mob-img', loading: 'lazy',
          src: getMobThumbUrl(mob.thumbnail),
        }));
      }
      chip.appendChild(el('span', { textContent: mob.name || `#${mob.id}` }));
      if (mob.count > 1) {
        chip.appendChild(el('span', { className: 'text-dim', textContent: `×${mob.count}` }));
      }
      list.appendChild(chip);
    });
    tip.appendChild(list);
    } else if (!context) {
    tip.appendChild(el('span', { className: 'item-tooltip-desc', textContent: 'No details available.' }));
  }

  // Patch changes append below the context (unlike mob/item tooltips, which
  // swap their live stats out): the region and spawn list help decode diffs
  // like "+2 −1" spawn maps. Same row markup as the item tooltip section.
  const changeRows = Array.isArray(changes) ? changes.filter((f) => f && f.label) : [];
  if (changeRows.length) {
    const changesDiv = el('div', { className: 'item-tooltip-changes' });
    changesDiv.appendChild(el('div', {
      className: 'item-tooltip-changes-label',
      textContent: 'Changes this patch',
    }));
    appendChangeRows(tip, changesDiv, changeRows);
    tip.appendChild(changesDiv);
  }

  positionTooltip(tip, e);
  tip.classList.add('visible');
}

export function showPortalTooltip(e, portalData) {
  if (!portalData || !portalData.portal) return;
  const { portal, mapEntry, mobs } = portalData;
  const tip = getTooltip();
  tip.innerHTML = '';
  tip.classList.remove('item-tooltip-wide');
  tip.classList.add('portal-tooltip');

  // Header (no portal name, just a generic label)
  const header = el('div', { className: 'portal-tooltip-header' });
  tip.appendChild(header);
  if (portal.intra_map) {
    const hint = el('div', {
      className: 'portal-tooltip-intra-hint',
      textContent: portalData.showAllIntra
        ? 'Click to hide in-map teleport paths'
        : 'Click to show in-map teleport paths',
    });
    tip.appendChild(hint);
    positionTooltip(tip, e);
    tip.classList.add('visible');
    return;
  } else {
    // Inter-map: show map name, thumbnail, and mob spawns with images
    // Try to find the destination map info
    let destMap = null;
    if (portal.dest_map) {
      // Try to find the map in window._allMapsCache if available, else fallback to searching window._mapsData or nothing
      destMap = null;
      if (window._allMapsCache && typeof window._allMapsCache === 'object') {
        for (const region of window._allMapsCache.regions || []) {
          destMap = region.maps?.find(m => String(m.id) === String(portal.dest_map));
          if (destMap) break;
        }
      }
      if (!destMap && window._mapsData && typeof window._mapsData === 'object') {
        for (const region of window._mapsData.regions || []) {
          destMap = region.maps?.find(m => String(m.id) === String(portal.dest_map));
          if (destMap) break;
        }
      }
    }
    if (destMap) {
      // Map name and thumbnail
      const destHeader = el('div', { className: 'portal-tooltip-dest-header' });
      if (destMap.thumbnail || destMap.minimap) {
        destHeader.appendChild(el('img', {
          src: normalizeAssetPath(destMap.thumbnail || destMap.minimap),
          className: 'portal-tooltip-dest-thumb',
          loading: 'lazy',
        }));
      }
      destHeader.appendChild(el('span', { className: 'portal-tooltip-dest-name', textContent: destMap.name || `Map #${portal.dest_map}` }));
      tip.appendChild(destHeader);
      // Mob spawns for the destination map
      if (window._mapMobsCache && typeof window._mapMobsCache === 'object') {
        const destMobs = window._mapMobsCache[String(destMap.id)];
        if (destMobs && destMobs.length > 0) {
          tip.appendChild(el('div', { className: 'portal-tooltip-mobs-label', textContent: 'Mob spawns:' }));
          const mobList = el('div', { className: 'portal-tooltip-mob-list' });
          for (const mob of destMobs) {
            const mobChip = el('div', { className: 'portal-tooltip-mob-chip' });
            if (mob.thumbnail) {
              mobChip.appendChild(el('img', {
                src: getMobThumbUrl(mob.thumbnail),
                className: 'portal-tooltip-mob-img',
                loading: 'lazy',
              }));
            }
            mobChip.appendChild(el('span', { textContent: mob.name || `#${mob.id}` }));
            mobChip.appendChild(el('span', { className: 'text-dim', textContent: `×${mob.count}` }));
            mobList.appendChild(mobChip);
          }
          tip.appendChild(mobList);
        } 
      } else {
        tip.appendChild(el('div', { className: 'portal-tooltip-unavailable', textContent: 'Mob spawns unavailable.' }));
      }
    } else {
      tip.appendChild(el('div', { className: 'portal-tooltip-dest-label', textContent: portal.dest_name ? `To: ${portal.dest_name}` : `To: Map #${padMapId(Number(portal.dest_map))}` }));
      tip.appendChild(el('div', { className: 'portal-tooltip-unavailable', textContent: 'Destination map is not available.' }));
    }
  }

  positionTooltip(tip, e);
  tip.classList.add('visible');
}

/**
 * Hover tooltip with caller-supplied content. `buildBody` receives the tooltip
 * element and appends whatever nodes it wants; returning false skips the show.
 */
export function attachCustomTooltip(element, buildBody) {
  function show(e) {
    const tip = getTooltip();
    tip.innerHTML = '';
    tip.classList.remove('mob-tooltip', 'portal-tooltip', 'item-tooltip-wide');
    if (buildBody(tip) === false) return;
    positionTooltip(tip, e);
    tip.classList.add('visible');
  }

  element.addEventListener('mouseenter', show);
  element.addEventListener('mousemove', (e) => {
    if (_tooltip?.classList.contains('visible')) positionTooltip(_tooltip, e);
  });
  element.addEventListener('mouseleave', hideItemTooltip);
  element.addEventListener('focus', () => {
    const rect = element.getBoundingClientRect();
    show({ clientX: rect.left + rect.width / 2, clientY: rect.bottom });
  });
  element.addEventListener('blur', hideItemTooltip);
  // Tap toggles: a tap that opened the tooltip (pressed while hidden) leaves
  // it readable until the next tap/scroll, while a click on an already-open
  // tooltip (e.g. following a link on desktop) dismisses it. Without the
  // pressed-while-hidden check the tap-synthesized mouseenter + click would
  // flash the tooltip closed immediately on touch devices.
  let pressedWithTipVisible = false;
  element.addEventListener('pointerdown', () => {
    pressedWithTipVisible = !!_tooltip?.classList.contains('visible');
  }, { capture: true });
  element.addEventListener('click', () => {
    if (pressedWithTipVisible) hideItemTooltip();
  }, true);
  element.addEventListener('auxclick', hideItemTooltip, true);
}

export function attachTooltip(element, getData, type = 'item', extra = null) {
  element.addEventListener('mouseenter', (e) => {
    if (type === 'mob') showMobTooltip(e, getData(), extra);
    else if (type === 'portal') showPortalTooltip(e, getData());
    else if (type === 'map') showMapTooltip(e, getData(), extra);
    else showItemTooltip(e, getData(), extra);
  });
  element.addEventListener('mousemove', (e) => {
    if (_tooltip?.classList.contains('visible')) positionTooltip(_tooltip, e);
  });
  element.addEventListener('mouseleave', hideItemTooltip);
  // Navigation can hide or remove the hovered element without a mouseleave.
  // Tap toggles (see attachCustomTooltip): only dismiss on click when the
  // tooltip was already open at press time, so a tap that opened it doesn't
  // flash it closed immediately on touch devices.
  let pressedWithTipVisible = false;
  element.addEventListener('pointerdown', () => {
    pressedWithTipVisible = !!_tooltip?.classList.contains('visible');
  }, { capture: true });
  element.addEventListener('click', () => {
    if (pressedWithTipVisible) hideItemTooltip();
  }, true);
  element.addEventListener('auxclick', hideItemTooltip, true);
  element.addEventListener('blur', hideItemTooltip);
}
