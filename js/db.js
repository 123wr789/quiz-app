/**
 * IndexedDB 数据库层 —— 所有题目数据本地存储
 * 支持存储图片 Blob + 答案 + 练习统计
 */

const DB_NAME = 'QuizAppDB';
const DB_VERSION = 1;
const STORE_NAME = 'questions';

let db = null;

/** 初始化数据库 */
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('tags', 'tags', { unique: false, multiEntry: true });
      }
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      resolve(db);
    };

    request.onerror = (event) => {
      console.error('IndexedDB 打开失败:', event.target.error);
      reject(event.target.error);
    };
  });
}

/** 添加题目 */
function addQuestion(imageBlob, answer, tags = []) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const record = {
      image: imageBlob,
      answer: answer.trim(),
      tags: tags.map(t => t.trim()).filter(Boolean),
      createdAt: Date.now(),
      correctCount: 0,
      incorrectCount: 0,
    };
    const request = store.add(record);
    request.onsuccess = () => resolve(request.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

/** 获取所有题目（按创建时间倒序） */
function getAllQuestions() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('createdAt');
    const request = index.openCursor(null, 'prev');
    const results = [];
    request.onsuccess = (event) => {
      const cursor = event.target.result;
      if (cursor) {
        results.push({ ...cursor.value, image: cursor.value.image });
        cursor.continue();
      } else {
        resolve(results);
      }
    };
    request.onerror = (e) => reject(e.target.error);
  });
}

/** 获取单个题目 */
function getQuestion(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

/** 删除题目 */
function deleteQuestion(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.delete(id);
    request.onsuccess = () => resolve();
    request.onerror = (e) => reject(e.target.error);
  });
}

/** 更新题目练习结果 */
function updatePracticeResult(id, isCorrect) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const record = getReq.result;
      if (!record) return reject(new Error('题目不存在'));
      if (isCorrect) {
        record.correctCount = (record.correctCount || 0) + 1;
      } else {
        record.incorrectCount = (record.incorrectCount || 0) + 1;
      }
      record.lastPracticed = Date.now();
      const putReq = store.put(record);
      putReq.onsuccess = () => resolve(record);
      putReq.onerror = (e) => reject(e.target.error);
    };
    getReq.onerror = (e) => reject(e.target.error);
  });
}

/** 获取练习统计 */
function getStats() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => {
      const all = request.result;
      const total = all.length;
      const totalCorrect = all.reduce((sum, q) => sum + (q.correctCount || 0), 0);
      const totalIncorrect = all.reduce((sum, q) => sum + (q.incorrectCount || 0), 0);
      const totalAttempts = totalCorrect + totalIncorrect;
      resolve({
        total,
        totalCorrect,
        totalIncorrect,
        totalAttempts,
        accuracy: totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0,
      });
    };
    request.onerror = (e) => reject(e.target.error);
  });
}

/** 批量删除所有题目 */
function clearAllQuestions() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const request = store.clear();
    request.onsuccess = () => resolve();
    request.onerror = (e) => reject(e.target.error);
  });
}

/** 导出所有数据为 JSON（不含图片，仅元数据） */
function exportMeta() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => {
      const data = request.result.map(q => ({
        id: q.id,
        answer: q.answer,
        tags: q.tags,
        createdAt: q.createdAt,
        correctCount: q.correctCount,
        incorrectCount: q.incorrectCount,
        lastPracticed: q.lastPracticed,
        hasImage: !!q.image,
      }));
      resolve(data);
    };
    request.onerror = (e) => reject(e.target.error);
  });
}
