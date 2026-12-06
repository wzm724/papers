// ==========================================================================
// Safe Markdown + KaTeX Math Renderer (with Zero-Dependency Offline Fallback)
// Protects $...$ and $$...$$ math blocks from Markdown underscore/asterisk mangling
// ==========================================================================

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMathToken(tex, displayMode) {
  const trimmed = tex.trim();
  if (!trimmed) return '';
  if (typeof window !== 'undefined' && window.katex && typeof window.katex.renderToString === 'function') {
    try {
      return window.katex.renderToString(trimmed, {
        displayMode,
        throwOnError: false,
        strict: 'ignore'
      });
    } catch (_) {
      // Fallback below
    }
  }
  const safe = escapeHtml(trimmed);
  return displayMode
    ? `<div class="math-fallback-block"><code>${safe}</code></div>`
    : `<code class="math-fallback-inline">${safe}</code>`;
}

function fallbackMarkdownToHtml(src) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let listType = null;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  const formatInline = (text) => {
    let s = escapeHtml(text);
    // Inline code
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Bold & Italic
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    // Safe http/https links
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    return s;
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        out.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeList();
      const level = hMatch[1].length;
      out.push(`<h${level}>${formatInline(hMatch[2])}</h${level}>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        closeList();
        listType = 'ul';
        out.push('<ul>');
      }
      out.push(`<li>${formatInline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        closeList();
        listType = 'ol';
        out.push('<ol>');
      }
      out.push(`<li>${formatInline(olMatch[1])}</li>`);
      continue;
    }

    if (trimmed.startsWith('>')) {
      closeList();
      out.push(`<blockquote><p>${formatInline(trimmed.replace(/^>\s?/, ''))}</p></blockquote>`);
      continue;
    }

    closeList();
    out.push(`<p>${formatInline(trimmed)}</p>`);
  }

  closeList();
  if (inCode && codeBuf.length) {
    out.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
  }
  return out.join('\n');
}

export function renderMarkdownWithMath(markdown) {
  if (!markdown || !String(markdown).trim()) {
    return '<p style="color: var(--text-tertiary); font-style: italic;">暂无阅读笔记，点击右上角「编辑」添加结构化笔记或公式。</p>';
  }

  const mathBlocks = [];
  const codeSegments = [];

  // 1. Temporarily shield fenced code blocks & inline code so $ inside code is untouched
  let protectedText = String(markdown).replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
    const idx = codeSegments.push(match) - 1;
    return `@@CODETOKEN_${idx}@@`;
  });

  // 2. Extract display math $$...$$
  protectedText = protectedText.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
    const idx = mathBlocks.push({ tex, display: true }) - 1;
    return `\n\n@@MATHTOKEN_${idx}@@\n\n`;
  });

  // 3. Extract inline math $...$ (non-empty, single line, not escaped \$)
  protectedText = protectedText.replace(/(^|[^\\])\$([^\$\n]+?)\$/g, (match, prefix, tex) => {
    const idx = mathBlocks.push({ tex, display: false }) - 1;
    return `${prefix}@@MATHTOKEN_${idx}@@`;
  });

  // 4. Restore code blocks before Markdown parsing
  protectedText = protectedText.replace(/@@CODETOKEN_(\d+)@@/g, (_, i) => codeSegments[Number(i)]);

  // 5. Parse Markdown
  let html = '';
  if (typeof window !== 'undefined' && window.marked && typeof window.marked.parse === 'function') {
    html = window.marked.parse(protectedText, { breaks: true, gfm: true });
    if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
      html = window.DOMPurify.sanitize(html, {
        ADD_ATTR: ['target', 'rel']
      });
    }
  } else {
    html = fallbackMarkdownToHtml(protectedText);
  }

  // 6. Inject rendered KaTeX HTML in place of math tokens
  html = html.replace(/@@MATHTOKEN_(\d+)@@/g, (_, i) => {
    const item = mathBlocks[Number(i)];
    if (!item) return '';
    return renderMathToken(item.tex, item.display);
  });

  return html;
}

export const NOTE_TEMPLATES = {
  standard: `## 核心问题与动机
- **研究背景**：
- **核心痛点**：

## 方法机制与公式
- **核心思想**：
- **关键目标函数**：

## 实验设置与关键结论
- **评测数据集**：
- **主要提升与消融结论**：

## 个人思考与局限
- **对我研究的启发**：
- **方法局限性 / 待改进点**：`,

  ke: `## 编辑范式与定位
- **所属范式**：（Locate-then-Edit / Memory-Based / Meta-Learning）
- **目标模型与编辑层**：

## 核心更新机制与约束
- **新知识注入方式**：
- **局部性保护（Locality）机制**：

## 评测基准与指标表现
- **数据集**：CounterFact / ZsRE / KnowEdit / MQuAKE
- **指标表现**：Reliability / Generality / Locality / Portability

## 副作用分析与我的启发
- **连续编辑退化或 Ripple Effect 表现**：
- **可借鉴点 / 对比实验备忘**：`
};
