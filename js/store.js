// ==========================================================================
// PaperVault Store — Data Model, 4D Tag Taxonomy, GitHub API Sync & Drive Utils
// ==========================================================================

const LOCAL_DATA_KEY = 'papervault_library_v1';
const LOCAL_CONFIG_KEY = 'papervault_config_v1';
const LOCAL_DIRTY_KEY = 'papervault_dirty_v1';

export const DIMENSIONS = ['topic', 'type', 'role', 'status'];

export const DEFAULT_CONFIG = {
  githubOwner: 'wzm724',
  githubRepo: 'papers',
  githubBranch: 'main',
  githubPath: 'data/library.json',
  githubToken: '',
  driveFolderId: '1EAt8w211P4skhsE5Sj-troFlKrUEdR-w',
  driveFolderUrl: 'https://drive.google.com/drive/folders/1EAt8w211P4skhsE5Sj-troFlKrUEdR-w',
  googleClientId: ''
};

export const DEFAULT_LIBRARY = {
  version: 1,
  updatedAt: new Date().toISOString(),
  settings: {
    driveFolderId: DEFAULT_CONFIG.driveFolderId,
    driveFolderName: 'Papers_PDF_Backup',
    driveFolderUrl: DEFAULT_CONFIG.driveFolderUrl
  },
  taxonomy: {
    topic: {
      label: '研究主题',
      subtitle: 'Topic · 技术子方向',
      tags: [
        'Knowledge Editing',
        'Locate-then-Edit',
        'Memory-Based',
        'Meta-Learning',
        'Lifelong Editing',
        'Multimodal Editing',
        'Interpretability',
        'Unlearning',
        'Hallucination',
        'RAG'
      ]
    },
    type: {
      label: '论文形态',
      subtitle: 'Type · 贡献性质',
      tags: ['Method', 'Analysis', 'Benchmark', 'Survey', 'Toolkit']
    },
    role: {
      label: '科研价值',
      subtitle: 'Role · 对我研究的作用',
      tags: ['基石必读', 'Baseline', '灵感来源', '待引用', '局限/反例']
    },
    status: {
      label: '阅读状态',
      subtitle: 'Status · 消化程度',
      tags: ['精读', '略读', '待复读', '已看代码/复现']
    }
  },
  papers: []
};

// Safe chunked UTF-8 <-> Base64 helpers (handles Chinese & large JSON without stack overflow)
export function encodeUtf8Base64(str) {
  const bytes = new TextEncoder().encode(str);
  const chunkSize = 0x2000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function decodeUtf8Base64(base64) {
  const cleaned = String(base64).replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

// Parse Google Drive file URLs or raw file IDs
export function parseDriveInput(rawInput) {
  const val = String(rawInput || '').trim();
  if (!val) {
    return { fileId: '', viewUrl: '', previewUrl: '', downloadUrl: '' };
  }

  let fileId = '';
  const fileMatch = val.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  const idParamMatch = val.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  const rawIdMatch = val.match(/^[a-zA-Z0-9_-]{18,}$/);

  if (fileMatch) {
    fileId = fileMatch[1];
  } else if (idParamMatch) {
    fileId = idParamMatch[1];
  } else if (rawIdMatch) {
    fileId = rawIdMatch[0];
  }

  if (!fileId) {
    return { fileId: '', viewUrl: val, previewUrl: val, downloadUrl: val };
  }

  return {
    fileId,
    viewUrl: `https://drive.google.com/file/d/${fileId}/view`,
    previewUrl: `https://drive.google.com/file/d/${fileId}/preview`,
    downloadUrl: `https://drive.google.com/uc?export=download&id=${fileId}`
  };
}

// Parse arXiv ID & fetch paper metadata from official CORS-enabled arXiv API
export function extractArxivId(input) {
  const s = String(input || '').trim();
  if (!s) return '';
  const cleaned = s
    .replace(/^arxiv:\s*/i, '')
    .replace(/\.pdf$/i, '');
  const urlMatch = cleaned.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i);
  if (urlMatch) return urlMatch[1];
  const bareMatch = cleaned.match(/^([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)$/);
  if (bareMatch) return bareMatch[1];
  return '';
}

export async function fetchArxivMetadata(rawInput) {
  const arxivId = extractArxivId(rawInput);
  if (!arxivId) {
    throw new Error('请输入有效的 arXiv 链接或编号（例如 2202.05262 或 https://arxiv.org/abs/2202.05262）');
  }

  const endpoint = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(arxivId)}`;
  const res = await fetch(endpoint);
  if (!res.ok) {
    throw new Error(`arXiv 请求失败 (HTTP ${res.status})`);
  }

  const xmlText = await res.text();
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const entry = doc.querySelector('entry');
  if (!entry) {
    throw new Error('未找到对应的 arXiv 论文条目');
  }

  const rawTitle = (entry.querySelector('title')?.textContent || '').replace(/\s+/g, ' ').trim();
  if (!rawTitle || rawTitle.toLowerCase() === 'error') {
    throw new Error('未找到对应的 arXiv 论文，请检查编号是否正确');
  }

  const authors = Array.from(entry.querySelectorAll('author > name'))
    .map((n) => n.textContent.trim())
    .filter(Boolean)
    .join(', ');

  const published = entry.querySelector('published')?.textContent || '';
  const year = published ? published.slice(0, 4) : '';
  const summary = (entry.querySelector('summary')?.textContent || '').replace(/\s+/g, ' ').trim();
  const baseId = arxivId.replace(/v\d+$/i, '');

  return {
    arxivId: baseId,
    title: rawTitle,
    authors,
    year,
    venue: 'arXiv',
    externalPdfUrl: `https://arxiv.org/pdf/${baseId}.pdf`,
    abstract: summary
  };
}

// Browser-Direct Google Drive Integration (Upload & Folder Sync via Google Identity Services)
let cachedGoogleAccessToken = '';

function requestGoogleDriveToken(clientId) {
  if (!clientId) {
    return Promise.reject(new Error('MISSING_GOOGLE_CLIENT_ID'));
  }
  if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
    return Promise.reject(new Error('Google 授权组件尚未加载，请检查网络设置'));
  }
  if (cachedGoogleAccessToken) {
    return Promise.resolve(cachedGoogleAccessToken);
  }
  return new Promise((resolve, reject) => {
    const tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: 'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file',
      callback: (resp) => {
        if (resp.error) {
          reject(new Error(resp.error_description || resp.error));
        } else {
          cachedGoogleAccessToken = resp.access_token;
          resolve(resp.access_token);
        }
      }
    });
    tokenClient.requestAccessToken({ prompt: '' });
  });
}

export function parseFilenameMetadata(filename) {
  const stem = String(filename || '').replace(/\.pdf$/i, '').trim();

  // Pattern 1: pure arXiv ID e.g. 2305.13172v3
  const arxivMatch = stem.match(/^(\d{4}\.\d{4,5})(?:v\d+)?$/);
  if (arxivMatch) {
    return {
      arxivId: arxivMatch[1],
      title: `arXiv:${arxivMatch[1]}`,
      venue: 'arXiv',
      year: `20${arxivMatch[1].slice(0, 2)}`
    };
  }

  // Pattern 2: YYYY_VENUE_Title_Words (e.g. 2025_ICLR_AlphaEdit_Null-Space_...)
  const yvMatch = stem.match(/^(20\d{2})_([A-Za-z]+)_(.+)$/);
  if (yvMatch) {
    return {
      arxivId: '',
      year: yvMatch[1],
      venue: yvMatch[2],
      title: yvMatch[3].replace(/_/g, ' ').trim()
    };
  }

  // Pattern 3: VENUE-YYYY-slug-Paper-Conference (e.g. NeurIPS-2022-locating-and-editing-...)
  const vyMatch = stem.match(/^([A-Za-z]+)-(20\d{2})-(.+?)(?:-Paper(?:-Conference)?)?$/i);
  if (vyMatch) {
    const words = vyMatch[3]
      .split('-')
      .map((w) => (w.length > 3 ? w[0].toUpperCase() + w.slice(1) : w))
      .join(' ');
    return {
      arxivId: '',
      year: vyMatch[2],
      venue: vyMatch[1],
      title: words
    };
  }

  return {
    arxivId: '',
    year: '',
    venue: '',
    title: stem.replace(/^[\d]+_/, '').replace(/[_-]+/g, ' ').trim() || stem
  };
}

export async function listDriveFolderPdfs(config) {
  const token = await requestGoogleDriveToken(config.googleClientId);
  const folderId = config.driveFolderId || DEFAULT_CONFIG.driveFolderId;
  const q = `'${folderId}' in parents and mimeType='application/pdf' and trashed=false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,modifiedTime,webViewLink)&pageSize=200&orderBy=modifiedTime desc`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (res.status === 401) {
    cachedGoogleAccessToken = '';
    throw new Error('Google 授权已过期，请再点一次重试');
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`读取 Google Drive 目录失败 (${res.status}): ${errText.slice(0, 120)}`);
  }
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

export async function uploadPdfToGoogleDrive(file, config) {
  const token = await requestGoogleDriveToken(config.googleClientId);
  const metadata = {
    name: file.name,
    mimeType: 'application/pdf',
    parents: config.driveFolderId ? [config.driveFolderId] : undefined
  };

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', file);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form
    }
  );

  if (uploadRes.status === 401) {
    cachedGoogleAccessToken = '';
    throw new Error('Google 授权已过期，请再试一次');
  }

  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`上传到 Google Drive 失败 (${uploadRes.status}): ${errText.slice(0, 120)}`);
  }

  const data = await uploadRes.json();
  return {
    fileId: data.id,
    fileName: data.name || file.name,
    viewUrl: data.webViewLink || `https://drive.google.com/file/d/${data.id}/view`
  };
}

// Normalize library structure to protect against schema drift
export function normalizeLibrary(raw) {
  const base = structuredClone(DEFAULT_LIBRARY);
  if (!raw || typeof raw !== 'object') return base;

  base.version = raw.version || 1;
  base.updatedAt = raw.updatedAt || new Date().toISOString();
  if (raw.settings && typeof raw.settings === 'object') {
    base.settings = { ...base.settings, ...raw.settings };
  }

  if (raw.taxonomy && typeof raw.taxonomy === 'object') {
    for (const dim of DIMENSIONS) {
      if (raw.taxonomy[dim] && Array.isArray(raw.taxonomy[dim].tags)) {
        base.taxonomy[dim] = {
          ...base.taxonomy[dim],
          ...raw.taxonomy[dim],
          tags: Array.from(new Set(raw.taxonomy[dim].tags.map((t) => String(t).trim()).filter(Boolean)))
        };
      }
    }
  }

  if (Array.isArray(raw.papers)) {
    base.papers = raw.papers.map((p) => {
      const driveParsed = parseDriveInput(p.driveFileId || p.driveFileUrl || '');
      const normalizedTags = {};
      for (const dim of DIMENSIONS) {
        normalizedTags[dim] = Array.isArray(p.tags?.[dim])
          ? Array.from(new Set(p.tags[dim].map((t) => String(t).trim()).filter(Boolean)))
          : [];
        // Ensure any tag used by a paper also exists in taxonomy
        for (const t of normalizedTags[dim]) {
          if (!base.taxonomy[dim].tags.includes(t)) {
            base.taxonomy[dim].tags.push(t);
          }
        }
      }

      return {
        id: p.id || `paper-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: String(p.title || '未命名论文').trim(),
        authors: String(p.authors || '').trim(),
        venue: String(p.venue || '').trim(),
        year: String(p.year || '').trim(),
        arxivId: String(p.arxivId || '').trim(),
        externalPdfUrl: String(p.externalPdfUrl || '').trim(),
        driveFileId: driveParsed.fileId,
        driveFileUrl: driveParsed.viewUrl || String(p.driveFileUrl || '').trim(),
        driveFileName: String(p.driveFileName || '').trim(),
        tags: normalizedTags,
        notes: String(p.notes || ''),
        createdAt: p.createdAt || new Date().toISOString(),
        updatedAt: p.updatedAt || new Date().toISOString()
      };
    });
  }

  return base;
}

export class PaperStore {
  constructor(onStatusChange) {
    this.onStatusChange = onStatusChange || (() => {});
    this.config = this.loadConfig();
    this.library = structuredClone(DEFAULT_LIBRARY);
    this.remoteSha = '';
    this.syncState = {
      status: 'idle', // 'idle' | 'syncing' | 'synced' | 'local' | 'error'
      message: '正在加载论文库...'
    };
    this.syncTimer = null;
  }

  loadConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(LOCAL_CONFIG_KEY) || '{}');
      return { ...DEFAULT_CONFIG, ...saved };
    } catch (_) {
      return { ...DEFAULT_CONFIG };
    }
  }

  saveConfig(nextConfig) {
    this.config = { ...this.config, ...nextConfig };
    if (this.config.driveFolderId) {
      this.config.driveFolderUrl = `https://drive.google.com/drive/folders/${this.config.driveFolderId}`;
    }
    localStorage.setItem(LOCAL_CONFIG_KEY, JSON.stringify(this.config));
  }

  setSyncState(status, message) {
    this.syncState = { status, message };
    this.onStatusChange(this.syncState);
  }

  isDirty() {
    return localStorage.getItem(LOCAL_DIRTY_KEY) === '1';
  }

  markDirty(flag) {
    if (flag) {
      localStorage.setItem(LOCAL_DIRTY_KEY, '1');
    } else {
      localStorage.removeItem(LOCAL_DIRTY_KEY);
    }
  }

  saveLocalSnapshot() {
    localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(this.library));
  }

  async init() {
    let localCopy = null;
    try {
      const raw = localStorage.getItem(LOCAL_DATA_KEY);
      if (raw) localCopy = normalizeLibrary(JSON.parse(raw));
    } catch (_) {
      localCopy = null;
    }

    // 1. If GitHub Token is configured, read directly from GitHub API (zero CDN lag!)
    if (this.config.githubToken) {
      try {
        this.setSyncState('syncing', '正在从 GitHub 同步最新数据...');
        const remote = await this.fetchFromGitHubApi();
        if (localCopy && this.isDirty()) {
          // Push local unsynced changes up to GitHub
          this.library = localCopy;
          await this.pushToGitHub('Sync pending local changes');
        } else {
          this.library = remote;
          this.saveLocalSnapshot();
          this.setSyncState('synced', '已连接 GitHub 云同步');
        }
        return this.library;
      } catch (err) {
        console.warn('GitHub API read failed, falling back to static file/local:', err);
      }
    }

    // 2. Otherwise read ./data/library.json from static host (unless local has unsynced edits)
    try {
      const res = await fetch(`./data/library.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const staticData = normalizeLibrary(await res.json());
        if (localCopy && this.isDirty()) {
          this.library = localCopy;
          this.setSyncState('local', '本地有未同步修改 · 点击配置 GitHub Token');
        } else {
          this.library = staticData;
          this.saveLocalSnapshot();
          this.setSyncState(
            this.config.githubToken ? 'error' : 'local',
            this.config.githubToken ? 'GitHub 同步异常，当前显示缓存' : '只读/本地暂存 · 点击开启 GitHub 云同步'
          );
        }
        return this.library;
      }
    } catch (_) {
      // Offline fallback
    }

    if (localCopy) {
      this.library = localCopy;
    }
    this.setSyncState('local', '本地离线模式 · 点击配置 GitHub 云同步');
    return this.library;
  }

  async fetchFromGitHubApi() {
    const { githubOwner, githubRepo, githubBranch, githubPath, githubToken } = this.config;
    const url = `https://api.github.com/repos/${githubOwner}/${githubRepo}/contents/${githubPath}?ref=${encodeURIComponent(githubBranch)}`;
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${githubToken}`,
        'X-GitHub-Api-Version': '2022-11-28'
      },
      cache: 'no-store'
    });

    if (!res.ok) {
      throw new Error(`GitHub API HTTP ${res.status}`);
    }

    const meta = await res.json();
    this.remoteSha = meta.sha || '';

    let contentStr = '';
    if (meta.content) {
      contentStr = decodeUtf8Base64(meta.content);
    } else if (meta.sha) {
      // Large file >1MB fallback via Git Blobs API
      const blobRes = await fetch(
        `https://api.github.com/repos/${githubOwner}/${githubRepo}/git/blobs/${meta.sha}`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${githubToken}`
          }
        }
      );
      const blobJson = await blobRes.json();
      contentStr = decodeUtf8Base64(blobJson.content || '');
    }

    return normalizeLibrary(JSON.parse(contentStr));
  }

  async pushToGitHub(commitMessage = 'Update papers library', isRetry = false) {
    const { githubOwner, githubRepo, githubBranch, githubPath, githubToken } = this.config;
    if (!githubToken) {
      this.markDirty(true);
      this.setSyncState('local', '已保存在本地浏览器 · 配置 Token 即可同步到 GitHub');
      return false;
    }

    this.setSyncState('syncing', '正在备份到 GitHub 仓库...');

    try {
      if (!this.remoteSha) {
        try {
          const checkRes = await fetch(
            `https://api.github.com/repos/${githubOwner}/${githubRepo}/contents/${githubPath}?ref=${encodeURIComponent(githubBranch)}`,
            {
              headers: {
                Accept: 'application/vnd.github+json',
                Authorization: `Bearer ${githubToken}`
              },
              cache: 'no-store'
            }
          );
          if (checkRes.ok) {
            const checkJson = await checkRes.json();
            this.remoteSha = checkJson.sha || '';
          }
        } catch (_) {
          // File may not exist yet
        }
      }

      const jsonPretty = JSON.stringify(this.library, null, 2) + '\n';
      const body = {
        message: commitMessage,
        content: encodeUtf8Base64(jsonPretty),
        branch: githubBranch
      };
      if (this.remoteSha) {
        body.sha = this.remoteSha;
      }

      const putRes = await fetch(
        `https://api.github.com/repos/${githubOwner}/${githubRepo}/contents/${githubPath}`,
        {
          method: 'PUT',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${githubToken}`,
            'Content-Type': 'application/json',
            'X-GitHub-Api-Version': '2022-11-28'
          },
          body: JSON.stringify(body)
        }
      );

      if (putRes.status === 409 && !isRetry) {
        this.remoteSha = '';
        return await this.pushToGitHub(commitMessage, true);
      }

      if (!putRes.ok) {
        const errBody = await putRes.json().catch(() => ({}));
        throw new Error(errBody.message || `HTTP ${putRes.status}`);
      }

      const result = await putRes.json();
      this.remoteSha = result.content?.sha || this.remoteSha;
      this.markDirty(false);
      const timeStr = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
      this.setSyncState('synced', `已同步至 GitHub (${timeStr})`);
      return true;
    } catch (err) {
      this.markDirty(true);
      this.setSyncState('error', `同步失败：${err.message}`);
      throw err;
    }
  }

  schedulePersist(commitMessage) {
    this.library.updatedAt = new Date().toISOString();
    this.saveLocalSnapshot();
    this.markDirty(true);

    if (!this.config.githubToken) {
      this.setSyncState('local', '已保存在本地 · 配置 Token 后自动同步至 GitHub');
      return;
    }

    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.setSyncState('syncing', '准备同步至 GitHub...');
    this.syncTimer = setTimeout(() => {
      this.pushToGitHub(commitMessage).catch((e) => console.error('Auto-sync error:', e));
    }, 550);
  }

  // Paper CRUD
  upsertPaper(paperInput) {
    const now = new Date().toISOString();
    const driveInfo = parseDriveInput(paperInput.driveFileUrl || paperInput.driveFileId || '');
    const cleanTags = {};

    for (const dim of DIMENSIONS) {
      cleanTags[dim] = Array.isArray(paperInput.tags?.[dim])
        ? Array.from(new Set(paperInput.tags[dim].map((t) => String(t).trim()).filter(Boolean)))
        : [];
      for (const tag of cleanTags[dim]) {
        if (!this.library.taxonomy[dim].tags.includes(tag)) {
          this.library.taxonomy[dim].tags.push(tag);
        }
      }
    }

    const idx = this.library.papers.findIndex((p) => p.id === paperInput.id);
    const record = {
      id: paperInput.id || `paper-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: String(paperInput.title || '').trim(),
      authors: String(paperInput.authors || '').trim(),
      venue: String(paperInput.venue || '').trim(),
      year: String(paperInput.year || '').trim(),
      arxivId: extractArxivId(paperInput.arxivId || paperInput.externalPdfUrl || '') || String(paperInput.arxivId || '').trim(),
      externalPdfUrl: String(paperInput.externalPdfUrl || '').trim(),
      driveFileId: driveInfo.fileId,
      driveFileUrl: driveInfo.viewUrl || String(paperInput.driveFileUrl || '').trim(),
      driveFileName: String(paperInput.driveFileName || '').trim(),
      tags: cleanTags,
      notes: String(paperInput.notes || ''),
      createdAt: idx >= 0 ? this.library.papers[idx].createdAt : now,
      updatedAt: now
    };

    if (idx >= 0) {
      this.library.papers[idx] = record;
      this.schedulePersist(`Update paper: ${record.title.slice(0, 50)}`);
    } else {
      this.library.papers.unshift(record);
      this.schedulePersist(`Add paper: ${record.title.slice(0, 50)}`);
    }

    return record;
  }

  deletePaper(paperId) {
    const target = this.library.papers.find((p) => p.id === paperId);
    this.library.papers = this.library.papers.filter((p) => p.id !== paperId);
    this.schedulePersist(`Remove paper: ${(target?.title || paperId).slice(0, 45)}`);
  }

  // 4D Tag Taxonomy Operations
  addTag(dim, rawName) {
    const name = String(rawName || '').trim();
    if (!name || !this.library.taxonomy[dim]) return false;
    if (this.library.taxonomy[dim].tags.includes(name)) return false;
    this.library.taxonomy[dim].tags.push(name);
    this.schedulePersist(`Add tag [${dim}]: ${name}`);
    return true;
  }

  renameTag(dim, oldName, rawNewName) {
    const newName = String(rawNewName || '').trim();
    if (!newName || oldName === newName || !this.library.taxonomy[dim]) return false;
    const tags = this.library.taxonomy[dim].tags;
    const idx = tags.indexOf(oldName);
    if (idx < 0) return false;

    if (tags.includes(newName)) {
      tags.splice(idx, 1);
    } else {
      tags[idx] = newName;
    }

    for (const paper of this.library.papers) {
      const list = paper.tags[dim] || [];
      const pIdx = list.indexOf(oldName);
      if (pIdx >= 0) {
        list[pIdx] = newName;
        paper.tags[dim] = Array.from(new Set(list));
      }
    }

    this.schedulePersist(`Rename tag [${dim}]: ${oldName} -> ${newName}`);
    return true;
  }

  deleteTag(dim, tagName) {
    if (!this.library.taxonomy[dim]) return false;
    this.library.taxonomy[dim].tags = this.library.taxonomy[dim].tags.filter((t) => t !== tagName);
    for (const paper of this.library.papers) {
      if (Array.isArray(paper.tags[dim])) {
        paper.tags[dim] = paper.tags[dim].filter((t) => t !== tagName);
      }
    }
    this.schedulePersist(`Delete tag [${dim}]: ${tagName}`);
    return true;
  }

  replaceAllData(importedRaw) {
    this.library = normalizeLibrary(importedRaw);
    this.schedulePersist('Import library backup');
    return this.library;
  }
}
