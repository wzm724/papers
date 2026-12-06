// ==========================================================================
// PaperVault UI Controller — Search, 4D Tag Filtering, Split PDF Reader & Modals
// ==========================================================================

import {
  DIMENSIONS,
  PaperStore,
  parseDriveInput,
  fetchArxivMetadata,
  uploadPdfToGoogleDrive,
  listDriveFolderPdfs,
  parseFilenameMetadata
} from './store.js?v=2';
import { renderMarkdownWithMath, NOTE_TEMPLATES } from './markdown.js?v=2';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 180ms ease';
    setTimeout(() => el.remove(), 200);
  }, 2800);
}

const state = {
  presetView: 'all', // 'all' | 'drive_backed' | 'revisit' | 'baseline'
  searchQuery: '',
  sortBy: 'updated_desc', // 'updated_desc' | 'year_desc' | 'title_asc'
  filterMode: 'AND', // 'AND' | 'OR'
  selectedTags: {
    topic: new Set(),
    type: new Set(),
    role: new Set(),
    status: new Set()
  },
  selectedPaperId: null,
  splitPdfOpen: false,
  useRawExternalPdf: false,
  inlineEditingNotes: false,
  mobileDetailOpen: false,
  editingPaperId: null,
  editorSelectedTags: {
    topic: new Set(),
    type: new Set(),
    role: new Set(),
    status: new Set()
  },
  notePreviewMode: false
};

const store = new PaperStore((syncState) => {
  renderSyncBadge(syncState);
});

// ==========================================================================
// Theme Initialization
// ==========================================================================

function initTheme() {
  const saved = localStorage.getItem('papervault_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = saved || (prefersDark ? 'dark' : 'light');
  document.documentElement.setAttribute('data-theme', theme);
  updateThemeButton(theme);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('papervault_theme', next);
  updateThemeButton(next);
}

function updateThemeButton(theme) {
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) {
    btn.title = theme === 'dark' ? '切换为浅色纸张模式' : '切换为深色护眼模式';
    btn.setAttribute('aria-label', btn.title);
    btn.textContent = theme === 'dark' ? '☀ 浅色' : '☾ 深色';
  }
}

// ==========================================================================
// Filtering & Sorting Logic
// ==========================================================================

function hasActiveTagFilters() {
  return DIMENSIONS.some((d) => state.selectedTags[d].size > 0);
}

function getFilteredPapers() {
  const q = state.searchQuery.trim().toLowerCase();
  const activeTagList = [];
  for (const dim of DIMENSIONS) {
    for (const tag of state.selectedTags[dim]) {
      activeTagList.push({ dim, tag });
    }
  }

  const filtered = store.library.papers.filter((paper) => {
    // 1. Preset view filter
    if (state.presetView === 'drive_backed' && !paper.driveFileId && !paper.driveFileUrl) {
      return false;
    }
    if (state.presetView === 'revisit' && !(paper.tags.status || []).includes('待复读')) {
      return false;
    }
    if (state.presetView === 'baseline' && !(paper.tags.role || []).includes('Baseline')) {
      return false;
    }

    // 2. 4D Tag filters
    if (activeTagList.length > 0) {
      if (state.filterMode === 'AND') {
        const allMatch = activeTagList.every(({ dim, tag }) => (paper.tags[dim] || []).includes(tag));
        if (!allMatch) return false;
      } else {
        const anyMatch = activeTagList.some(({ dim, tag }) => (paper.tags[dim] || []).includes(tag));
        if (!anyMatch) return false;
      }
    }

    // 3. Full-text search
    if (q) {
      const allTags = DIMENSIONS.flatMap((d) => paper.tags[d] || []).join(' ');
      const haystack = [
        paper.title,
        paper.authors,
        paper.venue,
        paper.year,
        paper.arxivId,
        allTags,
        paper.notes
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });

  // 4. Sort
  filtered.sort((a, b) => {
    if (state.sortBy === 'year_desc') {
      const yDiff = ( parseInt(b.year, 10) || 0 ) - ( parseInt(a.year, 10) || 0 );
      if (yDiff !== 0) return yDiff;
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    }
    if (state.sortBy === 'title_asc') {
      return a.title.localeCompare(b.title, 'zh-CN');
    }
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  return filtered;
}

function computeTagCounts() {
  const counts = { topic: {}, type: {}, role: {}, status: {} };
  for (const paper of store.library.papers) {
    for (const dim of DIMENSIONS) {
      for (const t of paper.tags[dim] || []) {
        counts[dim][t] = (counts[dim][t] || 0) + 1;
      }
    }
  }
  return counts;
}

// ==========================================================================
// Render Functions
// ==========================================================================

function renderSyncBadge(syncState) {
  const dot = document.getElementById('sync-dot');
  const text = document.getElementById('sync-text');
  if (!dot || !text) return;

  dot.className = 'sync-dot';
  if (syncState.status === 'synced') dot.classList.add('synced');
  else if (syncState.status === 'syncing') dot.classList.add('syncing');
  else if (syncState.status === 'error') dot.classList.add('error');

  text.textContent = syncState.message;
}

function renderSidebar() {
  const papers = store.library.papers;
  const counts = computeTagCounts();

  // Update preset counts
  document.getElementById('count-all').textContent = papers.length;
  document.getElementById('count-drive').textContent = papers.filter((p) => p.driveFileId || p.driveFileUrl).length;
  document.getElementById('count-revisit').textContent = papers.filter((p) => (p.tags.status || []).includes('待复读')).length;
  document.getElementById('count-baseline').textContent = papers.filter((p) => (p.tags.role || []).includes('Baseline')).length;

  document.querySelectorAll('.nav-item[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === state.presetView);
  });

  const modeBtn = document.getElementById('btn-filter-mode');
  if (modeBtn) {
    modeBtn.textContent = state.filterMode === 'AND' ? '交集 AND' : '并集 OR';
    modeBtn.title = state.filterMode === 'AND' ? '同时满足所选全部标签（点击切换为任一匹配）' : '满足任一所选标签（点击切换为同时满足）';
  }

  // Render 4D tag blocks
  const container = document.getElementById('sidebar-dimensions');
  container.innerHTML = DIMENSIONS.map((dim) => {
    const info = store.library.taxonomy[dim];
    const tagsHtml = info.tags
      .map((tag) => {
        const isActive = state.selectedTags[dim].has(tag);
        const c = counts[dim][tag] || 0;
        return `<button type="button" class="tag-pill compact ${dim} ${isActive ? 'active' : ''}" data-action="toggle-filter-tag" data-dim="${dim}" data-tag="${escapeHtml(tag)}">
          <span>${escapeHtml(tag)}</span>
          <span class="tag-count">${c}</span>
        </button>`;
      })
      .join('');

    return `
      <section class="dimension-section">
        <div class="dimension-header">
          <span class="dimension-title">
            <span class="dim-dot ${dim}"></span>
            ${escapeHtml(info.label)}
          </span>
          <button type="button" class="dimension-add-btn" data-action="quick-add-tag" data-dim="${dim}" title="在「${escapeHtml(info.label)}」下新增标签">+</button>
        </div>
        <div class="sidebar-tag-list">
          ${tagsHtml || '<span style="font-size:12px;color:var(--text-tertiary);">暂无标签</span>'}
        </div>
      </section>
    `;
  }).join('');

  // Update Drive folder shortcut link
  const driveLink = document.getElementById('btn-open-drive-folder');
  if (driveLink) {
    driveLink.href = store.config.driveFolderUrl || 'https://drive.google.com/drive/my-drive';
  }
}

function renderActiveFiltersBar() {
  const bar = document.getElementById('active-filters-bar');
  const chipsContainer = document.getElementById('active-filter-chips');
  const hasTags = hasActiveTagFilters();
  const hasSearch = Boolean(state.searchQuery.trim());

  if (!hasTags && !hasSearch && state.presetView === 'all') {
    bar.hidden = true;
    return;
  }

  bar.hidden = false;
  const chips = [];

  if (state.presetView !== 'all') {
    const map = { drive_backed: '视图：已备份 PDF', revisit: '视图：待复读', baseline: '视图：实验 Baseline' };
    chips.push(`<span class="tag-pill compact static" style="background:var(--bg-elevated);border-color:var(--border-strong);">${map[state.presetView]}</span>`);
  }

  if (hasSearch) {
    chips.push(`<span class="tag-pill compact static" style="background:var(--bg-elevated);border-color:var(--border-strong);">搜索：“${escapeHtml(state.searchQuery.trim())}”</span>`);
  }

  for (const dim of DIMENSIONS) {
    for (const tag of state.selectedTags[dim]) {
      chips.push(`
        <button type="button" class="tag-pill compact ${dim} active" data-action="toggle-filter-tag" data-dim="${dim}" data-tag="${escapeHtml(tag)}" title="点击移除此筛选">
          <span>${escapeHtml(tag)}</span>
          <span>×</span>
        </button>
      `);
    }
  }

  chipsContainer.innerHTML = chips.join('');
}

function renderPaperList(filteredPapers) {
  const listEl = document.getElementById('paper-list');
  const summaryEl = document.getElementById('list-count-summary');
  summaryEl.textContent = `共显示 ${filteredPapers.length} / ${store.library.papers.length} 篇论文`;

  if (filteredPapers.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <h3>没有匹配的论文记录</h3>
        <p>${store.library.papers.length === 0 ? '点击右上角「+ 记录新论文」添加你读过的第一篇论文。' : '尝试清除部分标签筛选或调整搜索关键词。'}</p>
        ${
          store.library.papers.length === 0
            ? '<button type="button" class="btn btn-primary" id="btn-empty-new">+ 记录新论文</button>'
            : '<button type="button" class="btn" id="btn-empty-reset">清除全部筛选</button>'
        }
      </div>
    `;
    document.getElementById('btn-empty-new')?.addEventListener('click', () => openPaperModal(null));
    document.getElementById('btn-empty-reset')?.addEventListener('click', clearAllFilters);
    return;
  }

  // Ensure a valid selected paper on desktop
  if (!state.selectedPaperId || !filteredPapers.some((p) => p.id === state.selectedPaperId)) {
    state.selectedPaperId = filteredPapers[0].id;
  }

  listEl.innerHTML = filteredPapers
    .map((paper) => {
      const isSelected = paper.id === state.selectedPaperId;
      const venueYear = [paper.venue, paper.year].filter(Boolean).join(' ') || '未标年份';

      let pdfBadge = '';
      if (paper.driveFileId || paper.driveFileUrl) {
        pdfBadge = '<span class="pdf-indicator drive" title="PDF 已私密备份至 Google Drive">☁ Drive 已备份</span>';
      } else if (paper.externalPdfUrl) {
        pdfBadge = '<span class="pdf-indicator external" title="已关联 arXiv / 外部 PDF">PDF 链接</span>';
      }

      // Show up to 5 representative tags across the 4 dimensions
      const previewTags = [];
      for (const dim of ['role', 'status', 'topic', 'type']) {
        for (const t of paper.tags[dim] || []) {
          previewTags.push({ dim, tag: t });
        }
      }
      const tagsHtml = previewTags
        .slice(0, 5)
        .map(({ dim, tag }) => `<span class="tag-pill compact static ${dim}">${escapeHtml(tag)}</span>`)
        .join('');
      const extraCount = previewTags.length > 5 ? `<span style="font-size:11px;color:var(--text-tertiary);padding:2px 4px;">+${previewTags.length - 5}</span>` : '';

      return `
        <article class="paper-card ${isSelected ? 'selected' : ''}" data-paper-id="${escapeHtml(paper.id)}">
          <div class="paper-card-top">
            <span class="venue-badge">${escapeHtml(venueYear)}</span>
            ${pdfBadge}
          </div>
          <h3 class="paper-card-title">${escapeHtml(paper.title)}</h3>
          ${paper.authors ? `<p class="paper-card-authors">${escapeHtml(paper.authors)}</p>` : ''}
          <div class="paper-card-tags">${tagsHtml}${extraCount}</div>
        </article>
      `;
    })
    .join('');
}

function getEmbedPdfInfo(paper) {
  if (paper.driveFileId) {
    return {
      sourceLabel: `Google Drive 私密备份${paper.driveFileName ? ` · ${paper.driveFileName}` : ''}`,
      embedUrl: `https://drive.google.com/file/d/${paper.driveFileId}/preview`,
      openUrl: `https://drive.google.com/file/d/${paper.driveFileId}/view`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${paper.driveFileId}`,
      isDrive: true
    };
  }
  if (paper.driveFileUrl) {
    const parsed = parseDriveInput(paper.driveFileUrl);
    return {
      sourceLabel: 'Google Drive 备份链接',
      embedUrl: parsed.previewUrl,
      openUrl: parsed.viewUrl,
      downloadUrl: parsed.downloadUrl,
      isDrive: true
    };
  }
  if (paper.externalPdfUrl) {
    const gviewUrl = `https://docs.google.com/viewer?url=${encodeURIComponent(paper.externalPdfUrl)}&embedded=true`;
    return {
      sourceLabel: state.useRawExternalPdf ? '外部 PDF (浏览器原生预览)' : '外部 / arXiv PDF (兼容内嵌预览)',
      embedUrl: state.useRawExternalPdf ? paper.externalPdfUrl : gviewUrl,
      openUrl: paper.externalPdfUrl,
      downloadUrl: paper.externalPdfUrl,
      isDrive: false
    };
  }
  return null;
}

function renderPaperDetail() {
  const detailContainer = document.getElementById('detail-scroll-inner');
  const toolbarEl = document.getElementById('detail-toolbar');
  const pdfPane = document.getElementById('pdf-viewer-pane');
  const contentWrapper = document.getElementById('detail-content-wrapper');
  const workspaceBody = document.getElementById('workspace-body');
  const appShell = document.getElementById('app-shell');
  const exitBackBtn = document.getElementById('btn-exit-split-back');
  const switchEngineBtn = document.getElementById('btn-switch-pdf-engine');

  const paper = store.library.papers.find((p) => p.id === state.selectedPaperId);
  if (!paper) {
    toolbarEl.hidden = true;
    pdfPane.hidden = true;
    if (exitBackBtn) exitBackBtn.hidden = true;
    contentWrapper.classList.remove('with-pdf');
    workspaceBody.classList.remove('split-pdf-active');
    appShell.classList.remove('focus-reader');
    detailContainer.innerHTML = `
      <div class="empty-state" style="margin-top:80px;">
        <h3>选择或新增一篇论文</h3>
        <p>在左侧选择论文查看结构化笔记与 PDF 备份，或按快捷键 <code>N</code> 记录新论文。</p>
      </div>
    `;
    return;
  }

  toolbarEl.hidden = false;
  const pdfInfo = getEmbedPdfInfo(paper);

  // Split PDF button & Back button state
  const splitBtn = document.getElementById('btn-toggle-split-pdf');
  if (!pdfInfo) {
    state.splitPdfOpen = false;
    splitBtn.disabled = true;
    splitBtn.textContent = '暂无可预览 PDF';
  } else {
    splitBtn.disabled = false;
    splitBtn.textContent = state.splitPdfOpen ? '✕ 关闭分屏' : '◫ 分屏阅读 PDF & 笔记';
  }

  if (exitBackBtn) {
    exitBackBtn.hidden = !(state.splitPdfOpen && pdfInfo);
  }

  if (state.splitPdfOpen && pdfInfo) {
    pdfPane.hidden = false;
    contentWrapper.classList.add('with-pdf');
    workspaceBody.classList.add('split-pdf-active');
    appShell.classList.add('focus-reader');

    document.getElementById('pdf-source-label').textContent = pdfInfo.sourceLabel;
    document.getElementById('pdf-open-external').href = pdfInfo.openUrl;
    if (switchEngineBtn) {
      switchEngineBtn.hidden = pdfInfo.isDrive;
      switchEngineBtn.textContent = state.useRawExternalPdf ? '切换兼容预览' : '切换原生预览';
    }
    const iframe = document.getElementById('pdf-iframe');
    if (iframe.dataset.currentSrc !== pdfInfo.embedUrl) {
      iframe.src = pdfInfo.embedUrl;
      iframe.dataset.currentSrc = pdfInfo.embedUrl;
    }
  } else {
    pdfPane.hidden = true;
    contentWrapper.classList.remove('with-pdf');
    workspaceBody.classList.remove('split-pdf-active');
    appShell.classList.remove('focus-reader');
  }

  const venueYear = [paper.venue, paper.year].filter(Boolean).join(' · ');
  const updatedDate = paper.updatedAt ? new Date(paper.updatedAt).toLocaleDateString('zh-CN') : '';

  // 4D Tags Matrix
  const tagsMatrixHtml = DIMENSIONS.map((dim) => {
    const info = store.library.taxonomy[dim];
    const items = paper.tags[dim] || [];
    const pills = items.length
      ? items
          .map(
            (t) =>
              `<button type="button" class="tag-pill compact ${dim}" data-action="toggle-filter-tag" data-dim="${dim}" data-tag="${escapeHtml(t)}" title="点击按此标签筛选">${escapeHtml(t)}</button>`
          )
          .join('')
      : '<span style="font-size:12px;color:var(--text-tertiary);">未标记</span>';

    return `
      <div class="detail-tag-group">
        <span class="detail-tag-dim">${escapeHtml(info.label)}</span>
        <div class="detail-tag-items">${pills}</div>
      </div>
    `;
  }).join('');

  // PDF Backup Bar
  let backupBarHtml = '';
  if (paper.driveFileId || paper.driveFileUrl) {
    const parsed = parseDriveInput(paper.driveFileId || paper.driveFileUrl);
    backupBarHtml = `
      <div class="backup-status-bar">
        <div class="backup-info">
          <span class="pdf-indicator drive">☁ Google Drive 私密备份已关联</span>
          <span style="color:var(--text-secondary);font-size:12.5px;">${escapeHtml(paper.driveFileName || `ID: ${parsed.fileId.slice(0, 14)}...`)}</span>
        </div>
        <div class="backup-actions">
          <button type="button" class="btn" data-action="open-split-pdf">${state.splitPdfOpen ? '← 退出分屏' : '◫ 页内分屏阅读'}</button>
          <a class="btn" href="${escapeHtml(parsed.viewUrl)}" target="_blank" rel="noopener noreferrer">↗ 在 Drive 中打开</a>
          ${paper.externalPdfUrl ? `<a class="btn" href="${escapeHtml(paper.externalPdfUrl)}" target="_blank" rel="noopener noreferrer">arXiv 原文</a>` : ''}
        </div>
      </div>
    `;
  } else {
    backupBarHtml = `
      <div class="backup-status-bar">
        <div class="backup-info">
          <span class="pdf-indicator external">尚未关联 Google Drive 备份</span>
          <span style="color:var(--text-tertiary);font-size:12.5px;">可将带批注或原版 PDF 存入私密 Drive 目录防丢失</span>
        </div>
        <div class="backup-actions">
          <a class="btn" href="${escapeHtml(store.config.driveFolderUrl)}" target="_blank" rel="noopener noreferrer">1. 打开 Drive 备份目录</a>
          <button type="button" class="btn" data-action="edit-current-paper">2. 粘贴备份链接</button>
          ${paper.externalPdfUrl ? `<button type="button" class="btn" data-action="open-split-pdf">${state.splitPdfOpen ? '← 退出分屏' : '◫ 分屏预览 arXiv PDF'}</button>` : ''}
        </div>
      </div>
    `;
  }

  const notesAreaHtml = state.inlineEditingNotes
    ? `
      <div class="notes-section-header">
        <h2>正在边看边写笔记 (支持 Markdown 与 $...$ 公式)</h2>
        <div style="display:flex;gap:6px;">
          <button type="button" class="mini-btn" data-action="cancel-inline-notes">取消</button>
          <button type="button" class="btn btn-primary" style="padding:4px 12px;font-size:12.5px;" data-action="save-inline-notes">✓ 保存笔记 (Ctrl+S)</button>
        </div>
      </div>
      <textarea id="inline-notes-textarea" class="textarea-input notes-textarea" style="min-height:420px;">${escapeHtml(paper.notes)}</textarea>
    `
    : `
      <div class="notes-section-header">
        <h2>阅读笔记 (Markdown + LaTeX)</h2>
        <div style="display:flex;gap:6px;">
          <button type="button" class="mini-btn" data-action="start-inline-notes">✎ 页内直接记笔记</button>
          <button type="button" class="mini-btn" data-action="edit-current-paper">弹窗编辑全部信息</button>
        </div>
      </div>
      <div class="markdown-body">
        ${renderMarkdownWithMath(paper.notes)}
      </div>
    `;

  detailContainer.innerHTML = `
    <div class="reading-container">
      <div class="detail-meta-row">
        ${venueYear ? `<span class="detail-venue">${escapeHtml(venueYear)}</span>` : ''}
        ${paper.arxivId ? `<a href="https://arxiv.org/abs/${escapeHtml(paper.arxivId)}" target="_blank" rel="noopener noreferrer" style="font-family:var(--font-mono);">arXiv:${escapeHtml(paper.arxivId)}</a>` : ''}
        ${updatedDate ? `<span>更新于 ${escapeHtml(updatedDate)}</span>` : ''}
      </div>
      <h1 class="detail-title">${escapeHtml(paper.title)}</h1>
      ${paper.authors ? `<p class="detail-authors">${escapeHtml(paper.authors)}</p>` : ''}

      ${backupBarHtml}

      <div class="detail-tags-grid">
        ${tagsMatrixHtml}
      </div>

      ${notesAreaHtml}
    </div>
  `;
}

function renderAll() {
  renderSidebar();
  renderActiveFiltersBar();
  const filtered = getFilteredPapers();
  renderPaperList(filtered);
  renderPaperDetail();
}

function clearAllFilters() {
  state.presetView = 'all';
  state.searchQuery = '';
  document.getElementById('search-input').value = '';
  for (const dim of DIMENSIONS) {
    state.selectedTags[dim].clear();
  }
  renderAll();
}

// ==========================================================================
// Add / Edit Paper Modal
// ==========================================================================

function renderEditorTags() {
  const container = document.getElementById('editor-taxonomy-container');
  container.innerHTML = DIMENSIONS.map((dim) => {
    const info = store.library.taxonomy[dim];
    const selected = state.editorSelectedTags[dim];
    const pills = info.tags
      .map((tag) => {
        const isSel = selected.has(tag);
        return `<button type="button" class="tag-pill compact ${dim} ${isSel ? 'active' : ''}" data-editor-dim="${dim}" data-editor-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
      })
      .join('');

    return `
      <div class="editor-dim-block">
        <div class="editor-dim-header">
          <span class="dimension-title" style="font-size:12px;">
            <span class="dim-dot ${dim}"></span>
            ${escapeHtml(info.label)}
          </span>
          <div class="inline-tag-adder">
            <input type="text" class="inline-tag-input" placeholder="+ 新标签回车" data-inline-dim="${dim}" aria-label="在${escapeHtml(info.label)}中新建标签" />
            <button type="button" class="mini-btn" data-inline-add-btn="${dim}">添加</button>
          </div>
        </div>
        <div class="sidebar-tag-list">${pills}</div>
      </div>
    `;
  }).join('');
}

function openPaperModal(paperId = null) {
  const modal = document.getElementById('modal-paper-editor');
  const titleEl = document.getElementById('editor-modal-title');
  const existing = paperId ? store.library.papers.find((p) => p.id === paperId) : null;

  state.editingPaperId = existing ? existing.id : null;
  state.notePreviewMode = false;
  titleEl.textContent = existing ? '编辑论文与笔记' : '记录已读论文';

  document.getElementById('input-arxiv-fetch').value = existing?.arxivId || '';
  document.getElementById('input-paper-title').value = existing?.title || '';
  document.getElementById('input-paper-authors').value = existing?.authors || '';
  document.getElementById('input-paper-venue').value = existing?.venue || '';
  document.getElementById('input-paper-year').value = existing?.year || new Date().getFullYear().toString();
  document.getElementById('input-drive-link').value = existing?.driveFileUrl || existing?.driveFileId || '';
  document.getElementById('input-drive-filename').value = existing?.driveFileName || '';
  document.getElementById('input-external-pdf').value = existing?.externalPdfUrl || '';
  document.getElementById('input-paper-notes').value = existing ? existing.notes : NOTE_TEMPLATES.ke;

  document.getElementById('editor-drive-folder-btn').href = store.config.driveFolderUrl;
  updateDriveParseHint();

  for (const dim of DIMENSIONS) {
    state.editorSelectedTags[dim] = new Set(existing?.tags?.[dim] || []);
  }
  if (!existing) {
    // Helpful default status for newly logged read paper
    if (store.library.taxonomy.status.tags.includes('精读')) {
      state.editorSelectedTags.status.add('精读');
    }
  }

  renderEditorTags();
  syncEditorPreviewMode();

  modal.hidden = false;
  setTimeout(() => document.getElementById('input-paper-title').focus(), 40);
}

function closePaperModal() {
  document.getElementById('modal-paper-editor').hidden = true;
}

function updateDriveParseHint() {
  const val = document.getElementById('input-drive-link').value;
  const hint = document.getElementById('drive-parse-status');
  const parsed = parseDriveInput(val);
  if (!val.trim()) {
    hint.textContent = '将 PDF 上传到 Google Drive 后，复制「分享链接」粘贴到此处即可（无需公开权限，仅自己登录可见）。';
    hint.style.color = 'var(--text-tertiary)';
  } else if (parsed.fileId) {
    hint.textContent = `✓ 已识别 Google Drive 文件 ID：${parsed.fileId}`;
    hint.style.color = 'var(--success)';
  } else {
    hint.textContent = '已保存自定义备份链接（建议使用标准 Google Drive 文件链接以支持页内分屏预览）。';
    hint.style.color = 'var(--warning)';
  }
}

function syncEditorPreviewMode() {
  const textarea = document.getElementById('input-paper-notes');
  const preview = document.getElementById('editor-notes-preview');
  const toggleBtn = document.getElementById('btn-toggle-note-preview');

  if (state.notePreviewMode) {
    textarea.hidden = true;
    preview.hidden = false;
    preview.innerHTML = renderMarkdownWithMath(textarea.value);
    toggleBtn.textContent = '✎ 返回编辑源码';
  } else {
    textarea.hidden = false;
    preview.hidden = true;
    toggleBtn.textContent = '👁 预览公式与排版';
  }
}

function savePaperFromModal(e) {
  e?.preventDefault();
  const title = document.getElementById('input-paper-title').value.trim();
  if (!title) {
    showToast('请填写论文标题');
    document.getElementById('input-paper-title').focus();
    return;
  }

  const tagsObj = {};
  for (const dim of DIMENSIONS) {
    tagsObj[dim] = Array.from(state.editorSelectedTags[dim]);
  }

  const saved = store.upsertPaper({
    id: state.editingPaperId,
    title,
    authors: document.getElementById('input-paper-authors').value,
    venue: document.getElementById('input-paper-venue').value,
    year: document.getElementById('input-paper-year').value,
    arxivId: document.getElementById('input-arxiv-fetch').value,
    driveFileUrl: document.getElementById('input-drive-link').value,
    driveFileName: document.getElementById('input-drive-filename').value,
    externalPdfUrl: document.getElementById('input-external-pdf').value,
    tags: tagsObj,
    notes: document.getElementById('input-paper-notes').value
  });

  state.selectedPaperId = saved.id;
  state.mobileDetailOpen = true;
  document.getElementById('workspace-body').classList.add('mobile-detail-open');
  closePaperModal();
  renderAll();
  showToast(store.config.githubToken ? '已保存并正在同步至 GitHub' : '已保存在本地（可在左下角配置 GitHub 自动云同步）');
}

// ==========================================================================
// Tag Taxonomy Manager Modal
// ==========================================================================

function openTagManagerModal() {
  renderTagManagerContent();
  document.getElementById('modal-tag-manager').hidden = false;
}

function renderTagManagerContent() {
  const counts = computeTagCounts();
  const grid = document.getElementById('tag-manager-grid');

  grid.innerHTML = DIMENSIONS.map((dim) => {
    const info = store.library.taxonomy[dim];
    const rows = info.tags
      .map((tag) => {
        const c = counts[dim][tag] || 0;
        return `
          <div class="tag-manage-row">
            <span class="tag-pill compact static ${dim}">${escapeHtml(tag)} <span class="tag-count">(${c})</span></span>
            <div class="tag-manage-actions">
              <button type="button" class="mini-btn" data-tm-action="rename" data-dim="${dim}" data-tag="${escapeHtml(tag)}">改名</button>
              <button type="button" class="mini-btn" style="color:var(--danger);" data-tm-action="delete" data-dim="${dim}" data-tag="${escapeHtml(tag)}">删除</button>
            </div>
          </div>
        `;
      })
      .join('');

    return `
      <div class="tag-manager-card">
        <div>
          <div class="dimension-title">
            <span class="dim-dot ${dim}"></span>
            ${escapeHtml(info.label)}
            <span style="font-size:11.5px;font-weight:400;color:var(--text-tertiary);">${escapeHtml(info.subtitle)}</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;">
          <input type="text" class="text-input" style="padding:5px 9px;font-size:12.5px;" placeholder="输入新标签名称..." data-tm-input="${dim}" />
          <button type="button" class="btn btn-primary" style="padding:5px 11px;font-size:12.5px;" data-tm-add="${dim}">+ 新增</button>
        </div>
        <div class="tag-manage-list">
          ${rows || '<div style="font-size:12px;color:var(--text-tertiary);padding:8px 0;">暂无标签</div>'}
        </div>
      </div>
    `;
  }).join('');
}

// ==========================================================================
// Cloud Sync & Backup Settings Modal
// ==========================================================================

function openSettingsModal() {
  const cfg = store.config;
  document.getElementById('cfg-gh-owner').value = cfg.githubOwner;
  document.getElementById('cfg-gh-repo').value = cfg.githubRepo;
  document.getElementById('cfg-gh-branch').value = cfg.githubBranch;
  document.getElementById('cfg-gh-token').value = cfg.githubToken;
  document.getElementById('cfg-drive-folder').value = cfg.driveFolderId;
  document.getElementById('cfg-google-client-id').value = cfg.googleClientId || '';
  document.getElementById('modal-settings').hidden = false;
}

async function saveAndTestSettings(e) {
  e?.preventDefault();
  const folderRaw = document.getElementById('cfg-drive-folder').value.trim();
  const folderIdMatch = folderRaw.match(/folders\/([a-zA-Z0-9_-]+)/);
  const cleanFolderId = folderIdMatch ? folderIdMatch[1] : folderRaw;

  store.saveConfig({
    githubOwner: document.getElementById('cfg-gh-owner').value.trim() || 'wzm724',
    githubRepo: document.getElementById('cfg-gh-repo').value.trim() || 'papers',
    githubBranch: document.getElementById('cfg-gh-branch').value.trim() || 'main',
    githubToken: document.getElementById('cfg-gh-token').value.trim(),
    driveFolderId: cleanFolderId || '1EAt8w211P4skhsE5Sj-troFlKrUEdR-w',
    googleClientId: document.getElementById('cfg-google-client-id').value.trim()
  });

  renderSidebar();

  if (store.config.githubToken) {
    try {
      await store.pushToGitHub('Sync paper library from web client');
      showToast('✓ GitHub 云同步测试成功！数据已实时备份到仓库');
      document.getElementById('modal-settings').hidden = true;
    } catch (err) {
      showToast(`GitHub 连接失败：${err.message}`);
    }
  } else {
    store.setSyncState('local', '本地暂存模式 · 未配置 GitHub Token');
    showToast('设置已保存（当前为浏览器本地存储模式）');
    document.getElementById('modal-settings').hidden = true;
  }
}

// ==========================================================================
// Import / Export Utilities
// ==========================================================================

function exportLibraryJson() {
  const blob = new Blob([JSON.stringify(store.library, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `papers-backup-${date}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('已导出全量 JSON 备份文件');
}

function exportCurrentPaperMarkdown() {
  const paper = store.library.papers.find((p) => p.id === state.selectedPaperId);
  if (!paper) return;

  const tagLines = DIMENSIONS.map((d) => {
    const label = store.library.taxonomy[d].label;
    const list = (paper.tags[d] || []).join(', ') || '无';
    return `- **${label}**: ${list}`;
  }).join('\n');

  const md = `# ${paper.title}

- **作者**: ${paper.authors || '未记录'}
- **发表信息**: ${[paper.venue, paper.year].filter(Boolean).join(' ') || '未记录'}
${paper.arxivId ? `- **arXiv**: https://arxiv.org/abs/${paper.arxivId}\n` : ''}${paper.driveFileUrl ? `- **Google Drive PDF 备份**: ${paper.driveFileUrl}\n` : ''}${tagLines}

---

${paper.notes || ''}
`;

  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = paper.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
  a.href = url;
  a.download = `${safeName}.md`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('已导出当前论文 Markdown 笔记');
}

// ==========================================================================
// Event Wiring & Bootstrapping
// ==========================================================================

function bindEvents() {
  // Theme toggle
  document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);

  // Mobile sidebar menu
  const sidebar = document.getElementById('sidebar');
  document.getElementById('btn-mobile-menu').addEventListener('click', () => {
    sidebar.classList.toggle('mobile-open');
  });

  // Preset views
  document.querySelectorAll('.nav-item[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.presetView = btn.dataset.preset;
      sidebar.classList.remove('mobile-open');
      renderAll();
    });
  });

  // Filter mode toggle (AND / OR)
  document.getElementById('btn-filter-mode').addEventListener('click', () => {
    state.filterMode = state.filterMode === 'AND' ? 'OR' : 'AND';
    renderAll();
  });

  // Open Tag Manager
  document.getElementById('btn-open-tag-manager').addEventListener('click', openTagManagerModal);

  // Clear all filters
  document.getElementById('btn-clear-filters').addEventListener('click', clearAllFilters);

  // Delegated clicks for sidebar & detail tag filtering + quick add tag
  document.addEventListener('click', (e) => {
    const filterBtn = e.target.closest('[data-action="toggle-filter-tag"]');
    if (filterBtn) {
      const { dim, tag } = filterBtn.dataset;
      if (state.selectedTags[dim].has(tag)) {
        state.selectedTags[dim].delete(tag);
      } else {
        state.selectedTags[dim].add(tag);
      }
      renderAll();
      return;
    }

    const quickAddBtn = e.target.closest('[data-action="quick-add-tag"]');
    if (quickAddBtn) {
      const dim = quickAddBtn.dataset.dim;
      const label = store.library.taxonomy[dim].label;
      const name = window.prompt(`在「${label}」下新增标签：`);
      if (name && name.trim()) {
        const added = store.addTag(dim, name.trim());
        renderAll();
        showToast(added ? `已添加标签「${name.trim()}」` : '该标签已存在');
      }
      return;
    }

    const editCur = e.target.closest('[data-action="edit-current-paper"]');
    if (editCur && state.selectedPaperId) {
      openPaperModal(state.selectedPaperId);
      return;
    }

    const splitTrigger = e.target.closest('[data-action="open-split-pdf"]');
    if (splitTrigger) {
      state.splitPdfOpen = !state.splitPdfOpen;
      renderPaperDetail();
      return;
    }

    const startInline = e.target.closest('[data-action="start-inline-notes"]');
    if (startInline) {
      state.inlineEditingNotes = true;
      renderPaperDetail();
      document.getElementById('inline-notes-textarea')?.focus();
      return;
    }

    const cancelInline = e.target.closest('[data-action="cancel-inline-notes"]');
    if (cancelInline) {
      state.inlineEditingNotes = false;
      renderPaperDetail();
      return;
    }

    const saveInline = e.target.closest('[data-action="save-inline-notes"]');
    if (saveInline) {
      saveInlineNotes();
      return;
    }
  });

  // Paper list selection
  document.getElementById('paper-list').addEventListener('click', (e) => {
    const card = e.target.closest('.paper-card');
    if (!card) return;
    state.selectedPaperId = card.dataset.paperId;
    state.inlineEditingNotes = false;
    state.mobileDetailOpen = true;
    document.getElementById('workspace-body').classList.add('mobile-detail-open');
    renderAll();
  });

  // Mobile back to list
  document.getElementById('btn-mobile-back').addEventListener('click', () => {
    state.mobileDetailOpen = false;
    state.splitPdfOpen = false;
    document.getElementById('workspace-body').classList.remove('mobile-detail-open');
    renderPaperDetail();
  });

  // Search & Sort
  document.getElementById('search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderAll();
  });

  document.getElementById('sort-select').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderAll();
  });

  // Scan Google Drive Folder for New PDFs & Auto-Sync to GitHub
  document.getElementById('btn-scan-drive').addEventListener('click', async () => {
    if (!store.config.googleClientId) {
      openSettingsModal();
      document.getElementById('cfg-google-client-id').focus();
      showToast('首次在网页端直接扫描私密 Drive 目录，请填入 Google OAuth Client ID（或在 Antigravity 对话中让我帮你一键深度同步）');
      return;
    }

    const btn = document.getElementById('btn-scan-drive');
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '正在扫描 Drive...';

    try {
      const files = await listDriveFolderPdfs(store.config);
      const existingIds = new Set(store.library.papers.map((p) => p.driveFileId).filter(Boolean));
      const newFiles = files.filter((f) => f.id && !existingIds.has(f.id));

      if (newFiles.length === 0) {
        showToast(`扫描完成：Drive 目录共 ${files.length} 篇 PDF，全部已在书架中`);
        return;
      }

      let addedCount = 0;
      for (const file of newFiles) {
        const parsed = parseFilenameMetadata(file.name);
        let meta = {
          title: parsed.title,
          authors: '',
          venue: parsed.venue,
          year: parsed.year,
          arxivId: parsed.arxivId,
          externalPdfUrl: parsed.arxivId ? `https://arxiv.org/pdf/${parsed.arxivId}.pdf` : '',
          notes: NOTE_TEMPLATES.ke
        };

        if (parsed.arxivId) {
          try {
            const arx = await fetchArxivMetadata(parsed.arxivId);
            meta = {
              ...meta,
              title: arx.title || meta.title,
              authors: arx.authors,
              year: arx.year || meta.year,
              externalPdfUrl: arx.externalPdfUrl,
              notes: arx.abstract ? `> **Abstract**: ${arx.abstract}\n\n${NOTE_TEMPLATES.ke}` : NOTE_TEMPLATES.ke
            };
          } catch (_) {
            // Keep filename fallback
          }
        }

        store.upsertPaper({
          ...meta,
          driveFileUrl: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
          driveFileName: file.name,
          tags: {
            topic: ['Knowledge Editing'],
            type: [],
            role: [],
            status: ['待复读']
          }
        });
        addedCount++;
      }

      renderAll();
      showToast(`✓ 已从 Drive 导入 ${addedCount} 篇新论文并同步至 GitHub`);
    } catch (err) {
      showToast(err.message || '扫描 Drive 失败');
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  });

  // Primary Add Paper CTA
  document.getElementById('btn-new-paper').addEventListener('click', () => openPaperModal(null));

  // Detail toolbar actions
  document.getElementById('btn-exit-split-back').addEventListener('click', () => {
    state.splitPdfOpen = false;
    renderPaperDetail();
  });

  document.getElementById('btn-toggle-split-pdf').addEventListener('click', () => {
    state.splitPdfOpen = !state.splitPdfOpen;
    renderPaperDetail();
  });

  document.getElementById('btn-switch-pdf-engine').addEventListener('click', () => {
    state.useRawExternalPdf = !state.useRawExternalPdf;
    const iframe = document.getElementById('pdf-iframe');
    iframe.dataset.currentSrc = '';
    renderPaperDetail();
  });

  document.getElementById('btn-close-pdf-pane').addEventListener('click', () => {
    state.splitPdfOpen = false;
    renderPaperDetail();
  });

  document.getElementById('btn-edit-paper').addEventListener('click', () => {
    if (state.selectedPaperId) openPaperModal(state.selectedPaperId);
  });

  document.getElementById('btn-export-md').addEventListener('click', exportCurrentPaperMarkdown);

  document.getElementById('btn-delete-paper').addEventListener('click', () => {
    const paper = store.library.papers.find((p) => p.id === state.selectedPaperId);
    if (!paper) return;
    if (window.confirm(`确定要删除论文《${paper.title}》的记录吗？（Google Drive 中的 PDF 备份不会被删除）`)) {
      store.deletePaper(paper.id);
      state.selectedPaperId = null;
      state.splitPdfOpen = false;
      renderAll();
      showToast('已删除论文记录');
    }
  });

  // Paper Editor Modal interactions
  document.getElementById('btn-close-editor').addEventListener('click', closePaperModal);
  document.getElementById('btn-cancel-editor').addEventListener('click', closePaperModal);
  document.getElementById('form-paper-editor').addEventListener('submit', savePaperFromModal);
  document.getElementById('input-drive-link').addEventListener('input', updateDriveParseHint);

  // arXiv Smart Fetch
  document.getElementById('btn-fetch-arxiv').addEventListener('click', async () => {
    const raw = document.getElementById('input-arxiv-fetch').value.trim();
    const btn = document.getElementById('btn-fetch-arxiv');
    if (!raw) {
      showToast('请先粘贴 arXiv 链接或编号（如 2202.05262）');
      return;
    }
    const prevText = btn.textContent;
    btn.disabled = true;
    btn.textContent = '抓取中...';
    try {
      const meta = await fetchArxivMetadata(raw);
      document.getElementById('input-arxiv-fetch').value = meta.arxivId;
      document.getElementById('input-paper-title').value = meta.title;
      document.getElementById('input-paper-authors').value = meta.authors;
      if (!document.getElementById('input-paper-venue').value.trim()) {
        document.getElementById('input-paper-venue').value = meta.venue;
      }
      document.getElementById('input-paper-year').value = meta.year;
      document.getElementById('input-external-pdf').value = meta.externalPdfUrl;

      const notesEl = document.getElementById('input-paper-notes');
      if (meta.abstract && !notesEl.value.includes(meta.abstract.slice(0, 30))) {
        notesEl.value = `> **Abstract**: ${meta.abstract}\n\n` + notesEl.value;
        if (state.notePreviewMode) syncEditorPreviewMode();
      }
      showToast('✓ 已从 arXiv 自动填入标题、作者与摘要');
    } catch (err) {
      showToast(err.message || 'arXiv 抓取失败');
    } finally {
      btn.disabled = false;
      btn.textContent = prevText;
    }
  });

  // Direct PDF File Upload to Google Drive (or guided fallback)
  const pdfInput = document.getElementById('input-pdf-file-upload');
  document.getElementById('btn-trigger-drive-upload').addEventListener('click', () => {
    if (!store.config.googleClientId) {
      window.open(store.config.driveFolderUrl, '_blank', 'noopener');
      showToast('已打开你的 Drive 备份目录，拖入 PDF 后复制文件链接粘贴即可（如需页内直传可在设置填入 Google Client ID）');
      return;
    }
    pdfInput.click();
  });

  pdfInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const btn = document.getElementById('btn-trigger-drive-upload');
    btn.disabled = true;
    btn.textContent = '正在上传至 Drive...';
    try {
      const uploaded = await uploadPdfToGoogleDrive(file, store.config);
      document.getElementById('input-drive-link').value = uploaded.viewUrl;
      document.getElementById('input-drive-filename').value = uploaded.fileName;
      updateDriveParseHint();
      showToast(`✓ 已上传「${uploaded.fileName}」至 Google Drive 私密备份目录`);
    } catch (err) {
      showToast(err.message || '上传失败');
    } finally {
      btn.disabled = false;
      btn.textContent = '↑ 选择本地 PDF 上传';
      pdfInput.value = '';
    }
  });

  // Editor Tag selection & inline new tag creation
  document.getElementById('editor-taxonomy-container').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-editor-dim]');
    if (pill) {
      const dim = pill.dataset.editorDim;
      const tag = pill.dataset.editorTag;
      if (state.editorSelectedTags[dim].has(tag)) {
        state.editorSelectedTags[dim].delete(tag);
      } else {
        state.editorSelectedTags[dim].add(tag);
      }
      renderEditorTags();
      return;
    }

    const addBtn = e.target.closest('[data-inline-add-btn]');
    if (addBtn) {
      const dim = addBtn.dataset.inlineAddBtn;
      const input = document.querySelector(`[data-inline-dim="${dim}"]`);
      const val = input?.value.trim();
      if (val) {
        store.addTag(dim, val);
        state.editorSelectedTags[dim].add(val);
        renderEditorTags();
        renderSidebar();
      }
    }
  });

  document.getElementById('editor-taxonomy-container').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-inline-dim]')) {
      e.preventDefault();
      const dim = e.target.dataset.inlineDim;
      const val = e.target.value.trim();
      if (val) {
        store.addTag(dim, val);
        state.editorSelectedTags[dim].add(val);
        renderEditorTags();
        renderSidebar();
      }
    }
  });

  // Note templates & preview toggle
  document.getElementById('btn-tpl-ke').addEventListener('click', () => {
    const el = document.getElementById('input-paper-notes');
    el.value = el.value.trim() ? `${el.value.trim()}\n\n${NOTE_TEMPLATES.ke}` : NOTE_TEMPLATES.ke;
    if (state.notePreviewMode) syncEditorPreviewMode();
  });

  document.getElementById('btn-tpl-standard').addEventListener('click', () => {
    const el = document.getElementById('input-paper-notes');
    el.value = el.value.trim() ? `${el.value.trim()}\n\n${NOTE_TEMPLATES.standard}` : NOTE_TEMPLATES.standard;
    if (state.notePreviewMode) syncEditorPreviewMode();
  });

  document.getElementById('btn-toggle-note-preview').addEventListener('click', () => {
    state.notePreviewMode = !state.notePreviewMode;
    syncEditorPreviewMode();
  });

  // Tag Manager Modal actions
  document.getElementById('btn-close-tag-manager').addEventListener('click', () => {
    document.getElementById('modal-tag-manager').hidden = true;
  });

  document.getElementById('tag-manager-grid').addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-tm-add]');
    if (addBtn) {
      const dim = addBtn.dataset.tmAdd;
      const input = document.querySelector(`[data-tm-input="${dim}"]`);
      const val = input?.value.trim();
      if (val) {
        const ok = store.addTag(dim, val);
        renderTagManagerContent();
        renderAll();
        showToast(ok ? `已新增标签「${val}」` : '标签已存在');
      }
      return;
    }

    const actionBtn = e.target.closest('[data-tm-action]');
    if (!actionBtn) return;
    const { tmAction, dim, tag } = actionBtn.dataset;

    if (tmAction === 'rename') {
      const next = window.prompt(`将标签「${tag}」重命名为：`, tag);
      if (next && next.trim() && next.trim() !== tag) {
        store.renameTag(dim, tag, next.trim());
        if (state.selectedTags[dim].has(tag)) {
          state.selectedTags[dim].delete(tag);
          state.selectedTags[dim].add(next.trim());
        }
        renderTagManagerContent();
        renderAll();
        showToast(`已重命名为「${next.trim()}」并同步更新所有关联论文`);
      }
    } else if (tmAction === 'delete') {
      if (window.confirm(`确定删除标签「${tag}」吗？关联论文上的该标签也会移除。`)) {
        store.deleteTag(dim, tag);
        state.selectedTags[dim].delete(tag);
        renderTagManagerContent();
        renderAll();
        showToast(`已删除标签「${tag}」`);
      }
    }
  });

  document.getElementById('tag-manager-grid').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-tm-input]')) {
      e.preventDefault();
      const dim = e.target.dataset.tmInput;
      const val = e.target.value.trim();
      if (val) {
        store.addTag(dim, val);
        renderTagManagerContent();
        renderAll();
      }
    }
  });

  // Settings & Sync Modal
  document.getElementById('btn-sync-status').addEventListener('click', openSettingsModal);
  document.getElementById('btn-open-settings').addEventListener('click', openSettingsModal);
  document.getElementById('btn-close-settings').addEventListener('click', () => {
    document.getElementById('modal-settings').hidden = true;
  });
  document.getElementById('form-settings').addEventListener('submit', saveAndTestSettings);

  // Backup Export & Import
  document.getElementById('btn-export-json').addEventListener('click', exportLibraryJson);
  const importFile = document.getElementById('input-import-json');
  document.getElementById('btn-import-json').addEventListener('click', () => importFile.click());
  importFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed.papers)) {
        throw new Error('JSON 文件中未找到 papers 数组');
      }
      store.replaceAllData(parsed);
      state.selectedPaperId = null;
      renderAll();
      showToast(`✓ 已成功导入 ${store.library.papers.length} 篇论文数据`);
      document.getElementById('modal-settings').hidden = true;
    } catch (err) {
      showToast(`导入失败：${err.message}`);
    } finally {
      importFile.value = '';
    }
  });

  // Global Keyboard Shortcuts ('/' search, 'n' new paper, 'Escape' close modal or exit split PDF)
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    if (e.key === 'Escape') {
      const editorModal = document.getElementById('modal-paper-editor');
      const tmModal = document.getElementById('modal-tag-manager');
      const cfgModal = document.getElementById('modal-settings');
      if (!editorModal.hidden || !tmModal.hidden || !cfgModal.hidden) {
        editorModal.hidden = true;
        tmModal.hidden = true;
        cfgModal.hidden = true;
        return;
      }
      if (state.inlineEditingNotes) {
        state.inlineEditingNotes = false;
        renderPaperDetail();
        return;
      }
      if (state.splitPdfOpen) {
        state.splitPdfOpen = false;
        renderPaperDetail();
        return;
      }
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      if (!document.getElementById('modal-paper-editor').hidden) {
        e.preventDefault();
        savePaperFromModal();
      } else if (state.inlineEditingNotes) {
        e.preventDefault();
        saveInlineNotes();
      }
      return;
    }

    if (isTyping) return;

    if (e.key === '/') {
      e.preventDefault();
      document.getElementById('search-input').focus();
    } else if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openPaperModal(null);
    }
  });
}

function saveInlineNotes() {
  const paper = store.library.papers.find((p) => p.id === state.selectedPaperId);
  const textarea = document.getElementById('inline-notes-textarea');
  if (!paper || !textarea) return;
  store.upsertPaper({
    ...paper,
    notes: textarea.value
  });
  state.inlineEditingNotes = false;
  renderAll();
  showToast('✓ 笔记已保存并同步');
}

async function bootstrap() {
  initTheme();
  bindEvents();
  await store.init();
  renderAll();
}

bootstrap();
