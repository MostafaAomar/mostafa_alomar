(function () {
  'use strict';
  const STORAGE_KEY = 'risa-chicken-simple-v1';
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  let data = null;
  let activeTab = 'stock';
  let toastTimer;
  let selectedScanFile = null;
  let ocrBusy = false;

  function toast(message) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 2600);
  }
  function setSaveLabel(text) { $('#saveState').textContent = text; }
  function persist() {
    try {
      data.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      setSaveLabel('✓ محفوظ');
    } catch (error) {
      console.error(error);
      setSaveLabel('تعذر الحفظ');
      toast('لم يتم الحفظ. قد تكون مساحة المتصفح ممتلئة.');
    }
  }
  function status(product) {
    if (product.stock === null || product.stock === '' || product.stock === undefined) return ['غير مسجل', ''];
    const quantity = Number(product.stock);
    if (!Number.isFinite(quantity)) return ['غير مسجل', ''];
    if (quantity <= 0) return ['غير متوفر', 'empty'];
    if (product.minimum === null || product.minimum === '' || product.minimum === undefined) return ['متوفر', 'ok'];
    const minimum = Number(product.minimum);
    if (!Number.isFinite(minimum)) return ['متوفر', 'ok'];
    if (quantity <= minimum) return ['يحتاج طلب', 'empty'];
    if (quantity <= minimum * 1.5) return ['منخفض', 'low'];
    return ['متوفر', 'ok'];
  }
  function getProduct(id) { return data.products.find(p => p.id === id); }
  function renderStock() {
    const query = $('#search').value.trim().toLocaleLowerCase();
    const products = data.products.filter(p => `${p.name} ${p.arabicName || ''} ${p.category || ''} ${p.categoryAr || ''} ${p.articleCode || ''} ${(p.aliases || []).join(' ')}`.toLocaleLowerCase().includes(query));
    const attention = data.products.filter(p => ['empty','low'].includes(status(p)[1])).length;
    const unknown = data.products.filter(p => p.stock === null || p.stock === '' || p.stock === undefined).length;
    $('#productCount').textContent = data.products.length;
    $('#attentionCount').textContent = attention;
    $('#unknownCount').textContent = unknown;
    $('#productList').innerHTML = products.length ? products.map(p => {
      const [label, cls] = status(p);
      return `<article class="product-card" data-product="${esc(p.id)}">
        <div class="product-top"><div><div class="product-name">${esc(p.name)}</div>${p.arabicName ? `<div class="product-arabic" dir="rtl">${esc(p.arabicName)}</div>` : ''}<div class="product-code">${esc(p.category || '')} · ${esc(p.articleCode || '—')} · ${esc(p.unit || '')}${p.unitAr ? ` (${esc(p.unitAr)})` : ''}</div></div><span class="status ${cls}">${label}</span></div>
        <div class="product-fields">
          <label>الكمية الحالية (${esc(p.unit || 'وحدة')})<input data-product-field="stock" data-id="${esc(p.id)}" type="number" min="0" step="any" inputmode="decimal" placeholder="غير مسجل" value="${p.stock ?? ''}"></label>
          <label>الحد الأدنى<input data-product-field="minimum" data-id="${esc(p.id)}" type="number" min="0" step="any" inputmode="decimal" placeholder="غير محدد" value="${p.minimum ?? ''}"></label>
        </div>
        <div class="product-actions"><button class="delete-btn" data-delete="${esc(p.id)}">حذف المنتج</button></div>
      </article>`;
    }).join('') : '<div class="empty">لا توجد منتجات مطابقة للبحث.</div>';
  }
  function renderReceipt() {
    const lines = data.receipt.lines;
    const reviewed = lines.filter(line => line.reviewed).length;
    $('#reviewCount').textContent = `${reviewed} / ${lines.length} تمت المراجعة`;
    $('#receiptLines').innerHTML = lines.map(line => {
      const product = getProduct(line.productId);
      return `<article class="receipt-card">
        <div><div class="product-name">${esc(product?.name || 'منتج غير معروف')}</div><div class="product-code">${esc(product?.articleCode || '')}</div><label class="review-check"><input type="checkbox" data-reviewed="${esc(line.id)}" ${line.reviewed ? 'checked' : ''}> تمت مراجعة السطر</label></div>
        <div><label class="product-code">الكمية · ${esc(line.unit)}</label><input class="qty-edit" data-quantity="${esc(line.id)}" type="number" min="0" step="any" inputmode="decimal" value="${esc(line.quantity)}"></div>
      </article>`;
    }).join('');
    renderOcrReview();
    renderScanPreview();
  }

  function renderScanPreview() {
    const image = data.receipt.scanImage || '';
    const preview = $('#scanPreview');
    const empty = $('#scanEmpty');
    if (image) {
      preview.src = image;
      preview.hidden = false;
      empty.hidden = true;
    } else {
      preview.removeAttribute('src');
      preview.hidden = true;
      empty.hidden = false;
    }
    $('#runOcrBtn').disabled = !image || ocrBusy;
  }

  function renderOcrReview() {
    const drafts = Array.isArray(data.receipt.ocrDrafts) ? data.receipt.ocrDrafts : [];
    const host = $('#ocrDraftList');
    $('#ocrReview').hidden = drafts.length === 0;
    $('#ocrDraftCount').textContent = `${drafts.length} سطر`;
    if (!drafts.length) {
      host.innerHTML = '';
      $('#applyOcrBtn').disabled = true;
      return;
    }
    host.innerHTML = drafts.map((draft, index) => {
      const confidence = Number(draft.confidence || 0);
      const confidenceClass = confidence >= 80 ? 'confidence good' : 'confidence';
      const valid = draft.productId && draft.quantity !== '' && draft.quantity !== null && Number.isFinite(Number(draft.quantity)) && Number(draft.quantity) >= 0;
      return `<article class="ocr-draft-card" data-ocr-draft="${esc(draft.id)}">
        <div class="ocr-raw" dir="auto">${esc(draft.rawText || draft.detectedName || 'نص غير واضح')}</div>
        <div class="ocr-meta"><span>${esc(draft.articleCode || 'لم يُقرأ رقم الصنف')}</span><span class="${confidenceClass}">ثقة OCR: ${Math.round(confidence)}%</span></div>
        <div class="ocr-fields">
          <label>المنتج
            <select data-ocr-field="productId" data-id="${esc(draft.id)}">
              <option value="">اختر المنتج الصحيح</option>${data.products.map(product => `<option value="${esc(product.id)}" ${draft.productId === product.id ? 'selected' : ''}>${esc(product.name)}${product.arabicName ? ` · ${esc(product.arabicName)}` : ''}${product.articleCode ? ` · ${esc(product.articleCode)}` : ''}</option>`).join('')}
            </select>
          </label>
          <label>الكمية<input data-ocr-field="quantity" data-id="${esc(draft.id)}" type="number" min="0" step="any" inputmode="decimal" value="${draft.quantity ?? ''}" placeholder="؟"></label>
          <label>الوحدة<input data-ocr-field="unit" data-id="${esc(draft.id)}" type="text" value="${esc(draft.unit || '')}" placeholder="Karton"></label>
        </div>
        <label class="ocr-confirm"><input data-ocr-confirm="${esc(draft.id)}" type="checkbox" ${draft.confirmed ? 'checked' : ''} ${valid ? '' : 'disabled'}> أؤكد صحة هذا السطر</label>
      </article>`;
    }).join('');
    $('#applyOcrBtn').disabled = !drafts.some(d => d.confirmed && d.productId && d.quantity !== '' && d.quantity !== null && Number.isFinite(Number(d.quantity)) && Number(d.quantity) >= 0);
  }

  function normaliseText(value) {
    return String(value || '').toLocaleLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
  }
  function similarity(a, b) {
    const left = normaliseText(a), right = normaliseText(b);
    if (!left || !right) return 0;
    if (left === right) return 1;
    const rows = Array.from({ length: left.length + 1 }, (_, i) => i);
    let previous = rows;
    for (let j = 1; j <= right.length; j++) {
      const current = [j];
      for (let i = 1; i <= left.length; i++) current[i] = Math.min(current[i-1] + 1, previous[i] + 1, previous[i-1] + (left[i-1] === right[j-1] ? 0 : 1));
      previous = current;
    }
    return 1 - previous[left.length] / Math.max(left.length, right.length);
  }
  function rankProduct(name, code) {
    const cleanCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanCode) {
      const byCode = data.products.find(product => String(product.articleCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === cleanCode);
      if (byCode) return { id: byCode.id, score: 1, exactCode: true };
    }
    const observed = normaliseText(name).split(/\s+/).filter(Boolean);
    let best = { id: '', score: 0, exactCode: false };
    data.products.forEach(product => {
      const expected = [product.name, product.arabicName || '', ...(product.aliases || [])].map(normaliseText).join(' ').split(/\s+/).filter(Boolean);
      if (!expected.length || !observed.length) return;
      const tokenScores = expected.map(token => {
        let tokenBest = 0;
        observed.forEach(word => {
          tokenBest = Math.max(tokenBest, similarity(token, word));
          if (word.includes(token) || token.includes(word)) tokenBest = Math.max(tokenBest, Math.min(token.length, word.length) / Math.max(token.length, word.length));
        });
        return tokenBest;
      });
      const score = tokenScores.reduce((sum, value) => sum + value, 0) / tokenScores.length;
      if (score > best.score) best = { id: product.id, score, exactCode: false };
    });
    return best;
  }
  function matchProduct(name, code) {
    const best = rankProduct(name, code);
    return best.exactCode || best.score >= 0.70 ? best.id : '';
  }
  function parseOcrRows(ocrData) {
    const lines = Array.isArray(ocrData.lines) && ocrData.lines.length
      ? ocrData.lines.map(line => ({ text: line.text || '', confidence: line.confidence ?? ocrData.confidence ?? 0 }))
      : String(ocrData.text || '').split(/\r?\n/).map(text => ({ text, confidence: ocrData.confidence || 0 }));
    const rows = [];
    const seen = new Set();
    lines.forEach((entry, index) => {
      const raw = String(entry.text || '').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length < 5) return;
      const codeMatch = raw.match(/\b(?:CHR|CH)\s*\d{5,}\b/i);
      const code = codeMatch ? codeMatch[0].toUpperCase() : '';
      const qtyMatch = raw.match(/^\s*(\d+(?:[.,]\d+)?)\s*(Karton|Kiste|Eimer|kg|g|Stk\.?|Stück|Beutel|Packung|Flasche|Dose)?\s*(.*)$/i);
      let quantity = qtyMatch ? Number(qtyMatch[1].replace(',', '.')) : '';
      let unit = qtyMatch && qtyMatch[2] ? qtyMatch[2] : '';
      let detectedName = qtyMatch ? qtyMatch[3] : raw;
      if (codeMatch) detectedName = detectedName.replace(codeMatch[0], ' ').replace(/\s+/g, ' ').trim();
      detectedName = detectedName.replace(/[✓✔|]/g, ' ').replace(/\s+/g, ' ').trim();
      if (unit && !/^(kg|g)$/i.test(unit)) unit = unit.replace(/\.$/, '');
      const ranked = rankProduct(detectedName || raw, code);
      const productId = ranked.exactCode || ranked.score >= 0.70 ? ranked.id : '';
      const hasQuantity = Boolean(qtyMatch && detectedName.length >= 2);
      const unitPrefix = /^\s*[‘'`]?\s*(Karton|Kiste|Kist|iste|Eimer|kg|g|Stk\.?|Stück)\b/i.test(raw);
      const looksLikeRow = Boolean(code) || hasQuantity || (unitPrefix && ranked.score >= 0.40);
      if (!looksLikeRow) return;
      const fingerprint = `${code}|${quantity}|${normaliseText(detectedName)}`;
      if (seen.has(fingerprint)) return;
      seen.add(fingerprint);
      rows.push({
        id: `ocr-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
        rawText: raw,
        detectedName,
        articleCode: code,
        quantity,
        unit,
        confidence: Math.max(0, Math.min(100, Number(entry.confidence) || 0)),
        productId,
        confirmed: false
      });
    });
    return rows;
  }
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-tesseract-loader]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.Tesseract), { once: true });
        existing.addEventListener('error', () => reject(new Error('OCR library download failed')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      script.async = true;
      script.dataset.tesseractLoader = 'true';
      script.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('OCR library unavailable'));
      script.onerror = () => reject(new Error('تعذر تحميل محرك OCR. تحقق من اتصال الإنترنت.'));
      document.head.appendChild(script);
    });
  }
  async function compressImage(file) {
    const imageUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = imageUrl;
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; });
      const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.78);
    } finally { URL.revokeObjectURL(imageUrl); }
  }
  async function handleScanFile(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast('يرجى اختيار صورة JPG أو PNG أو WEBP.'); return; }
    if (file.size > 20 * 1024 * 1024) { toast('حجم الصورة كبير. اختر صورة أقل من 20MB.'); return; }
    try {
      $('#ocrProgress').textContent = 'جارٍ تجهيز الصورة…';
      data.receipt.scanImage = await compressImage(file);
      data.receipt.ocrDrafts = [];
      persist(); renderScanPreview(); renderOcrReview();
      $('#ocrProgress').textContent = 'الصورة جاهزة. اضغط «استخراج البيانات من الصورة». ';
      toast('تم تحميل الصورة بنجاح.');
    } catch (error) {
      console.error(error);
      $('#ocrProgress').textContent = 'تعذّر فتح الصورة. جرّب صورة أخرى.';
      toast('تعذرت معالجة الصورة.');
    }
  }
  async function runOcr() {
    if (!data.receipt.scanImage || ocrBusy) return;
    ocrBusy = true; renderScanPreview();
    const button = $('#runOcrBtn');
    button.textContent = 'جارٍ قراءة الصورة…';
    $('#ocrProgress').textContent = 'تحميل محرك OCR واللغة الألمانية والإنجليزية…';
    let worker;
    try {
      const Tesseract = await loadTesseract();
      worker = await Tesseract.createWorker('deu+eng', 1, {
        logger: message => {
          if (message.status === 'recognizing text') $('#ocrProgress').textContent = `جارٍ قراءة النص: ${Math.round((message.progress || 0) * 100)}%`;
          else if (message.status) $('#ocrProgress').textContent = `OCR: ${message.status}`;
        }
      });
      const result = await worker.recognize(data.receipt.scanImage);
      const drafts = parseOcrRows(result.data || {});
      data.receipt.ocrDrafts = drafts;
      persist(); renderOcrReview();
      if (drafts.length) {
        $('#ocrProgress').textContent = `تم استخراج ${drafts.length} سطراً مرشحاً. طابق المنتج والكمية ثم أكد السطور الصحيحة فقط.`;
        $('#ocrReview').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        $('#ocrProgress').textContent = 'لم يتم التعرف على أسطر منتجات بوضوح. جرّب صورة أوضح وبإضاءة جيدة، أو أدخل الكميات يدوياً.';
      }
    } catch (error) {
      console.error(error);
      $('#ocrProgress').textContent = 'تعذر تشغيل OCR. يحتاج المحرك وملفات اللغة إلى اتصال بالإنترنت. استخدم صورة واضحة ثم حاول مجدداً.';
      toast('تعذر تشغيل قراءة الصورة.');
    } finally {
      if (worker) { try { await worker.terminate(); } catch (_) {} }
      ocrBusy = false; button.textContent = 'استخراج البيانات من الصورة'; renderScanPreview();
    }
  }
  function applyOcrDrafts() {
    const accepted = (data.receipt.ocrDrafts || []).filter(draft => draft.confirmed && draft.productId && draft.quantity !== '' && draft.quantity !== null && Number.isFinite(Number(draft.quantity)) && Number(draft.quantity) >= 0);
    if (!accepted.length) { toast('أكد سطراً واحداً على الأقل بعد اختيار المنتج والكمية.'); return; }
    if (!confirm(`سيتم استبدال سطور الاستلام الحالية بـ ${accepted.length} سطراً مؤكداً. متابعة؟`)) return;
    data.receipt.lines = accepted.map((draft, index) => ({
      id: `scan-${Date.now()}-${index}`,
      productId: draft.productId,
      quantity: Number(draft.quantity),
      unit: draft.unit || getProduct(draft.productId)?.unit || '',
      reviewed: true,
      rawText: draft.rawText,
      ocrConfidence: draft.confidence
    }));
    data.receipt.date = new Date().toLocaleDateString('de-DE');
    data.receipt.ocrDrafts = [];
    persist(); renderReceipt(); toast(`تم اعتماد ${accepted.length} سطراً في الاستلام الحالي.`);
  }

  function render() {
    $('#stockView').hidden = activeTab !== 'stock';
    $('#receiptView').hidden = activeTab !== 'receipt';
    document.querySelectorAll('[data-tab]').forEach(button => button.classList.toggle('active', button.dataset.tab === activeTab));
    if (activeTab === 'stock') renderStock(); else renderReceipt();
  }
  function download(filename, blob) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  function exportJSON() {
    const backup = { ...data, exportedAt: new Date().toISOString() };
    download(`risa-chicken-${dateStamp()}.json`, new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' }));
    toast('تم تنزيل نسخة JSON من بياناتك.');
  }
  function dateStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  function excelRows() {
    const stock = [['اسم المنتج (DE)','اسم المنتج (AR)','الفئة (DE)','الفئة (AR)','رقم الصنف','الوحدة','الوحدة (AR)','الكمية الحالية','الحد الأدنى','حالة المخزون']];
    data.products.forEach(p => stock.push([p.name, p.arabicName || '', p.category || '', p.categoryAr || '', p.articleCode || '', p.unit || '', p.unitAr || '', p.stock === null || p.stock === '' ? '' : Number(p.stock), p.minimum === null || p.minimum === '' ? '' : Number(p.minimum), status(p)[0]]));
    const receipt = [['المورد','التاريخ','اسم المنتج (DE)','اسم المنتج (AR)','الفئة','رقم الصنف','الكمية','الوحدة','الوحدة (AR)','تمت المراجعة','ملاحظات']];
    data.receipt.lines.forEach(line => {
      const p = getProduct(line.productId);
      receipt.push([data.receipt.supplier, data.receipt.date, p?.name || '', p?.arabicName || '', p?.category || '', p?.articleCode || '', Number(line.quantity), line.unit, p?.unitAr || '', line.reviewed ? 'نعم' : 'لا', data.receipt.note || '']);
    });
    return [{ name: 'المخزون', rows: stock }, { name: 'استلام CHAMS', rows: receipt }];
  }
  function exportExcel() {
    try {
      const bytes = window.RisaXlsx.createXlsxBytes(excelRows());
      download(`risa-chicken-${dateStamp()}.xlsx`, new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      toast('تم تنزيل ملف Excel.');
    } catch (error) {
      console.error(error);
      toast('تعذر إنشاء ملف Excel.');
    }
  }
  function exportPDF() {
    const products = data.products.map(p => [p.name, p.arabicName || '', p.category || '', p.unit || '', p.unitAr || '', p.stock ?? 'غير مسجل', p.minimum ?? 'غير محدد', status(p)[0]]);
    const receipt = data.receipt.lines.map(line => {
      const p = getProduct(line.productId);
      return [p?.name || '', p?.articleCode || '', line.quantity, line.unit, line.reviewed ? 'نعم' : 'لا'];
    });
    const table = (heads, rows) => `<table><thead><tr>${heads.map(x => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    $('#printArea').innerHTML = `<h1>RISA CHICKEN – تقرير المخزون والاستلام</h1><div class="print-meta">تاريخ التصدير: ${esc(new Date().toLocaleString('de-DE'))}</div><h2>المخزون (${products.length} منتجات)</h2>${table(['المنتج (DE)','المنتج (AR)','الفئة','الوحدة','الوحدة (AR)','الكمية الحالية','الحد الأدنى','الحالة'], products)}<h2>استلام ${esc(data.receipt.supplier)} – ${esc(data.receipt.date)}</h2>${table(['المنتج','رقم الصنف','الكمية','الوحدة','تمت المراجعة'], receipt)}<div class="print-note"><b>ملاحظة:</b> ${esc(data.receipt.note || '—')}</div>`;
    window.print();
  }
  function restoreJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.products) || !parsed.receipt || !Array.isArray(parsed.receipt.lines)) throw new Error('bad backup');
        if (!confirm('سيتم استبدال البيانات الحالية بالملف المختار. هل تريد المتابعة؟')) return;
        data = { app: 'RISA Chicken', version: 1, products: parsed.products, receipt: parsed.receipt };
        persist(); render(); toast('تم استرجاع البيانات بنجاح.');
      } catch (error) { console.error(error); toast('ملف JSON غير صالح أو لا يخص RISA Chicken.'); }
    };
    reader.onerror = () => toast('تعذرت قراءة الملف.');
    reader.readAsText(file);
  }
  function addProduct(form) {
    const formData = new FormData(form);
    const name = String(formData.get('name') || '').trim();
    if (!name) return;
    data.products.push({ id: `p-${Date.now()}-${Math.random().toString(36).slice(2,7)}`, name, articleCode: String(formData.get('code') || '').trim(), unit: String(formData.get('unit') || '').trim(), stock: null, minimum: null });
    form.reset(); $('#addPanel').hidden = true; persist(); render(); toast('تمت إضافة المنتج.');
  }

  document.addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (tab) { activeTab = tab.dataset.tab; render(); return; }
    if (event.target.closest('#addToggle')) { $('#addPanel').hidden = !$('#addPanel').hidden; if (!$('#addPanel').hidden) $('#addPanel').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (event.target.closest('#jsonBtn')) { exportJSON(); return; }
    if (event.target.closest('#excelBtn')) { exportExcel(); return; }
    if (event.target.closest('#pdfBtn')) { exportPDF(); return; }
    if (event.target.closest('#restoreBtn')) { $('#jsonFile').click(); return; }
    if (event.target.closest('#cameraBtn')) { $('#cameraInput').click(); return; }
    if (event.target.closest('#galleryBtn')) { $('#galleryInput').click(); return; }
    if (event.target.closest('#runOcrBtn')) { runOcr(); return; }
    if (event.target.closest('#applyOcrBtn')) { applyOcrDrafts(); return; }
    const deleteButton = event.target.closest('[data-delete]');
    if (deleteButton) {
      const id = deleteButton.dataset.delete; const product = getProduct(id);
      if (!product || !confirm(`حذف المنتج: ${product.name}؟`)) return;
      data.products = data.products.filter(p => p.id !== id);
      data.receipt.lines = data.receipt.lines.filter(line => line.productId !== id);
      persist(); render(); toast('تم حذف المنتج.');
    }
  });
  document.addEventListener('input', event => {
    if (event.target.matches('[data-product-field]')) {
      const product = getProduct(event.target.dataset.id); if (!product) return;
      const field = event.target.dataset.productField;
      product[field] = event.target.value === '' ? null : Number(event.target.value);
      persist();
      const card = event.target.closest('.product-card');
      const [label, cls] = status(product); const badge = card.querySelector('.status');
      badge.textContent = label; badge.className = `status ${cls}`;
      const attention = data.products.filter(p => ['empty','low'].includes(status(p)[1])).length;
      const unknown = data.products.filter(p => p.stock === null || p.stock === '').length;
      $('#attentionCount').textContent = attention; $('#unknownCount').textContent = unknown;
    }
    if (event.target.matches('[data-quantity]')) {
      const line = data.receipt.lines.find(row => row.id === event.target.dataset.quantity);
      if (line) { line.quantity = event.target.value === '' ? '' : Number(event.target.value); persist(); }
    }
    if (event.target.matches('#search')) renderStock();
  });
  document.addEventListener('change', event => {
    if (event.target.matches('[data-reviewed]')) {
      const line = data.receipt.lines.find(row => row.id === event.target.dataset.reviewed);
      if (line) { line.reviewed = event.target.checked; persist(); renderReceipt(); }
    }
    if (event.target.matches('#jsonFile')) {
      const file = event.target.files && event.target.files[0]; if (file) restoreJSON(file); event.target.value = '';
    }
    if (event.target.matches('#cameraInput, #galleryInput')) {
      const file = event.target.files && event.target.files[0]; if (file) handleScanFile(file); event.target.value = '';
    }
    if (event.target.matches('[data-ocr-field]')) {
      const draft = (data.receipt.ocrDrafts || []).find(item => item.id === event.target.dataset.id);
      if (!draft) return;
      const field = event.target.dataset.ocrField;
      draft[field] = field === 'quantity' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value;
      if (field === 'productId' && draft.productId && !draft.unit) draft.unit = getProduct(draft.productId)?.unit || '';
      draft.confirmed = false;
      persist(); renderOcrReview();
    }
    if (event.target.matches('[data-ocr-confirm]')) {
      const draft = (data.receipt.ocrDrafts || []).find(item => item.id === event.target.dataset.ocrConfirm);
      if (!draft) return;
      const valid = draft.productId && draft.quantity !== '' && draft.quantity !== null && Number.isFinite(Number(draft.quantity)) && Number(draft.quantity) >= 0;
      draft.confirmed = Boolean(event.target.checked && valid);
      persist(); renderOcrReview();
    }
  });
  $('#addForm').addEventListener('submit', event => { event.preventDefault(); addProduct(event.currentTarget); });

  function normaliseCatalogName(value) {
    return String(value || '').toLocaleLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
  }
  function mergeMasterCatalog(saved, bundled) {
    if (!saved || !Array.isArray(saved.products) || !bundled || !Array.isArray(bundled.products)) return saved || bundled;
    const oldProducts = saved.products;
    const usedOldIds = new Set();
    const merged = bundled.products.map(master => {
      const masterNames = new Set([master.name, master.arabicName, ...(master.aliases || [])].map(normaliseCatalogName).filter(Boolean));
      const existing = oldProducts.find(old => {
        if (usedOldIds.has(old.id)) return false;
        const oldNames = [old.name, old.arabicName, ...(old.aliases || [])].map(normaliseCatalogName).filter(Boolean);
        return oldNames.some(name => masterNames.has(name)) || Boolean(master.articleCode && old.articleCode && master.articleCode === old.articleCode);
      });
      if (!existing) return master;
      usedOldIds.add(existing.id);
      const mergedAliases = [...new Set([...(master.aliases || []), ...(existing.aliases || []), ...(existing.name && existing.name !== master.name ? [existing.name] : [])])];
      return {
        ...master,
        ...existing,
        id: existing.id,
        name: master.name,
        arabicName: master.arabicName || existing.arabicName || '',
        category: master.category || existing.category || '',
        categoryAr: master.categoryAr || existing.categoryAr || '',
        unit: master.unit || existing.unit || '',
        unitAr: master.unitAr || existing.unitAr || '',
        aliases: mergedAliases,
        articleCode: existing.articleCode || master.articleCode || '',
        stock: existing.stock ?? null,
        minimum: existing.minimum ?? null
      };
    });
    // Preserve user-created products which are not part of the 142-row source catalogue.
    oldProducts.forEach(old => { if (!usedOldIds.has(old.id)) merged.push(old); });
    return {
      ...bundled,
      ...saved,
      app: 'RISA Chicken',
      version: 2,
      catalogSource: bundled.catalogSource || saved.catalogSource || 'Produktliste_Risa (1).pdf',
      catalogDate: bundled.catalogDate || saved.catalogDate || '28.11.2026',
      products: merged,
      receipt: saved.receipt || bundled.receipt
    };
  }
  function readBundledSeed() {
    const seed = document.getElementById('initialData');
    if (!seed) return null;
    try { return JSON.parse(seed.textContent); } catch (_) { return null; }
  }
  async function initialise() {
    $('#dateLabel').textContent = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
    const bundled = readBundledSeed();
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) data = JSON.parse(saved);
    } catch (error) { console.warn('Local save could not be read', error); }
    if (!bundled && !data) {
      try {
        const response = await fetch('data.json', { cache: 'no-store' });
        if (!response.ok) throw new Error('data.json unavailable');
        data = await response.json();
      } catch (error) { console.warn('Could not load data.json', error); }
    }
    if (bundled) data = data ? mergeMasterCatalog(data, bundled) : bundled;
    if (!data || !Array.isArray(data.products) || !data.receipt || !Array.isArray(data.receipt.lines)) {
      setSaveLabel('خطأ في البيانات'); toast('تعذر تحميل بيانات المشروع.'); return;
    }
    if (!Array.isArray(data.receipt.ocrDrafts)) data.receipt.ocrDrafts = [];
    if (typeof data.receipt.scanImage !== 'string') data.receipt.scanImage = '';
    persist();
    setSaveLabel('✓ جاهز'); render();
  }
  initialise();
})();
