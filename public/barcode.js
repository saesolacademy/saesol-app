// 바코드 도구 (도서 대여) — 올인원과 새솔 노트가 같이 써요
//   SaesolBarcode.svg('100012')      → 바코드 그림(SVG 글자)
//   SaesolBarcode.camera({ onCode })  → 휴대폰 카메라로 바코드 찍기 (창이 떠요)
//   SaesolBarcode.beep(true / false)  → "삑" 소리 (성공 / 실패)
(() => {
  // Code 128 막대 너비 표 (0~106). 숫자만 있으면 C 방식(두 자리씩), 아니면 B 방식
  const P = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 '
    + '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 '
    + '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 '
    + '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 '
    + '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 '
    + '114131 311141 411131 211412 211214 211232 2331112').split(' ');
  function values(text) {
    const s = String(text);
    let v;
    if (/^\d+$/.test(s) && s.length % 2 === 0 && s.length >= 2) {
      v = [105];
      for (let i = 0; i < s.length; i += 2) v.push(Number(s.slice(i, i + 2)));
    } else {
      v = [104];
      for (const ch of s) {
        const c = ch.charCodeAt(0);
        if (c < 32 || c > 126) throw new Error('바코드에 쓸 수 없는 글자예요');
        v.push(c - 32);
      }
    }
    let sum = v[0];
    for (let i = 1; i < v.length; i++) sum += v[i] * i;
    v.push(sum % 103, 106);
    return v;
  }
  // 막대 목록 [x, 너비] (모듈 단위), 전체 너비
  function bars(text) {
    const out = [];
    let x = 10; // 앞쪽 여백(조용한 구역) 10칸
    for (const val of values(text)) {
      const w = P[val];
      for (let i = 0; i < w.length; i++) {
        const n = Number(w[i]);
        if (i % 2 === 0) out.push([x, n]);
        x += n;
      }
    }
    return { bars: out, width: x + 10 };
  }
  // opts: { height(모듈 단위, 기본 40), text(아래 글자 보이기, 기본 true) }
  function svg(text, opts = {}) {
    const { bars: list, width } = bars(text);
    const hgt = opts.height || 40;
    const showText = opts.text !== false;
    const total = hgt + (showText ? 13 : 0);
    const rects = list.map(([x, w]) => `<rect x="${x}" y="0" width="${w}" height="${hgt}"/>`).join('');
    const label = showText ? `<text x="${width / 2}" y="${hgt + 11}" text-anchor="middle" font-family="Arial, sans-serif" font-size="11" letter-spacing="2">${String(text).replace(/[<&]/g, '')}</text>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${total}" preserveAspectRatio="none" shape-rendering="crispEdges" class="barcode-svg"><rect width="${width}" height="${total}" fill="#fff"/><g fill="#000">${rects}</g>${label}</svg>`;
  }

  // ── 소리
  let ac = null;
  function beep(ok = true) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const tone = (f, t0, d) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = f; o.type = 'square'; g.gain.value = 0.06; o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + t0); o.stop(ac.currentTime + t0 + d); };
      if (ok) tone(1760, 0, 0.09); else { tone(330, 0, 0.14); tone(260, 0.18, 0.2); }
    } catch {}
  }

  // ── 카메라로 찍기
  // onCode(code) 가 Promise 를 돌려주면 끝날 때까지 다음 인식을 쉬어요.
  // continuous: true 면 계속 찍을 수 있어요 (데스크용). false 면 한 번 읽으면 닫혀요.
  let zxingLoading = null;
  function loadZxing() {
    if (window.ZXing) return Promise.resolve(window.ZXing);
    if (!zxingLoading) zxingLoading = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js';
      s.onload = () => (window.ZXing ? ok(window.ZXing) : no(new Error('바코드 읽기 도구를 못 불러왔어요')));
      s.onerror = () => { zxingLoading = null; no(new Error('바코드 읽기 도구를 못 불러왔어요 (인터넷 연결 확인)')); };
      document.head.appendChild(s);
    });
    return zxingLoading;
  }
  function camera({ title = '📷 바코드 찍기', hint = '책 뒤에 붙은 바코드를 네모 안에 맞춰 주세요', continuous = false, onCode } = {}) {
    const back = document.createElement('div');
    back.className = 'modal-back bc-back';
    back.innerHTML = `<div class="modal bc-modal"><div class="modal-head"><h3>${title}</h3><button type="button" class="btn sm" data-x>닫기</button></div>
      <div class="modal-body"><div class="bc-video"><video playsinline muted autoplay></video><div class="bc-frame"></div></div>
      <div class="small muted bc-msg">${hint}</div>
      <form class="row bc-manual" style="margin-top:10px;gap:6px"><input type="text" inputmode="numeric" placeholder="안 찍히면 바코드 밑 숫자 입력" style="flex:1"><button class="btn primary">확인</button></form></div></div>`;
    document.body.appendChild(back);
    const video = back.querySelector('video'), msg = back.querySelector('.bc-msg');
    let stream = null, timer = null, reader = null, closed = false, busy = false, last = '', lastAt = 0;
    const close = () => {
      closed = true;
      clearTimeout(timer);
      try { reader && reader.reset(); } catch {}
      if (stream) stream.getTracks().forEach((t) => t.stop());
      back.remove();
    };
    back.querySelector('[data-x]').onclick = close;
    const hit = async (raw) => {
      const code = String(raw || '').replace(/\s/g, '');
      if (!code || busy || closed) return;
      if (code === last && Date.now() - lastAt < 3000) return; // 같은 바코드를 연달아 읽지 않게
      last = code; lastAt = Date.now(); busy = true;
      if (navigator.vibrate) navigator.vibrate(60);
      try { await onCode(code); } catch {}
      busy = false;
      if (!continuous) close();
    };
    back.querySelector('.bc-manual').onsubmit = (e) => { e.preventDefault(); const inp = e.target.querySelector('input'); const v = inp.value.trim(); inp.value = ''; last = ''; hit(v); };
    (async () => {
      try {
        if ('BarcodeDetector' in window) {
          const det = new window.BarcodeDetector({ formats: ['code_128', 'ean_13', 'ean_8', 'code_39'] });
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
          if (closed) return stream.getTracks().forEach((t) => t.stop());
          video.srcObject = stream;
          await video.play().catch(() => {});
          const loop = async () => {
            if (closed) return;
            try { if (!busy && video.readyState >= 2) { const r = await det.detect(video); if (r && r[0]) await hit(r[0].rawValue); } } catch {}
            timer = setTimeout(loop, 180);
          };
          loop();
        } else {
          msg.textContent = '카메라를 준비하고 있어요…';
          const ZX = await loadZxing();
          if (closed) return;
          reader = new ZX.BrowserMultiFormatReader();
          await reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, video, (res) => { if (res) hit(res.getText()); });
          msg.textContent = hint;
        }
      } catch (e) {
        msg.innerHTML = '📵 카메라를 열 수 없어요. 카메라 권한을 허용하거나, 바코드 밑의 숫자를 아래에 입력해 주세요.';
      }
    })();
    return close;
  }

  window.SaesolBarcode = { svg, bars, beep, camera };
})();
