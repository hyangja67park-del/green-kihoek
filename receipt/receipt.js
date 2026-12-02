/* ==========================================================================
   그린기획 — 경비 영수증 정리
   Vanilla JS · localStorage · Gemini 2.5 Flash (optional) · JSZip
   ========================================================================== */
(() => {
  'use strict';

  const LS_ENTRIES = 'green.receipt.entries.v1';
  const LS_SETTINGS = 'green.receipt.settings.v1';
  const CATEGORIES = ['원자재·부자재', '택배·물류비', '차량·유류비', '식대·접대비', '소모품·공구', '기타'];
  const PAYMENTS = ['법인카드', '개인카드', '현금·이체'];
  const MODEL = 'gemini-3.5-flash-lite';
  const AI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
  const MAX_EDGE = 1800;
  const JPEG_QUALITY = 0.84;

  const AI_PROMPT = [
    '당신은 한국 세무·경비 정리를 돕는 영수증 판독기입니다.',
    '이미지가 회전돼 있거나 길거나 흐려도 최대한 끝까지 읽어 JSON으로만 답하세요.',
    '- date: 거래일 YYYY-MM-DD. 연도가 없으면 2026년으로 해석. 안 보이면 빈 문자열.',
    '- vendor: 상호(가게·거래처 이름). 영수증 상단·사업자명·가맹점명을 우선. 안 보이면 빈 문자열.',
    '- total: 결제 총액(합계/승인금액/결제금액, 부가세 포함 숫자만). 안 보이면 0.',
    '- supply: 공급가액(숫자). 표시가 없으면 total을 1.1로 나눈 값의 반올림.',
    '- vat: 부가세(숫자). 표시가 없으면 total - supply.',
    '- category: 다음 중 하나 [원자재·부자재, 택배·물류비, 차량·유류비, 식대·접대비, 소모품·공구, 기타].',
    '- payment: 다음 중 하나 [법인카드, 개인카드, 현금·이체]. 카드 종류가 보이면 해당 카드, 현금영수증·이체는 현금·이체.',
    '- memo: 품목 요약 30자 이내. 없으면 빈 문자열.',
    '확실하지 않은 값만 빈 문자열 또는 0으로 두세요.'
  ].join('\n');

  const AI_SCHEMA = {
    type: 'OBJECT',
    properties: {
      date: { type: 'STRING' },
      vendor: { type: 'STRING' },
      total: { type: 'NUMBER' },
      supply: { type: 'NUMBER' },
      vat: { type: 'NUMBER' },
      category: { type: 'STRING', enum: CATEGORIES },
      payment: { type: 'STRING', enum: PAYMENTS },
      memo: { type: 'STRING' }
    }
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  let entries = [];
  let settings = { apiKey: '', model: MODEL };
  let editingId = null;
  let currentPhoto = null;
  let currentPhotoName = '';
  let month = '';
  let busy = false;
  let statusTimer = null;

  /* ---------- helpers ---------- */

  function todayISO() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function monthOf(dateStr) {
    return /^\d{4}-\d{2}/.test(String(dateStr)) ? String(dateStr).slice(0, 7) : '';
  }

  function monthLabel(m) {
    if (!m) return '전체';
    const [y, mo] = m.split('-');
    return `${y}년 ${Number(mo)}월`;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function num(v) {
    const n = Number(String(v == null ? '' : v).replace(/[^\d-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  function fmt(n) {
    return Number(n || 0).toLocaleString('ko-KR');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function uid() {
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function normalizeDate(v) {
    if (!v) return '';
    const s = String(v).trim();
    let m = s.match(/(20\d{2})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    m = s.match(/^(20\d{2})(\d{2})(\d{2})$/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return '';
  }

  function safeName(s) {
    return String(s || '')
      .replace(/[\\/:*?"<>|\r\n\t]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28) || '상호미입력';
  }

  function toast(message, type = '') {
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : '');
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity .25s';
      setTimeout(() => el.remove(), 280);
    }, type === 'error' ? 4200 : 3000);
  }

  /* ---------- storage ---------- */

  function load() {
    try {
      const raw = localStorage.getItem(LS_ENTRIES);
      const parsed = raw ? JSON.parse(raw) : [];
      entries = Array.isArray(parsed) ? parsed.filter((e) => e && e.id).map(normalizeEntry) : [];
    } catch (err) {
      console.warn('entries load failed', err);
      entries = [];
    }
    try {
      const s = JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}');
      settings = { apiKey: typeof s.apiKey === 'string' ? s.apiKey : '', model: MODEL };
    } catch (err) {
      settings = { apiKey: '', model: MODEL };
    }
    month = monthOf(todayISO());
  }

  function normalizeEntry(e) {
    return {
      id: String(e.id),
      date: normalizeDate(e.date) || todayISO(),
      vendor: String(e.vendor || ''),
      total: num(e.total),
      supply: num(e.supply),
      vat: num(e.vat),
      category: CATEGORIES.includes(e.category) ? e.category : '기타',
      payment: PAYMENTS.includes(e.payment) ? e.payment : '법인카드',
      memo: String(e.memo || ''),
      photo: typeof e.photo === 'string' ? e.photo : '',
      photoName: String(e.photoName || ''),
      createdAt: Number(e.createdAt) || 0
    };
  }

  function persist() {
    try {
      localStorage.setItem(LS_ENTRIES, JSON.stringify(entries));
    } catch (err) {
      console.warn('entries save failed', err);
      toast('브라우저 저장 공간이 가득 찼습니다. CSV·ZIP으로 백업한 뒤 오래된 항목을 삭제해 주세요.', 'error');
    }
  }

  function persistSettings() {
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    } catch (err) {
      toast('설정을 저장하지 못했습니다.', 'error');
    }
  }

  /* ---------- select / summary ---------- */

  function sortEntries(a, b) {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  }

  function filtered() {
    const list = entries.slice().sort(sortEntries);
    return month ? list.filter((e) => monthOf(e.date) === month) : list;
  }

  function fillSelects() {
    $('#f-category').innerHTML = CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    $('#f-payment').innerHTML = PAYMENTS.map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  }

  function renderMonths() {
    const sel = $('#month-filter');
    const months = new Set(entries.map((e) => monthOf(e.date)).filter(Boolean));
    months.add(monthOf(todayISO()));
    const sorted = Array.from(months).sort().reverse();
    const current = month || 'all';
    sel.innerHTML = sorted.map((m) => `<option value="${m}">${esc(monthLabel(m))}</option>`).join('')
      + '<option value="all">전체 보기</option>';
    sel.value = sorted.includes(current) ? current : 'all';
    if (sel.value === 'all') month = '';
  }

  function renderSummary() {
    const rows = filtered();
    const total = rows.reduce((a, e) => a + e.total, 0);
    const vat = rows.reduce((a, e) => a + e.vat, 0);
    const supply = rows.reduce((a, e) => a + e.supply, 0);

    $('#stat-count').innerHTML = `${rows.length}<span>건</span>`;
    $('#stat-total').innerHTML = `${fmt(total)}<span>원</span>`;
    $('#stat-vat').innerHTML = `${fmt(vat)}<span>원</span>`;
    $('#stat-count-sub').textContent = month ? monthLabel(month) : '전체 기간';
    $('#stat-total-sub').textContent = `공급가액 ${fmt(supply)}원 포함`;
    $('#stat-vat-sub').textContent = `공급가액 ${fmt(supply)}원`;

    const byCat = CATEGORIES.map((c) => ({
      c,
      sum: rows.filter((e) => e.category === c).reduce((a, e) => a + e.total, 0),
      count: rows.filter((e) => e.category === c).length
    })).filter((x) => x.sum > 0);

    $('#cat-chips').innerHTML = byCat.length
      ? byCat.map((x) => `<span class="cat-chip">${esc(x.c)} <b>${fmt(x.sum)}원</b></span>`).join('')
      : '<span class="cat-empty">기록이 없습니다</span>';

    $('#export-scope').textContent = `${month ? monthLabel(month) : '전체'} 장부 · ${rows.length}건`;
    const photoCount = entries.filter((e) => e.photo).length;
    $('#photo-count').textContent = `${photoCount}장`;
  }

  /* ---------- ledger list ---------- */

  function rowHTML(e) {
    const need = !e.vendor || !e.total;
    const isSample = String(e.id).startsWith('sample-');
    return `<article class="row${e.id === editingId ? ' is-editing' : ''}" data-id="${esc(e.id)}">
      <div class="row-thumb">${e.photo ? `<img src="${e.photo}" alt="" loading="lazy">` : '사진 없음'}</div>
      <div class="row-main">
        <div class="row-top">
          <span class="row-vendor${e.vendor ? '' : ' pending'}">${esc(e.vendor || '상호 미입력')}</span>
          <span class="row-amt">${fmt(e.total)}원</span>
        </div>
        <div class="row-meta">
          <span>${esc(e.date)}</span><span class="dot" aria-hidden="true"></span>
          <span class="tag cat">${esc(e.category)}</span>
          <span class="tag">${esc(e.payment)}</span>
          ${isSample ? '<span class="tag sample">샘플</span>' : ''}
          ${need ? '<span class="tag need">입력 필요</span>' : ''}
          <span>부가세 ${fmt(e.vat)}원</span>
        </div>
        ${e.memo ? `<div class="row-memo">${esc(e.memo)}</div>` : ''}
      </div>
      <div class="row-actions">
        <button type="button" data-act="edit">수정</button>
        <button type="button" class="del" data-act="delete">삭제</button>
      </div>
    </article>`;
  }

  function renderList() {
    const rows = filtered();
    const list = $('#ledger-list');
    const empty = $('#empty-state');
    list.innerHTML = rows.map(rowHTML).join('');
    empty.hidden = rows.length > 0;
    const sampleCount = entries.filter((e) => String(e.id).startsWith('sample-')).length;
    $('#sample-note').hidden = sampleCount === 0;
    if (!rows.length) {
      const btn = $('#btn-empty-samples');
      if (entries.length) {
        $('#empty-title').textContent = '이 달에는 기록이 없습니다';
        $('#empty-desc').textContent = '다른 달을 고르거나 전체 보기로 확인해 보세요.';
        btn.textContent = '전체 보기';
        btn.dataset.action = 'all';
      } else {
        $('#empty-title').textContent = '아직 기록이 없습니다';
        $('#empty-desc').textContent = '영수증 사진을 올리거나, 샘플 3건으로 먼저 써 보세요.';
        btn.textContent = '샘플 3건 불러오기';
        btn.dataset.action = 'samples';
      }
    }
  }

  function render() {
    renderMonths();
    renderSummary();
    renderList();
  }

  /* ---------- editor ---------- */

  function renderEditorPhoto() {
    $('#photo-preview').innerHTML = currentPhoto
      ? `<img src="${currentPhoto}" alt="첨부 사진 미리보기">`
      : '<span>사진 없음</span>';
    $('#photo-name').textContent = currentPhoto ? (currentPhotoName || '첨부된 사진') : '없음';
  }

  function moneySet(el, value) {
    el.value = value ? Number(value).toLocaleString('ko-KR') : '';
  }

  function openEditor(id, shouldScroll = false) {
    const e = id ? entries.find((x) => x.id === id) : null;
    editingId = e ? e.id : null;

    $('#f-date').value = e ? e.date : todayISO();
    $('#f-vendor').value = e ? e.vendor : '';
    moneySet($('#f-total'), e ? e.total : 0);
    moneySet($('#f-supply'), e ? e.supply : 0);
    moneySet($('#f-vat'), e ? e.vat : 0);
    $('#f-category').value = e ? e.category : CATEGORIES[0];
    $('#f-payment').value = e ? e.payment : PAYMENTS[0];
    $('#f-memo').value = e ? e.memo : '';
    currentPhoto = e ? e.photo : null;
    currentPhotoName = e ? (e.photoName || '첨부된 사진') : '';
    renderEditorPhoto();

    const mode = $('#editor-mode');
    mode.textContent = e ? '수정 중' : '새 항목';
    mode.classList.toggle('editing', !!e);
    $('#btn-delete').hidden = !e;
    $('#btn-save').textContent = e ? '수정 저장' : '장부에 저장';
    $('#editor-hint').textContent = e
      ? '수정한 뒤 저장하면 장부에 바로 반영됩니다.'
      : '사진을 올리면 AI가 자동으로 채웁니다. 키가 없어도 직접 입력할 수 있습니다.';

    renderList();
    if (shouldScroll) {
      document.querySelector('.editor-card').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function recalcFromTotal() {
    const total = num($('#f-total').value);
    if (!total) {
      moneySet($('#f-supply'), 0);
      moneySet($('#f-vat'), 0);
      return;
    }
    const supply = Math.round(total / 1.1);
    moneySet($('#f-supply'), supply);
    moneySet($('#f-vat'), total - supply);
  }

  function onSupplyInput() {
    const supply = num($('#f-supply').value);
    let total = num($('#f-total').value);
    if (total > 0) {
      const vat = Math.max(total - supply, 0);
      moneySet($('#f-vat'), vat);
    } else {
      const vat = Math.round(supply * 0.1);
      moneySet($('#f-vat'), vat);
      moneySet($('#f-total'), supply + vat);
    }
  }

  function onVatInput() {
    const vat = num($('#f-vat').value);
    let total = num($('#f-total').value);
    if (total > 0) {
      const supply = Math.max(total - vat, 0);
      moneySet($('#f-supply'), supply);
    } else {
      const supply = Math.round(vat * 10);
      moneySet($('#f-supply'), supply);
      moneySet($('#f-total'), supply + vat);
    }
  }

  function bindMoneyInput(el) {
    el.addEventListener('focus', () => {
      const n = num(el.value);
      el.value = n ? String(n) : '';
    });
    el.addEventListener('input', () => {
      el.value = el.value.replace(/[^\d]/g, '');
    });
    el.addEventListener('blur', () => {
      const n = num(el.value);
      el.value = n ? n.toLocaleString('ko-KR') : '';
    });
  }

  function saveEntry() {
    const date = $('#f-date').value || todayISO();
    const vendor = $('#f-vendor').value.trim();
    const total = num($('#f-total').value);
    if (!vendor) {
      toast('상호(거래처)를 입력해 주세요.', 'error');
      $('#f-vendor').focus();
      return;
    }
    if (!total) {
      toast('합계 금액을 입력해 주세요.', 'error');
      $('#f-total').focus();
      return;
    }
    let supply = num($('#f-supply').value);
    let vat = num($('#f-vat').value);
    if (!supply && !vat) {
      supply = Math.round(total / 1.1);
      vat = total - supply;
    } else if (!supply) {
      supply = Math.max(total - vat, 0);
    } else if (!vat) {
      vat = Math.max(total - supply, 0);
    }

    const data = {
      date,
      vendor,
      total,
      supply,
      vat,
      category: $('#f-category').value,
      payment: $('#f-payment').value,
      memo: $('#f-memo').value.trim(),
      photo: currentPhoto || '',
      photoName: currentPhotoName || ''
    };

    const wasEditing = !!editingId;
    if (editingId) {
      const target = entries.find((x) => x.id === editingId);
      if (target) Object.assign(target, data);
    } else {
      entries.unshift(Object.assign({ id: uid(), createdAt: Date.now() }, data));
    }
    persist();
    render();
    openEditor(null);
    toast(wasEditing ? '수정했습니다.' : '장부에 저장했습니다.');
  }

  function deleteEntry(id) {
    const e = entries.find((x) => x.id === id);
    if (!e) return;
    const label = e.vendor || '상호 미입력';
    if (!window.confirm(`"${label}" ${fmt(e.total)}원 항목을 삭제할까요?\n삭제 후에는 되돌릴 수 없습니다.`)) return;
    entries = entries.filter((x) => x.id !== id);
    persist();
    if (editingId === id) openEditor(null);
    render();
    toast('삭제했습니다.');
  }

  /* ---------- upload / resize ---------- */

  function resizeImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const w0 = img.naturalWidth || img.width;
          const h0 = img.naturalHeight || img.height;
          if (!w0 || !h0) throw new Error('empty image');
          const scale = Math.min(1, MAX_EDGE / Math.max(w0, h0));
          const w = Math.max(1, Math.round(w0 * scale));
          const h = Math.max(1, Math.round(h0 * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, h);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
          URL.revokeObjectURL(url);
          resolve(dataUrl);
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('이미지를 읽을 수 없습니다'));
      };
      img.src = url;
    });
  }

  function setAiStatus(text, isError = false, autoHide = 0) {
    const el = $('#ai-status');
    el.hidden = false;
    el.textContent = text;
    el.classList.toggle('error', !!isError);
    clearTimeout(statusTimer);
    if (autoHide) statusTimer = setTimeout(hideAiStatus, autoHide);
  }

  function hideAiStatus() {
    clearTimeout(statusTimer);
    const el = $('#ai-status');
    el.hidden = true;
    el.textContent = '';
    el.classList.remove('error');
  }

  function setUploadBusy(state) {
    busy = state;
    $('#btn-camera').disabled = state;
    $('#btn-gallery').disabled = state;
    $('#dropzone').setAttribute('aria-busy', state ? 'true' : 'false');
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      toast('이미지 파일만 올릴 수 있습니다.', 'error');
      return;
    }
    if (busy) {
      toast('사진을 처리하는 중입니다. 잠시만 기다려 주세요.');
      return;
    }
    setUploadBusy(true);
    const added = [];

    for (let i = 0; i < files.length; i++) {
      setAiStatus(`사진 준비 중… (${i + 1}/${files.length})`);
      try {
        const dataUrl = await resizeImage(files[i]);
        const entry = {
          id: uid(),
          date: todayISO(),
          vendor: '',
          total: 0,
          supply: 0,
          vat: 0,
          category: CATEGORIES[0],
          payment: PAYMENTS[0],
          memo: '',
          photo: dataUrl,
          photoName: files[i].name,
          createdAt: Date.now() + i
        };
        entries.unshift(entry);
        added.push(entry);
        persist();
        render();
      } catch (err) {
        console.warn(err);
        toast(`${files[i].name || '사진'}을 읽지 못했습니다. JPG·PNG로 다시 시도해 주세요.`, 'error');
      }
    }

    setUploadBusy(false);
    if (!added.length) {
      hideAiStatus();
      return;
    }

    if (!settings.apiKey) {
      setAiStatus(`${added.length}장을 장부에 추가했습니다. 내용을 확인해 입력해 주세요. AI 자동 인식은 위 설정에서 켤 수 있습니다.`, false, 7000);
      toast(`${added.length}장을 추가했습니다.`);
      openEditor(added[0].id);
      return;
    }

    let ok = 0;
    let stopped = false;
    for (let i = 0; i < added.length; i++) {
      setAiStatus(`AI가 영수증을 읽고 있습니다… (${i + 1}/${added.length})`);
      try {
        const result = await analyzeReceipt(added[i].photo);
        applyOcr(added[i], result);
        ok++;
        persist();
        render();
      } catch (err) {
        console.warn('AI error', err);
        const msg = err && err.message ? err.message : '알 수 없는 오류';
        setAiStatus(`AI 판독 실패: ${msg}`, true);
        if (msg.indexOf('API 키') >= 0) {
          stopped = true;
          break;
        }
      }
    }

    if (stopped) {
      toast('Gemini API 키를 확인해 주세요. 사진은 장부에 그대로 남아 있어 직접 입력할 수 있습니다.', 'error');
    } else if (ok) {
      setAiStatus(`AI가 ${ok}장을 읽어 채웠습니다. 내용을 확인하고 저장해 주세요.`, false, 7000);
      toast(`AI 판독 완료 · ${ok}장`);
    } else {
      hideAiStatus();
      toast('AI가 내용을 읽지 못했습니다. 직접 입력해 주세요.', 'error');
    }
    if (added.length === 1) openEditor(added[0].id);
  }

  /* ---------- Gemini ---------- */

  async function analyzeReceipt(dataUrl, attempt = 0) {
    const base64 = String(dataUrl).split(',')[1];
    if (!base64) throw new Error('사진 데이터가 없습니다.');
    const body = {
      contents: [{
        role: 'user',
        parts: [
          { text: AI_PROMPT },
          { inline_data: { mime_type: 'image/jpeg', data: base64 } }
        ]
      }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: AI_SCHEMA
      }
    };

    const res = await fetch(`${AI_ENDPOINT}?key=${encodeURIComponent(settings.apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    if (res.status === 429 && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      return analyzeReceipt(dataUrl, attempt + 1);
    }

    if (!res.ok) {
      let detail = '';
      try {
        const j = await res.json();
        detail = (j && j.error && j.error.message) || '';
      } catch (err) { /* ignore */ }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        throw new Error('API 키를 확인해 주세요.');
      }
      if (res.status === 429) {
        throw new Error('요청 한도 초과 · 잠시 후 다시 시도해 주세요.');
      }
      throw new Error(`API 오류 ${res.status}${detail ? ' · ' + detail.slice(0, 80) : ''}`);
    }

    const data = await res.json();
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const text = parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
    if (!text) throw new Error('인식 결과가 비어 있습니다.');

    const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    const json = start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    return JSON.parse(json);
  }

  function applyOcr(entry, r) {
    if (!r || typeof r !== 'object') return;

    const date = normalizeDate(r.date);
    if (date) entry.date = date;

    const vendor = String(r.vendor || '').trim();
    if (vendor) entry.vendor = vendor.slice(0, 60);

    let total = Math.max(0, Math.round(Number(r.total) || 0));
    let supply = Math.max(0, Math.round(Number(r.supply) || 0));
    let vat = Math.max(0, Math.round(Number(r.vat) || 0));

    if (total > 0) {
      if (!supply && vat) supply = Math.max(total - vat, 0);
      if (supply && !vat) vat = Math.max(total - supply, 0);
      if (!supply && !vat) {
        supply = Math.round(total / 1.1);
        vat = total - supply;
      }
      if (supply + vat !== total) {
        supply = Math.round(total / 1.1);
        vat = total - supply;
      }
    } else if (supply > 0) {
      if (!vat) vat = Math.round(supply * 0.1);
      total = supply + vat;
    }

    if (total > 0) entry.total = total;
    if (supply > 0) entry.supply = supply;
    if (vat > 0) entry.vat = vat;

    const cat = String(r.category || '').trim();
    if (CATEGORIES.includes(cat)) entry.category = cat;

    const pay = String(r.payment || '').trim();
    if (PAYMENTS.includes(pay)) entry.payment = pay;
    else if (/현금|이체|계좌/.test(pay)) entry.payment = '현금·이체';
    else if (/개인/.test(pay)) entry.payment = '개인카드';
    else if (/법인|카드/.test(pay)) entry.payment = '법인카드';

    const memo = String(r.memo || '').trim();
    if (memo) entry.memo = memo.slice(0, 120);
  }

  /* ---------- samples ---------- */

  const SAMPLES = [
    {
      id: 'sample-1',
      date: '2026-12-01',
      vendor: '대성산업철물',
      total: 132000,
      supply: 120000,
      vat: 12000,
      category: '원자재·부자재',
      payment: '법인카드',
      memo: 'Φ500 반사경 브라켓용 볼트·너트',
      addr: '경기도 포천시 창수면 전영로',
      items: [
        ['육각볼트 M10 (40개)', 40, 48000],
        ['너트·와셔 세트', 40, 32000],
        ['스프링와셔 M10', 40, 40000]
      ]
    },
    {
      id: 'sample-2',
      date: '2026-12-02',
      vendor: '경동택배 포천영업소',
      total: 38500,
      supply: 35000,
      vat: 3500,
      category: '택배·물류비',
      payment: '현금·이체',
      memo: '지자체 납품 3박스',
      addr: '경기도 포천시 소흘읍',
      items: [
        ['택배 접수 3박스', 3, 27000],
        ['착불 운임', 1, 8000]
      ]
    },
    {
      id: 'sample-3',
      date: '2026-11-28',
      vendor: '한빛주유소',
      total: 88000,
      supply: 80000,
      vat: 8000,
      category: '차량·유류비',
      payment: '법인카드',
      memo: '1톤 트럭 경유',
      addr: '경기도 포천시 군내면',
      items: [
        ['경유 (리터)', 52, 80000]
      ]
    }
  ];

  function dashedLine(ctx, x1, y, x2) {
    ctx.save();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.restore();
  }

  function solidLine(ctx, x1, y, x2, color, width) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
    ctx.restore();
  }

  function makeSampleReceipt(s) {
    const W = 900;
    const H = 1200;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#DCE3EC';
    ctx.lineWidth = 2;
    ctx.strokeRect(26, 26, W - 52, H - 52);

    ctx.save();
    ctx.translate(W / 2, H / 2 + 40);
    ctx.rotate(-Math.PI / 7);
    ctx.font = `800 130px ${FONT}`;
    ctx.fillStyle = 'rgba(249, 115, 22, .07)';
    ctx.textAlign = 'center';
    ctx.fillText('SAMPLE', 0, 0);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#0F172A';
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText('그린기획 경비 정리용 · 샘플', W / 2, 88);

    ctx.font = `800 54px ${FONT}`;
    ctx.fillText('영 수 증', W / 2, 162);

    ctx.font = `700 36px ${FONT}`;
    ctx.fillText(s.vendor, W / 2, 236);

    ctx.fillStyle = '#475569';
    ctx.font = `400 22px ${FONT}`;
    ctx.fillText('사업자등록번호 000-00-00000', W / 2, 274);
    ctx.fillText(s.addr, W / 2, 306);

    dashedLine(ctx, 70, 338, W - 70);

    ctx.fillStyle = '#0F172A';
    ctx.font = `500 25px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('거래일자', 70, 384);
    ctx.fillText(s.date.replace(/-/g, '.'), 210, 384);
    ctx.textAlign = 'right';
    ctx.fillText(`결제수단  ${s.payment}`, W - 70, 384);

    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'left';
    ctx.fillText('품목', 70, 442);
    ctx.textAlign = 'center';
    ctx.fillText('수량', 580, 442);
    ctx.textAlign = 'right';
    ctx.fillText('금액', W - 70, 442);
    solidLine(ctx, 70, 458, W - 70, '#0F172A', 2);

    let y = 506;
    ctx.fillStyle = '#0F172A';
    ctx.font = `400 25px ${FONT}`;
    s.items.forEach((it) => {
      ctx.textAlign = 'left';
      ctx.fillText(it[0], 70, y);
      ctx.textAlign = 'center';
      ctx.fillText(String(it[1]), 580, y);
      ctx.textAlign = 'right';
      ctx.fillText(Number(it[2]).toLocaleString('ko-KR'), W - 70, y);
      y += 48;
    });
    solidLine(ctx, 70, y - 16, W - 70, '#CBD5E1', 1.5);

    y += 26;
    ctx.font = `500 26px ${FONT}`;
    [['공급가액', s.supply], ['부가세', s.vat]].forEach((r) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475569';
      ctx.fillText(r[0], 70, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F172A';
      ctx.fillText(`${Number(r[1]).toLocaleString('ko-KR')}원`, W - 70, y);
      y += 44;
    });

    y += 10;
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(70, y, W - 140, 96);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 28px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.fillText('결제금액', 100, y + 60);
    ctx.font = `800 46px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(`${Number(s.total).toLocaleString('ko-KR')}원`, W - 100, y + 62);

    ctx.fillStyle = '#94A3B8';
    ctx.font = `400 21px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText('본 영수증은 사용법 안내를 위해 만든 샘플입니다.', W / 2, H - 66);

    return canvas.toDataURL('image/jpeg', 0.82);
  }

  function loadSamples() {
    entries = entries.filter((e) => !String(e.id).startsWith('sample-'));    SAMPLES.forEach((s, i) => {
      entries.unshift({
        id: s.id,
        date: s.date,
        vendor: s.vendor,
        total: s.total,
        supply: s.supply,
        vat: s.vat,
        category: s.category,
        payment: s.payment,
        memo: s.memo,
        photo: makeSampleReceipt(s),
        photoName: 'sample-receipt.jpg',
        createdAt: Date.now() + i
      });
    });
    persist();
    if (month && !entries.some((e) => monthOf(e.date) === month)) month = '';
    render();
    toast('샘플 3건을 불러왔습니다. 12월 2건 · 11월 1건(전체 보기)');
  }

  function clearSamples() {
    const count = entries.filter((e) => String(e.id).startsWith('sample-')).length;
    if (!count) return;
    if (!window.confirm(`샘플 ${count}건을 지울까요?\n직접 입력한 장부는 그대로 남습니다.`)) return;
    entries = entries.filter((e) => !String(e.id).startsWith('sample-'));
    if (editingId && !entries.some((e) => e.id === editingId)) openEditor(null);
    persist();
    render();
    toast('샘플 데이터를 지웠습니다.');
  }

  /* ---------- CSV ---------- */

  function csvCell(v) {
    const s = String(v == null ? '' : v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function exportCSV() {
    const rows = filtered();
    if (!rows.length) {
      toast('내보낼 장부가 없습니다.', 'error');
      return;
    }
    const header = ['날짜', '상호(거래처)', '지출 구분', '결제수단', '합계 금액', '공급가액', '부가세', '메모'];
    const lines = [header.map(csvCell).join(',')];
    rows.forEach((e) => {
      lines.push([e.date, e.vendor, e.category, e.payment, e.total, e.supply, e.vat, e.memo].map(csvCell).join(','));
    });
    const total = rows.reduce((a, e) => a + e.total, 0);
    const supply = rows.reduce((a, e) => a + e.supply, 0);
    const vat = rows.reduce((a, e) => a + e.vat, 0);
    lines.push(['합계', '', '', '', total, supply, vat, `${rows.length}건`].map(csvCell).join(','));

    const csv = '\ufeff' + lines.join('\r\n');
    const name = month ? month : '전체';
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `그린기획_경비장부_${name}.csv`);
    toast(`CSV를 내려받았습니다 · ${rows.length}건`);
  }

  /* ---------- print (A4 · 2×2) ---------- */

  function waitForImages(root) {
    return Promise.all($$('img', root).map((img) => {
      if (img.complete && img.naturalWidth) return Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    }));
  }

  async function printReceipts() {
    const rows = filtered();
    if (!rows.length) {
      toast('인쇄할 영수증이 없습니다.', 'error');
      return;
    }
    const root = $('#print-root');
    const perPage = 4;
    const pages = [];
    for (let i = 0; i < rows.length; i += perPage) {
      pages.push(rows.slice(i, i + perPage).map((e, j) => ({ e, idx: i + j + 1 })));
    }

    root.innerHTML = pages.map((group, pageIndex) => `
      <section class="print-page">
        <header class="print-head">
          <div><span class="print-brand">그린기획</span> · 경비 영수증</div>
          <div class="print-scope">${esc(month ? monthLabel(month) : '전체 기간')} · 총 ${rows.length}건</div>
        </header>
        <div class="print-grid">
          ${group.map(({ e, idx }) => `
            <figure class="print-cell">
              <div class="print-img">${e.photo
                ? `<img src="${e.photo}" alt="${esc(e.vendor || '영수증')} ${esc(e.date)}">`
                : '<span class="no-photo">사진 없음</span>'}</div>
              <figcaption class="print-label">[${idx} · ${esc(e.date)} · ${esc(e.vendor || '상호 미입력')} · ${fmt(e.total)}원 · ${esc(e.category)}]</figcaption>
            </figure>`).join('')}
        </div>
        <footer class="print-foot">
          <span>그린기획 내부 경비 장부</span>
          <span>${pageIndex + 1} / ${pages.length}</span>
        </footer>
      </section>`).join('');

    await waitForImages(root);
    window.print();
  }

  /* ---------- ZIP ---------- */

  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl).split(',');
    const meta = parts[0] || '';
    const mimeMatch = meta.match(/data:([^;]+)/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const binary = atob(parts[1] || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function exportZIP(btn) {
    const rows = filtered().filter((e) => e.photo);
    if (!rows.length) {
      toast('사진이 있는 영수증이 없습니다.', 'error');
      return;
    }
    if (!window.JSZip) {
      toast('ZIP 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.', 'error');
      return;
    }
    const original = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.textContent = '압축 중…';
    }
    try {
      const zip = new window.JSZip();
      const used = new Set();
      rows.forEach((e) => {
        const base = `${e.date}_${safeName(e.vendor)}_${e.total}원`;
        let name = base;
        let n = 2;
        while (used.has(name)) {
          name = `${base}_${n++}`;
        }
        used.add(name);
        zip.file(`${name}.jpg`, dataUrlToBlob(e.photo));
      });
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const name = month ? month : '전체';
      downloadBlob(blob, `그린기획_영수증사진_${name}.zip`);
      toast(`사진 ${rows.length}장을 ZIP으로 내려받았습니다`);
    } catch (err) {
      console.warn(err);
      toast('ZIP 생성에 실패했습니다. 사진 수를 줄여 다시 시도해 주세요.', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = original;
      }
    }
  }

  /* ---------- settings ---------- */

  function updateKeyBadge() {
    const badge = $('#key-badge');
    const has = !!settings.apiKey;
    badge.textContent = has ? '사용 중' : '미설정';
    badge.classList.toggle('on', has);
  }

  function bindSettings() {
    const input = $('#api-key');
    input.value = settings.apiKey || '';
    updateKeyBadge();

    const save = () => {
      settings.apiKey = input.value.trim();
      persistSettings();
      updateKeyBadge();
      toast(settings.apiKey ? 'Gemini API 키를 저장했습니다.' : 'API 키를 비웠습니다.');
    };

    $('#btn-key-save').addEventListener('click', save);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        save();
      }
    });
    $('#btn-key-clear').addEventListener('click', () => {
      settings.apiKey = '';
      input.value = '';
      persistSettings();
      updateKeyBadge();
      toast('API 키를 삭제했습니다. 사진과 장부는 그대로 남아 있습니다.');
    });
  }

  /* ---------- events ---------- */

  function bindEvents() {
    $('#entry-form').addEventListener('submit', (e) => {
      e.preventDefault();
      saveEntry();
    });

    $('#f-total').addEventListener('input', recalcFromTotal);
    bindMoneyInput($('#f-total'));
    $('#f-supply').addEventListener('input', onSupplyInput);
    bindMoneyInput($('#f-supply'));
    $('#f-vat').addEventListener('input', onVatInput);
    bindMoneyInput($('#f-vat'));
    $('#btn-vat-auto').addEventListener('click', recalcFromTotal);

    $('#btn-reset').addEventListener('click', () => openEditor(null, true));
    $('#btn-delete').addEventListener('click', () => {
      if (editingId) deleteEntry(editingId);
    });

    $('#btn-photo-pick').addEventListener('click', () => $('#photo-input').click());
    $('#btn-photo-clear').addEventListener('click', () => {
      currentPhoto = null;
      currentPhotoName = '';
      renderEditorPhoto();
    });
    $('#photo-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        toast('이미지 파일만 첨부할 수 있습니다.', 'error');
        return;
      }
      try {
        currentPhoto = await resizeImage(file);
        currentPhotoName = file.name;
        renderEditorPhoto();
      } catch (err) {
        toast('사진을 읽지 못했습니다.', 'error');
      }
    });

    $('#ledger-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const row = btn.closest('.row');
      const id = row && row.dataset.id;
      if (!id) return;
      if (btn.dataset.act === 'edit') openEditor(id, true);
      else if (btn.dataset.act === 'delete') deleteEntry(id);
    });

    $('#month-filter').addEventListener('change', (e) => {
      month = e.target.value === 'all' ? '' : e.target.value;
      renderSummary();
      renderList();
    });

    $('#btn-samples').addEventListener('click', loadSamples);
    $('#btn-clear-samples').addEventListener('click', clearSamples);
    $('#btn-empty-samples').addEventListener('click', (e) => {
      if (e.currentTarget.dataset.action === 'all') {
        month = '';
        renderMonths();
        renderSummary();
        renderList();
      } else {
        loadSamples();
      }
    });

    // upload
    const gallery = $('#file-gallery');
    const camera = $('#file-camera');
    $('#btn-gallery').addEventListener('click', () => gallery.click());
    $('#btn-camera').addEventListener('click', () => camera.click());
    $('#dropzone').addEventListener('click', () => gallery.click());
    $('#dropzone').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        gallery.click();
      }
    });
    gallery.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });
    camera.addEventListener('change', (e) => {
      handleFiles(e.target.files);
      e.target.value = '';
    });

    const dz = $('#dropzone');
    ['dragenter', 'dragover'].forEach((type) => {
      dz.addEventListener(type, (e) => {
        e.preventDefault();
        dz.classList.add('dragover');
      });
    });
    ['dragleave', 'dragend'].forEach((type) => {
      dz.addEventListener(type, () => dz.classList.remove('dragover'));
    });
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
    });

    // exports
    document.querySelectorAll('[data-export]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.export;
        if (kind === 'csv') exportCSV();
        else if (kind === 'print') printReceipts();
        else if (kind === 'zip') exportZIP(btn);
      });
    });
  }

  /* ---------- init ---------- */

  function init() {
    load();
    fillSelects();
    bindEvents();
    bindSettings();
    openEditor(null);
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
