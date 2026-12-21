(function () {
  "use strict";

  var panel = document.getElementById("fav-panel");
  if (!panel) return;
  var base = panel.getAttribute("data-base") === "/zh-CN" ? "/zh-CN" : "";
  var key = "cash-site.favorites.v1";
  var pageSize = 24;
  var toggle = document.getElementById("fav-toggle");
  var feedback = document.getElementById("fav-feedback");
  var grid = document.getElementById("fav-grid");
  var status = document.getElementById("fav-status");
  var more = document.getElementById("fav-more");
  var close = document.getElementById("fav-close");
  var counts = document.querySelectorAll("[data-fav-count]");
  var currentId = toggle && toggle.getAttribute("data-id");
  var nativeDialog = typeof panel.showModal === "function" && typeof panel.close === "function";
  var opener;
  var backdrop;
  function validId(id) {
    return typeof id === "string" && /^[0-9a-f]{24}$/i.test(id);
  }
  var items = [];
  var visible = pageSize;
  var timeout;

  function notify(text) {
    if (panel.hasAttribute("open")) {
      status.textContent = text;
    } else if (feedback) {
      clearTimeout(timeout);
      feedback.textContent = text;
      timeout = setTimeout(function () { feedback.textContent = ""; }, 3500);
    }
  }

  function read() {
    var raw = localStorage.getItem(key);
    var value = JSON.parse(raw === null ? "[]" : raw);
    if (!Array.isArray(value) || value.some(function (item) {
      return !item || !validId(item.id) ||
        typeof item.title !== "string" || typeof item.image !== "string";
    })) {
      throw new Error("收藏格式错误");
    }
    return value;
  }

  // 仅保存封面地址，详情链接按当前语言生成，不保存播放地址。
  function cover(img, source) {
    if (!img) return "";
    try {
      var origin = location.protocol + "//" + location.host;
      var url;
      if (typeof window.URL === "function") {
        url = new window.URL(img, source || origin);
      } else {
        // 在独立文档中解析相对路径，避免改变页面上的其他链接。
        var doc = document.implementation.createHTMLDocument("");
        var root = doc.createElement("base");
        root.href = source || origin;
        doc.head.appendChild(root);
        url = doc.createElement("a");
        url.href = img;
      }
      return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
    } catch (err) {
      return "";
    }
  }

  function card(item) {
    var box = document.createElement("div");
    box.className = "fav-card";
    var link = document.createElement("a");
    link.href = base + "/javs/" + item.id + ".html";
    var image = document.createElement("img");
    image.loading = "lazy";
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    var src = cover(item.image);
    if (src) image.src = src;
    var title = document.createElement("span");
    title.textContent = item.title || item.id;
    link.appendChild(image);
    link.appendChild(title);
    var remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "♥ 移除";
    remove.setAttribute("aria-label", "移除 " + title.textContent);
    remove.addEventListener("click", function () {
      var index = Array.prototype.indexOf.call(grid.children, box);
      if (change(item.id)) {
        var next = grid.children[index] || grid.lastElementChild;
        var scroller = grid.parentNode;
        var top = scroller.scrollTop;
        (next ? next.querySelector("button") : close).focus();
        scroller.scrollTop = top;
      }
    });
    box.appendChild(link);
    box.appendChild(remove);
    return box;
  }

  function appendCards(start) {
    var fragment = document.createDocumentFragment();
    for (var i = start; i < visible && i < items.length; i++) {
      fragment.appendChild(card(items[i]));
    }
    grid.appendChild(fragment);
    more.hidden = items.length <= visible;
  }

  function render() {
    for (var i = 0; i < counts.length; i++) counts[i].textContent = items.length;
    if (toggle) {
      var active = items.some(function (item) { return item.id === currentId; });
      toggle.setAttribute("aria-pressed", String(active));
      toggle.textContent = active ? "♥ 已收藏" : "♡ 收藏";
    }
    if (!panel.hasAttribute("open")) return;
    status.textContent = items.length ? "" : (base ? "还没有收藏的影片" : "還沒有收藏的影片");
    grid.textContent = "";
    appendCards(0);
  }

  function sync() {
    try {
      items = read();
      render();
    } catch (err) {
      notify(base ? "无法读取收藏，请检查浏览器存储设置。" : "無法讀取收藏，請檢查瀏覽器儲存設定。");
    }
  }

  function change(id, data) {
    try {
      // 写入前重读，避免使用其他标签页更新之前的旧列表。
      var current = read();
      var next = current.filter(function (item) { return item.id !== id; });
      var adding = data && next.length === current.length;
      if (adding) {
        next.unshift({
          id: id,
          title: data.getAttribute("data-title") || "",
          image: cover(data.getAttribute("data-img"), data.getAttribute("data-source"))
        });
      }
      localStorage.setItem(key, JSON.stringify(next));
      items = next;
      render();
      if (!panel.hasAttribute("open")) notify(adding ? "已加入我的收藏" : "已取消收藏");
      return true;
    } catch (err) {
      notify(base ? "操作失败，请检查浏览器存储权限和空间。" : "操作失敗，請檢查瀏覽器儲存權限和空間。");
      return false;
    }
  }

  function finishClose() {
    if (panel.hasAttribute("open")) return;
    document.documentElement.classList.remove("fav-locked");
    grid.textContent = "";
    if (opener) opener.focus();
    opener = null;
  }

  function hidePanel() {
    if (nativeDialog) {
      panel.close();
    } else {
      panel.removeAttribute("open");
      backdrop.hidden = true;
    }
    finishClose();
  }

  function showPanel() {
    opener = this;
    visible = pageSize;
    if (nativeDialog) {
      panel.showModal();
    } else {
      backdrop.hidden = false;
      panel.setAttribute("open", "");
      close.focus();
    }
    document.documentElement.classList.add("fav-locked");
    sync();
    grid.parentNode.scrollTop = 0;
  }

  // 旧版浏览器缺少原生对话框时，保留遮罩、退出键和键盘焦点循环。
  if (!nativeDialog) {
    backdrop = document.createElement("div");
    backdrop.className = "fav-backdrop";
    backdrop.hidden = true;
    panel.parentNode.insertBefore(backdrop, panel);
    panel.classList.add("fav-fallback");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.addEventListener("keydown", function (event) {
      if (event.keyCode === 27) {
        event.preventDefault();
        hidePanel();
      } else if (event.keyCode === 9) {
        var last = more.hidden ? grid.querySelector(".fav-card:last-child button") || close : more;
        if (event.shiftKey && event.target === close) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && event.target === last) {
          event.preventDefault();
          close.focus();
        }
      }
    });
  }

  if (validId(currentId)) {
    toggle.hidden = false;
    toggle.addEventListener("click", function () { change(currentId, toggle); });
  }
  var buttons = document.querySelectorAll(".fav-open");
  for (var i = 0; i < buttons.length; i++) {
    buttons[i].hidden = false;
    buttons[i].addEventListener("click", showPanel);
  }
  close.addEventListener("click", hidePanel);
  panel.addEventListener("close", finishClose);
  more.addEventListener("click", function () {
    var start = visible;
    visible += pageSize;
    appendCards(start);
    if (grid.children[start]) grid.children[start].querySelector("a").focus();
  });
  window.addEventListener("storage", function (event) {
    if (event.key === key || event.key === null) sync();
  });
  window.addEventListener("pageshow", function (event) { if (event.persisted) sync(); });
  sync();
})();
