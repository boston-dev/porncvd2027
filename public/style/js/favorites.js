(() => {
  "use strict";

  const panel = document.getElementById("fav-panel");
  if (!panel) return;
  const base = panel.dataset.base === "/zh-CN" ? "/zh-CN" : "";
  const key = "cash-site.favorites.v1";
  const pageSize = 24;
  const toggle = document.getElementById("fav-toggle");
  const feedback = document.getElementById("fav-feedback");
  const grid = document.getElementById("fav-grid");
  const status = document.getElementById("fav-status");
  const more = document.getElementById("fav-more");
  const close = document.getElementById("fav-close");
  const counts = document.querySelectorAll("[data-fav-count]");
  const validId = id => typeof id === "string" && /^[0-9a-f]{24}$/i.test(id);
  let items = [];
  let visible = pageSize;
  let timeout;

  function notify(text) {
    if (panel.open) {
      status.textContent = text;
    } else if (feedback) {
      clearTimeout(timeout);
      feedback.textContent = text;
      timeout = setTimeout(() => { feedback.textContent = ""; }, 3500);
    }
  }

  function read() {
    const value = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(value) || value.some(item => !validId(item?.id) ||
        typeof item.title !== "string" || typeof item.image !== "string")) {
      throw new Error("收藏格式错误");
    }
    return value;
  }

  // 仅保存封面地址，详情链接按当前语言生成，不保存播放地址。
  function cover(img, source) {
    if (!img) return "";
    try {
      const url = new URL(img, source || location.origin);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function card(item) {
    const box = document.createElement("div");
    box.className = "fav-card";
    const link = document.createElement("a");
    link.href = base + "/javs/" + item.id + ".html";
    const image = document.createElement("img");
    image.loading = "lazy";
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    const src = cover(item.image);
    if (src) image.src = src;
    const title = document.createElement("span");
    title.textContent = item.title || item.id;
    link.append(image, title);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "♥ 移除";
    remove.setAttribute("aria-label", "移除 " + title.textContent);
    remove.addEventListener("click", () => {
      const index = Array.from(grid.children).indexOf(box);
      if (change(item.id)) {
        const next = grid.children[index] || grid.lastElementChild;
        (next?.querySelector("button") || close).focus({ preventScroll: true });
      }
    });
    box.append(link, remove);
    return box;
  }

  function render() {
    for (const count of counts) count.textContent = items.length;
    if (toggle) {
      const active = items.some(item => item.id === toggle.dataset.id);
      toggle.setAttribute("aria-pressed", String(active));
      toggle.textContent = active ? "♥ 已收藏" : "♡ 收藏";
    }
    if (!panel.open) return;
    status.textContent = items.length ? "" : (base ? "还没有收藏的影片" : "還沒有收藏的影片");
    grid.replaceChildren(...items.slice(0, visible).map(card));
    more.hidden = items.length <= visible;
  }

  function sync() {
    try {
      items = read();
      render();
    } catch {
      notify(base ? "无法读取收藏，请检查浏览器存储设置。" : "無法讀取收藏，請檢查瀏覽器儲存設定。");
    }
  }

  function change(id, data) {
    try {
      // 写入前重读，避免使用其他标签页更新之前的旧列表。
      const current = read();
      const next = current.filter(item => item.id !== id);
      const adding = data && next.length === current.length;
      if (adding) {
        next.unshift({ id, title: data.title, image: cover(data.img, data.source) });
      }
      localStorage.setItem(key, JSON.stringify(next));
      items = next;
      render();
      if (!panel.open) notify(adding ? "已加入我的收藏" : "已取消收藏");
      return true;
    } catch {
      notify(base ? "操作失败，请检查浏览器存储权限和空间。" : "操作失敗，請檢查瀏覽器儲存權限和空間。");
      return false;
    }
  }

  if (toggle && validId(toggle.dataset.id)) {
    toggle.hidden = false;
    toggle.addEventListener("click", () => change(toggle.dataset.id, toggle.dataset));
  }
  for (const button of document.querySelectorAll(".fav-open")) {
    button.hidden = false;
    button.addEventListener("click", () => {
      visible = pageSize;
      panel.showModal();
      sync();
      grid.parentElement.scrollTop = 0;
    });
  }
  close.addEventListener("click", () => panel.close());
  panel.addEventListener("close", () => grid.replaceChildren());
  more.addEventListener("click", () => {
    const start = visible;
    visible += pageSize;
    grid.append(...items.slice(start, visible).map(card));
    more.hidden = visible >= items.length;
    grid.children[start]?.querySelector("a").focus();
  });
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) sync();
  });
  window.addEventListener("pageshow", event => { if (event.persisted) sync(); });
  sync();
})();
