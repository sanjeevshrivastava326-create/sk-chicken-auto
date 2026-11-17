// Injected into every recorded page: fake cursor, click ripple, caption bar and
// a sliding WhatsApp phone panel. Pure DOM; nothing is sent anywhere.
(() => {
  if (window.__demo) return;
  const store = {
    get(k, d) {
      try {
        const v = sessionStorage.getItem("__demo_" + k);
        return v == null ? d : JSON.parse(v);
      } catch {
        return d;
      }
    },
    set(k, v) {
      try {
        sessionStorage.setItem("__demo_" + k, JSON.stringify(v));
      } catch {}
    },
  };
  const css = `
  #demo-cursor{position:fixed;left:0;top:0;width:30px;height:30px;z-index:2147483646;pointer-events:none;
    transition:transform 650ms cubic-bezier(.25,.8,.25,1);filter:drop-shadow(0 2px 3px rgba(0,0,0,.35))}
  .demo-ripple{position:fixed;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;z-index:2147483645;
    pointer-events:none;border:3px solid #c2410c;animation:demo-rip .6s ease-out forwards}
  @keyframes demo-rip{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}
  #demo-caption{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:min(1100px,90vw);z-index:2147483644;
    background:rgba(17,24,20,.88);color:#fff;font:600 22px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;
    padding:14px 24px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.25);text-align:center;pointer-events:none;
    transition:opacity .35s, transform .35s}
  #demo-caption[hidden]{display:block!important;opacity:0}
  #demo-caption .step{display:inline-block;background:#c2410c;color:#fff;border-radius:999px;padding:2px 12px;
    font-size:14px;letter-spacing:.4px;margin-bottom:6px;text-transform:uppercase}
  #demo-caption .txt{display:block}
  .demo-mobile #demo-caption{font-size:17px;bottom:16px;padding:10px 14px;max-width:92vw}
  .demo-mobile #demo-caption .step{font-size:11px}
  #demo-hl{position:fixed;z-index:2147483643;pointer-events:none;border:3px solid #c2410c;border-radius:10px;
    box-shadow:0 0 0 9999px rgba(0,0,0,.18);transition:all .4s;opacity:0}
  #demo-phone{position:fixed;right:36px;top:50%;width:360px;height:700px;z-index:2147483642;transform:translate(130%,-50%);
    transition:transform .7s cubic-bezier(.2,.9,.25,1);border-radius:44px;background:#111;padding:12px;
    box-shadow:0 30px 80px rgba(0,0,0,.45);font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  #demo-phone.show{transform:translate(0,-50%)}
  #demo-phone .scr{width:100%;height:100%;border-radius:34px;overflow:hidden;display:flex;flex-direction:column;
    background:#efe7dd}
  #demo-phone .bar{background:#075e54;color:#fff;padding:34px 14px 10px;display:flex;align-items:center;gap:10px}
  #demo-phone .av{width:38px;height:38px;border-radius:50%;background:#fff center/cover;flex:none}
  #demo-phone .nm{font-weight:700;font-size:16px}
  #demo-phone .sub{font-size:12px;opacity:.85}
  #demo-phone .chat{flex:1;padding:12px 10px;display:flex;flex-direction:column;gap:8px;overflow:hidden;justify-content:flex-end}
  #demo-phone .day{align-self:center;background:#e1f2fb;color:#555;font-size:11px;border-radius:7px;padding:3px 9px}
  #demo-phone .msg{align-self:flex-start;max-width:86%;background:#fff;border-radius:0 10px 10px 10px;padding:8px 10px 18px;
    font-size:14px;line-height:1.38;color:#111;position:relative;box-shadow:0 1px 1px rgba(0,0,0,.12);
    animation:demo-pop .45s cubic-bezier(.2,1.4,.4,1) both}
  #demo-phone .msg .tm{position:absolute;right:8px;bottom:3px;font-size:10px;color:#8a8a8a}
  #demo-phone .doc{display:flex;gap:8px;align-items:center;background:#f3f3f3;border-radius:8px;padding:8px;margin-bottom:6px}
  #demo-phone .doc b{display:block;font-size:13px}
  #demo-phone .doc small{color:#777}
  #demo-phone .pdf{background:#e53935;color:#fff;font:700 10px system-ui;border-radius:4px;padding:6px 5px}
  #demo-phone .btn{display:block;text-align:center;color:#0b8fd8;border-top:1px solid #eee;margin:8px -10px -12px;padding:8px;font-weight:600}
  @keyframes demo-pop{from{transform:scale(.7) translateY(20px);opacity:0}to{transform:none;opacity:1}}
  #demo-toast{position:fixed;right:36px;top:24px;z-index:2147483647;background:#fff;border-radius:16px;padding:12px 16px;
    box-shadow:0 12px 40px rgba(0,0,0,.25);display:flex;gap:12px;align-items:center;width:340px;
    transform:translateY(-160%);transition:transform .5s;font-family:system-ui,sans-serif}
  #demo-toast.show{transform:none}
  #demo-toast .ic{width:38px;height:38px;border-radius:10px;background:#25d366;display:grid;place-items:center;color:#fff;font-weight:900}
  #demo-toast b{font-size:14px;display:block}
  #demo-toast span{font-size:13px;color:#444}`;
  const arrow = `<svg viewBox="0 0 24 24" width="30" height="30"><path d="M4 2l15 11.5-6.6.9 3.9 7.4-3 1.5-3.9-7.5L4 20z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  function mount() {
    if (document.getElementById("demo-cursor") || !document.body) return;
    const style = document.createElement("style");
    style.textContent = css;
    document.head.appendChild(style);
    const cur = document.createElement("div");
    cur.id = "demo-cursor";
    cur.innerHTML = arrow;
    const p = store.get("cursor", [innerWidth * 0.6, innerHeight * 0.5]);
    cur.style.transition = "none";
    cur.style.transform = `translate(${p[0] - 4}px,${p[1] - 2}px)`;
    document.body.appendChild(cur);
    requestAnimationFrame(() => (cur.style.transition = ""));
    const cap = document.createElement("div");
    cap.id = "demo-caption";
    document.body.appendChild(cap);
    const hl = document.createElement("div");
    hl.id = "demo-hl";
    document.body.appendChild(hl);
    const c = store.get("caption", null);
    if (c) window.__demo.caption(c.step, c.text, true);
    else cap.hidden = true;
    if (store.get("mobile", false)) document.documentElement.classList.add("demo-mobile");
  }
  window.__demo = {
    mobile(on) {
      store.set("mobile", on);
      document.documentElement.classList.toggle("demo-mobile", on);
    },
    move(x, y, ms = 650) {
      const cur = document.getElementById("demo-cursor");
      if (!cur) return;
      cur.style.transitionDuration = ms + "ms";
      cur.style.transform = `translate(${x - 4}px,${y - 2}px)`;
      store.set("cursor", [x, y]);
    },
    ripple(x, y) {
      const r = document.createElement("div");
      r.className = "demo-ripple";
      r.style.left = x + "px";
      r.style.top = y + "px";
      document.body.appendChild(r);
      setTimeout(() => r.remove(), 700);
    },
    caption(step, text, instant) {
      const cap = document.getElementById("demo-caption");
      store.set("caption", text ? { step, text } : null);
      if (!cap) return;
      if (!text) {
        cap.hidden = true;
        return;
      }
      cap.innerHTML = (step ? `<span class="step"></span>` : "") + `<span class="txt"></span>`;
      if (step) cap.querySelector(".step").textContent = step;
      cap.querySelector(".txt").textContent = text;
      cap.hidden = false;
      if (!instant) {
        cap.animate([{ opacity: 0, transform: "translate(-50%,10px)" }, { opacity: 1, transform: "translate(-50%,0)" }], { duration: 350 });
      }
    },
    highlight(rect) {
      const hl = document.getElementById("demo-hl");
      if (!hl) return;
      if (!rect) {
        hl.style.opacity = 0;
        return;
      }
      Object.assign(hl.style, {
        left: rect.x - 8 + "px",
        top: rect.y - 8 + "px",
        width: rect.width + 16 + "px",
        height: rect.height + 16 + "px",
        opacity: 1,
      });
    },
    phone(contact, logo) {
      let ph = document.getElementById("demo-phone");
      if (!ph) {
        ph = document.createElement("div");
        ph.id = "demo-phone";
        ph.innerHTML = `<div class="scr"><div class="bar"><div class="av"></div><div><div class="nm"></div><div class="sub">WhatsApp Business · verified</div></div></div><div class="chat"><div class="day">TODAY</div></div></div>`;
        document.body.appendChild(ph);
      }
      ph.querySelector(".nm").textContent = "SK Chicken";
      ph.querySelector(".av").style.backgroundImage = `url(${logo})`;
      ph.dataset.contact = contact;
      requestAnimationFrame(() => ph.classList.add("show"));
    },
    phoneHide() {
      document.getElementById("demo-phone")?.classList.remove("show");
    },
    message(html, time) {
      const chat = document.querySelector("#demo-phone .chat");
      if (!chat) return;
      const m = document.createElement("div");
      m.className = "msg";
      m.innerHTML = html + `<span class="tm">${time}</span>`;
      chat.appendChild(m);
      while (chat.children.length > 6) chat.children[1].remove();
    },
    toast(title, text) {
      let t = document.getElementById("demo-toast");
      if (!t) {
        t = document.createElement("div");
        t.id = "demo-toast";
        t.innerHTML = `<div class="ic">✓</div><div><b></b><span></span></div>`;
        document.body.appendChild(t);
      }
      t.querySelector("b").textContent = title;
      t.querySelector("span").textContent = text;
      t.classList.add("show");
      setTimeout(() => t.classList.remove("show"), 3200);
    },
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
  new MutationObserver(() => mount()).observe(document.documentElement, { childList: true });
})();
