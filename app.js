(function () {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) {
    try { tg.ready(); tg.expand(); } catch (_) {}
  }
  const DATA = window.GEOGID_DATA;
  if (!DATA || !Array.isArray(DATA.locations)) {
    document.getElementById('passport-panel').innerHTML = '<p>Ошибка загрузки данных data.js.</p>';
    return;
  }
  const SPECTRUM_COLORS = {
    darkest: '#6b0f1a',
    dark: '#9b2226',
    medium_dark: '#ca6702',
    medium: '#2b547e',
    light_medium: '#4a7c59'
  };
  const sourcesById = new Map(DATA.sources.map((s) => [s.id, s.citation]));
  const collections = Array.isArray(DATA.collections) ? DATA.collections : [];
  const collectionsById = new Map(collections.map((c) => [c.id, c]));
  const allFacts = [];
  DATA.locations.forEach((loc) => {
    (loc.facts || []).forEach((text) => {
      allFacts.push({ id: allFacts.length, text, locationId: loc.id, locationName: loc.name, region: loc.country_region });
    });
  });
  (DATA.general_facts || []).forEach((text) => {
    allFacts.push({ id: allFacts.length, text, locationId: null, locationName: 'Теория и география чёрного туризма', region: 'Научный факт' });
  });

  const state = {
    search: '',
    region: 'all',
    spectrum: 'all',
    collection: 'all',
    selectedId: DATA.locations[0].id,
    dossierTab: 'passport',
    lastFactId: -1
  };
  let map = null;
  let markersLayer = null;
  const markersById = new Map();

  function esc(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function buildTxtContent(loc) {
    const p = loc.passport;
    const citations = loc.source_ids.map((id) => '[' + id + '] ' + (sourcesById.get(id) || ''));
    const lines = [
      'ГЕОГИД: ПАМЯТЬ И МАРШРУТЫ — ПОЛНАЯ ПАМЯТКА ТУРИСТА',
      'Объект № ' + loc.number + ': ' + loc.name,
      'Регион: ' + loc.country_region + ' (' + loc.macro_region_label + ')',
      'Дата события: ' + loc.tragedy_date,
      'Координаты: ' + loc.coords_display + ' (' + loc.lat + ', ' + loc.lon + ')',
      'Статус: ' + loc.current_status,
      '',
      '1. Название и географическая привязка:', p.geo, '',
      '2. Позиция в спектре Ф. Стоуна:', p.spectrum, '',
      '3. Проверенная историческая справка:', p.history, '',
      '4. Этические правила на объекте:', p.ethics, '',
      '5. Требования безопасности:', p.safety
    ];
    if (Array.isArray(loc.key_numbers) && loc.key_numbers.length) {
      lines.push('', 'КЛЮЧЕВЫЕ ЦИФРЫ:');
      loc.key_numbers.forEach((kn) => lines.push('- ' + kn.label + ': ' + kn.value));
    }
    if (Array.isArray(loc.timeline) && loc.timeline.length) {
      lines.push('', 'ХРОНОЛОГИЯ СОБЫТИЙ:');
      loc.timeline.forEach((t) => lines.push('- ' + t.period + ': ' + t.event));
    }
    if (Array.isArray(loc.facts) && loc.facts.length) {
      lines.push('', 'ИНТЕРЕСНЫЕ И МАЛОИЗВЕСТНЫЕ ФАКТЫ:');
      loc.facts.forEach((f, idx) => lines.push((idx + 1) + '. ' + f));
    }
    if (Array.isArray(loc.myths_vs_science) && loc.myths_vs_science.length) {
      lines.push('', 'МИФЫ И НАУЧНАЯ РЕАЛЬНОСТЬ:');
      loc.myths_vs_science.forEach((m) => {
        lines.push('Миф: ' + m.myth);
        lines.push('Факт: ' + m.reality);
        lines.push('');
      });
    }
    if (loc.today_and_culture) {
      lines.push('МЕСТО СЕГОДНЯ И В КУЛЬТУРЕ:', loc.today_and_culture);
    }
    lines.push('', 'Источники:', ...citations);
    return lines.join(String.fromCharCode(10)) + String.fromCharCode(10);
  }

  function downloadTxt(loc) {
    const blob = new Blob([buildTxtContent(loc)], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = loc.id + '.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function filteredLocations() {
    const q = state.search.trim().toLowerCase();
    const col = state.collection !== 'all' ? collectionsById.get(state.collection) : null;
    return DATA.locations.filter((loc) => {
      if (state.region !== 'all' && loc.macro_region !== state.region) return false;
      if (state.spectrum !== 'all' && loc.spectrum_level !== state.spectrum) return false;
      if (col && !col.location_ids.includes(loc.id)) return false;
      if (q) {
        const hay = [
          loc.name,
          loc.country_region,
          loc.passport.history,
          ...(loc.facts || [])
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderCollectionBanner() {
    const banner = document.getElementById('collection-banner');
    const col = state.collection !== 'all' ? collectionsById.get(state.collection) : null;
    if (!col) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }
    const highlights = (col.highlights || []).map((h) => '<li>' + esc(h) + '</li>').join('');
    banner.innerHTML = [
      '<strong>' + esc(col.icon) + ' ' + esc(col.title) + '</strong> — ' + esc(col.subtitle),
      '<p style="margin:6px 0 4px">' + esc(col.comparison_summary) + '</p>',
      '<ul>' + highlights + '</ul>'
    ].join('');
    banner.classList.remove('hidden');
  }

  function showRandomFact() {
    if (!allFacts.length) return;
    const pool = allFacts.length > 1 ? allFacts.filter((f) => f.id !== state.lastFactId) : allFacts;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    state.lastFactId = chosen.id;
    const banner = document.getElementById('fact-banner');
    const jumpBtn = chosen.locationId
      ? '<button id="fact-jump-btn" class="btn-ghost" type="button">📍 Открыть «' + esc(chosen.locationName) + '»</button>'
      : '';
    banner.innerHTML = [
      '<div class="fact-banner-head">',
      '<span><strong>🎲 Знаете ли вы?</strong> (' + (chosen.id + 1) + '/' + allFacts.length + ') • ' + esc(chosen.locationName) + '</span>',
      '<div class="fact-banner-actions">' + jumpBtn + '<button id="fact-next-btn" class="btn-ghost" type="button">🎲 Ещё факт</button><button id="fact-close-btn" class="btn-ghost" type="button">✕</button></div>',
      '</div>',
      '<div>' + esc(chosen.text) + '</div>'
    ].join('');
    banner.classList.remove('hidden');
    document.getElementById('fact-next-btn').addEventListener('click', showRandomFact);
    document.getElementById('fact-close-btn').addEventListener('click', () => banner.classList.add('hidden'));
    if (chosen.locationId) {
      document.getElementById('fact-jump-btn').addEventListener('click', () => {
        state.search = '';
        state.region = 'all';
        state.spectrum = 'all';
        state.collection = 'all';
        document.getElementById('search-input').value = '';
        document.getElementById('region-filter').value = 'all';
        document.getElementById('spectrum-filter').value = 'all';
        document.getElementById('collection-filter').value = 'all';
        state.dossierTab = 'facts';
        renderCollectionBanner();
        renderListAndMarkers();
        selectLocation(chosen.locationId, true);
      });
    }
  }

  function renderPassport(loc) {
    const panel = document.getElementById('passport-panel');
    if (!loc) {
      panel.innerHTML = '<p class="placeholder">Нет объектов, соответствующих выбранным фильтрам.</p>';
      return;
    }
    const p = loc.passport;
    const srcs = loc.source_ids.map((id) => '<li>[' + id + '] ' + esc(sourcesById.get(id) || '') + '</li>').join('');
    const statsHtml = (loc.key_numbers || []).length
      ? '<div class="stats-grid">' + loc.key_numbers.map((kn) =>
          '<div class="stat-chip"><div class="stat-label">' + esc(kn.label) + '</div><div class="stat-val">' + esc(kn.value) + '</div></div>'
        ).join('') + '</div>'
      : '';

    let bodyHtml = '';
    if (state.dossierTab === 'facts') {
      const timelineItems = (loc.timeline || []).map((t) =>
        '<li><strong>' + esc(t.period) + '</strong> — ' + esc(t.event) + '</li>'
      ).join('');
      const factItems = (loc.facts || []).map((f) => '<li>' + esc(f) + '</li>').join('');
      bodyHtml = [
        '<div class="passport-block"><h4>💡 Интересные и малоизвестные факты (' + (loc.facts || []).length + ')</h4><ol class="facts-list">' + factItems + '</ol></div>',
        '<div class="passport-block"><h4>⏳ Хронология ключевых событий</h4><ul class="timeline-list">' + timelineItems + '</ul></div>',
        loc.today_and_culture ? '<div class="passport-block"><h4>🌍 Место сегодня и в культуре</h4><p>' + esc(loc.today_and_culture) + '</p></div>' : ''
      ].join('');
    } else if (state.dossierTab === 'myths') {
      const mythCards = (loc.myths_vs_science || []).map((m) =>
        '<div class="myth-card"><p class="myth-line"><strong>❌ Миф:</strong> ' + esc(m.myth) + '</p><p class="fact-line"><strong>✅ Наука и факты:</strong> ' + esc(m.reality) + '</p></div>'
      ).join('');
      bodyHtml = '<div class="passport-block"><h4>🔬 Разбор мифов и научные факты</h4>' + mythCards + '</div>';
    } else {
      bodyHtml = [
        '<div class="passport-block"><h4>1. География и координаты</h4><p>' + esc(p.geo) + '</p></div>',
        '<div class="passport-block"><h4>2. Позиция в спектре Ф. Стоуна</h4><p>' + esc(p.spectrum) + '</p></div>',
        '<div class="passport-block"><h4>3. Проверенная историческая справка</h4><p>' + esc(p.history) + '</p></div>',
        '<div class="passport-block"><h4>4. Этические правила на объекте</h4><p>' + esc(p.ethics) + '</p></div>',
        '<div class="passport-block"><h4>5. Требования безопасности</h4><p>' + esc(p.safety) + '</p></div>',
        '<div class="passport-block"><h4>Статус и источники</h4><p>' + esc(loc.current_status) + '</p><ul>' + srcs + '</ul></div>'
      ].join('');
    }

    panel.innerHTML = [
      '<span class="badge ' + esc(loc.spectrum_level) + '">' + esc(loc.spectrum_label) + '</span>',
      '<h2 style="margin:8px 0 4px">' + loc.number + '. ' + esc(loc.name) + '</h2>',
      '<div class="loc-meta">' + esc(loc.country_region) + ' • ' + esc(loc.tragedy_date) + '</div>',
      statsHtml,
      '<div class="dossier-tabs">',
      '<button class="dossier-tab-btn' + (state.dossierTab === 'passport' ? ' active' : '') + '" data-dtab="passport" type="button">📋 Паспорт</button>',
      '<button class="dossier-tab-btn' + (state.dossierTab === 'facts' ? ' active' : '') + '" data-dtab="facts" type="button">💡 Факты и хронология</button>',
      '<button class="dossier-tab-btn' + (state.dossierTab === 'myths' ? ' active' : '') + '" data-dtab="myths" type="button">🔬 Мифы vs Наука</button>',
      '</div>',
      bodyHtml,
      '<button id="download-txt-btn" class="btn-primary" type="button">📄 Скачать полную памятку (.txt)</button>'
    ].join('');

    panel.querySelectorAll('.dossier-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.dossierTab = btn.dataset.dtab;
        renderPassport(loc);
      });
    });
    document.getElementById('download-txt-btn').addEventListener('click', () => downloadTxt(loc));
  }

  function selectLocation(id, panMap) {
    state.selectedId = id;
    const loc = DATA.locations.find((l) => l.id === id);
    renderPassport(loc);
    document.querySelectorAll('.loc-card').forEach((el) => {
      el.classList.toggle('selected', el.dataset.id === id);
    });
    if (panMap && map && loc) {
      map.setView([loc.lat, loc.lon], Math.max(map.getZoom(), 5));
      const marker = markersById.get(id);
      if (marker) marker.openPopup();
    }
  }

  function renderListAndMarkers() {
    const items = filteredLocations();
    if (items.length && !items.some((i) => i.id === state.selectedId)) state.selectedId = items[0].id;
    const listEl = document.getElementById('location-list');
    listEl.innerHTML = items.map((loc) => [
      '<button class="loc-card' + (loc.id === state.selectedId ? ' selected' : '') + '" data-id="' + esc(loc.id) + '" type="button">',
      '<span class="badge ' + esc(loc.spectrum_level) + '">№ ' + loc.number + '</span>',
      '<h3>' + esc(loc.name) + '</h3>',
      '<div class="loc-meta">' + esc(loc.country_region) + '<br/>' + esc(loc.coords_display) + '</div>',
      '</button>'
    ].join('')).join('') || '<p>Ничего не найдено.</p>';
    listEl.querySelectorAll('.loc-card').forEach((btn) => {
      btn.addEventListener('click', () => selectLocation(btn.dataset.id, true));
    });
    renderPassport(items.find((i) => i.id === state.selectedId) || null);
    if (markersLayer && window.L) {
      markersLayer.clearLayers();
      markersById.clear();
      items.forEach((loc) => {
        const color = SPECTRUM_COLORS[loc.spectrum_level] || '#2b547e';
        const m = window.L.circleMarker([loc.lat, loc.lon], { radius: 8, color: '#ffffff', weight: 2, fillColor: color, fillOpacity: 0.92 });
        m.bindPopup('<b>' + loc.number + '. ' + esc(loc.name) + '</b><br/>' + esc(loc.country_region));
        m.on('click', () => selectLocation(loc.id, false));
        m.addTo(markersLayer);
        markersById.set(loc.id, m);
      });
    }
  }

  function initMap() {
    if (map) return;
    const mapEl = document.getElementById('map');
    const bannerEl = document.getElementById('offline-banner');
    if (typeof window.L === 'undefined') {
      bannerEl.classList.remove('hidden');
      mapEl.classList.add('hidden');
      const leafletScript = document.getElementById('leaflet-script');
      if (leafletScript && !leafletScript.dataset.bound) {
        leafletScript.dataset.bound = '1';
        leafletScript.addEventListener('load', () => {
          initMap();
          renderListAndMarkers();
        });
      }
      return;
    }
    bannerEl.classList.add('hidden');
    mapEl.classList.remove('hidden');
    map = window.L.map('map', { worldCopyJump: true }).setView([32, 22], 2);
    map.attributionControl.setPrefix(false);
    window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Tiles &copy; Esri &mdash; OpenStreetMap contributors'
    }).addTo(map);
    markersLayer = window.L.layerGroup().addTo(map);
  }

  function populateCollectionsFilter() {
    const sel = document.getElementById('collection-filter');
    collections.forEach((col) => {
      const opt = document.createElement('option');
      opt.value = col.id;
      opt.textContent = col.icon + ' ' + col.title + ' (' + col.location_ids.length + ')';
      sel.appendChild(opt);
    });
  }

  function renderInfoTab() {
    document.getElementById('ethics-list').innerHTML = DATA.ethics_rules.map((r) =>
      '<div class="info-item"><h3>' + esc(r.title) + '</h3><p>' + esc(r.description) + '</p></div>'
    ).join('');
    document.getElementById('glossary-list').innerHTML = DATA.glossary.map((g) =>
      '<div class="info-item"><h3>' + esc(g.term) + '</h3><p>' + esc(g.definition) + '</p></div>'
    ).join('');
    document.getElementById('sources-list').innerHTML = DATA.sources.map((s) =>
      '<li>' + esc(s.citation) + '</li>'
    ).join('');
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(btn.dataset.tab).classList.add('active');
      if (btn.dataset.tab === 'map-tab' && map) setTimeout(() => map.invalidateSize(), 50);
    });
  });
  document.getElementById('search-input').addEventListener('input', (e) => { state.search = e.target.value; renderListAndMarkers(); });
  document.getElementById('region-filter').addEventListener('change', (e) => { state.region = e.target.value; renderListAndMarkers(); });
  document.getElementById('spectrum-filter').addEventListener('change', (e) => { state.spectrum = e.target.value; renderListAndMarkers(); });
  document.getElementById('collection-filter').addEventListener('change', (e) => {
    state.collection = e.target.value;
    renderCollectionBanner();
    renderListAndMarkers();
  });
  document.getElementById('random-fact-btn').addEventListener('click', showRandomFact);

  populateCollectionsFilter();
  initMap();
  renderInfoTab();
  renderListAndMarkers();
})();
