// TMS のアカウント（本人が設定画面で入れたもの）。background.js と options.js で使う。
// 暗号にして、この拡張の IndexedDB だけに置く。chrome.storage に置かないのは、メイク表のページで動く content.js から読めないようにするため。
// 鍵は取り出せない形で同じ所に置く。このパソコンの Chrome を使える人からは守れない（ログイン済みの TMS と同じ）
const Account = (() => {
  const open = () => new Promise((ok, ng) => {
    const q = indexedDB.open("account", 1);
    q.onupgradeneeded = () => q.result.createObjectStore("kv");
    q.onsuccess = () => ok(q.result); q.onerror = () => ng(q.error);
  });
  async function tx(mode, fn) {
    const db = await open();
    try {
      return await new Promise((ok, ng) => {
        const t = db.transaction("kv", mode), r = fn(t.objectStore("kv"));
        t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => ng(t.error);
      });
    } finally { db.close(); }
  }
  return {
    async save(id, pw) {
      const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify({ id, pw })));
      await tx("readwrite", (s) => s.put({ key, iv, data }, "tms"));
      await chrome.storage.local.set({ acct: { fails: 0 } }); // ログインの結果だけ（ID・パスワードは入れない）
    },
    async load() { // {id, pw} か null
      const x = await tx("readonly", (s) => s.get("tms"));
      if (!x) return null;
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: x.iv }, x.key, x.data)));
    },
    async remove() {
      await tx("readwrite", (s) => s.delete("tms"));
      await chrome.storage.local.remove("acct");
    }
  };
})();
