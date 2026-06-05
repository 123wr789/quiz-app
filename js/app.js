/**
 * 刷题宝 - 主应用逻辑
 * 视图：题库 / 添加题目 / 练习模式 / 统计
 */

// ===== 全局状态 =====
let currentView = 'bank';
let pendingImages = [];       // 待添加的图片（File 对象数组）
let practiceQueue = [];       // 练习队列（乱序后的题目）
let practiceIndex = 0;
let practiceStats = { correct: 0, incorrect: 0 };

// 图片编辑器状态
let editorState = {
  file: null,           // 原始 File 对象
  blobUrl: null,        // 当前编辑中的 blob URL
  rotation: 0,          // 0, 90, 180, 270
  cropRect: null,       // {x, y, w, h} — 裁剪区域（原始图片坐标）
  isCropping: false,
  cropStart: { x: 0, y: 0 },
  imgNatural: { w: 0, h: 0 },  // 原始图片尺寸
};

// ===== 初始化 =====
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await openDB();
    console.log('数据库初始化成功');
  } catch (err) {
    console.error('数据库初始化失败:', err);
    showToast('存储初始化失败，请检查浏览器支持');
  }
  bindEvents();
  switchView('bank');
});

// ===== 事件绑定 =====
function bindEvents() {
  // 底部导航
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', () => {
      const view = item.dataset.view;
      switchView(view);
    });
  });

  // 添加题目 - 图片上传区域点击
  const uploadArea = document.getElementById('uploadArea');
  uploadArea.addEventListener('click', () => {
    document.getElementById('imageInput').click();
  });

  // 拖拽支持
  uploadArea.addEventListener('dragover', (e) => {
    e.preventDefault();
    uploadArea.classList.add('drag-over');
  });
  uploadArea.addEventListener('dragleave', () => {
    uploadArea.classList.remove('drag-over');
  });
  uploadArea.addEventListener('drop', (e) => {
    e.preventDefault();
    uploadArea.classList.remove('drag-over');
    handleFiles(e.dataTransfer.files);
  });

  // 文件选择
  document.getElementById('imageInput').addEventListener('change', (e) => {
    handleFiles(e.target.files);
    e.target.value = '';
  });

  // 粘贴图片支持
  document.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        files.push(item.getAsFile());
      }
    }
    if (files.length > 0) {
      handleFiles(files);
      showToast(`已粘贴 ${files.length} 张图片`);
    }
  });

  // 保存题目按钮
  document.getElementById('saveBtn').addEventListener('click', saveQuestions);

  // 练习模式 - 点击图片放大
  document.getElementById('practiceCard').addEventListener('click', (e) => {
    if (e.target.closest('.practice-card-image')) {
      zoomImage();
    }
  });

  // 练习模式 - 点击查看答案按钮
  document.getElementById('btnReveal').addEventListener('click', (e) => {
    e.stopPropagation();
    revealAnswer();
  });

  // 图片放大层 - 点击关闭
  document.getElementById('zoomOverlay').addEventListener('click', closeZoom);
  document.getElementById('zoomClose').addEventListener('click', (e) => {
    e.stopPropagation();
    closeZoom();
  });

  // 练习模式 - 关闭
  document.getElementById('practiceClose').addEventListener('click', confirmExitPractice);

  // 练习模式 - 标记按钮 + 跳过按钮
  document.getElementById('btnCorrect').addEventListener('click', () => markAnswer(true));
  document.getElementById('btnIncorrect').addEventListener('click', () => markAnswer(false));
  document.getElementById('btnSkip').addEventListener('click', goToNextQuestion);

  // 练习模式 - 左右切换按钮
  document.getElementById('btnPrev').addEventListener('click', goToPrevQuestion);
  document.getElementById('btnNext').addEventListener('click', goToNextQuestion);

  // 组卷测试按钮
  document.getElementById('startQuizBtn').addEventListener('click', startQuiz);

  // 确认对话框
  document.getElementById('confirmCancel').addEventListener('click', hideConfirm);
  document.getElementById('confirmOk').addEventListener('click', () => {
    const cb = window._confirmCallback;
    hideConfirm();
    if (cb) cb();
  });

  // 图片编辑器事件
  document.getElementById('btnRotateLeft').addEventListener('click', () => rotateEditorImage(-90));
  document.getElementById('btnRotateRight').addEventListener('click', () => rotateEditorImage(90));
  document.getElementById('btnCropMode').addEventListener('click', toggleCropMode);
  document.getElementById('btnResetEdit').addEventListener('click', resetEditorImage);
  document.getElementById('btnEditCancel').addEventListener('click', closeEditor);
  document.getElementById('btnEditConfirm').addEventListener('click', confirmEditor);
  // 编辑器画布的裁剪拖拽事件
  const editorWrap = document.getElementById('editorCanvasWrap');
  editorWrap.addEventListener('mousedown', onCropStart);
  editorWrap.addEventListener('touchstart', onCropStart, { passive: false });
  editorWrap.addEventListener('mousemove', onCropMove);
  editorWrap.addEventListener('touchmove', onCropMove, { passive: false });
  editorWrap.addEventListener('mouseup', onCropEnd);
  editorWrap.addEventListener('touchend', onCropEnd);
  editorWrap.addEventListener('mouseleave', onCropEnd);

  // 导出按钮
  document.getElementById('exportBtn').addEventListener('click', exportData);
}

// ===== 视图切换 =====
function switchView(view) {
  currentView = view;

  // 更新导航
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.view === view);
  });

  // 更新视图
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  const targetView = document.getElementById(`view-${view}`);
  if (targetView) targetView.classList.add('active');

  // 更新标题
  const titles = { bank: '我的题库', add: '添加题目', stats: '练习统计' };
  document.querySelector('.header h1').textContent = titles[view] || '刷题宝';

  // 加载数据
  if (view === 'bank') loadQuestionBank();
  if (view === 'stats') loadStats();
}

// ===== 题库视图 =====
async function loadQuestionBank() {
  const grid = document.getElementById('questionGrid');
  const emptyState = document.getElementById('emptyState');
  const statTotal = document.getElementById('statTotal');
  const statAccuracy = document.getElementById('statAccuracy');

  try {
    const questions = await getAllQuestions();
    statTotal.textContent = questions.length;

    // 计算综合正确率
    const totalCorrect = questions.reduce((s, q) => s + (q.correctCount || 0), 0);
    const totalAttempts = questions.reduce((s, q) => s + (q.correctCount || 0) + (q.incorrectCount || 0), 0);
    statAccuracy.textContent = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) + '%' : '--';

    if (questions.length === 0) {
      grid.innerHTML = '';
      emptyState.style.display = 'block';
      return;
    }

    emptyState.style.display = 'none';
    grid.innerHTML = questions.map(q => {
      const imageUrl = q.image ? URL.createObjectURL(q.image) : '';
      const hasPracticed = (q.correctCount || 0) + (q.incorrectCount || 0) > 0;
      return `
        <div class="question-card" data-id="${q.id}">
          ${imageUrl ? `<img src="${imageUrl}" alt="题目图片" loading="lazy">` : '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#94a3b8;">无图片</div>'}
          <div class="card-answer">${escapeHtml(q.answer || '未设置答案')}</div>
          <span class="card-practice-badge ${hasPracticed ? 'badge-done' : 'badge-new'}">${hasPracticed ? '已练' : '新'}</span>
          <button class="card-delete" data-action="delete" data-id="${q.id}">✕</button>
        </div>
      `;
    }).join('');

    // 绑定卡片事件
    grid.querySelectorAll('.question-card').forEach(card => {
      card.addEventListener('click', (e) => {
        // 如果点击的是删除按钮，不触发练习
        if (e.target.dataset.action === 'delete') return;
        const id = Number(card.dataset.id);
        startPractice(id);
      });
    });

    // 绑定删除按钮
    grid.querySelectorAll('[data-action="delete"]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = Number(btn.dataset.id);
        showConfirm('确定要删除这道题吗？', async () => {
          await deleteQuestion(id);
          showToast('已删除');
          loadQuestionBank();
        });
      });
    });

  } catch (err) {
    console.error('加载题库失败:', err);
    showToast('加载失败');
  }
}

// ===== 添加题目视图 =====
function handleFiles(files) {
  if (!files || files.length === 0) return;
  const imageFiles = Array.from(files).filter(f => f.type.startsWith('image/'));
  pendingImages.push(...imageFiles);
  renderImagePreviews();
}

function renderImagePreviews() {
  const container = document.getElementById('imagePreview');
  container.innerHTML = pendingImages.map((file, idx) => {
    const url = URL.createObjectURL(file);
    return `
      <div class="preview-item">
        <img src="${url}" alt="预览">
        <button class="edit-preview" data-idx="${idx}">✏️</button>
        <button class="remove-preview" data-idx="${idx}">✕</button>
      </div>
    `;
  }).join('');

  // 绑定编辑按钮
  container.querySelectorAll('.edit-preview').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      openEditor(pendingImages[idx], idx);
    });
  });

  // 绑定删除预览按钮
  container.querySelectorAll('.remove-preview').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(btn.dataset.idx);
      pendingImages.splice(idx, 1);
      renderImagePreviews();
    });
  });

  // 更新上传区域提示
  const uploadArea = document.getElementById('uploadArea');
  const hint = uploadArea.querySelector('p');
  hint.textContent = pendingImages.length > 0
    ? `已选择 ${pendingImages.length} 张图片，点击继续添加`
    : '点击选择图片或拍照，支持粘贴和拖拽';
}

/** 压缩图片 —— 限制最大宽度 1200px，保持比例 */
function compressImage(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1200;
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round(height * (maxWidth / width));
          width = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        canvas.toBlob((blob) => {
          resolve(blob);
        }, 'image/jpeg', 0.8);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function saveQuestions() {
  if (pendingImages.length === 0) {
    showToast('请先选择题目图片');
    return;
  }

  const answer = document.getElementById('answerInput').value.trim();
  const tagsStr = document.getElementById('tagsInput').value.trim();

  if (!answer) {
    showToast('请输入答案');
    return;
  }

  const saveBtn = document.getElementById('saveBtn');
  saveBtn.disabled = true;
  saveBtn.textContent = '保存中...';

  try {
    const tags = tagsStr ? tagsStr.split(/[,，\s]+/) : [];
    for (const file of pendingImages) {
      const blob = await compressImage(file);
      await addQuestion(blob, answer, tags);
    }
    showToast(`成功添加 ${pendingImages.length} 道题！`);
    pendingImages = [];
    renderImagePreviews();
    document.getElementById('answerInput').value = '';
    document.getElementById('tagsInput').value = '';
    switchView('bank');
  } catch (err) {
    console.error('保存失败:', err);
    showToast('保存失败，请重试');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = '保存题目';
  }
}

// ===== 练习模式 =====
async function startPractice(startFromId = null) {
  try {
    const allQuestions = await getAllQuestions();
    if (allQuestions.length === 0) {
      showToast('题库为空，请先添加题目');
      return;
    }

    // Fisher-Yates 洗牌算法
    practiceQueue = [...allQuestions];
    for (let i = practiceQueue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [practiceQueue[i], practiceQueue[j]] = [practiceQueue[j], practiceQueue[i]];
    }

    // 如果指定了起始题目，把它移到最前面
    if (startFromId !== null) {
      const idx = practiceQueue.findIndex(q => q.id === startFromId);
      if (idx > 0) {
        const [item] = practiceQueue.splice(idx, 1);
        practiceQueue.unshift(item);
      }
    }

    practiceIndex = 0;
    practiceStats = { correct: 0, incorrect: 0 };

    document.getElementById('practiceOverlay').classList.add('active');
    document.body.style.overflow = 'hidden';
    showPracticeQuestion();
  } catch (err) {
    console.error('开始练习失败:', err);
    showToast('加载失败');
  }
}

/** 组卷测试：随机抽取 N 道题进行一次测试 */
async function startQuiz() {
  try {
    const allQuestions = await getAllQuestions();
    if (allQuestions.length === 0) {
      showToast('题库为空，请先添加题目');
      return;
    }

    const n = parseInt(document.getElementById('quizCount').value, 10);
    if (!n || n < 1) {
      showToast('请输入有效的题目数量');
      return;
    }
    if (n > allQuestions.length) {
      showToast(`题库只有 ${allQuestions.length} 道题，已为你全部抽出`);
    }

    const count = Math.min(n, allQuestions.length);

    // Fisher-Yates 洗牌后取前 count 道
    const shuffled = [...allQuestions];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    practiceQueue = shuffled.slice(0, count);

    practiceIndex = 0;
    practiceStats = { correct: 0, incorrect: 0 };

    document.getElementById('practiceOverlay').classList.add('active');
    document.body.style.overflow = 'hidden';
    showPracticeQuestion();
  } catch (err) {
    console.error('开始测试失败:', err);
    showToast('加载失败');
  }
}

function showPracticeQuestion() {
  if (practiceIndex >= practiceQueue.length) {
    showPracticeComplete();
    return;
  }

  const question = practiceQueue[practiceIndex];
  const card = document.getElementById('practiceCard');
  const image = document.getElementById('practiceImage');
  const answerText = document.getElementById('practiceAnswerText');
  const answerArea = document.getElementById('practiceAnswerArea');
  const progress = document.getElementById('practiceProgress');
  const tapHint = document.getElementById('practiceTapHint');
  const actions = document.getElementById('practiceActions');

  // 重置状态
  card.classList.remove('flipped');
  answerArea.classList.remove('revealed');
  answerText.textContent = question.answer || '未设置答案';
  tapHint.style.display = 'block';
  actions.style.display = 'none';

  // 加载图片
  if (question.image) {
    image.src = URL.createObjectURL(question.image);
  } else {
    image.src = '';
  }

  progress.textContent = `${practiceIndex + 1} / ${practiceQueue.length}`;
}

function zoomImage() {
  const img = document.getElementById('practiceImage');
  if (!img || !img.src) return;
  document.getElementById('zoomImage').src = img.src;
  document.getElementById('zoomOverlay').classList.add('active');
  document.body.style.overflow = 'hidden';
}

function closeZoom() {
  document.getElementById('zoomOverlay').classList.remove('active');
  // 如果练习面板仍然开着，保持 body overflow hidden
  if (!document.getElementById('practiceOverlay').classList.contains('active')) {
    document.body.style.overflow = '';
  }
}

function revealAnswer() {
  const answerArea = document.getElementById('practiceAnswerArea');

  // 如果答案已经显示，不做任何事（由专门的按钮控制切换）
  if (answerArea.classList.contains('revealed')) return;

  // 显示答案
  answerArea.classList.add('revealed');
  document.getElementById('practiceTapHint').style.display = 'none';
  document.getElementById('practiceActions').style.display = 'flex';
}

async function markAnswer(isCorrect) {
  const question = practiceQueue[practiceIndex];
  try {
    await updatePracticeResult(question.id, isCorrect);
  } catch (err) {
    console.error('更新练习结果失败:', err);
  }

  if (isCorrect) {
    practiceStats.correct++;
  } else {
    practiceStats.incorrect++;
  }

  practiceIndex++;

  // 短暂延迟后显示下一题
  setTimeout(() => {
    showPracticeQuestion();
  }, 200);
}

/** 下一题（不标记对错，跳过当前） */
function goToNextQuestion() {
  practiceIndex++;
  showPracticeQuestion();
}

/** 回到上一题 */
function goToPrevQuestion() {
  if (practiceIndex > 0) {
    practiceIndex--;
    showPracticeQuestion();
  }
}

function showPracticeComplete() {
  const total = practiceStats.correct + practiceStats.incorrect;
  document.getElementById('practiceOverlay').innerHTML = `
    <div class="practice-header">
      <span class="practice-progress">练习完成</span>
      <button class="practice-close" onclick="exitPractice()">✕</button>
    </div>
    <div class="practice-body">
      <div class="practice-complete">
        <span class="complete-icon">🎉</span>
        <h2>本轮练习结束！</h2>
        <p>共 ${total} 题 · 正确 ${practiceStats.correct} · 错误 ${practiceStats.incorrect}</p>
        <p style="font-size:1.5rem;font-weight:700;color:var(--primary-light);">
          正确率 ${total > 0 ? Math.round((practiceStats.correct / total) * 100) : 0}%
        </p>
        <div style="margin-top:20px;display:flex;gap:12px;justify-content:center;">
          <button class="btn btn-primary" onclick="retryPractice()" style="max-width:140px;">再练一轮</button>
          <button class="btn btn-secondary" onclick="exitPractice()" style="max-width:140px;background:rgba(255,255,255,0.15);color:white;border:none;">返回题库</button>
        </div>
      </div>
    </div>
  `;
  document.body.style.overflow = 'hidden';
}

function retryPractice() {
  // 还原 overlay 结构并重新开始
  restorePracticeOverlay();
  startPractice();
}

function confirmExitPractice() {
  if (practiceIndex < practiceQueue.length && practiceIndex > 0) {
    showConfirm('还有题目没做完，确定退出吗？', () => exitPractice());
  } else {
    exitPractice();
  }
}

function exitPractice() {
  document.getElementById('practiceOverlay').classList.remove('active');
  document.body.style.overflow = '';
  restorePracticeOverlay();
  switchView('bank');
}

function restorePracticeOverlay() {
  document.getElementById('practiceOverlay').innerHTML = `
    <div class="practice-header">
      <span class="practice-progress" id="practiceProgress">0 / 0</span>
      <span style="font-size:0.8rem;color:rgba(255,255,255,0.5);">点击图片可放大</span>
      <button class="practice-close" id="practiceClose">✕</button>
    </div>
    <div class="practice-body" id="practiceBody">
      <button class="practice-nav practice-nav-left" id="btnPrev" title="上一题">◀</button>
      <div class="practice-card" id="practiceCard">
        <div class="practice-card-image">
          <img id="practiceImage" src="" alt="题目">
        </div>
        <div class="practice-card-answer" id="practiceAnswerArea">
          <div class="answer-label">答案</div>
          <div class="answer-text" id="practiceAnswerText"></div>
        </div>
      </div>
      <button class="practice-nav practice-nav-right" id="btnNext" title="下一题">▶</button>
    </div>
    <div class="practice-skip-wrap">
      <button class="btn btn-skip" id="btnSkip">⏭ 跳过（不看答案）</button>
    </div>
    <div class="practice-tap-hint" id="practiceTapHint">
      <button class="btn btn-reveal" id="btnReveal">💡 查看答案</button>
    </div>
    <div class="practice-actions" id="practiceActions" style="display:none;">
      <button class="btn btn-danger" id="btnIncorrect">✗ 做错了</button>
      <button class="btn btn-success" id="btnCorrect">✓ 做对了</button>
    </div>
  `;
  // 重新绑定事件
  document.getElementById('practiceClose').addEventListener('click', confirmExitPractice);
  document.getElementById('practiceCard').addEventListener('click', (e) => {
    if (e.target.closest('.practice-card-image')) {
      zoomImage();
    }
  });
  document.getElementById('btnReveal').addEventListener('click', (e) => {
    e.stopPropagation();
    revealAnswer();
  });
  document.getElementById('btnCorrect').addEventListener('click', () => markAnswer(true));
  document.getElementById('btnIncorrect').addEventListener('click', () => markAnswer(false));
  document.getElementById('btnSkip').addEventListener('click', goToNextQuestion);
  document.getElementById('btnPrev').addEventListener('click', goToPrevQuestion);
  document.getElementById('btnNext').addEventListener('click', goToNextQuestion);
}

// ===== 统计视图 =====
async function loadStats() {
  try {
    const stats = await getStats();
    document.getElementById('statsTotal').textContent = stats.total;
    document.getElementById('statsAttempts').textContent = stats.totalAttempts;
    document.getElementById('statsCorrect').textContent = stats.totalCorrect;
    document.getElementById('statsIncorrect').textContent = stats.totalIncorrect;
    document.getElementById('statsAccuracy').textContent = stats.accuracy + '%';

    // 进度条
    const progressBar = document.getElementById('accuracyBar');
    progressBar.style.width = stats.accuracy + '%';
    progressBar.style.backgroundColor = stats.accuracy >= 70 ? 'var(--success)' :
      stats.accuracy >= 40 ? 'var(--warning)' : 'var(--danger)';
  } catch (err) {
    console.error('加载统计失败:', err);
  }
}

// ===== 通用工具函数 =====
function showToast(message) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => toast.remove(), 2200);
}

function showConfirm(message, callback) {
  document.getElementById('confirmMessage').textContent = message;
  document.getElementById('confirmModal').classList.add('active');
  window._confirmCallback = callback;
}

function hideConfirm() {
  document.getElementById('confirmModal').classList.remove('active');
  window._confirmCallback = null;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

async function exportData() {
  try {
    const meta = await exportMeta();
    const blob = new Blob([JSON.stringify(meta, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quiz-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('元数据已导出（不含图片）');
  } catch (err) {
    console.error('导出失败:', err);
    showToast('导出失败');
  }
}

// ===== 图片编辑器 =====
function openEditor(file, idx) {
  editorState.file = file;
  editorState.editingIdx = idx;
  editorState.rotation = 0;
  editorState.cropRect = null;
  editorState.isCropping = false;

  if (editorState.blobUrl) URL.revokeObjectURL(editorState.blobUrl);
  editorState.blobUrl = URL.createObjectURL(file);

  const img = new Image();
  img.onload = () => {
    editorState.imgNatural = { w: img.naturalWidth, h: img.naturalHeight };
    editorState._img = img;
    drawEditorCanvas();
  };
  img.src = editorState.blobUrl;

  // 显示编辑器
  document.getElementById('cropSelector').style.display = 'none';
  document.getElementById('btnCropMode').classList.remove('active-tool');
  document.getElementById('editorModeHint').textContent = '旋转或裁剪图片，确认后替换原图';
  document.getElementById('editorModal').classList.add('active');
}

function drawEditorCanvas() {
  if (!editorState._img) return;
  const canvas = document.getElementById('editorCanvas');
  const ctx = canvas.getContext('2d');
  const img = editorState._img;
  const w = editorState.imgNatural.w;
  const h = editorState.imgNatural.h;

  // 根据旋转角度调整画布尺寸
  const rot = ((editorState.rotation % 360) + 360) % 360;
  let cw, ch;
  if (rot === 90 || rot === 270) {
    cw = h; ch = w;
  } else {
    cw = w; ch = h;
  }
  canvas.width = cw;
  canvas.height = ch;

  // 绘制旋转后的图片
  ctx.save();
  ctx.translate(cw / 2, ch / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  ctx.restore();

  // 按容器大小缩放显示
  const wrap = document.getElementById('editorCanvasWrap');
  const maxW = wrap.clientWidth;
  const maxH = Math.min(400, window.innerHeight * 0.55);
  const scale = Math.min(maxW / cw, maxH / ch, 1);
  canvas.style.width = (cw * scale) + 'px';
  canvas.style.height = (ch * scale) + 'px';

  // 旋转后清除裁剪
  document.getElementById('cropSelector').style.display = 'none';
  editorState.cropRect = null;
}

function rotateEditorImage(deg) {
  editorState.rotation = ((editorState.rotation + deg) % 360 + 360) % 360;
  drawEditorCanvas();
}

function toggleCropMode() {
  editorState.isCropping = !editorState.isCropping;
  const btn = document.getElementById('btnCropMode');
  const hint = document.getElementById('editorModeHint');
  const sel = document.getElementById('cropSelector');
  if (editorState.isCropping) {
    btn.classList.add('active-tool');
    hint.textContent = '在图片上拖动手指选择裁剪区域';
    sel.style.display = 'none';
    editorState.cropRect = null;
  } else {
    btn.classList.remove('active-tool');
    hint.textContent = '旋转或裁剪图片，确认后替换原图';
    sel.style.display = 'none';
  }
}

function onCropStart(e) {
  if (!editorState.isCropping) return;
  e.preventDefault();
  const canvas = document.getElementById('editorCanvas');
  const rect = canvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;
  editorState._cropDragStart = {
    x: Math.max(0, Math.min(cx - rect.left, rect.width)),
    y: Math.max(0, Math.min(cy - rect.top, rect.height)),
  };
}

function onCropMove(e) {
  if (!editorState.isCropping || !editorState._cropDragStart) return;
  e.preventDefault();
  const canvas = document.getElementById('editorCanvas');
  const rect = canvas.getBoundingClientRect();
  const cx = e.touches ? e.touches[0].clientX : e.clientX;
  const cy = e.touches ? e.touches[0].clientY : e.clientY;

  const curX = Math.max(0, Math.min(cx - rect.left, rect.width));
  const curY = Math.max(0, Math.min(cy - rect.top, rect.height));
  const sx = Math.min(editorState._cropDragStart.x, curX);
  const sy = Math.min(editorState._cropDragStart.y, curY);
  const sw = Math.abs(curX - editorState._cropDragStart.x);
  const sh = Math.abs(curY - editorState._cropDragStart.y);

  if (sw < 5 || sh < 5) return;

  const sel = document.getElementById('cropSelector');
  sel.style.display = 'block';
  sel.style.left = sx + 'px';
  sel.style.top = sy + 'px';
  sel.style.width = sw + 'px';
  sel.style.height = sh + 'px';

  editorState.cropRect = { x: sx, y: sy, w: sw, h: sh };
}

function onCropEnd(e) {
  if (!editorState.isCropping) return;
  if (e) e.preventDefault();
  editorState._cropDragStart = null;
}

function resetEditorImage() {
  editorState.rotation = 0;
  editorState.cropRect = null;
  editorState.isCropping = false;
  document.getElementById('btnCropMode').classList.remove('active-tool');
  document.getElementById('cropSelector').style.display = 'none';
  document.getElementById('editorModeHint').textContent = '旋转或裁剪图片，确认后替换原图';
  drawEditorCanvas();
}

async function confirmEditor() {
  const canvas = document.getElementById('editorCanvas');

  let outCanvas = document.createElement('canvas');
  let outCtx = outCanvas.getContext('2d');

  if (editorState.cropRect && editorState.cropRect.w > 10 && editorState.cropRect.h > 10) {
    const cr = editorState.cropRect;
    // 将显示坐标映射回 canvas 实际像素
    const displayW = parseFloat(canvas.style.width);
    const displayH = parseFloat(canvas.style.height);
    const scaleX = canvas.width / displayW;
    const scaleY = canvas.height / displayH;

    const sx = Math.round(cr.x * scaleX);
    const sy = Math.round(cr.y * scaleY);
    const sw = Math.round(cr.w * scaleX);
    const sh = Math.round(cr.h * scaleY);

    outCanvas.width = sw;
    outCanvas.height = sh;
    outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  } else {
    outCanvas = canvas;
  }

  outCanvas.toBlob(async (blob) => {
    const name = editorState.file.name || 'image.jpg';
    const newFile = new File([blob], name, { type: 'image/jpeg' });
    pendingImages[editorState.editingIdx] = newFile;
    renderImagePreviews();
    closeEditor();
  }, 'image/jpeg', 0.85);
}

function closeEditor() {
  document.getElementById('editorModal').classList.remove('active');
  editorState.isCropping = false;
  editorState._cropDragStart = null;
  document.getElementById('btnCropMode').classList.remove('active-tool');
  document.getElementById('cropSelector').style.display = 'none';
}

// 暴露函数到全局作用域（供 HTML onclick 使用）
window.retryPractice = retryPractice;
window.exitPractice = exitPractice;
