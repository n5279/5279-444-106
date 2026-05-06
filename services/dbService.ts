import { HistoryItem, PromptTemplate, StorageStats } from "../types";

const DB_NAME = 'YingjiaDB';
const DB_VERSION = 1;
const STORE_HISTORY = 'history';
const STORE_TEMPLATES = 'templates';

// 5GB in Bytes
export const MAX_STORAGE_BYTES = 5 * 1024 * 1024 * 1024; 

class DBService {
  private db: IDBDatabase | null = null;

  async init(): Promise<void> {
    if (this.db) return;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onerror = () => reject("Error opening database");

      request.onsuccess = (event) => {
        this.db = (event.target as IDBOpenDBRequest).result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_HISTORY)) {
          const store = db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
          store.createIndex('timestamp', 'timestamp', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
          db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
        }
      };
    });
  }

  // Helper to calculate string size in bytes (approximate for base64)
  private calculateSize(str: string): number {
    return new Blob([str]).size;
  }

  // --- History Methods ---

  async saveToHistory(item: Omit<HistoryItem, 'size'>): Promise<void> {
    await this.init();
    const size = this.calculateSize(item.imageUrl) + this.calculateSize(item.prompt);
    const fullItem: HistoryItem = { ...item, size };

    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_HISTORY, 'readwrite');
      const store = tx.objectStore(STORE_HISTORY);
      store.add(fullItem);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject("Failed to save to history");
    });
  }

  async getHistory(): Promise<HistoryItem[]> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_HISTORY, 'readonly');
      const store = tx.objectStore(STORE_HISTORY);
      const index = store.index('timestamp');
      // Get all, but typically you'd want pagination. For now, getting all is fine for a few GB locally.
      // We reverse direction to show newest first
      const request = index.openCursor(null, 'prev');
      const results: HistoryItem[] = [];

      request.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest).result;
        if (cursor) {
          results.push(cursor.value);
          cursor.continue();
        } else {
          resolve(results);
        }
      };
      request.onerror = () => reject("Failed to fetch history");
    });
  }

  async deleteHistoryItem(id: string): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_HISTORY, 'readwrite');
      const store = tx.objectStore(STORE_HISTORY);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject("Failed to delete item");
    });
  }

  async deleteHistoryItems(ids: string[]): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_HISTORY, 'readwrite');
      const store = tx.objectStore(STORE_HISTORY);
      
      ids.forEach(id => {
          store.delete(id);
      });

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject("Failed to delete items");
    });
  }

  async clearHistory(): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_HISTORY, 'readwrite');
      const store = tx.objectStore(STORE_HISTORY);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject("Failed to clear history");
    });
  }

  // --- Template Methods ---

  async saveTemplate(template: PromptTemplate): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(STORE_TEMPLATES, 'readwrite');
        const store = tx.objectStore(STORE_TEMPLATES);
        store.put(template); // put allows update if id exists
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject("Failed to save template");
    });
  }

  async getTemplates(): Promise<PromptTemplate[]> {
    await this.init();
    return new Promise((resolve, reject) => {
        const tx = this.db!.transaction(STORE_TEMPLATES, 'readonly');
        const store = tx.objectStore(STORE_TEMPLATES);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject("Failed to fetch templates");
    });
  }

  async deleteTemplate(id: string): Promise<void> {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(STORE_TEMPLATES, 'readwrite');
      const store = tx.objectStore(STORE_TEMPLATES);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject("Failed to delete template");
    });
  }


  // --- Stats ---

  async getStorageStats(): Promise<StorageStats> {
    await this.init();
    const history = await this.getHistory();
    let totalBytes = 0;
    history.forEach(item => totalBytes += item.size);
    return {
      usedBytes: totalBytes,
      fileCount: history.length
    };
  }
}

export const dbService = new DBService();