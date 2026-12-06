# Papers · 个人已读论文书架与知识编辑笔记

> 固定访问地址：**https://wzm724.github.io/papers/**

这是一个面向科研阅读（预设 **Knowledge Editing / 大模型知识编辑** 方向，支持自由扩展任意新方向）的轻量论文管理与精读笔记服务：

- **四维正交标签体系**：将年份/会议独立抽离，按 **研究主题 (Topic)**、**论文形态 (Type)**、**科研价值 (Role)**、**阅读状态 (Status)** 四个正交维度分类，支持交集 (`AND`) / 并集 (`OR`) 组合筛选，以及随时新增、重命名、删除标签。
- **结构化 Markdown + LaTeX 笔记**：内置「大模型知识编辑」与「通用精读」笔记模板，原生支持 `$...$` 与 `$$...$$` 数学公式排版及导出 `.md`。
- **arXiv 一键抓取**：粘贴 arXiv 链接或编号（如 `2202.05262`）自动填入标题、作者、年份、PDF 链接与摘要。
- **Google Drive 私密 PDF 备份 + 页内分屏阅读**：
  - 论文 PDF 存储在你私密的 Google Drive 文件夹（`Papers_PDF_Backup`），不放入公开 GitHub 仓库，外人无法访问你的批注版 PDF。
  - 在你自己已登录 Google 账号的浏览器中，点击 **「◫ 分屏阅读 PDF & 笔记」** 即可左看私密 PDF、右看/写笔记。

---

## 首次使用：开启跨设备自动保存（只需 1 分钟）

由于 GitHub Pages 是纯静态托管，首次在你的常用电脑/平板浏览器打开网页时，请点击左下角 **「⚙ 同步与备份」**：

1. 打开 [GitHub Fine-grained Personal Access Tokens](https://github.com/settings/personal-access-tokens/new)
2. **Repository access** 勾选 `Only select repositories` → 选择 `wzm724/papers`
3. **Permissions → Repository permissions** 找到 `Contents`，设为 **`Read and write`**
4. 生成 Token 后粘贴到网页的「同步与备份」弹窗中保存（Token **仅保存在你本地浏览器的 `localStorage`**，绝不会上传到仓库）。

配置完成后，你在网页上新增论文、写笔记、增加新研究方向标签，都会自动实时提交更新到本仓库的 `data/library.json`。

---

## 如何备份 PDF（方式 2：Google Drive 私密存储）

1. 在「记录新论文 / 编辑」弹窗中，点击 **「↗ 1. 打开 Drive 备份文件夹」**（直达你云盘中的 `Papers_PDF_Backup` 私密文件夹）。
2. 将原版或带批注的 PDF 拖入该文件夹，右键复制该文件的链接（无需改为公开，保持默认私密即可）。
3. 粘贴回弹窗的 **「2. 粘贴 Google Drive 文件链接」** 输入框并保存即可。
